/**
 * BoardsBuddy - Visual Concept Lab Controller
 * Powers: (1) At-a-Glance Chapter Mind Maps & Flowcharts,
 * (2) Step-by-step 2-Minute Diagram Drawing Trainer, and
 * (3) Interactive Physics Concept Animations (Kepler's Orbit + Newton's Laws).
 */
document.addEventListener('DOMContentLoaded', () => {
  if (window.UI && typeof window.UI.renderStudyNav === 'function') {
    window.UI.renderStudyNav('visual-lab');
  }

  /* ========================================================================
     1. Accessible Tablist Controller (Keyboard + Click + ScrollIntoView)
     ======================================================================== */
  const tabButtons = Array.from(document.querySelectorAll('[data-vlab-tab]'));
  const tabPanels = Array.from(document.querySelectorAll('[data-vlab-panel]'));
  let keplerActive = false;

  function activateTab(key, { moveFocus = false } = {}) {
    tabButtons.forEach((btn) => {
      const selected = btn.dataset.vlabTab === key;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected && typeof btn.scrollIntoView === 'function') {
        try {
          btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        } catch (_) {}
        if (moveFocus) btn.focus();
      }
    });

    tabPanels.forEach((panel) => {
      const match = panel.dataset.vlabPanel === key;
      panel.hidden = !match;
    });

    keplerActive = key === 'animations';
    if (keplerActive) {
      startKeplerLoop();
    } else {
      stopKeplerLoop();
    }
  }

  tabButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => activateTab(btn.dataset.vlabTab));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const nextBtn = tabButtons[(idx + dir + tabButtons.length) % tabButtons.length];
        if (nextBtn) activateTab(nextBtn.dataset.vlabTab, { moveFocus: true });
      }
    });
  });

  /* ========================================================================
     2. Chapter Mind Maps & Flowcharts ("At a Glance")
     ======================================================================== */
  const MIND_MAPS = {
    reproduction: {
      title: 'Menstrual Cycle & Human Reproduction — At a Glance',
      badge: 'Science Part 2 • Ch 3',
      svg: `
        <svg viewBox="0 0 760 280" class="vlab-chart-svg" role="img" aria-label="Flowchart of 28-day menstrual cycle phases and hormones">
          <defs>
            <marker id="mmArrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#4f46e5"/>
            </marker>
          </defs>
          <rect x="20" y="20" width="160" height="88" rx="12" fill="#fee2e2" stroke="#ef4444" stroke-width="2"/>
          <text x="100" y="45" text-anchor="middle" font-size="13" font-weight="800" fill="#991b1b">1. Menstrual Phase</text>
          <text x="100" y="64" text-anchor="middle" font-size="11" fill="#7f1d1d">Days 1 – 5</text>
          <text x="100" y="83" text-anchor="middle" font-size="10.5" fill="#7f1d1d">Endometrium breaks &amp; bleeds</text>

          <line x1="182" y1="64" x2="208" y2="64" stroke="#4f46e5" stroke-width="2.5" marker-end="url(#mmArrow)"/>

          <rect x="212" y="20" width="160" height="88" rx="12" fill="#e0e7ff" stroke="#4f46e5" stroke-width="2"/>
          <text x="292" y="45" text-anchor="middle" font-size="13" font-weight="800" fill="#312e81">2. Follicular Phase</text>
          <text x="292" y="64" text-anchor="middle" font-size="11" fill="#3730a3">Days 6 – 13 (FSH)</text>
          <text x="292" y="83" text-anchor="middle" font-size="10.5" fill="#3730a3">Estrogen rebuilds lining</text>

          <line x1="374" y1="64" x2="400" y2="64" stroke="#4f46e5" stroke-width="2.5" marker-end="url(#mmArrow)"/>

          <rect x="404" y="20" width="155" height="88" rx="12" fill="#fef3c7" stroke="#f59e0b" stroke-width="2"/>
          <text x="481" y="45" text-anchor="middle" font-size="13" font-weight="800" fill="#92400e">3. Ovulation</text>
          <text x="481" y="64" text-anchor="middle" font-size="11" fill="#78350f">Day 14 (LH Surge)</text>
          <text x="481" y="83" text-anchor="middle" font-size="10.5" fill="#78350f">Mature egg released</text>

          <line x1="561" y1="64" x2="587" y2="64" stroke="#4f46e5" stroke-width="2.5" marker-end="url(#mmArrow)"/>

          <rect x="591" y="20" width="150" height="88" rx="12" fill="#d1fae5" stroke="#10b981" stroke-width="2"/>
          <text x="666" y="45" text-anchor="middle" font-size="13" font-weight="800" fill="#065f46">4. Luteal Phase</text>
          <text x="666" y="64" text-anchor="middle" font-size="11" fill="#064e3b">Days 15 – 28</text>
          <text x="666" y="83" text-anchor="middle" font-size="10.5" fill="#064e3b">Progesterone prepares uterus</text>

          <rect x="105" y="150" width="550" height="106" rx="14" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
          <text x="380" y="176" text-anchor="middle" font-size="13" font-weight="800" fill="#0f172a">4 Pituitary &amp; Ovarian Hormones (Exam Key Table)</text>
          <text x="130" y="202" font-size="12" fill="#1e293b"><tspan font-weight="700" fill="#4f46e5">FSH:</tspan> Pituitary hormone that matures the ovarian follicle.</text>
          <text x="130" y="222" font-size="12" fill="#1e293b"><tspan font-weight="700" fill="#d97706">LH:</tspan> Peaks at Day 14 to burst follicle &amp; trigger ovulation.</text>
          <text x="130" y="242" font-size="12" fill="#1e293b"><tspan font-weight="700" fill="#0891b2">Estrogen &amp; Progesterone:</tspan> Thicken &amp; maintain uterus lining; drop triggers Day 1 bleed.</text>
        </svg>
      `,
      takeaways: [
        'Pituitary hormones (FSH, LH) act on the ovary; ovarian hormones (Estrogen, Progesterone) act on the uterus.',
        'If oocyte is NOT fertilized within 24 hours, Corpus Luteum degenerates &rarr; hormone drop &rarr; menstruation restarts.'
      ]
    },
    mitosis: {
      title: 'Cell Division: Mitosis vs Meiosis — Visual Map',
      badge: 'Science Part 2 • Ch 2',
      svg: `
        <svg viewBox="0 0 760 270" class="vlab-chart-svg" role="img" aria-label="Comparison flowchart of Mitosis and Meiosis">
          <rect x="20" y="20" width="340" height="225" rx="14" fill="#eef2ff" stroke="#4f46e5" stroke-width="2"/>
          <text x="190" y="48" text-anchor="middle" font-size="15" font-weight="800" fill="#312e81">MITOSIS (Somatic / Body Cells)</text>
          <circle cx="190" cy="95" r="26" fill="#4f46e5"/><text x="190" y="100" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">2n</text>
          <line x1="175" y1="122" x2="125" y2="154" stroke="#4f46e5" stroke-width="2.5"/>
          <line x1="205" y1="122" x2="255" y2="154" stroke="#4f46e5" stroke-width="2.5"/>
          <circle cx="115" cy="176" r="22" fill="#6366f1"/><text x="115" y="181" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">2n</text>
          <circle cx="265" cy="176" r="22" fill="#6366f1"/><text x="265" y="181" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">2n</text>
          <text x="190" y="224" text-anchor="middle" font-size="12" font-weight="700" fill="#1e1b4b">2 Identical Cells • Growth &amp; Wound Repair</text>

          <rect x="400" y="20" width="340" height="225" rx="14" fill="#ecfeff" stroke="#0891b2" stroke-width="2"/>
          <text x="570" y="48" text-anchor="middle" font-size="15" font-weight="800" fill="#155e75">MEIOSIS (Germ Cells → Gametes)</text>
          <circle cx="570" cy="86" r="22" fill="#0891b2"/><text x="570" y="91" text-anchor="middle" font-size="12" font-weight="800" fill="#fff">2n</text>
          <line x1="556" y1="108" x2="505" y2="132" stroke="#0891b2" stroke-width="2"/>
          <line x1="584" y1="108" x2="635" y2="132" stroke="#0891b2" stroke-width="2"/>
          <circle cx="495" cy="144" r="16" fill="#06b6d4"/><text x="495" y="148" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">n</text>
          <circle cx="645" cy="144" r="16" fill="#06b6d4"/><text x="645" y="148" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">n</text>
          <circle cx="465" cy="186" r="14" fill="#0e7490"/><text x="465" y="190" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">n</text>
          <circle cx="525" cy="186" r="14" fill="#0e7490"/><text x="525" y="190" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">n</text>
          <circle cx="615" cy="186" r="14" fill="#0e7490"/><text x="615" y="190" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">n</text>
          <circle cx="675" cy="186" r="14" fill="#0e7490"/><text x="675" y="190" text-anchor="middle" font-size="10" font-weight="800" fill="#fff">n</text>
          <text x="570" y="224" text-anchor="middle" font-size="12" font-weight="700" fill="#164e63">4 Haploid Gametes • Genetic Variation</text>
        </svg>
      `,
      takeaways: [
        'Remember PMAT for Mitosis stages: Prophase &rarr; Metaphase (equatorial plate) &rarr; Anaphase (sister chromatids pull apart) &rarr; Telophase.',
        'Crossing over happens in Pachytene of Prophase I during Meiosis, creating genetic recombination.'
      ]
    },
    carbon: {
      title: 'Carbon Compounds — Functional Groups & Series Cheat Chart',
      badge: 'Science Part 1 • Ch 9',
      svg: `
        <svg viewBox="0 0 760 270" class="vlab-chart-svg" role="img" aria-label="Carbon functional groups and homologous series visual chart">
          <rect x="18" y="18" width="232" height="108" rx="12" fill="#f1f5f9" stroke="#64748b" stroke-width="1.8"/>
          <text x="134" y="42" text-anchor="middle" font-size="13.5" font-weight="800" fill="#0f172a">Hydrocarbon Series</text>
          <text x="32" y="66" font-size="12" fill="#334155"><tspan font-weight="700" fill="#4f46e5">Alkane (C&#8345;H&#8322;&#8345;&#8330;&#8322;):</tspan> Single bond (–ane)</text>
          <text x="32" y="88" font-size="12" fill="#334155"><tspan font-weight="700" fill="#0891b2">Alkene (C&#8345;H&#8322;&#8345;):</tspan> Double bond (=ene)</text>
          <text x="32" y="110" font-size="12" fill="#334155"><tspan font-weight="700" fill="#d97706">Alkyne (C&#8345;H&#8322;&#8345;&#8331;&#8322;):</tspan> Triple bond (&equiv;yne)</text>

          <rect x="266" y="18" width="232" height="108" rx="12" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.8"/>
          <text x="382" y="42" text-anchor="middle" font-size="13.5" font-weight="800" fill="#312e81">Alcohol &amp; Halide</text>
          <text x="280" y="68" font-size="12.5" fill="#1e293b"><tspan font-weight="800">–OH (Alcohol):</tspan> Suffix <tspan font-weight="700">-ol</tspan></text>
          <text x="280" y="88" font-size="11.5" fill="#475569">e.g. CH&#8323;–CH&#8322;–OH (Ethanol)</text>
          <text x="280" y="112" font-size="12.5" fill="#1e293b"><tspan font-weight="800">–Cl / –Br (Halo):</tspan> Prefix <tspan font-weight="700">chloro-/bromo-</tspan></text>

          <rect x="514" y="18" width="228" height="108" rx="12" fill="#fef3c7" stroke="#f59e0b" stroke-width="1.8"/>
          <text x="628" y="42" text-anchor="middle" font-size="13.5" font-weight="800" fill="#92400e">Aldehyde vs Ketone</text>
          <text x="528" y="68" font-size="12" fill="#78350f"><tspan font-weight="800">–CHO (End C):</tspan> Suffix <tspan font-weight="700">-al</tspan> (Ethanal)</text>
          <text x="528" y="92" font-size="12" fill="#78350f"><tspan font-weight="800">&gt;C=O (Mid C):</tspan> Suffix <tspan font-weight="700">-one</tspan> (Propanone)</text>
          <text x="528" y="114" font-size="11.5" fill="#92400e">Ketone needs at least 3 Carbons!</text>

          <rect x="18" y="146" width="724" height="104" rx="14" fill="#d1fae5" stroke="#10b981" stroke-width="1.8"/>
          <text x="380" y="172" text-anchor="middle" font-size="14" font-weight="800" fill="#065f46">Carboxylic Acid (–COOH) &amp; Esterification</text>
          <text x="40" y="198" font-size="12.5" fill="#064e3b"><tspan font-weight="800">–COOH:</tspan> Suffix <tspan font-weight="700">-oic acid</tspan> (e.g. CH&#8323;COOH = Ethanoic acid / Acetic acid)</text>
          <text x="40" y="224" font-size="12.5" fill="#064e3b"><tspan font-weight="800">Esterification:</tspan> Ethanoic Acid + Ethanol &mdash;(H&#8322;SO&#8324;)&rarr; Ethyl Ethanoate (Sweet-smelling Ester) + H&#8322;O</text>
        </svg>
      `,
      takeaways: [
        'Each consecutive member of a homologous series differs by exactly –CH₂– (14 u molecular mass).',
        'Number the longest carbon chain from the end closest to the functional group or multiple bond.'
      ]
    },
    circle: {
      title: 'Circle Geometry Theorems — Visual Exam Map',
      badge: 'Maths Part 2 • Ch 3',
      svg: `
        <svg viewBox="0 0 760 270" class="vlab-chart-svg" role="img" aria-label="4 key SSC Circle Geometry Theorems illustrated">
          <rect x="15" y="16" width="174" height="236" rx="12" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.8"/>
          <text x="102" y="40" text-anchor="middle" font-size="12.5" font-weight="800" fill="#312e81">1. Tangent &perp; Radius</text>
          <circle cx="102" cy="112" r="44" fill="none" stroke="#4f46e5" stroke-width="2"/>
          <line x1="102" y1="112" x2="102" y2="156" stroke="#0891b2" stroke-width="2.2"/>
          <line x1="40" y1="156" x2="164" y2="156" stroke="#ef4444" stroke-width="2.2"/>
          <rect x="102" y="144" width="12" height="12" fill="none" stroke="#0891b2" stroke-width="1.8"/>
          <text x="102" y="196" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1e293b">Angle at touch = 90&deg;</text>
          <text x="102" y="216" text-anchor="middle" font-size="11" fill="#475569">Use Pythagoras cleanly</text>

          <rect x="201" y="16" width="174" height="236" rx="12" fill="#ecfeff" stroke="#0891b2" stroke-width="1.8"/>
          <text x="288" y="40" text-anchor="middle" font-size="12.5" font-weight="800" fill="#155e75">2. Equal Tangents</text>
          <circle cx="305" cy="112" r="38" fill="none" stroke="#0891b2" stroke-width="2"/>
          <circle cx="222" cy="112" r="3.5" fill="#ef4444"/>
          <line x1="222" y1="112" x2="294" y2="76" stroke="#4f46e5" stroke-width="2.2"/>
          <line x1="222" y1="112" x2="294" y2="148" stroke="#4f46e5" stroke-width="2.2"/>
          <text x="288" y="196" text-anchor="middle" font-size="11.5" font-weight="700" fill="#1e293b">PA = PB</text>
          <text x="288" y="216" text-anchor="middle" font-size="11" fill="#475569">From any external point P</text>

          <rect x="387" y="16" width="174" height="236" rx="12" fill="#fef3c7" stroke="#f59e0b" stroke-width="1.8"/>
          <text x="474" y="40" text-anchor="middle" font-size="12.5" font-weight="800" fill="#92400e">3. Inscribed Angle</text>
          <circle cx="474" cy="112" r="44" fill="none" stroke="#f59e0b" stroke-width="2"/>
          <circle cx="474" cy="112" r="3" fill="#92400e"/>
          <line x1="474" y1="68" x2="438" y2="138" stroke="#4f46e5" stroke-width="2"/>
          <line x1="474" y1="68" x2="510" y2="138" stroke="#4f46e5" stroke-width="2"/>
          <text x="474" y="196" text-anchor="middle" font-size="11.5" font-weight="700" fill="#78350f">&ang; = &frac12; m(arc)</text>
          <text x="474" y="216" text-anchor="middle" font-size="11" fill="#78350f">Angle in semicircle = 90&deg;</text>

          <rect x="573" y="16" width="172" height="236" rx="12" fill="#d1fae5" stroke="#10b981" stroke-width="1.8"/>
          <text x="659" y="40" text-anchor="middle" font-size="12.5" font-weight="800" fill="#065f46">4. Cyclic Quad</text>
          <circle cx="659" cy="112" r="44" fill="none" stroke="#10b981" stroke-width="2"/>
          <polygon points="635,76 690,82 695,136 626,138" fill="rgba(16,185,129,0.14)" stroke="#059669" stroke-width="2"/>
          <text x="659" y="196" text-anchor="middle" font-size="11.5" font-weight="700" fill="#064e3b">&ang;A + &ang;C = 180&deg;</text>
          <text x="659" y="216" text-anchor="middle" font-size="11" fill="#064e3b">Opposite angles supplementary</text>
        </svg>
      `,
      takeaways: [
        'Tangent-Secant Theorem: angle between tangent and chord equals the angle inscribed in the alternate segment.',
        'Intersecting chords inside circle: AE &times; EB = CE &times; ED.'
      ]
    }
  };

  const mindMapStage = document.getElementById('vlab-mindmap-stage');
  const mindMapButtons = Array.from(document.querySelectorAll('[data-mindmap]'));

  function renderMindMap(key) {
    const item = MIND_MAPS[key] || MIND_MAPS.reproduction;
    mindMapButtons.forEach((b) => b.classList.toggle('active', b.dataset.mindmap === key));
    if (!mindMapStage) return;
    mindMapStage.innerHTML = `
      <div class="vlab-stage-header">
        <span class="badge badge-primary">${item.badge}</span>
        <h2>${item.title}</h2>
      </div>
      <div class="vlab-svg-frame">${item.svg}</div>
      <ul class="vlab-takeaways">
        ${item.takeaways.map(t => `<li>${t}</li>`).join('')}
      </ul>
    `;
  }

  mindMapButtons.forEach((btn) => {
    btn.addEventListener('click', () => renderMindMap(btn.dataset.mindmap));
  });
  renderMindMap('reproduction');

  /* ========================================================================
     3. Step-by-Step 2-Minute Diagram Drawing Trainer
     ======================================================================== */
  const DIAGRAMS = {
    heart: {
      title: 'Human Heart — Easy 6-Step Exam Trick',
      viewBox: '0 0 360 280',
      steps: [
        {
          label: 'Draw a tilted oval / tilted shield outline leaning slightly left.',
          svg: '<path d="M180 56 C125 48 92 105 112 170 C130 220 170 245 200 242 C230 238 258 190 250 120 C244 74 215 54 180 56 Z" fill="rgba(239,68,68,0.08)" stroke="#ef4444" stroke-width="3"/>'
        },
        {
          label: 'Add the thick central wall (Septum) dividing Right & Left sides.',
          svg: '<path d="M174 115 C172 162 178 210 192 238" fill="none" stroke="#b91c1c" stroke-width="6" stroke-linecap="round"/>'
        },
        {
          label: 'Divide upper Atria (smaller) from lower Ventricles (larger).',
          svg: '<path d="M112 135 Q145 142 172 135 M178 135 Q214 142 248 132" fill="none" stroke="#dc2626" stroke-width="2.5" stroke-dasharray="5 3"/>'
        },
        {
          label: 'Draw Vena Cava entering Right Atrium & Aorta curving over the top.',
          svg: '<path d="M108 42 L108 98 M108 182 L108 232" fill="none" stroke="#2563eb" stroke-width="7" stroke-linecap="round"/><path d="M192 126 C192 52 145 30 135 55 C128 75 150 92 150 92" fill="none" stroke="#dc2626" stroke-width="7" stroke-linecap="round"/>'
        },
        {
          label: 'Add Pulmonary Artery (blue) & Pulmonary Veins (red) + Valve flaps.',
          svg: '<path d="M158 132 C158 75 215 62 245 78" fill="none" stroke="#0891b2" stroke-width="6" stroke-linecap="round"/><path d="M242 104 L276 98 M244 116 L276 116" fill="none" stroke="#ef4444" stroke-width="4" stroke-linecap="round"/>'
        },
        {
          label: 'Add crisp exam labels: RA, RV, LA, LV, Septum, Aorta & Vena Cava!',
          svg: '<g font-size="11" font-weight="800" fill="#0f172a"><text x="122" y="114">RA</text><text x="128" y="182">RV</text><text x="208" y="112">LA</text><text x="205" y="182">LV</text><text x="195" y="34" fill="#dc2626">Aorta</text><text x="38" y="68" fill="#2563eb">Vena Cava</text><text x="278" y="110" fill="#ef4444">Pulm. Veins</text><text x="188" y="256" fill="#991b1b">Septum</text></g>'
        }
      ]
    },
    flower: {
      title: 'L.S. of Hibiscus Flower — 5-Step Trick',
      viewBox: '0 0 360 280',
      steps: [
        {
          label: 'Draw stem (Pedicel), swollen base (Thalamus), and green Sepals.',
          svg: '<line x1="180" y1="260" x2="180" y2="210" stroke="#15803d" stroke-width="8" stroke-linecap="round"/><ellipse cx="180" cy="205" rx="28" ry="12" fill="#22c55e"/><path d="M152 204 Q122 185 130 162 Q155 180 165 200 Z" fill="#16a34a"/><path d="M208 204 Q238 185 230 162 Q205 180 195 200 Z" fill="#16a34a"/>'
        },
        {
          label: 'Sketch two large curved Petals framing a U-cup center.',
          svg: '<path d="M160 198 C86 165 76 75 132 54 C158 76 164 140 168 194" fill="rgba(236,72,153,0.16)" stroke="#db2777" stroke-width="2.5"/><path d="M200 198 C274 165 284 75 228 54 C202 76 196 140 192 194" fill="rgba(236,72,153,0.16)" stroke="#db2777" stroke-width="2.5"/>'
        },
        {
          label: 'Draw central female Carpel: bulbous Ovary, tall Style, top Stigma.',
          svg: '<ellipse cx="180" cy="176" rx="18" ry="24" fill="#fef08a" stroke="#ca8a04" stroke-width="2.5"/><line x1="180" y1="152" x2="180" y2="70" stroke="#eab308" stroke-width="6" stroke-linecap="round"/><ellipse cx="180" cy="66" rx="14" ry="7" fill="#f59e0b"/>'
        },
        {
          label: 'Add male Stamens on both sides (thin Filament + bean-shaped Anther).',
          svg: '<path d="M168 165 Q142 120 132 94 M192 165 Q218 120 228 94" fill="none" stroke="#ea580c" stroke-width="2.2"/><ellipse cx="130" cy="90" rx="8" ry="5" fill="#f97316"/><ellipse cx="230" cy="90" rx="8" ry="5" fill="#f97316"/>'
        },
        {
          label: 'Label Anther, Filament (Androecium) & Stigma, Style, Ovary (Gynoecium).',
          svg: '<g font-size="11" font-weight="800" fill="#0f172a"><text x="198" y="68" fill="#b45309">Stigma</text><text x="242" y="94" fill="#c2410c">Anther</text><text x="202" y="182" fill="#854d0e">Ovary</text><text x="58" y="102" fill="#be185d">Petal</text><text x="72" y="176" fill="#15803d">Sepal</text></g>'
        }
      ]
    },
    lens: {
      title: 'Convex Lens Ray Diagram (Object beyond 2F₁) — 5 Steps',
      viewBox: '0 0 360 240',
      steps: [
        {
          label: 'Draw horizontal Principal Axis & vertical thin Convex Lens in the middle.',
          svg: '<line x1="16" y1="130" x2="344" y2="130" stroke="#64748b" stroke-width="2"/><path d="M180 42 Q196 130 180 218 Q164 130 180 42 Z" fill="rgba(6,182,212,0.18)" stroke="#0891b2" stroke-width="2.5"/>'
        },
        {
          label: 'Mark equal-spaced points F₁, 2F₁ on left and F₂, 2F₂ on right + Object arrow.',
          svg: '<g fill="#0f172a" font-size="10.5" font-weight="700"><circle cx="120" cy="130" r="3"/><text x="114" y="146">F&#8321;</text><circle cx="60" cy="130" r="3"/><text x="50" y="146">2F&#8321;</text><circle cx="240" cy="130" r="3"/><text x="235" y="146">F&#8322;</text><circle cx="300" cy="130" r="3"/><text x="292" y="146">2F&#8322;</text></g><line x1="38" y1="130" x2="38" y2="72" stroke="#4f46e5" stroke-width="3"/><polygon points="38,66 33,76 43,76" fill="#4f46e5"/>'
        },
        {
          label: 'Rule 1: Ray parallel to axis bends through focus F₂.',
          svg: '<line x1="38" y1="72" x2="180" y2="72" stroke="#ef4444" stroke-width="2.2"/><line x1="180" y1="72" x2="292" y2="178" stroke="#ef4444" stroke-width="2.2"/>'
        },
        {
          label: 'Rule 2: Ray through Optical Center O goes straight without bending.',
          svg: '<line x1="38" y1="72" x2="300" y2="180" stroke="#10b981" stroke-width="2.2"/>'
        },
        {
          label: 'Mark real & inverted image where rays intersect (between F₂ and 2F₂).',
          svg: '<line x1="272" y1="130" x2="272" y2="162" stroke="#db2777" stroke-width="3"/><polygon points="272,168 267,158 277,158" fill="#db2777"/><text x="234" y="188" font-size="10.5" font-weight="800" fill="#be185d">Real, Inverted, Smaller</text>'
        }
      ]
    }
  };

  let activeDiagramKey = 'heart';
  let activeStep = 1;
  let diagTimer = null;

  const diagButtons = Array.from(document.querySelectorAll('[data-diagram]'));
  const diagSvgBox = document.getElementById('vlab-diagram-svg-box');
  const diagStepBadge = document.getElementById('vlab-diagram-step-badge');
  const diagTitle = document.getElementById('vlab-diagram-title');
  const diagTip = document.getElementById('vlab-diagram-tip');
  const diagList = document.getElementById('vlab-diagram-steps-list');
  const diagPrevBtn = document.getElementById('vlab-diag-prev');
  const diagNextBtn = document.getElementById('vlab-diag-next');
  const diagPlayBtn = document.getElementById('vlab-diag-play');

  function stopDiagAutoPlay() {
    if (diagTimer !== null) {
      window.clearInterval(diagTimer);
      diagTimer = null;
    }
    if (diagPlayBtn) diagPlayBtn.textContent = 'Auto-Play';
  }

  function renderDiagram() {
    const diag = DIAGRAMS[activeDiagramKey] || DIAGRAMS.heart;
    const maxStep = diag.steps.length;
    activeStep = Math.max(1, Math.min(maxStep, activeStep));

    diagButtons.forEach(b => b.classList.toggle('active', b.dataset.diagram === activeDiagramKey));

    if (diagSvgBox) {
      const layers = diag.steps.slice(0, activeStep).map(s => s.svg).join('');
      diagSvgBox.innerHTML = `<svg viewBox="${diag.viewBox}" class="vlab-diagram-svg">${layers}</svg>`;
    }
    if (diagStepBadge) diagStepBadge.textContent = `Step ${activeStep} of ${maxStep}`;
    if (diagTitle) diagTitle.textContent = diag.title;
    if (diagTip) diagTip.textContent = diag.steps[activeStep - 1].label;
    if (diagPrevBtn) diagPrevBtn.disabled = activeStep <= 1;
    if (diagNextBtn) diagNextBtn.disabled = activeStep >= maxStep;

    if (diagList) {
      diagList.innerHTML = diag.steps.map((s, idx) => `
        <li class="${idx + 1 === activeStep ? 'is-current' : (idx + 1 < activeStep ? 'is-done' : '')}">
          ${s.label}
        </li>
      `).join('');
    }
  }

  diagButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      stopDiagAutoPlay();
      activeDiagramKey = btn.dataset.diagram;
      activeStep = 1;
      renderDiagram();
    });
  });

  diagPrevBtn?.addEventListener('click', () => {
    stopDiagAutoPlay();
    activeStep--;
    renderDiagram();
  });

  diagNextBtn?.addEventListener('click', () => {
    stopDiagAutoPlay();
    activeStep++;
    renderDiagram();
  });

  diagPlayBtn?.addEventListener('click', () => {
    if (diagTimer !== null) {
      stopDiagAutoPlay();
      return;
    }
    const maxStep = (DIAGRAMS[activeDiagramKey] || DIAGRAMS.heart).steps.length;
    if (activeStep >= maxStep) activeStep = 1;
    renderDiagram();
    diagPlayBtn.textContent = 'Pause';
    diagTimer = window.setInterval(() => {
      const total = (DIAGRAMS[activeDiagramKey] || DIAGRAMS.heart).steps.length;
      if (activeStep >= total) {
        stopDiagAutoPlay();
        return;
      }
      activeStep++;
      renderDiagram();
    }, 1500);
  });

  renderDiagram();

  /* ========================================================================
     4. Interactive Kepler & Newton Concept Simulations
     ======================================================================== */
  const keplerCanvas = document.getElementById('kepler-canvas');
  const keplerEccSlider = document.getElementById('kepler-ecc-slider');
  const keplerEccVal = document.getElementById('kepler-ecc-val');
  const keplerAreasChk = document.getElementById('kepler-areas-chk');
  const keplerSpeedReadout = document.getElementById('kepler-speed-readout');
  const keplerPlayBtn = document.getElementById('kepler-play-btn');

  let keplerRafId = null;
  let keplerPaused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let keplerAngle = 0.2;
  let keplerEcc = 0.55;

  function updateKeplerLabels() {
    if (keplerEccVal) {
      keplerEccVal.textContent = keplerEcc === 0 ? '0.00 (Circle)' : `${keplerEcc.toFixed(2)} (Ellipse)`;
    }
    if (keplerPlayBtn) {
      keplerPlayBtn.textContent = keplerPaused ? 'Play' : 'Pause';
    }
  }

  function drawKeplerFrame() {
    if (!keplerCanvas) return;
    const ctx = keplerCanvas.getContext('2d');
    if (!ctx) return;

    const W = keplerCanvas.width;
    const H = keplerCanvas.height;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = isDark ? '#0f172a' : '#f8fafc';
    ctx.fillRect(0, 0, W, H);

    const cx = W * 0.5;
    const cy = H * 0.5;
    const a = 195;
    const e = keplerEcc;
    const b = a * Math.sqrt(Math.max(0.05, 1 - e * e));
    const c = a * e; // focal offset from center

    // Equal-Area Sector shading (Near Perihelion vs Aphelion demonstration)
    if (keplerAreasChk?.checked) {
      const s1x = cx - c;
      const drawWedge = (theta1, theta2, fill) => {
        ctx.beginPath();
        ctx.moveTo(s1x, cy);
        const steps = 18;
        for (let i = 0; i <= steps; i++) {
          const th = theta1 + ((theta2 - theta1) * i) / steps;
          ctx.lineTo(cx + a * Math.cos(th), cy + b * Math.sin(th));
        }
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      };
      // Sweep angles scaled so perihelion angle is wider than aphelion angle for equal areas
      drawWedge(Math.PI - 0.52, Math.PI + 0.52, 'rgba(6, 182, 212, 0.22)');
      drawWedge(-0.22, 0.22, 'rgba(79, 70, 229, 0.2)');
    }

    // Orbit ellipse
    ctx.beginPath();
    ctx.ellipse(cx, cy, a, b, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isDark ? '#475569' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Sun at Focus S1 (left focus) and empty Focus F2 (right focus)
    const sunX = cx - c;
    const f2X = cx + c;

    ctx.beginPath();
    ctx.arc(f2X, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? '#94a3b8' : '#64748b';
    ctx.fill();
    ctx.font = '600 11px Inter, sans-serif';
    ctx.fillText(e < 0.03 ? 'Center (S₁ = F₂)' : 'F₂ (Focus 2)', f2X + 9, cy + 4);

    // Sun glow
    ctx.beginPath();
    ctx.arc(sunX, cy, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Sun S₁', sunX, cy + 3);
    ctx.textAlign = 'left';

    // Planet position & distance to Sun S1
    const px = cx + a * Math.cos(keplerAngle);
    const py = cy + b * Math.sin(keplerAngle);
    const dist = Math.hypot(px - sunX, py - cy);

    // Radius line connecting Sun S1 to Planet
    ctx.beginPath();
    ctx.moveTo(sunX, cy);
    ctx.lineTo(px, py);
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Planet
    ctx.beginPath();
    ctx.arc(px, py, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#2563eb';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (keplerSpeedReadout) {
      if (e < 0.05) {
        keplerSpeedReadout.textContent = 'Constant (Circular Orbit)';
      } else if (dist < a * 0.85) {
        keplerSpeedReadout.textContent = 'Fast (Near Sun S₁)';
      } else if (dist > a * 1.15) {
        keplerSpeedReadout.textContent = 'Slow (Far from Sun)';
      } else {
        keplerSpeedReadout.textContent = 'Medium';
      }
    }

    if (!keplerPaused && keplerActive) {
      // Kepler 2nd law angular velocity proportional to 1 / r^2 (kept bounded smoothly)
      const rNorm = Math.max(0.32, dist / a);
      keplerAngle = (keplerAngle + 0.016 / (rNorm * rNorm)) % (Math.PI * 2);
      keplerRafId = window.requestAnimationFrame(drawKeplerFrame);
    }
  }

  function startKeplerLoop() {
    stopKeplerLoop();
    drawKeplerFrame();
  }

  function stopKeplerLoop() {
    if (keplerRafId !== null) {
      window.cancelAnimationFrame(keplerRafId);
      keplerRafId = null;
    }
  }

  keplerEccSlider?.addEventListener('input', () => {
    keplerEcc = parseFloat(keplerEccSlider.value) || 0;
    updateKeplerLabels();
    if (keplerPaused) drawKeplerFrame();
  });

  keplerAreasChk?.addEventListener('change', () => {
    if (keplerPaused) drawKeplerFrame();
  });

  keplerPlayBtn?.addEventListener('click', () => {
    keplerPaused = !keplerPaused;
    updateKeplerLabels();
    if (keplerPaused) {
      stopKeplerLoop();
      drawKeplerFrame();
    } else {
      startKeplerLoop();
    }
  });

  updateKeplerLabels();

  // Newton's 2nd Law interactive bar
  const newtonSlider = document.getElementById('newton-force-slider');
  const newtonReadout = document.getElementById('newton-fma-readout');
  const newtonBar = document.getElementById('newton-acc-bar');

  newtonSlider?.addEventListener('input', () => {
    const force = Number(newtonSlider.value) || 10;
    const acc = (force / 2).toFixed(1);
    if (newtonReadout) newtonReadout.textContent = `F = ${force} N → a = ${acc} m/s²`;
    if (newtonBar) newtonBar.style.width = `${Math.min(100, Math.round((force / 20) * 100))}%`;
  });
});
