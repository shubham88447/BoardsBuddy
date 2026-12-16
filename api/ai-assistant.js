/**
 * BoardsBuddy AI Study Assistant - Vercel Serverless Function (/api/ai-assistant)
 *
 * Security & Cost Architecture (Zero-Paid Free-Tier Only):
 * - Keeps GEMINI_API_KEY and SUPABASE_SERVICE_ROLE_KEY strictly server-side.
 * - Verifies Supabase Auth JWT before accessing usage or calling Gemini.
 * - Rejects vision/image payloads while image scanning is disabled.
 * - Strips accidental PII before constructing prompts.
 * - Atomically checks/increments per-student (default 3/day) and global limits via Supabase RPC.
 * - Uses only configurable Gemini free-tier models with zero auto-retries and zero paid fallbacks.
 */

const MAX_BODY_BYTES = 320 * 1024;
const MAX_VISION_IMAGE_BYTES = 220 * 1024;
const GEMINI_TIMEOUT_MS = 25000;
const QUOTA_EXHAUSTED_MESSAGE = 'AI Assistance has reached its current free usage limit. Please try again later.';

function countWords(text) {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

function scrubPII(text) {
  return String(text || '')
    // Redact email addresses
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email-removed]')
    // Redact 10+ digit phone-like sequences
    .replace(/(?:\+?\d[\d\s\-()]{8,}\d)/g, '[number-removed]');
}

function sanitizeShortText(value, maxLen = 140) {
  return scrubPII(String(value || '').replace(/[\r\n\t]+/g, ' ').trim()).slice(0, maxLen);
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      resolve(req.body);
      return;
    }

    let size = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('Request payload too large.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON request body.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function getServerConfig() {
  const cleanEnv = (v) => String(v || '').trim().replace(/^["']|["']$/g, '').trim();
  const supabaseUrl = cleanEnv(process.env.SUPABASE_URL).replace(/\/+$/, '');
  const serviceRoleKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const geminiApiKey = cleanEnv(process.env.GEMINI_API_KEY);
  const rawModel = cleanEnv(process.env.GEMINI_MODEL || 'gemini-flash-lite-latest');
  const geminiModel = rawModel.replace(/[^a-zA-Z0-9._-]/g, '') || 'gemini-flash-lite-latest';
  const rawFallback = cleanEnv(process.env.GEMINI_FALLBACK_MODEL || '');
  let geminiFallbackModels = [];
  if (rawFallback.toLowerCase() !== 'none') {
    const parsedList = rawFallback
      .split(',')
      .map(s => s.trim().replace(/[^a-zA-Z0-9._-]/g, ''))
      .filter(m => m && m !== geminiModel);
    geminiFallbackModels = Array.from(new Set(parsedList));
    if (/^gemma-/i.test(geminiModel) && !geminiFallbackModels.includes('gemini-flash-lite-latest')) {
      geminiFallbackModels.push('gemini-flash-lite-latest');
    }
    geminiFallbackModels = geminiFallbackModels.slice(0, 2);
  }
  const rawGemmaThinking = cleanEnv(process.env.GEMMA_THINKING_LEVEL || 'MINIMAL').toUpperCase();
  const gemmaThinkingLevel = rawGemmaThinking === 'HIGH' ? 'HIGH' : 'MINIMAL';

  return {
    supabaseUrl,
    serviceRoleKey,
    geminiApiKey,
    geminiModel,
    geminiFallbackModels,
    gemmaThinkingLevel
  };
}

async function verifySupabaseUser(accessToken, cfg) {
  const resp = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!resp.ok) {
    return null;
  }

  const user = await resp.json().catch(() => null);
  if (!user || !user.id) return null;
  return { id: user.id };
}

async function callSupabaseRpc(fnName, params, cfg, userJwt = null) {
  const headers = {
    'Content-Type': 'application/json',
    apikey: cfg.serviceRoleKey
  };
  // Legacy service_role keys are JWTs (eyJ...); modern sb_secret_ keys must NOT be sent as Bearer tokens
  if (userJwt) {
    headers.Authorization = `Bearer ${userJwt}`;
  } else if (!cfg.serviceRoleKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${cfg.serviceRoleKey}`;
  }

  const resp = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params || {})
  });

  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const err = new Error(data?.message || data?.hint || `Database RPC ${fnName} failed (${resp.status}).`);
    err.statusCode = resp.status;
    throw err;
  }
  return data;
}

function buildSystemPrompt({ language, context, maxOutputTokens, hasDevanagariInput, hasVisionImage }) {
  const langInstruction = language === 'hinglish'
    ? 'Respond in clear, friendly Hinglish (natural Hindi in Roman script with accurate English scientific/math terms and formulas).'
    : (hasDevanagariInput
        ? 'The student question is in Hindi or Marathi (Devanagari script). Respond clearly in that same language (Devanagari script) using standard board textbook terminology.'
        : 'Respond in clear, simple, student-friendly English.');

  const targetWords = Math.max(120, Math.round((Number(maxOutputTokens) || 700) * 0.55));
  const contextLines = [];
  if (context.board) contextLines.push(`Board: ${context.board}`);
  if (context.className) contextLines.push(`Class: ${context.className}`);
  if (context.subject) contextLines.push(`Subject: ${context.subject}`);
  if (context.chapter) contextLines.push(`Chapter: ${context.chapter}`);
  if (context.title) contextLines.push(`Material: ${context.title}`);
  if (context.pageNumber) contextLines.push(`Page: ${context.pageNumber}`);

  const rules = [
    '1. Start DIRECTLY with the answer or Step 1 (keep any opening context to 1–2 short lines maximum, zero filler or boilerplate notes).',
    '2. Align strictly with the student\'s Board & Class textbook syllabus (e.g. Balbharati SSC / NCERT), textbook definitions, and board-exam marking scheme (clear point-wise steps for 2–4 mark questions). Avoid off-syllabus college-level methods.',
    '3. For math/science numericals and formulas: show concise step-by-step calculations, ALWAYS wrap formulas in $...$ or $$...$$ (never in backticks), and keep exact units. Inside $...$/$$...$$ NEVER write ₹, ¥, or \\₹ — write \\text{Rs. } instead (or write ₹ outside $...$). Treat OCR ¥ in Indian board problems as ₹.',
    '4. Format cleanly: each bullet (- ) on its own line, minimal headings, Markdown tables with each row on its own line.',
    `5. Complete your full answer and final conclusion cleanly within ~${targetWords} words so you NEVER stop mid-sentence. Prioritize the direct solution/answer over optional checklists.`,
    '6. NEVER invent textbook page numbers or quotes. If OCR text or a diagram is genuinely blurry/missing values, state what is unclear in 1 line before solving.'
  ];

  if (hasVisionImage) {
    rules.push(
      '7. Visual image attached (crossword / diagram / table / regional question): inspect every box, label, blank square, arrow, and Devanagari word in the image carefully BEFORE answering. For crosswords, count the exact boxes in each numbered row/column and verify the exact intersecting letter from given words so every answer word fits both the clue and the exact box grid.'
    );
  }

  const promptBlocks = [
    'Internal role: BoardsBuddy AI Study Assistant helping school students. NEVER say "Hello! I am your BoardsBuddy AI Study Assistant" or introduce yourself, and NEVER repeat the student\'s class/board back to them.',
    langInstruction,
    `Rules:\n${rules.join('\n')}`,
    contextLines.length ? `Study Context (use silently):\n${contextLines.join(' | ')}` : 'Study Context: General board exam preparation.'
  ];

  if (context.pageExcerpt) {
    promptBlocks.push(`Current PDF Page Excerpt (use to ground terminology in the student's actual textbook/paper):\n"""\n${context.pageExcerpt}\n"""`);
  }

  return promptBlocks.join('\n\n');
}

function finalizeTruncatedAnswer(text) {
  let out = String(text || '').trim();
  if (!out) return out;

  // Drop an unclosed $$ math block or ``` code fence if truncation cut inside one
  const fenceMatches = out.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    const idx = out.lastIndexOf('```');
    if (idx > out.length * 0.4) out = out.slice(0, idx).trim();
  }
  const blockMathMatches = out.match(/\$\$/g);
  if (blockMathMatches && blockMathMatches.length % 2 === 1) {
    const idx = out.lastIndexOf('$$');
    if (idx > out.length * 0.4) out = out.slice(0, idx).trim();
  }

  // Trim back to the last complete sentence/line ending if the tail stopped mid-phrase
  const minKeep = Math.floor(out.length * 0.55);
  const lines = out.split('\n');
  while (lines.length > 1) {
    const joined = lines.join('\n').trim();
    if (joined.length <= minKeep) break;
    const lastLine = lines[lines.length - 1].trim();
    if (/[.!?।]$|\$\$$|\|$/.test(lastLine)) break;
    lines.pop();
  }

  let trimmed = lines.join('\n').trim();
  if (!/[.!?।]$|\$\$$|\|$/.test(trimmed)) {
    const lastStop = Math.max(trimmed.lastIndexOf('. '), trimmed.lastIndexOf('.\n'), trimmed.lastIndexOf('! '), trimmed.lastIndexOf('? '));
    if (lastStop > trimmed.length * 0.55) {
      trimmed = trimmed.slice(0, lastStop + 1).trim();
    }
  }
  // Remove trailing orphan heading/intro lines like "### 3. Final Checklist\nEnsure:" left before trimmed lines
  while (/\n{1,2}(?:#{1,4}\s[^\n]+|[^\n]{1,70}:)\s*$/.test(trimmed)) {
    trimmed = trimmed.replace(/\n{1,2}(?:#{1,4}\s[^\n]+|[^\n]{1,70}:)\s*$/, '').trim();
  }

  return `${trimmed}\n\n*(Shortened at length limit — ask **"continue"** for more details.)*`;
}

function sanitizeHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  return rawHistory
    .slice(-4)
    .filter(item => item && (item.role === 'user' || item.role === 'model') && typeof item.text === 'string' && item.text.trim())
    .map(item => ({
      role: item.role,
      parts: [{ text: scrubPII(item.text.trim()).slice(0, 650) }]
    }));
}

async function handleGetStatus(req, res, user, cfg) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.slice(7).trim();
    const rawStatus = await callSupabaseRpc('get_my_ai_quota_status', {}, cfg, token);
    const status = rawStatus ? { ...rawStatus } : {};
    // Guard against legacy PL/pgSQL SELECT INTO returning NULL for first-time daily users
    if (status.user_used === null || status.user_used === undefined) {
      status.user_used = 0;
      if (status.daily_user_limit) {
        status.user_remaining = Number(status.daily_user_limit);
      }
    }
    return sendJson(res, 200, {
      ok: true,
      model: cfg.geminiModel,
      status
    });
  } catch (err) {
    console.error('[AI Assistant GET] Failed to load quota status:', err.message);
    return sendJson(res, 503, {
      ok: false,
      error: 'Unable to check AI Study Assistant availability right now.'
    });
  }
}

function buildModelPayload({ model, cfg, historyContents, userParts, language, cleanContext, maxOutputTokens, hasDevanagariInput, hasVisionImage }) {
  const systemPromptText = buildSystemPrompt({
    language,
    context: cleanContext,
    maxOutputTokens,
    hasDevanagariInput,
    hasVisionImage
  });
  const isGemmaModel = /^gemma-/i.test(model);
  const isGemma4Model = /^gemma-4/i.test(model);

  const generationConfig = {
    temperature: 0.35,
    maxOutputTokens
  };
  if (isGemma4Model) {
    // Gemma 4 defaults to heavy chain-of-thought reasoning which causes 20-40s latency and timeouts.
    // MINIMAL keeps responses fast (~2-5s) and preserves 16K TPM free-tier headroom.
    generationConfig.thinkingConfig = {
      thinkingLevel: cfg.gemmaThinkingLevel
    };
  }

  if (isGemmaModel) {
    return {
      contents: historyContents.length > 0
        ? [
            { role: 'user', parts: [{ text: `Follow these instructions strictly:\n${systemPromptText}` }] },
            { role: 'model', parts: [{ text: 'Understood.' }] },
            ...historyContents,
            { role: 'user', parts: userParts }
          ]
        : [
            {
              role: 'user',
              parts: [{ text: `${systemPromptText}\n\n---\n\n${userParts[0].text}` }, ...userParts.slice(1)]
            }
          ],
      generationConfig
    };
  }

  return {
    systemInstruction: {
      parts: [{ text: systemPromptText }]
    },
    contents: [
      ...historyContents,
      { role: 'user', parts: userParts }
    ],
    generationConfig
  };
}

async function invokeGoogleAiModel({ cfg, model, historyContents, userParts, language, cleanContext, maxOutputTokens, timeoutMs, hasDevanagariInput, hasVisionImage }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const requestPayload = buildModelPayload({
    model,
    cfg,
    historyContents,
    userParts,
    language,
    cleanContext,
    maxOutputTokens,
    hasDevanagariInput,
    hasVisionImage
  });

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  let resp;
  let data = null;

  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.geminiApiKey
      },
      signal: controller.signal,
      body: JSON.stringify(requestPayload)
    });
    data = await resp.json().catch(() => null);
  } catch (networkErr) {
    clearTimeout(timeoutHandle);
    return {
      ok: false,
      model,
      isTimeout: networkErr?.name === 'AbortError',
      isNetworkError: true,
      errStatus: 504,
      providerStatus: '',
      providerMsg: '',
      isQuotaError: false
    };
  } finally {
    clearTimeout(timeoutHandle);
  }

  if (!resp.ok) {
    const errStatus = resp.status;
    const providerStatus = String(data?.error?.status || '');
    const providerMsg = String(data?.error?.message || '').slice(0, 200);
    const isQuotaError =
      errStatus === 429 ||
      providerStatus === 'RESOURCE_EXHAUSTED' ||
      /quota|rate limit|resource exhausted/i.test(providerMsg);

    return {
      ok: false,
      model,
      isTimeout: false,
      isNetworkError: false,
      errStatus,
      providerStatus,
      providerMsg,
      isQuotaError
    };
  }

  return { ok: true, model, data };
}

async function handleAskQuestion(req, res, user, cfg) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
  }

  let parsedImagePart = null;
  const rawImageInput = body.imageData || body.imageBase64 || body.scanImage || body.imageUrl;
  if (rawImageInput) {
    const imgMatch = String(rawImageInput).trim().match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!imgMatch) {
      return sendJson(res, 400, {
        ok: false,
        reason: 'invalid_image',
        error: 'Scanned region must be a valid cropped PNG, JPEG, or WebP image.'
      });
    }
    const mimeType = imgMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : imgMatch[1].toLowerCase();
    const byteSize = Math.floor((imgMatch[2].length * 3) / 4);
    if (byteSize > MAX_VISION_IMAGE_BYTES) {
      return sendJson(res, 413, {
        ok: false,
        reason: 'image_too_large',
        error: 'Scanned image crop is too large. Please select a smaller question region.'
      });
    }
    parsedImagePart = {
      inlineData: {
        mimeType,
        data: imgMatch[2]
      }
    };
  }

  const rawQuestion = scrubPII(String(body.question || '').trim());
  const rawSelectedText = scrubPII(String(body.selectedText || '').trim());

  if (!rawQuestion && !rawSelectedText && !parsedImagePart) {
    return sendJson(res, 400, {
      ok: false,
      reason: 'empty_question',
      error: 'Please type a question, select text, or scan a question region before sending.'
    });
  }
  const effectiveQuestion = rawQuestion || 'Solve or explain this scanned question step by step.';

  const questionWords = countWords(effectiveQuestion);
  const selectedWords = countWords(rawSelectedText);
  const totalInputWords = questionWords + selectedWords;

  if (totalInputWords > 300) {
    return sendJson(res, 400, {
      ok: false,
      reason: 'word_limit_exceeded',
      wordCount: totalInputWords,
      maxWords: 300,
      error: `Input is too long (${totalInputWords} words). Please keep your question and selected PDF text within 300 words total.`
    });
  }

  const language = body.language === 'hinglish' ? 'hinglish' : 'english';
  const rawCtx = body.context && typeof body.context === 'object' ? body.context : {};
  const cleanContext = {
    board: sanitizeShortText(rawCtx.board, 100),
    className: sanitizeShortText(rawCtx.className, 80),
    subject: sanitizeShortText(rawCtx.subject, 100),
    chapter: sanitizeShortText(rawCtx.chapter, 140),
    title: sanitizeShortText(rawCtx.title, 160),
    pageNumber: Number.isInteger(Number(rawCtx.pageNumber)) && Number(rawCtx.pageNumber) > 0
      ? Number(rawCtx.pageNumber)
      : null,
    pageExcerpt: scrubPII(String(rawCtx.pageExcerpt || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 900)
  };
  const hasDevanagariInput = /[\u0900-\u097F]/.test(`${rawQuestion} ${rawSelectedText}`);

  // Atomically verify global kill switch, global quota & per-student 3/day limit in PostgreSQL
  let quota;
  try {
    quota = await callSupabaseRpc('consume_ai_quota', { p_user_id: user.id }, cfg);
  } catch (err) {
    console.error('[AI Assistant] Quota check failed:', err.message);
    return sendJson(res, 503, {
      ok: false,
      reason: 'quota_service_unavailable',
      error: 'AI Study Assistant quota service is temporarily unavailable. Please try again shortly.'
    });
  }

  if (!quota || quota.allowed !== true) {
    const reason = quota?.reason || 'quota_blocked';
    const status = reason === 'disabled' ? 503 : 429;
    return sendJson(res, status, {
      ok: false,
      reason,
      usage: quota
        ? {
            used: quota.user_used ?? 0,
            limit: quota.user_limit ?? 3,
            remaining: quota.user_remaining ?? 0
          }
        : null,
      error: quota?.message || QUOTA_EXHAUSTED_MESSAGE
    });
  }

  // Block Gemini Vision calls cleanly unless administrator explicitly enabled vision_enabled
  if (parsedImagePart && quota.vision_enabled !== true) {
    await callSupabaseRpc('refund_ai_quota', { p_user_id: user.id }, cfg).catch(() => {});
    return sendJson(res, 403, {
      ok: false,
      reason: 'vision_disabled',
      usage: {
        used: Math.max(0, (quota.user_used || 1) - 1),
        limit: quota.user_limit || 3,
        remaining: Math.min(quota.user_limit || 3, (quota.user_remaining || 0) + 1)
      },
      error: 'Image vision processing is disabled by the administrator. Local OCR text scanning works at ₹0 cost.'
    });
  }

  // Enforce admin-configured max_input_words if stricter
  const maxAllowedWords = Number(quota.max_input_words) || 300;
  if (totalInputWords > maxAllowedWords) {
    await callSupabaseRpc('refund_ai_quota', { p_user_id: user.id }, cfg).catch(() => {});
    return sendJson(res, 400, {
      ok: false,
      reason: 'word_limit_exceeded',
      wordCount: totalInputWords,
      maxWords: maxAllowedWords,
      usage: {
        used: Math.max(0, (quota.user_used || 1) - 1),
        limit: quota.user_limit || 3,
        remaining: Math.min(quota.user_limit || 3, (quota.user_remaining || 0) + 1)
      },
      error: `Input exceeds the ${maxAllowedWords}-word limit (${totalInputWords} words sent).`
    });
  }

  // Construct Gemini Free-Tier REST request (zero retries on quota errors, zero paid fallback)
  const historyContents = sanitizeHistory(body.history);
  const currentUserTurn = rawSelectedText
    ? `Selected / Scanned PDF Excerpt (Page ${cleanContext.pageNumber || 'N/A'}):\n"""\n${rawSelectedText}\n"""\n\nStudent Question:\n${effectiveQuestion}`
    : effectiveQuestion;

  const userParts = [{ text: currentUserTurn }];
  if (parsedImagePart && quota.vision_enabled === true) {
    userParts.push(parsedImagePart);
  }

  const maxOutputTokens = Math.min(Math.max(Number(quota.max_output_tokens) || 700, 128), 4096);
  const hasVisionImage = Boolean(parsedImagePart && quota.vision_enabled === true);
  const fallbackList = Array.isArray(cfg.geminiFallbackModels) ? cfg.geminiFallbackModels : [];
  const primaryTimeoutMs = fallbackList.length > 0 ? 12000 : GEMINI_TIMEOUT_MS;

  let aiResult = await invokeGoogleAiModel({
    cfg,
    model: cfg.geminiModel,
    historyContents,
    userParts,
    language,
    cleanContext,
    maxOutputTokens,
    timeoutMs: primaryTimeoutMs,
    hasDevanagariInput,
    hasVisionImage
  });

  // Never retry or fall back on 429 quota errors.
  // Only step through free-tier fallback models on transient 503 overload or timeout.
  for (const fallbackModel of fallbackList) {
    if (aiResult.ok || aiResult.isQuotaError || (aiResult.errStatus !== 503 && !aiResult.isTimeout)) {
      break;
    }
    console.warn(`[AI Assistant] Model ${aiResult.model} returned ${aiResult.errStatus || 'timeout'}; trying free fallback ${fallbackModel}.`);
    aiResult = await invokeGoogleAiModel({
      cfg,
      model: fallbackModel,
      historyContents,
      userParts,
      language,
      cleanContext,
      maxOutputTokens,
      timeoutMs: 11000,
      hasDevanagariInput,
      hasVisionImage
    });
  }

  if (!aiResult.ok) {
    // Refund the reservation slot cleanly on transient failure so student isn't penalized for server errors
    await callSupabaseRpc('refund_ai_quota', { p_user_id: user.id }, cfg).catch(() => {});

    if (aiResult.isQuotaError) {
      // Protect free tier globally: pause requests for 15 minutes with zero auto-retries or paid fallback
      await callSupabaseRpc(
        'trip_ai_global_cooldown',
        { p_minutes: 15, p_reason: aiResult.providerMsg || 'Gemini 429 RESOURCE_EXHAUSTED' },
        cfg
      ).catch(() => {});

      return sendJson(res, 429, {
        ok: false,
        reason: 'provider_quota',
        usage: {
          used: Math.max(0, (quota.user_used || 1) - 1),
          limit: quota.user_limit || 3,
          remaining: Math.min(quota.user_limit || 3, (quota.user_remaining || 0) + 1)
        },
        error: QUOTA_EXHAUSTED_MESSAGE
      });
    }

    if (aiResult.isNetworkError) {
      return sendJson(res, 504, {
        ok: false,
        reason: aiResult.isTimeout ? 'timeout' : 'network_error',
        usage: {
          used: Math.max(0, (quota.user_used || 1) - 1),
          limit: quota.user_limit || 3,
          remaining: Math.min(quota.user_limit || 3, (quota.user_remaining || 0) + 1)
        },
        error: aiResult.isTimeout
          ? 'The AI response took too long. Please try again with a shorter question.'
          : 'Network error reaching the AI provider. Please try again.'
      });
    }

    const { errStatus, providerStatus, providerMsg, model: failedModel } = aiResult;
    let userFacingError = `AI Study Assistant could not generate a response right now (HTTP ${errStatus}).`;
    if (errStatus === 503) {
      userFacingError = `Google's free AI server (${failedModel}) is experiencing high demand right now (HTTP 503). Please try again in a few seconds.`;
    } else if (errStatus === 404) {
      let availableHint = '';
      try {
        const listResp = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
          method: 'GET',
          headers: { 'x-goog-api-key': cfg.geminiApiKey }
        });
        if (listResp.ok) {
          const listData = await listResp.json().catch(() => null);
          const flashModels = (listData?.models || [])
            .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
            .map(m => String(m.name || '').replace(/^models\//, ''))
            .filter(name => /flash|gemma-4/i.test(name))
            .slice(0, 6);
          if (flashModels.length) {
            availableHint = ` Available Flash models on your key: ${flashModels.join(', ')}.`;
          }
        }
      } catch (_) {}
      userFacingError = `Model "${failedModel}" returned 404 Not Found.${availableHint} Update GEMINI_MODEL in Vercel Environment Variables.`;
    } else if (errStatus === 400 || errStatus === 403 || errStatus === 401) {
      const safeDetail = providerMsg.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted-key]');
      userFacingError = `AI request rejected (HTTP ${errStatus}${providerStatus ? ' ' + providerStatus : ''}): ${safeDetail || 'Check GEMINI_API_KEY and API permissions in Google AI Studio.'}`;
    }

    console.error('[AI Assistant] Gemini non-quota error:', errStatus, providerStatus, providerMsg);
    return sendJson(res, 502, {
      ok: false,
      reason: 'provider_error',
      providerHttpStatus: errStatus,
      providerStatus: providerStatus || null,
      configuredModel: failedModel,
      usage: {
        used: Math.max(0, (quota.user_used || 1) - 1),
        limit: quota.user_limit || 3,
        remaining: Math.min(quota.user_limit || 3, (quota.user_remaining || 0) + 1)
      },
      error: userFacingError
    });
  }

  const geminiData = aiResult.data;
  const activeModel = aiResult.model;

  const candidate = geminiData?.candidates?.[0];
  let answerText = (candidate?.content?.parts || [])
    .filter(p => !p?.thought && typeof p?.text === 'string')
    .map(p => p.text)
    .join('\n')
    .trim();

  if (!answerText) {
    const finishReason = candidate?.finishReason || 'EMPTY';
    await callSupabaseRpc('refund_ai_quota', { p_user_id: user.id }, cfg).catch(() => {});
    return sendJson(res, 422, {
      ok: false,
      reason: 'empty_response',
      usage: {
        used: Math.max(0, (quota.user_used || 1) - 1),
        limit: quota.user_limit || 3,
        remaining: Math.min(quota.user_limit || 3, (quota.user_remaining || 0) + 1)
      },
      error: finishReason === 'SAFETY'
        ? 'Could not answer this query due to safety filters. Please rephrase as an academic question.'
        : 'AI returned an empty answer. Please try rephrasing your question.'
    });
  }

  if (candidate?.finishReason === 'MAX_TOKENS') {
    answerText = finalizeTruncatedAnswer(answerText);
  }

  const tokensIn = Number(geminiData?.usageMetadata?.promptTokenCount) || Math.ceil(currentUserTurn.length / 4);
  const tokensOut = Number(geminiData?.usageMetadata?.candidatesTokenCount) || Math.ceil(answerText.length / 4);

  // Record token usage asynchronously (non-blocking)
  callSupabaseRpc('record_ai_usage_metrics', {
    p_user_id: user.id,
    p_tokens_in: tokensIn,
    p_tokens_out: tokensOut
  }, cfg).catch(() => {});

  return sendJson(res, 200, {
    ok: true,
    answer: answerText,
    model: activeModel,
    usage: {
      used: quota.user_used,
      limit: quota.user_limit,
      remaining: quota.user_remaining
    }
  });
}

async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
  }

  const cfg = getServerConfig();
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !cfg.geminiApiKey) {
    return sendJson(res, 503, {
      ok: false,
      reason: 'not_configured',
      error: 'AI Study Assistant is not configured yet. Administrator must set server environment variables.'
    });
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ') || authHeader.length < 20) {
    return sendJson(res, 401, {
      ok: false,
      reason: 'unauthenticated',
      error: 'Please sign in to use the BoardsBuddy AI Study Assistant.'
    });
  }

  const accessToken = authHeader.slice(7).trim();
  const user = await verifySupabaseUser(accessToken, cfg).catch(() => null);
  if (!user) {
    return sendJson(res, 401, {
      ok: false,
      reason: 'invalid_session',
      error: 'Your session has expired. Please sign in again to continue using AI Assistant.'
    });
  }

  if (req.method === 'GET') {
    return handleGetStatus(req, res, user, cfg);
  }
  return handleAskQuestion(req, res, user, cfg);
}

handler._internals = {
  countWords,
  scrubPII,
  sanitizeShortText,
  buildSystemPrompt,
  sanitizeHistory,
  QUOTA_EXHAUSTED_MESSAGE
};

module.exports = handler;
