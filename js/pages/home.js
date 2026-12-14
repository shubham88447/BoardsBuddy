/**
 * BoardsBuddy - Landing Page Interactive Showcase & Progressive Scroll Reveal
 */
document.addEventListener('DOMContentLoaded', () => {
  const tabs = Array.from(document.querySelectorAll('[data-hero-tab]'));
  const panels = Array.from(document.querySelectorAll('[data-hero-panel]'));
  const toggleBtn = document.getElementById('hero-demo-toggle-btn');
  const demoCard = document.getElementById('hero-showcase-card');

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let activeIndex = 0;
  let isPaused = prefersReducedMotion;
  let rotateTimer = null;

  function setActiveTab(nextIndex) {
    if (!tabs.length || !panels.length) return;
    activeIndex = (nextIndex + tabs.length) % tabs.length;

    tabs.forEach((btn, idx) => {
      const selected = idx === activeIndex;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    });

    panels.forEach((panel, idx) => {
      const visible = idx === activeIndex;
      panel.classList.toggle('is-active', visible);
      panel.hidden = !visible;
    });
  }

  function updateToggleLabel() {
    if (!toggleBtn) return;
    const isPlaying = !isPaused;
    toggleBtn.textContent = isPlaying ? 'Pause' : 'Auto-play';
    toggleBtn.setAttribute('aria-label', isPlaying ? 'Pause interactive preview animation' : 'Resume interactive preview animation');
    if (demoCard) {
      demoCard.classList.toggle('is-paused', isPaused);
    }
  }

  function startAutoRotate() {
    stopAutoRotate();
    if (isPaused || tabs.length < 2) return;
    rotateTimer = window.setInterval(() => {
      setActiveTab(activeIndex + 1);
    }, 4500);
  }

  function stopAutoRotate() {
    if (rotateTimer !== null) {
      window.clearInterval(rotateTimer);
      rotateTimer = null;
    }
  }

  tabs.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      setActiveTab(idx);
      // Pause auto-cycling when user manually inspects a tab
      isPaused = true;
      stopAutoRotate();
      updateToggleLabel();
    });
  });

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      isPaused = !isPaused;
      updateToggleLabel();
      if (isPaused) {
        stopAutoRotate();
      } else {
        setActiveTab(activeIndex + 1);
        startAutoRotate();
      }
    });
  }

  if (demoCard) {
    demoCard.addEventListener('mouseenter', stopAutoRotate);
    demoCard.addEventListener('mouseleave', () => {
      if (!isPaused) startAutoRotate();
    });
    demoCard.addEventListener('focusin', stopAutoRotate);
    demoCard.addEventListener('focusout', (e) => {
      if (!demoCard.contains(e.relatedTarget) && !isPaused) {
        startAutoRotate();
      }
    });
  }

  setActiveTab(0);
  updateToggleLabel();
  if (!isPaused) {
    startAutoRotate();
  }

  // Fallback for scroll-entry reveals only when native scroll-driven timelines are unsupported
  const supportsScrollTimeline =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('(animation-timeline: view()) and (animation-range: entry)');

  if (!supportsScrollTimeline && !prefersReducedMotion && 'IntersectionObserver' in window) {
    const revealEls = Array.from(document.querySelectorAll('.bb-scroll-reveal'));
    revealEls.forEach((el) => el.classList.add('bb-reveal-pending'));

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('bb-reveal-visible');
            entry.target.classList.remove('bb-reveal-pending');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
    );

    revealEls.forEach((el) => observer.observe(el));
  }
});
