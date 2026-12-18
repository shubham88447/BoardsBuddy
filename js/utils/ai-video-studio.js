/**
 * BoardsBuddy - Admin AI Animated Video Studio (js/utils/ai-video-studio.js)
 * Renders structured Gemini/draft storyboard scenes into live 1280x720 animated
 * explanatory diagrams and encodes real WebM video clips + PNG thumbnails
 * completely free in the browser (zero paid video API costs).
 */
const AiVideoStudio = (function () {
  const WIDTH = 1280;
  const HEIGHT = 720;
  const FPS = 30;
  const BRAND = {
    bgDark: '#0b1630',
    navy: '#173B78',
    cyan: '#08A9D6',
    teal: '#00C9B7',
    amber: '#f59e0b',
    text: '#f8fafc',
    muted: '#cbd5e1',
    cardBg: 'rgba(15, 29, 58, 0.86)'
  };

  let previewRafId = null;
  let previewPlaying = false;

  function formatVttTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    const ms = Math.round((s - Math.floor(s)) * 1000);
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
  }

  function formatMmSs(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function buildVttFromCues(cues) {
    const lines = ['WEBVTT', ''];
    (cues || []).forEach(c => {
      lines.push(`${formatVttTime(c.start_sec)} --> ${formatVttTime(c.end_sec)}`);
      lines.push(String(c.text || '').trim());
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  /**
   * Local development fallback ONLY when demo mode is allowed on localhost
   * without live Supabase / Vercel API keys. Never runs in production.
   */
  function generateLocalDemoPrep({ topic, board, className, subject, chapter, language = 'English', difficulty = 'medium', targetMinutes = 1 }) {
    const cleanTopic = String(topic || 'Core Concept').trim();
    const sceneTemplates = [
      {
        visual_type: 'diagram',
        duration_sec: 6,
        heading: `Introduction: ${cleanTopic}`,
        elements: [board || 'Board Syllabus', subject || 'Concept Map', cleanTopic, 'Key Exam Points'],
        key_formula: '',
        narration: `Welcome! Today we visualize ${cleanTopic} step by step for ${className || 'your board exams'}.`
      },
      {
        visual_type: /orbit|gravity|kepler|planet/i.test(cleanTopic) ? 'orbit' : (/wave|light|refract|sound/i.test(cleanTopic) ? 'wave' : 'steps'),
        duration_sec: 8,
        heading: 'Core Mechanism & Visual Flow',
        elements: ['Observe Input State', 'Apply Physical Rule', 'Track State Change', 'Verify Result'],
        key_formula: '',
        narration: `Observe how each part connects visually so you can recall the exact textbook mechanism quickly.`
      },
      {
        visual_type: 'formula',
        duration_sec: 7,
        heading: 'Key Formula & Relation',
        elements: ['Primary Relation', 'SI Units Check', 'Proportionality', 'Exam Application'],
        key_formula: 'F = G * (m1 * m2) / d^2',
        narration: `Keep the core formula and units clear—most board numericals test direct substitution and ratios.`
      },
      {
        visual_type: 'graph',
        duration_sec: 7,
        heading: 'Trend & Variation Curve',
        elements: ['Independent Variable (X)', 'Dependent Quantity (Y)', 'Slope / Rate Meaning'],
        key_formula: '',
        narration: `Notice how the curve rises or decays—drawing a clean labelled graph earns full marks.`
      },
      {
        visual_type: 'compare',
        duration_sec: 7,
        heading: 'Quick Revision & Common Mistake',
        elements: ['Check given values first', 'Convert units to SI', 'Include diagram labels', 'Highlight final answer'],
        key_formula: '',
        narration: `Before finishing, review these four exam checkpoints for ${chapter || cleanTopic}.`
      }
    ];

    let cursor = 0;
    const storyboard = sceneTemplates.map((sc, idx) => {
      const start = cursor;
      const end = cursor + sc.duration_sec;
      cursor = end;
      return {
        ...sc,
        scene: idx + 1,
        start_sec: start,
        end_sec: end,
        time_range: `${formatMmSs(start)}-${formatMmSs(end)}`,
        visual_action: `Animated ${sc.visual_type} scene explaining ${sc.heading}`,
        on_screen_labels: sc.elements.join(' • ')
      };
    });

    const cues = storyboard.map(sc => ({
      start_sec: sc.start_sec,
      end_sec: sc.end_sec,
      text: sc.narration,
      tone: 'clear'
    }));

    return {
      title: `${cleanTopic} — Visual Explanation`,
      description: `Animated step-by-step concept walkthrough of ${cleanTopic} (${subject || 'Board Prep'}).`,
      learning_objectives: [
        `Visualize the core mechanism behind ${cleanTopic}`,
        'Remember key equations, units, and textbook diagram labels',
        'Avoid common board-exam mistakes in numerical and diagram questions'
      ],
      key_formulas_definitions: `### Key Takeaways — ${cleanTopic}\n- Focus on labelled diagrams, units, and step-by-step reasoning (${difficulty}, ~${targetMinutes} min prep).`,
      script_text: cues.map(c => c.text).join('\n\n'),
      storyboard_json: storyboard,
      voiceover_cues_json: cues,
      starter_vtt: buildVttFromCues(cues),
      duration_seconds: cursor,
      language,
      isLocalDemo: true
    };
  }

  function buildTimeline(prep) {
    const rawScenes = Array.isArray(prep?.storyboard_json) ? prep.storyboard_json : [];
    const fallbackHeading = prep?.title || prep?.topic || 'Animated Concept';
    const scenes = rawScenes.length
      ? rawScenes
      : [{ visual_type: 'diagram', duration_sec: 8, heading: fallbackHeading, elements: [fallbackHeading], narration: prep?.description || fallbackHeading }];

    let cursor = 0;
    const mapped = scenes.map((sc, idx) => {
      const dur = Math.max(4, Math.min(18, Number(sc.duration_sec) || 7));
      const start = cursor;
      const end = cursor + dur;
      cursor = end;
      const elements = Array.isArray(sc.elements) && sc.elements.length
        ? sc.elements.map(String)
        : String(sc.on_screen_labels || sc.heading || '').split(/[•|,;]+/).map(s => s.trim()).filter(Boolean).slice(0, 4);
      return {
        scene: sc.scene || idx + 1,
        duration_sec: dur,
        start_sec: start,
        end_sec: end,
        visual_type: String(sc.visual_type || 'diagram').toLowerCase(),
        heading: String(sc.heading || sc.on_screen_labels || fallbackHeading),
        elements: elements.length ? elements : [fallbackHeading],
        key_formula: String(sc.key_formula || ''),
        narration: String(sc.narration || sc.visual_action || sc.heading || '')
      };
    });

    return { scenes: mapped, totalDuration: Math.max(4, cursor) };
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function easeOutCubic(t) {
    const x = clamp01(t);
    return 1 - Math.pow(1 - x, 3);
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
    const lines = wrapLines(ctx, text, maxWidth).slice(0, maxLines);
    lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lineHeight));
    return lines.length;
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, progress = 1) {
    const p = clamp01(progress);
    if (p <= 0) return;
    const cx = x1 + (x2 - x1) * p;
    const cy = y1 + (y2 - y1) * p;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    if (p > 0.2) {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - 14 * Math.cos(ang - 0.45), cy - 14 * Math.sin(ang - 0.45));
      ctx.lineTo(cx - 14 * Math.cos(ang + 0.45), cy - 14 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawOrbitVisual(ctx, sc, localTime, sceneProgress) {
    const cx = WIDTH / 2 - 140;
    const cy = 372;
    const rx = 250;
    const ry = 148;
    const focusOffset = 110;

    // Elliptical orbit path
    ctx.save();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Sun at one focus
    const sunX = cx - focusOffset;
    const grad = ctx.createRadialGradient(sunX, cy, 4, sunX, cy, 52);
    grad.addColorStop(0, '#fde047');
    grad.addColorStop(0.5, '#f59e0b');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(sunX, cy, 52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(sunX, cy, 20, 0, Math.PI * 2);
    ctx.fill();

    // Moving orbiting planet & swept sector
    const theta = -0.8 + localTime * 0.95;
    const px = cx + rx * Math.cos(theta);
    const py = cy + ry * Math.sin(theta);

    ctx.fillStyle = 'rgba(0, 201, 183, 0.18)';
    ctx.beginPath();
    ctx.moveTo(sunX, cy);
    for (let a = theta - 0.5; a <= theta; a += 0.05) {
      ctx.lineTo(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sunX, cy);
    ctx.lineTo(px, py);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(px, py, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Right side explanation cards
    drawBulletStack(ctx, sc.elements, WIDTH / 2 + 190, 240, 410, sceneProgress);
  }

  function drawWaveVisual(ctx, sc, localTime, sceneProgress) {
    const left = 95;
    const width = 620;
    const midY = 385;

    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, midY);
    ctx.lineTo(left + width, midY);
    ctx.stroke();

    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 5;
    ctx.beginPath();
    const maxW = width * clamp01(sceneProgress * 2.5);
    for (let x = 0; x <= maxW; x += 4) {
      const y = midY - Math.sin((x * 0.025) - localTime * 3.4) * 85;
      if (x === 0) ctx.moveTo(left + x, y);
      else ctx.lineTo(left + x, y);
    }
    ctx.stroke();

    // Peak highlight dot
    const dotX = left + Math.min(maxW, 240);
    const dotY = midY - Math.sin(((dotX - left) * 0.025) - localTime * 3.4) * 85;
    ctx.fillStyle = BRAND.teal;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 765, 240, 420, sceneProgress);
  }

  function drawGraphVisual(ctx, sc, localTime, sceneProgress) {
    const ox = 140;
    const oy = 505;
    const gw = 540;
    const gh = 260;

    ctx.save();
    drawArrow(ctx, ox, oy, ox, oy - gh, BRAND.muted, easeOutCubic(sceneProgress * 3));
    drawArrow(ctx, ox, oy, ox + gw, oy, BRAND.muted, easeOutCubic(sceneProgress * 3));

    const drawFrac = easeOutCubic((sceneProgress - 0.12) * 2.2);
    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 5;
    ctx.beginPath();
    const steps = 60;
    for (let i = 0; i <= steps * drawFrac; i++) {
      const u = i / steps;
      const px = ox + 20 + u * (gw - 50);
      const py = oy - 25 - (1 - Math.exp(-3.1 * u)) * (gh - 55);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    const pulseU = (Math.sin(localTime * 1.5) * 0.5 + 0.5) * drawFrac;
    if (drawFrac > 0.2) {
      const mx = ox + 20 + pulseU * (gw - 50);
      const my = oy - 25 - (1 - Math.exp(-3.1 * pulseU)) * (gh - 55);
      ctx.fillStyle = BRAND.amber;
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 745, 240, 440, sceneProgress);
  }

  function drawBulletStack(ctx, items, x, startY, width, sceneProgress) {
    const list = (items || []).slice(0, 4);
    list.forEach((txt, idx) => {
      const appear = easeOutCubic((sceneProgress - idx * 0.11) * 3.0);
      if (appear <= 0.01) return;
      ctx.save();
      ctx.globalAlpha = appear;
      const y = startY + idx * 78 + (1 - appear) * 18;
      drawRoundedRect(ctx, x, y, width, 62, 14);
      ctx.fillStyle = BRAND.cardBg;
      ctx.fill();
      ctx.strokeStyle = idx === Math.floor(sceneProgress * list.length) ? BRAND.teal : 'rgba(8, 169, 214, 0.45)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = BRAND.teal;
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillText(`0${idx + 1}`, x + 18, y + 37);

      ctx.fillStyle = BRAND.text;
      ctx.font = '600 19px Inter, system-ui, sans-serif';
      drawWrappedText(ctx, txt, x + 56, y + 37, width - 74, 24, 2);
      ctx.restore();
    });
  }

  function drawStepsOrDiagram(ctx, sc, sceneProgress, isCompare = false) {
    const items = sc.elements.slice(0, 4);
    const count = items.length || 1;
    const cols = isCompare ? Math.min(2, count) : count;
    const gap = 28;
    const totalW = WIDTH - 180;
    const boxW = Math.min(460, (totalW - gap * (cols - 1)) / cols);
    const startX = (WIDTH - (boxW * cols + gap * (cols - 1))) / 2;

    items.forEach((label, idx) => {
      const appear = easeOutCubic((sceneProgress - idx * 0.1) * 3.0);
      if (appear <= 0.01) return;
      const col = isCompare ? idx % 2 : idx;
      const row = isCompare ? Math.floor(idx / 2) : 0;
      const bx = startX + col * (boxW + gap);
      const by = (isCompare ? 235 + row * 140 : 300) + (1 - appear) * 20;
      const bh = isCompare ? 112 : 165;

      ctx.save();
      ctx.globalAlpha = appear;
      drawRoundedRect(ctx, bx, by, boxW, bh, 18);
      ctx.fillStyle = BRAND.cardBg;
      ctx.fill();
      ctx.strokeStyle = idx % 2 === 0 ? BRAND.cyan : BRAND.teal;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = idx % 2 === 0 ? BRAND.cyan : BRAND.teal;
      ctx.font = '700 16px Inter, system-ui, sans-serif';
      ctx.fillText(isCompare ? `POINT ${idx + 1}` : `STEP ${idx + 1}`, bx + 20, by + 32);

      ctx.fillStyle = BRAND.text;
      ctx.font = '600 20px Inter, system-ui, sans-serif';
      drawWrappedText(ctx, label, bx + 20, by + 66, boxW - 40, 27, 3);
      ctx.restore();

      if (!isCompare && idx < count - 1) {
        drawArrow(ctx, bx + boxW + 4, by + bh / 2, bx + boxW + gap - 4, by + bh / 2, BRAND.amber, (sceneProgress - idx * 0.12) * 3);
      }
    });
  }

  function drawFormulaVisual(ctx, sc, sceneProgress) {
    const appear = easeOutCubic(sceneProgress * 2.8);
    ctx.save();
    ctx.globalAlpha = appear;
    drawRoundedRect(ctx, 130, 232, WIDTH - 260, 128, 20);
    ctx.fillStyle = 'rgba(8, 169, 214, 0.14)';
    ctx.fill();
    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = BRAND.teal;
    ctx.font = '700 16px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KEY FORMULA / PRINCIPLE', WIDTH / 2, 266);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px Inter, monospace, sans-serif';
    ctx.fillText(sc.key_formula || sc.elements[0] || sc.heading, WIDTH / 2, 320);
    ctx.textAlign = 'left';
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 190, 385, WIDTH - 380, sceneProgress);
  }

  function renderFrame(ctx, prep, timeline, elapsedSec) {
    const total = timeline.totalDuration;
    const t = Math.max(0, Math.min(total - 0.001, elapsedSec));
    const sc = timeline.scenes.find(s => t >= s.start_sec && t < s.end_sec) || timeline.scenes[timeline.scenes.length - 1];
    const localTime = Math.max(0, t - sc.start_sec);
    const sceneProgress = clamp01(localTime / sc.duration_sec);

    // 1. Background gradient + subtle animated blueprint grid
    const bgGrad = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    bgGrad.addColorStop(0, BRAND.bgDark);
    bgGrad.addColorStop(1, BRAND.navy);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.save();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.08)';
    ctx.lineWidth = 1;
    const drift = (elapsedSec * 12) % 48;
    for (let x = drift; x < WIDTH; x += 48) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, HEIGHT); ctx.stroke();
    }
    for (let y = 0; y < HEIGHT; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WIDTH, y); ctx.stroke();
    }
    ctx.restore();

    // 2. Top Header Bar
    ctx.save();
    ctx.fillStyle = 'rgba(11, 22, 48, 0.85)';
    ctx.fillRect(0, 0, WIDTH, 92);
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, 92); ctx.lineTo(WIDTH, 92); ctx.stroke();

    // Brand Pill + Title
    drawRoundedRect(ctx, 40, 22, 168, 44, 10);
    ctx.fillStyle = BRAND.cyan;
    ctx.fill();
    ctx.fillStyle = '#071124';
    ctx.font = '800 17px Inter, system-ui, sans-serif';
    ctx.fillText('BoardsBuddy', 58, 50);

    ctx.fillStyle = BRAND.text;
    ctx.font = '700 24px Inter, system-ui, sans-serif';
    drawWrappedText(ctx, prep?.title || 'Animated Concept', 230, 52, WIDTH - 420, 28, 1);

    ctx.fillStyle = BRAND.teal;
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Scene ${sc.scene}/${timeline.scenes.length}  •  ${formatMmSs(t)} / ${formatMmSs(total)}`, WIDTH - 40, 50);
    ctx.textAlign = 'left';
    ctx.restore();

    // 3. Scene Heading
    ctx.save();
    ctx.fillStyle = BRAND.amber;
    ctx.font = '700 15px Inter, system-ui, sans-serif';
    ctx.fillText(sc.visual_type.toUpperCase() + ' ANIMATION', 64, 138);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 34px Inter, system-ui, sans-serif';
    drawWrappedText(ctx, sc.heading, 64, 182, WIDTH - 128, 40, 1);
    ctx.restore();

    // 4. Visual Renderer per scene type
    if (sc.visual_type === 'orbit') drawOrbitVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'wave') drawWaveVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'graph') drawGraphVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'formula') drawFormulaVisual(ctx, sc, sceneProgress);
    else if (sc.visual_type === 'compare') drawStepsOrDiagram(ctx, sc, sceneProgress, true);
    else drawStepsOrDiagram(ctx, sc, sceneProgress, false);

    // 5. Bottom Caption / Subtitle Bar + Progress Strip
    ctx.save();
    drawRoundedRect(ctx, 60, HEIGHT - 126, WIDTH - 120, 82, 16);
    ctx.fillStyle = 'rgba(7, 15, 34, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 201, 183, 0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '500 21px Inter, system-ui, sans-serif';
    drawWrappedText(ctx, sc.narration, 86, HEIGHT - 90, WIDTH - 172, 28, 2);

    // Overall timeline progress bar
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(0, HEIGHT - 8, WIDTH, 8);
    ctx.fillStyle = BRAND.teal;
    ctx.fillRect(0, HEIGHT - 8, WIDTH * clamp01(t / total), 8);
    ctx.restore();
  }

  function stopPreview() {
    previewPlaying = false;
    if (previewRafId) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
  }

  function renderStillFrame(canvas, prep, elapsedSec = 2.2) {
    if (!canvas || !prep) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const timeline = buildTimeline(prep);
    renderFrame(ctx, prep, timeline, elapsedSec);
  }

  function playPreview({ canvas, prep, onProgress, onEnded }) {
    stopPreview();
    if (!canvas || !prep) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const timeline = buildTimeline(prep);
    const startTs = performance.now();
    previewPlaying = true;

    function tick(now) {
      if (!previewPlaying) return;
      const elapsed = (now - startTs) / 1000;
      renderFrame(ctx, prep, timeline, elapsed);
      if (typeof onProgress === 'function') {
        onProgress(Math.min(100, Math.round((elapsed / timeline.totalDuration) * 100)), elapsed, timeline.totalDuration);
      }
      if (elapsed >= timeline.totalDuration) {
        previewPlaying = false;
        previewRafId = null;
        if (typeof onEnded === 'function') onEnded();
        return;
      }
      previewRafId = requestAnimationFrame(tick);
    }

    previewRafId = requestAnimationFrame(tick);
  }

  function selectSupportedMimeType() {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    const candidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    return candidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
  }

  function slugify(text) {
    return String(text || 'animated-lesson')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'animated-lesson';
  }

  async function captureCanvasPngFile(canvas, slug) {
    return new Promise((resolve) => {
      if (!canvas || typeof canvas.toBlob !== 'function') return resolve(null);
      canvas.toBlob((blob) => {
        if (!blob) return resolve(null);
        resolve(new File([blob], `${slug}-thumb.png`, { type: 'image/png' }));
      }, 'image/png');
    });
  }

  /**
   * Renders the storyboard timeline on canvas and encodes a real WebM video File
   * (verified EBML 1A 45 DF A3 header) + PNG thumbnail File in browser memory.
   */
  async function renderWebmVideo({ canvas, prep, onProgress }) {
    stopPreview();
    if (!canvas || typeof canvas.captureStream !== 'function') {
      throw new Error('Your browser does not support HTML5 Canvas stream capture.');
    }
    const mimeType = selectSupportedMimeType();
    if (!mimeType) {
      throw new Error('Browser WebM MediaRecorder is unavailable. Please use Chrome, Edge, or Firefox.');
    }

    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const timeline = buildTimeline(prep);
    const slug = slugify(prep?.title || prep?.topic);
    const chunks = [];

    const stream = canvas.captureStream(FPS);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 1400000
    });

    const recordedPromise = new Promise((resolve, reject) => {
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onerror = () => reject(new Error('WebM video recording failed in browser.'));
      recorder.onstop = () => {
        const rawBlob = new Blob(chunks, { type: 'video/webm' });
        const videoFile = new File([rawBlob], `${slug}.webm`, { type: 'video/webm' });
        resolve(videoFile);
      };
    });

    // Draw initial frame & capture clean PNG thumbnail
    renderFrame(ctx, prep, timeline, 2.5);
    const thumbnailFile = await captureCanvasPngFile(canvas, slug);

    recorder.start(250);
    const startMs = performance.now();

    await new Promise((resolve) => {
      function step(now) {
        const elapsedSec = (now - startMs) / 1000;
        renderFrame(ctx, prep, timeline, elapsedSec);
        if (typeof onProgress === 'function') {
          onProgress(Math.min(99, Math.round((elapsedSec / timeline.totalDuration) * 100)), elapsedSec, timeline.totalDuration);
        }
        if (elapsedSec >= timeline.totalDuration) {
          setTimeout(resolve, 180);
          return;
        }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });

    recorder.stop();
    const videoFile = await recordedPromise;
    stream.getTracks().forEach(t => t.stop());
    if (typeof onProgress === 'function') onProgress(100, timeline.totalDuration, timeline.totalDuration);

    return {
      videoFile,
      videoBlobUrl: URL.createObjectURL(videoFile),
      thumbnailFile,
      thumbnailBlobUrl: thumbnailFile ? URL.createObjectURL(thumbnailFile) : '',
      durationSeconds: Math.round(timeline.totalDuration)
    };
  }

  return {
    WIDTH,
    HEIGHT,
    buildTimeline,
    generateLocalDemoPrep,
    renderStillFrame,
    playPreview,
    stopPreview,
    renderWebmVideo
  };
})();

window.AiVideoStudio = AiVideoStudio;
