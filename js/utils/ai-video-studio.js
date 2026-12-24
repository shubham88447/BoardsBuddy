/**
 * BoardsBuddy - Admin AI Animated Video Studio (js/utils/ai-video-studio.js)
 * Renders structured Gemini/draft storyboard scenes into live 1280x720 animated
 * explanatory diagrams (with domain visualizers & Unicode math typography) and
 * encodes real WebM video clips + PNG thumbnails completely free in the browser.
 */
const AiVideoStudio = (function () {
  const WIDTH = 1280;
  const HEIGHT = 720;
  const FPS = 30;
  const STAGE_TOP = 166;
  const STAGE_BOTTOM = 570; // Guaranteed safe zone above caption bar (y = 584)
  const BRAND = {
    bgDark: '#0b1630',
    navy: '#173B78',
    cyan: '#08A9D6',
    teal: '#00C9B7',
    amber: '#f59e0b',
    rose: '#fb7185',
    text: '#f8fafc',
    muted: '#cbd5e1',
    cardBg: 'rgba(15, 29, 58, 0.88)'
  };

  let previewRafId = null;
  let previewPlaying = false;

  const SUBSCRIPT_MAP = {
    '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
    '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
    '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
    'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ',
    'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ',
    'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
    'v': 'ᵥ', 'x': 'ₓ'
  };
  const SUPERSCRIPT_MAP = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
    '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
    '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
    'n': 'ⁿ', 'i': 'ⁱ', 'x': 'ˣ'
  };

  function toScriptChars(str, map) {
    return String(str || '').split('').map(ch => map[ch] || map[ch.toLowerCase()] || ch).join('');
  }

  /**
   * Converts raw LaTeX expressions into clean Unicode math text for Canvas fillText
   * so formulas like "M = M_o \times M_e" render cleanly as "M = Mₒ × Mₑ".
   */
  function formatCanvasMath(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    s = s.replace(/\$\$/g, '').replace(/\$/g, '');
    s = s.replace(/\\frac\s*\{([^}]+)\}\s*\{([^}]+)\}/g, '($1) / ($2)');
    s = s.replace(/\\sqrt\s*\{([^}]+)\}/g, '√($1)');

    const replacements = [
      [/\\times/g, '×'], [/\\cdot/g, '·'], [/\\div/g, '÷'], [/\\pm/g, '±'],
      [/\\approx/g, '≈'], [/\\neq/g, '≠'], [/\\leq/g, '≤'], [/\\geq/g, '≥'],
      [/\\propto/g, '∝'], [/\\infty/g, '∞'], [/\\rightarrow|\\to/g, '→'],
      [/\\Rightarrow/g, '⇒'], [/\\Delta/g, 'Δ'], [/\\delta/g, 'δ'],
      [/\\theta/g, 'θ'], [/\\lambda/g, 'λ'], [/\\mu/g, 'μ'],
      [/\\pi/g, 'π'], [/\\omega/g, 'ω'], [/\\Omega/g, 'Ω'],
      [/\\alpha/g, 'α'], [/\\beta/g, 'β'], [/\\gamma/g, 'γ'],
      [/\\sigma/g, 'σ'], [/\\rho/g, 'ρ'], [/\\phi/g, 'φ'],
      [/\\degree|\\circ/g, '°'], [/\\_/g, '_']
    ];
    for (const [pattern, rep] of replacements) {
      s = s.replace(pattern, rep);
    }

    s = s.replace(/_\{([^}]+)\}/g, (_, g) => toScriptChars(g, SUBSCRIPT_MAP));
    s = s.replace(/_([A-Za-z0-9]+)/g, (_, g) => toScriptChars(g, SUBSCRIPT_MAP));
    s = s.replace(/\^\{([^}]+)\}/g, (_, g) => toScriptChars(g, SUPERSCRIPT_MAP));
    s = s.replace(/\^([A-Za-z0-9+-]+)/g, (_, g) => toScriptChars(g, SUPERSCRIPT_MAP));
    s = s.replace(/\\[a-zA-Z]+/g, '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    return s;
  }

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

  function inferDomainVisual(text, fallback = 'diagram') {
    const hay = String(text || '').toLowerCase();
    if (/microscope|telescope|lens|convex|concave|prism|refract|reflect|focal|optics|ray diagram|eyepiece|objective/.test(hay)) return 'optics';
    if (/circuit|ohm|resistor|voltage|current|ampere|battery|series|parallel|induct|capacitor/.test(hay)) return 'circuit';
    if (/atom|electron|proton|neutron|orbitals|bohr|covalent|ionic|molecule|periodic|element/.test(hay)) return 'atom';
    if (/cell|mitosis|meiosis|heart|nephron|neuron|chloroplast|photosynthesis|organ|tissue|dna|bio/.test(hay)) return 'bio';
    if (/kepler|orbit|planet|satellite|gravitation|centripetal/.test(hay)) return 'orbit';
    if (/wave|frequency|wavelength|amplitude|sound|oscillat|ac current|crest/.test(hay)) return 'wave';
    if (/triangle|circle|pythagoras|tangent|angle|chord|polygon|trigonometr|sin|cos/.test(hay)) return 'geometry';
    if (/graph|slope|curve|velocity-time|plot|axis/.test(hay)) return 'graph';
    return fallback;
  }

  function generateLocalDemoPrep({ topic, board, className, subject, chapter, language = 'English', difficulty = 'medium', targetMinutes = 1 }) {
    const cleanTopic = String(topic || 'Core Concept').trim();
    const domainType = inferDomainVisual(`${cleanTopic} ${subject} ${chapter}`, 'diagram');
    const isOptics = domainType === 'optics';
    const isOrbit = domainType === 'orbit';
    const isCircuit = domainType === 'circuit';

    const sceneTemplates = [
      {
        visual_type: domainType,
        duration_sec: 7,
        heading: `Visual Setup: ${cleanTopic}`,
        elements: isOptics
          ? ['Objective Lens (short f)', 'Eyepiece Lens (larger f)', 'Inverted Magnified Image']
          : isCircuit
            ? ['Power Source (V)', 'Circuit Load (R)', 'Steady Current Flow (I)']
            : [board || 'Board Syllabus', cleanTopic, 'Core Components'],
        key_formula: '',
        narration: `Welcome! Let us visualize how ${cleanTopic} works step by step for ${className || 'board exams'}.`
      },
      {
        visual_type: isOptics ? 'optics' : (isOrbit ? 'orbit' : (domainType === 'diagram' ? 'steps' : domainType)),
        duration_sec: 8,
        heading: 'How Rays / Parts Work Together',
        elements: isOptics
          ? ['Object placed near F_o', 'Real magnified intermediate image', 'Virtual final image via eyepiece']
          : ['Input Condition', 'Physical Law Applied', 'Final Observable Output'],
        key_formula: '',
        narration: `Watch each stage animate sequentially so you remember every diagram label in the exam.`
      },
      {
        visual_type: 'formula',
        duration_sec: 7,
        heading: 'Key Formula & Relation',
        elements: ['Understand every symbol & SI unit', 'Check sign convention carefully', 'Show substitution clearly for full marks'],
        key_formula: isOptics ? 'M = M_o \\times M_e' : (isCircuit ? 'V = I \\times R' : 'F = m \\times a'),
        narration: `Memorize the core equation cleanly and verify units before solving numericals.`
      },
      {
        visual_type: 'graph',
        duration_sec: 7,
        heading: 'Variation & Exam Checkpoints',
        elements: ['Label axes & arrows cleanly', 'Highlight key ratio / trend', 'Recheck final answer units'],
        key_formula: '',
        narration: `Review these quick checkpoints for ${chapter || cleanTopic} before answering board questions.`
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
        visual_action: `Animated ${sc.visual_type} explanation for ${sc.heading}`,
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
      title: `${cleanTopic} — Visual Concept`,
      description: `Animated step-by-step concept walkthrough of ${cleanTopic} (${subject || 'Board Prep'}).`,
      learning_objectives: [
        `Visualize the working mechanism and diagram of ${cleanTopic}`,
        'Remember key equations, symbols, and SI units cleanly',
        'Score full marks on labelled diagram & numerical questions'
      ],
      key_formulas_definitions: `### Key Summary — ${cleanTopic}\n- Study the animated ray/process path and key formula carefully (${difficulty}, ~${targetMinutes} min).`,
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
    const topicHint = `${prep?.title || ''} ${prep?.topic || ''}`;
    const scenes = rawScenes.length
      ? rawScenes
      : [{ visual_type: 'diagram', duration_sec: 8, heading: fallbackHeading, elements: [fallbackHeading], narration: prep?.description || fallbackHeading }];

    let cursor = 0;
    const mapped = scenes.map((sc, idx) => {
      const dur = Math.max(4, Math.min(18, Number(sc.duration_sec) || 7));
      const start = cursor;
      const end = cursor + dur;
      cursor = end;
      const rawType = String(sc.visual_type || 'diagram').toLowerCase().trim();
      const visualType = (rawType === 'diagram' || rawType === 'steps')
        ? inferDomainVisual(`${sc.heading || ''} ${topicHint} ${sc.visual_action || ''}`, rawType)
        : rawType;
      const elements = Array.isArray(sc.elements) && sc.elements.length
        ? sc.elements.map(el => formatCanvasMath(el))
        : String(sc.on_screen_labels || sc.heading || '').split(/[•|,;]+/).map(s => formatCanvasMath(s)).filter(Boolean).slice(0, 3);
      return {
        scene: sc.scene || idx + 1,
        duration_sec: dur,
        start_sec: start,
        end_sec: end,
        visual_type: visualType,
        heading: formatCanvasMath(sc.heading || sc.on_screen_labels || fallbackHeading),
        elements: elements.length ? elements.slice(0, 3) : [formatCanvasMath(fallbackHeading)],
        key_formula: formatCanvasMath(sc.key_formula || ''),
        narration: formatCanvasMath(sc.narration || sc.visual_action || sc.heading || '')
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

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
    const lines = wrapLines(ctx, text, maxWidth).slice(0, maxLines);
    lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lineHeight));
    return lines.length;
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, progress = 1, lineWidth = 3.5) {
    const p = clamp01(progress);
    if (p <= 0.02) return;
    const cx = x1 + (x2 - x1) * p;
    const cy = y1 + (y2 - y1) * p;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(cx, cy);
    ctx.stroke();
    if (p > 0.25) {
      const ang = Math.atan2(y2 - y1, x2 - x1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - 12 * Math.cos(ang - 0.45), cy - 12 * Math.sin(ang - 0.45));
      ctx.lineTo(cx - 12 * Math.cos(ang + 0.45), cy - 12 * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Always keeps cards safely inside [STAGE_TOP, STAGE_BOTTOM] (never overlaps caption bar!)
  function drawBulletStack(ctx, items, x, startY, width, sceneProgress, cardH = 68, gap = 14) {
    const maxFits = Math.max(1, Math.floor((STAGE_BOTTOM - startY + gap) / (cardH + gap)));
    const list = (items || []).slice(0, Math.min(3, maxFits));
    list.forEach((txt, idx) => {
      const appear = easeOutCubic((sceneProgress - idx * 0.12) * 2.8);
      if (appear <= 0.01) return;
      const y = startY + idx * (cardH + gap) + (1 - appear) * 14;
      const isFocused = idx === Math.min(list.length - 1, Math.floor(sceneProgress * list.length));

      ctx.save();
      ctx.globalAlpha = appear;
      drawRoundedRect(ctx, x, y, width, cardH, 14);
      ctx.fillStyle = BRAND.cardBg;
      ctx.fill();
      ctx.strokeStyle = isFocused ? BRAND.teal : 'rgba(8, 169, 214, 0.45)';
      ctx.lineWidth = isFocused ? 2.5 : 1.5;
      ctx.stroke();

      ctx.fillStyle = BRAND.teal;
      ctx.font = '800 18px Inter, system-ui, sans-serif';
      ctx.fillText(`0${idx + 1}`, x + 18, y + 40);

      ctx.fillStyle = BRAND.text;
      ctx.font = '600 18px Inter, system-ui, sans-serif';
      drawWrappedText(ctx, txt, x + 56, y + 30, width - 74, 23, 2);
      ctx.restore();
    });
  }

  function drawOpticsVisual(ctx, sc, localTime, sceneProgress) {
    const axisY = 368;
    const objX = 110;
    const objLenseX = 275;
    const eyeLenseX = 525;
    const imgMidX = 415;

    ctx.save();
    // Optical stage frame
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Principal optical axis
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.48)';
    ctx.setLineDash([7, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(76, axisY);
    ctx.lineTo(668, axisY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Lens helper
    const drawLens = (lx, halfH, label, col) => {
      ctx.strokeStyle = col;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(lx, axisY - halfH);
      ctx.quadraticCurveTo(lx + 24, axisY, lx, axisY + halfH);
      ctx.quadraticCurveTo(lx - 24, axisY, lx, axisY - halfH);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = '700 14px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, lx, axisY + halfH + 22);
      ctx.textAlign = 'left';
    };

    drawLens(objLenseX, 78, 'Objective (f₀)', BRAND.cyan);
    drawLens(eyeLenseX, 112, 'Eyepiece (fₑ)', BRAND.teal);

    // Tiny Object arrow + magnified intermediate inverted image
    drawArrow(ctx, objX, axisY, objX, axisY - 38, '#fde047', easeOutCubic(sceneProgress * 3));
    ctx.fillStyle = '#fde047';
    ctx.font = '700 13px Inter, sans-serif';
    ctx.fillText('Object', objX - 18, axisY + 20);

    // Animated light rays tracing across lenses
    const ray1 = easeOutCubic((sceneProgress - 0.1) * 2.2);
    const ray2 = easeOutCubic((sceneProgress - 0.35) * 2.2);
    const rayCol = 'rgba(250, 204, 21, 0.92)';

    // Object top -> Objective -> inverted focus image
    drawArrow(ctx, objX, axisY - 38, objLenseX, axisY - 38, rayCol, ray1, 2.5);
    drawArrow(ctx, objX, axisY - 38, objLenseX, axisY, rayCol, ray1, 2.5);

    if (ray1 > 0.85) {
      drawArrow(ctx, objLenseX, axisY - 38, imgMidX, axisY + 66, rayCol, ray2, 2.5);
      drawArrow(ctx, objLenseX, axisY, imgMidX, axisY + 66, rayCol, ray2, 2.5);
      drawArrow(ctx, imgMidX, axisY, imgMidX, axisY + 66, BRAND.rose, ray2, 3.5);
      ctx.fillStyle = BRAND.rose;
      ctx.fillText('Real Image', imgMidX - 34, axisY - 12);
    }

    // Ray continuing through eyepiece
    const ray3 = easeOutCubic((sceneProgress - 0.6) * 2.5);
    if (ray3 > 0.05) {
      drawArrow(ctx, imgMidX, axisY + 66, eyeLenseX, axisY + 46, BRAND.teal, ray3, 2.5);
      drawArrow(ctx, eyeLenseX, axisY + 46, 650, axisY - 22, BRAND.teal, ray3, 2.5);
      // Glowing eye icon at right
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(656, axisY - 24, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = BRAND.navy;
      ctx.beginPath();
      ctx.arc(656, axisY - 24, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated focal point glow
    const pulse = 5 + Math.sin(localTime * 4) * 1.5;
    ctx.fillStyle = BRAND.amber;
    ctx.beginPath();
    ctx.arc(345, axisY, pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '700 13px Inter, sans-serif';
    ctx.fillText('F₀', 340, axisY + 20);
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawCircuitVisual(ctx, sc, localTime, sceneProgress) {
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const xL = 135, xR = 605, yT = 250, yB = 470;
    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 4;
    ctx.strokeRect(xL, yT, xR - xL, yB - yT);

    // Battery on bottom wire
    ctx.fillStyle = BRAND.bgDark;
    ctx.fillRect(330, yB - 18, 80, 36);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(355, yB - 24); ctx.lineTo(355, yB + 24); ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(385, yB - 13); ctx.lineTo(385, yB + 13); ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = '700 15px Inter, sans-serif';
    ctx.fillText('+ Battery (V) -', 320, yB + 46);

    // Zigzag Resistor on top wire
    ctx.fillStyle = BRAND.bgDark;
    ctx.fillRect(290, yT - 20, 160, 40);
    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(295, yT);
    for (let i = 0; i < 6; i++) {
      ctx.lineTo(310 + i * 24, yT + (i % 2 === 0 ? -16 : 16));
    }
    ctx.lineTo(445, yT);
    ctx.stroke();
    ctx.fillStyle = BRAND.teal;
    ctx.fillText('Load / Resistor (R)', 305, yT - 28);

    // Moving current charge dots around perimeter
    const perim = 2 * ((xR - xL) + (yB - yT));
    for (let k = 0; k < 8; k++) {
      const dist = ((localTime * 160 + k * (perim / 8)) % perim);
      let dx = xL, dy = yT;
      const w = xR - xL, h = yB - yT;
      if (dist < w) { dx = xL + dist; dy = yT; }
      else if (dist < w + h) { dx = xR; dy = yT + (dist - w); }
      else if (dist < 2 * w + h) { dx = xR - (dist - w - h); dy = yB; }
      else { dx = xL; dy = yB - (dist - 2 * w - h); }
      ctx.fillStyle = BRAND.amber;
      ctx.beginPath();
      ctx.arc(dx, dy, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawAtomVisual(ctx, sc, localTime, sceneProgress) {
    const cx = 370, cy = 365;
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.stroke();

    // Nucleus glow
    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 46);
    grad.addColorStop(0, '#fb7185');
    grad.addColorStop(1, 'rgba(251, 113, 133, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, 46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fda4af';
    ctx.beginPath(); ctx.arc(cx, cy, 20, 0, Math.PI * 2); ctx.fill();

    // 3 tilted orbital shells with electrons
    [0, Math.PI / 3, -Math.PI / 3].forEach((rot, idx) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.strokeStyle = 'rgba(8, 169, 214, 0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 175, 62, 0, 0, Math.PI * 2);
      ctx.stroke();

      const ang = localTime * (1.8 + idx * 0.4) + idx * 2;
      const ex = 175 * Math.cos(ang);
      const ey = 62 * Math.sin(ang);
      ctx.fillStyle = BRAND.teal;
      ctx.beginPath();
      ctx.arc(ex, ey, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawBioVisual(ctx, sc, localTime, sceneProgress) {
    const cx = 370, cy = 365;
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 201, 183, 0.35)';
    ctx.stroke();

    const pulse = 1 + Math.sin(localTime * 2.5) * 0.03;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);

    // Cell outer membrane
    ctx.fillStyle = 'rgba(0, 201, 183, 0.14)';
    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 210, 132, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Nucleus
    ctx.fillStyle = 'rgba(56, 189, 248, 0.3)';
    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-20, -10, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 14px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Core / Nucleus', -20, -5);

    // Organelles / cycle nodes
    [[-125, -45], [115, -35], [85, 62], [-100, 68]].forEach(([ox, oy], i) => {
      ctx.fillStyle = i % 2 === 0 ? BRAND.amber : BRAND.rose;
      ctx.beginPath();
      ctx.ellipse(ox, oy + Math.sin(localTime * 2 + i) * 4, 24, 13, i * 0.6, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawGeometryVisual(ctx, sc, localTime, sceneProgress) {
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.stroke();

    const ax = 175, ay = 485, bx = 545, by = 485, cx = 175, cy = 240;
    const p = easeOutCubic(sceneProgress * 2.2);
    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax + (bx - ax) * p, ay);
    if (p > 0.35) ctx.lineTo(bx - (bx - cx) * clamp01((p - 0.35) * 1.6), by - (by - cy) * clamp01((p - 0.35) * 1.6));
    if (p > 0.75) ctx.closePath();
    ctx.stroke();

    // Right angle box
    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(ax, ay - 26, 26, 26);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 18px Inter, sans-serif';
    ctx.fillText('a (Height)', ax - 98, 370);
    ctx.fillText('b (Base)', 330, ay + 30);
    ctx.fillStyle = BRAND.amber;
    ctx.fillText('c (Hypotenuse)', 380, 340);
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawOrbitVisual(ctx, sc, localTime, sceneProgress) {
    const cx = 370, cy = 366, rx = 230, ry = 136, focusOffset = 95;
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(8, 169, 214, 0.6)';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);

    const sunX = cx - focusOffset;
    const grad = ctx.createRadialGradient(sunX, cy, 4, sunX, cy, 48);
    grad.addColorStop(0, '#fde047');
    grad.addColorStop(0.5, '#f59e0b');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(sunX, cy, 48, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath(); ctx.arc(sunX, cy, 18, 0, Math.PI * 2); ctx.fill();

    const theta = -0.8 + localTime * 0.95;
    const px = cx + rx * Math.cos(theta);
    const py = cy + ry * Math.sin(theta);

    ctx.fillStyle = 'rgba(0, 201, 183, 0.2)';
    ctx.beginPath();
    ctx.moveTo(sunX, cy);
    for (let a = theta - 0.5; a <= theta; a += 0.05) {
      ctx.lineTo(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
    }
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sunX, cy); ctx.lineTo(px, py); ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawWaveVisual(ctx, sc, localTime, sceneProgress) {
    const left = 92, width = 560, midY = 368;
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(left, midY); ctx.lineTo(left + width, midY); ctx.stroke();

    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 5;
    ctx.beginPath();
    const maxW = width * clamp01(sceneProgress * 2.5);
    for (let x = 0; x <= maxW; x += 4) {
      const y = midY - Math.sin((x * 0.025) - localTime * 3.4) * 82;
      if (x === 0) ctx.moveTo(left + x, y);
      else ctx.lineTo(left + x, y);
    }
    ctx.stroke();

    const dotX = left + Math.min(maxW, 240);
    const dotY = midY - Math.sin(((dotX - left) * 0.025) - localTime * 3.4) * 82;
    ctx.fillStyle = BRAND.teal;
    ctx.beginPath(); ctx.arc(dotX, dotY, 10, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawGraphVisual(ctx, sc, localTime, sceneProgress) {
    const ox = 128, oy = 492, gw = 510, gh = 250;
    ctx.save();
    drawRoundedRect(ctx, 56, 178, 636, 376, 18);
    ctx.fillStyle = 'rgba(10, 22, 48, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.32)';
    ctx.stroke();

    drawArrow(ctx, ox, oy, ox, oy - gh, BRAND.muted, easeOutCubic(sceneProgress * 3));
    drawArrow(ctx, ox, oy, ox + gw, oy, BRAND.muted, easeOutCubic(sceneProgress * 3));

    const drawFrac = easeOutCubic((sceneProgress - 0.12) * 2.2);
    ctx.strokeStyle = BRAND.teal;
    ctx.lineWidth = 5;
    ctx.beginPath();
    const steps = 60;
    for (let i = 0; i <= steps * drawFrac; i++) {
      const u = i / steps;
      const px = ox + 20 + u * (gw - 45);
      const py = oy - 24 - (1 - Math.exp(-3.1 * u)) * (gh - 52);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    const pulseU = (Math.sin(localTime * 1.5) * 0.5 + 0.5) * drawFrac;
    if (drawFrac > 0.2) {
      const mx = ox + 20 + pulseU * (gw - 45);
      const my = oy - 24 - (1 - Math.exp(-3.1 * pulseU)) * (gh - 52);
      ctx.fillStyle = BRAND.amber;
      ctx.beginPath(); ctx.arc(mx, my, 9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    drawBulletStack(ctx, sc.elements, 720, 212, 500, sceneProgress);
  }

  function drawStepsOrDiagram(ctx, sc, sceneProgress, isCompare = false) {
    const items = sc.elements.slice(0, 3);
    const count = items.length || 1;
    const gap = 28;
    const totalW = WIDTH - 140;
    const boxW = Math.min(360, (totalW - gap * (count - 1)) / count);
    const startX = (WIDTH - (boxW * count + gap * (count - 1))) / 2;

    items.forEach((label, idx) => {
      const appear = easeOutCubic((sceneProgress - idx * 0.12) * 2.8);
      if (appear <= 0.01) return;
      const bx = startX + idx * (boxW + gap);
      const by = 248 + (1 - appear) * 18;
      const bh = 210;

      ctx.save();
      ctx.globalAlpha = appear;
      drawRoundedRect(ctx, bx, by, boxW, bh, 18);
      ctx.fillStyle = BRAND.cardBg;
      ctx.fill();
      ctx.strokeStyle = idx % 2 === 0 ? BRAND.cyan : BRAND.teal;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = idx % 2 === 0 ? BRAND.cyan : BRAND.teal;
      ctx.font = '800 15px Inter, system-ui, sans-serif';
      ctx.fillText(isCompare ? `KEY POINT ${idx + 1}` : `STEP ${idx + 1}`, bx + 22, by + 38);

      ctx.fillStyle = BRAND.text;
      ctx.font = '600 20px Inter, system-ui, sans-serif';
      drawWrappedText(ctx, label, bx + 22, by + 84, boxW - 44, 28, 4);
      ctx.restore();

      if (!isCompare && idx < count - 1) {
        drawArrow(ctx, bx + boxW + 4, by + bh / 2, bx + boxW + gap - 4, by + bh / 2, BRAND.amber, (sceneProgress - idx * 0.14) * 3);
      }
    });
  }

  function drawFormulaVisual(ctx, sc, sceneProgress) {
    const appear = easeOutCubic(sceneProgress * 2.8);
    ctx.save();
    ctx.globalAlpha = appear;
    drawRoundedRect(ctx, 120, 184, WIDTH - 240, 114, 20);
    ctx.fillStyle = 'rgba(8, 169, 214, 0.14)';
    ctx.fill();
    ctx.strokeStyle = BRAND.cyan;
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = BRAND.teal;
    ctx.font = '700 15px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KEY FORMULA / PRINCIPLE', WIDTH / 2, 216);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px Inter, system-ui, sans-serif';
    ctx.fillText(sc.key_formula || sc.elements[0] || sc.heading, WIDTH / 2, 268);
    ctx.textAlign = 'left';
    ctx.restore();

    // Guaranteed max 3 bullets strictly inside [318 .. 550] above caption box (584)
    drawBulletStack(ctx, sc.elements, 170, 318, WIDTH - 340, sceneProgress, 68, 14);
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

    // 2. Top Header Bar (y: 0..80)
    ctx.save();
    ctx.fillStyle = 'rgba(11, 22, 48, 0.88)';
    ctx.fillRect(0, 0, WIDTH, 80);
    ctx.strokeStyle = 'rgba(8, 169, 214, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, 80); ctx.lineTo(WIDTH, 80); ctx.stroke();

    drawRoundedRect(ctx, 40, 18, 160, 42, 10);
    ctx.fillStyle = BRAND.cyan;
    ctx.fill();
    ctx.fillStyle = '#071124';
    ctx.font = '800 16px Inter, system-ui, sans-serif';
    ctx.fillText('BoardsBuddy', 58, 45);

    ctx.fillStyle = BRAND.text;
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    drawWrappedText(ctx, formatCanvasMath(prep?.title || 'Animated Concept'), 220, 47, WIDTH - 420, 26, 1);

    ctx.fillStyle = BRAND.teal;
    ctx.font = '700 17px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`Scene ${sc.scene}/${timeline.scenes.length}  •  ${formatMmSs(t)} / ${formatMmSs(total)}`, WIDTH - 40, 46);
    ctx.textAlign = 'left';
    ctx.restore();

    // 3. Scene Heading (y: 96..158)
    ctx.save();
    ctx.fillStyle = BRAND.amber;
    ctx.font = '700 14px Inter, system-ui, sans-serif';
    ctx.fillText(`${sc.visual_type.toUpperCase()} EXPLANATION`, 56, 114);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 32px Inter, system-ui, sans-serif';
    drawWrappedText(ctx, sc.heading, 56, 152, WIDTH - 112, 36, 1);
    ctx.restore();

    // 4. Visual Renderer strictly bounded to [170..568]
    if (sc.visual_type === 'optics') drawOpticsVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'circuit') drawCircuitVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'atom') drawAtomVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'bio') drawBioVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'geometry') drawGeometryVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'orbit') drawOrbitVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'wave') drawWaveVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'graph') drawGraphVisual(ctx, sc, localTime, sceneProgress);
    else if (sc.visual_type === 'formula') drawFormulaVisual(ctx, sc, sceneProgress);
    else if (sc.visual_type === 'compare') drawStepsOrDiagram(ctx, sc, sceneProgress, true);
    else drawStepsOrDiagram(ctx, sc, sceneProgress, false);

    // 5. Bottom Caption / Subtitle Bar (y: 584..694) + Progress Strip (712..720)
    ctx.save();
    drawRoundedRect(ctx, 56, 584, WIDTH - 112, 108, 16);
    ctx.fillStyle = 'rgba(7, 15, 34, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 201, 183, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '500 20px Inter, system-ui, sans-serif';
    drawWrappedText(ctx, sc.narration, 82, 626, WIDTH - 164, 28, 2);

    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(0, HEIGHT - 8, WIDTH, 8);
    ctx.fillStyle = BRAND.teal;
    ctx.fillRect(0, HEIGHT - 8, WIDTH * clamp01(t / total), 8);
    ctx.restore();
  }

  function stopSpeechPreview() {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch (_) {}
  }

  function speakPreviewScene(text, language = 'English') {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(String(text));
      const lc = String(language || 'en').toLowerCase();
      if (lc.includes('hi')) utter.lang = 'hi-IN';
      else if (lc.includes('mr')) utter.lang = 'mr-IN';
      else utter.lang = 'en-IN';
      utter.rate = 1.0;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }

  function stopPreview() {
    previewPlaying = false;
    stopSpeechPreview();
    if (previewRafId) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
  }

  function renderStillFrame(canvas, prep, elapsedSec = 2.5) {
    if (!canvas || !prep) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const timeline = buildTimeline(prep);
    renderFrame(ctx, prep, timeline, elapsedSec);
  }

  function playPreview({ canvas, prep, speakPreview = true, onProgress, onEnded }) {
    stopPreview();
    if (!canvas || !prep) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const timeline = buildTimeline(prep);
    const startTs = performance.now();
    let lastSceneNum = -1;
    previewPlaying = true;

    function tick(now) {
      if (!previewPlaying) return;
      const elapsed = (now - startTs) / 1000;
      renderFrame(ctx, prep, timeline, elapsed);

      const curScene = timeline.scenes.find(s => elapsed >= s.start_sec && elapsed < s.end_sec);
      if (speakPreview && curScene && curScene.scene !== lastSceneNum) {
        lastSceneNum = curScene.scene;
        speakPreviewScene(curScene.narration, prep?.language || 'English');
      }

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

  function selectSupportedMimeType(hasAudio = false) {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return '';
    }
    const candidates = hasAudio
      ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    return candidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
  }

  function base64ToArrayBuffer(b64) {
    const bin = atob(String(b64 || ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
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

  async function renderWebmVideo({ canvas, prep, audioClips = null, fullAudioFile = null, onProgress }) {
    stopPreview();
    if (!canvas || typeof canvas.captureStream !== 'function') {
      throw new Error('Your browser does not support HTML5 Canvas stream capture.');
    }

    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const timeline = buildTimeline(prep);
    const slug = slugify(prep?.title || prep?.topic);
    const chunks = [];

    let audioCtx = null;
    let audioDest = null;
    const scheduledClips = [];
    let fullAudioBuffer = null;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx && (Array.isArray(audioClips) && audioClips.some(Boolean) || fullAudioFile)) {
      audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }
      audioDest = audioCtx.createMediaStreamDestination();

      if (fullAudioFile) {
        const arrBuf = await fullAudioFile.arrayBuffer();
        fullAudioBuffer = await audioCtx.decodeAudioData(arrBuf.slice(0));
        if (fullAudioBuffer.duration > timeline.totalDuration) {
          const extraPerScene = (fullAudioBuffer.duration - timeline.totalDuration) / timeline.scenes.length;
          let cur = 0;
          timeline.scenes.forEach(s => {
            s.duration_sec = Number((s.duration_sec + extraPerScene + 0.2).toFixed(2));
            s.start_sec = cur;
            cur += s.duration_sec;
            s.end_sec = cur;
          });
          timeline.totalDuration = cur;
        }
      } else if (Array.isArray(audioClips)) {
        let cur = 0;
        for (let i = 0; i < timeline.scenes.length; i++) {
          const sc = timeline.scenes[i];
          const clip = audioClips[i];
          let decoded = null;
          if (clip?.audioBase64) {
            try {
              const rawBuf = base64ToArrayBuffer(clip.audioBase64);
              decoded = await audioCtx.decodeAudioData(rawBuf);
            } catch (_) {}
          }
          if (decoded) {
            sc.duration_sec = Math.max(sc.duration_sec, Number((decoded.duration + 0.7).toFixed(2)));
          }
          sc.start_sec = cur;
          cur += sc.duration_sec;
          sc.end_sec = cur;
          if (decoded) {
            scheduledClips.push({ offsetSec: sc.start_sec + 0.2, buffer: decoded });
          }
        }
        timeline.totalDuration = Math.max(4, cur);
      }
    }

    const audioTracks = audioDest ? audioDest.stream.getAudioTracks() : [];
    const hasAudio = audioTracks.length > 0 && (scheduledClips.length > 0 || Boolean(fullAudioBuffer));
    const mimeType = selectSupportedMimeType(hasAudio);
    if (!mimeType) {
      if (audioCtx) audioCtx.close().catch(() => {});
      throw new Error('Browser WebM MediaRecorder is unavailable. Please use Chrome, Edge, or Firefox.');
    }

    const canvasStream = canvas.captureStream(FPS);
    const combinedTracks = hasAudio
      ? [...canvasStream.getVideoTracks(), ...audioTracks]
      : canvasStream.getVideoTracks();
    const combinedStream = new MediaStream(combinedTracks);

    const recorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: 1400000,
      ...(hasAudio ? { audioBitsPerSecond: 96000 } : {})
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

    renderFrame(ctx, prep, timeline, 2.5);
    const thumbnailFile = await captureCanvasPngFile(canvas, slug);

    recorder.start(250);
    if (audioCtx && audioDest && hasAudio) {
      const baseAudioTime = audioCtx.currentTime + 0.05;
      if (fullAudioBuffer) {
        const srcNode = audioCtx.createBufferSource();
        srcNode.buffer = fullAudioBuffer;
        srcNode.connect(audioDest);
        srcNode.start(baseAudioTime);
      } else {
        scheduledClips.forEach(({ offsetSec, buffer }) => {
          const srcNode = audioCtx.createBufferSource();
          srcNode.buffer = buffer;
          srcNode.connect(audioDest);
          srcNode.start(baseAudioTime + offsetSec);
        });
      }
    }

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
    combinedStream.getTracks().forEach(t => t.stop());
    if (audioCtx) audioCtx.close().catch(() => {});
    if (typeof onProgress === 'function') onProgress(100, timeline.totalDuration, timeline.totalDuration);

    const updatedCues = timeline.scenes.map(sc => ({
      start_sec: Math.round(sc.start_sec),
      end_sec: Math.round(sc.end_sec),
      text: sc.narration,
      tone: 'clear'
    }));

    return {
      videoFile,
      videoBlobUrl: URL.createObjectURL(videoFile),
      thumbnailFile,
      thumbnailBlobUrl: thumbnailFile ? URL.createObjectURL(thumbnailFile) : '',
      durationSeconds: Math.round(timeline.totalDuration),
      hasEmbeddedAudio: hasAudio,
      cuesJson: updatedCues,
      starterVtt: buildVttFromCues(updatedCues)
    };
  }

  return {
    WIDTH,
    HEIGHT,
    formatCanvasMath,
    buildVttFromCues,
    buildTimeline,
    generateLocalDemoPrep,
    renderStillFrame,
    playPreview,
    stopPreview,
    renderWebmVideo
  };
})();

window.AiVideoStudio = AiVideoStudio;
