
/**
 * BoardsBuddy - Study Content Viewer Controller
 * Custom PDF.js viewer without native Print/Download toolbar buttons.
 */

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
}

document.addEventListener('DOMContentLoaded', async () => {
  const urlParams = new URLSearchParams(window.location.search);
  let resourceId = urlParams.get('resourceId');
  let subjectId = urlParams.get('subjectId');
  let chapterId = urlParams.get('chapterId');
  let contentType = urlParams.get('type') || 'notes';

  // Elements
  const sidebar = document.getElementById('viewer-sidebar');
  const sidebarTitle = document.getElementById('sidebar-subject-title');
  const sidebarChaptersList = document.getElementById('sidebar-chapters-list');
  const subjectBadge = document.getElementById('viewer-subject-badge');

  const crumbSubject = document.getElementById('crumb-subject');
  const crumbChapter = document.getElementById('crumb-chapter');
  const crumbType = document.getElementById('crumb-type');

  const resourceTitle = document.getElementById('resource-title');
  const resourceDesc = document.getElementById('resource-description');
  const typeBadge = document.getElementById('resource-type-badge');
  const yearBadge = document.getElementById('resource-year-badge');
  const formattedContentArea = document.getElementById('formatted-content-area');

  const pdfSection = document.getElementById('pdf-viewer-section');
  const pdfPageWrapper = document.getElementById('pdf-page-wrapper');
  const pdfCanvas = document.getElementById('pdf-canvas');
  const pdfTextLayer = document.getElementById('pdf-text-layer');
  const pdfContainer = document.getElementById('pdf-canvas-container');
  const pdfError = document.getElementById('pdf-error');
  const pdfScanBtn = document.getElementById('pdf-scan-question-btn');
  const pdfScanBanner = document.getElementById('pdf-scan-banner');
  const pdfScanCancelBtn = document.getElementById('pdf-scan-cancel-btn');
  const pdfScanOverlay = document.getElementById('pdf-scan-overlay');
  const pdfScanRect = document.getElementById('pdf-scan-rect');

  let pdfDocument = null;
  let pdfPageNumber = 1;
  let pdfScale = 1;
  let pdfRenderTask = null;
  let pdfTextLayerTask = null;
  let pdfLoadTask = null;
  let pdfRenderId = 0;
  let pdfResizeTimer;
  let isScanMode = false;
  let activeStudyContext = {
    board: '',
    boardId: '',
    className: '',
    classId: '',
    subject: '',
    subjectId: '',
    chapter: '',
    chapterId: '',
    title: ''
  };

  function setScanMode(active) {
    if (active && (!pdfDocument || !pdfSection || pdfSection.classList.contains('hidden'))) {
      UI.showToast('Load a PDF document first to scan a question.', 'info');
      return false;
    }
    isScanMode = Boolean(active);
    pdfScanBanner?.classList.toggle('hidden', !isScanMode);
    pdfScanOverlay?.classList.toggle('hidden', !isScanMode);
    pdfPageWrapper?.classList.toggle('scan-mode-active', isScanMode);
    pdfScanBtn?.classList.toggle('is-active', isScanMode);
    if (!isScanMode && pdfScanRect) {
      pdfScanRect.classList.add('hidden');
      pdfScanRect.style.width = '0px';
      pdfScanRect.style.height = '0px';
    }
    return isScanMode;
  }

  function getCurrentPdfPageExcerpt(maxChars = 900) {
    if (!pdfTextLayer) return '';
    const raw = String(pdfTextLayer.innerText || pdfTextLayer.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!isCleanPdfExtractedText(raw)) return '';
    return raw.slice(0, maxChars);
  }

  if (window.AiAssistant && typeof window.AiAssistant.init === 'function') {
    window.AiAssistant.init({
      getStudyContext: () => ({
        ...activeStudyContext,
        pageNumber: pdfDocument ? pdfPageNumber : null,
        pageExcerpt: pdfDocument ? getCurrentPdfPageExcerpt(900) : ''
      }),
      onRequestScan: () => setScanMode(true)
    });
  }

  const prevBtn = document.getElementById('prev-chapter-btn');
  const nextBtn = document.getElementById('next-chapter-btn');
  const prevLabel = document.getElementById('prev-chapter-label');
  const nextLabel = document.getElementById('next-chapter-label');

  const bookmarkBtn = document.getElementById('bookmark-btn');
  const bookmarkLabel = document.getElementById('bookmark-label');
  const completedBtn = document.getElementById('mark-completed-btn');
  const completedLabel = document.getElementById('completed-label');

  // PDF.js page rendering
  async function renderPdfPage() {
    if (!pdfDocument || !pdfCanvas) return;

    const renderId = ++pdfRenderId;

    if (pdfRenderTask) {
      try {
        pdfRenderTask.cancel();
      } catch (_) {
        // Previous rendering may already have finished.
      }
      pdfRenderTask = null;
    }

    if (pdfTextLayerTask) {
      try {
        pdfTextLayerTask.cancel();
      } catch (_) {}
      pdfTextLayerTask = null;
    }

    try {
      const page = await pdfDocument.getPage(pdfPageNumber);

      if (renderId !== pdfRenderId) return;

      const viewport = page.getViewport({ scale: pdfScale });
      const context = pdfCanvas.getContext('2d');
      const outputScale = window.devicePixelRatio || 1;

      if (pdfPageWrapper) {
        pdfPageWrapper.style.width = `${viewport.width}px`;
        pdfPageWrapper.style.height = `${viewport.height}px`;
      }

      pdfCanvas.width = Math.floor(viewport.width * outputScale);
      pdfCanvas.height = Math.floor(viewport.height * outputScale);
      pdfCanvas.style.width = `${viewport.width}px`;
      pdfCanvas.style.height = `${viewport.height}px`;

      pdfRenderTask = page.render({
        canvasContext: context,
        viewport,
        transform: outputScale !== 1
          ? [outputScale, 0, 0, outputScale, 0, 0]
          : null
      });

      await pdfRenderTask.promise;

      if (renderId !== pdfRenderId) return;

      if (pdfTextLayer && window.pdfjsLib && typeof window.pdfjsLib.renderTextLayer === 'function') {
        try {
          pdfTextLayer.innerHTML = '';
          pdfTextLayer.style.width = `${viewport.width}px`;
          pdfTextLayer.style.height = `${viewport.height}px`;
          pdfTextLayer.style.setProperty('--scale-factor', String(viewport.scale));

          const textContentSource = typeof page.streamTextContent === 'function'
            ? page.streamTextContent()
            : await page.getTextContent();

          if (renderId === pdfRenderId) {
            pdfTextLayerTask = window.pdfjsLib.renderTextLayer({
              textContentSource,
              container: pdfTextLayer,
              viewport,
              textDivs: []
            });
            await pdfTextLayerTask.promise;
          }
        } catch (textErr) {
          if (textErr?.name !== 'AbortException' && textErr?.name !== 'RenderingCancelledException') {
            console.warn('PDF text layer warning:', textErr);
          }
        } finally {
          pdfTextLayerTask = null;
        }
      }

      if (renderId !== pdfRenderId) return;

      const currentPageLabel = document.getElementById('pdf-current-page');
      const totalPagesLabel = document.getElementById('pdf-total-pages');
      const zoomLabel = document.getElementById('pdf-zoom-level');
      const prevPageBtn = document.getElementById('pdf-prev-page');
      const nextPageBtn = document.getElementById('pdf-next-page');
      const floatPrevBtn = document.getElementById('pdf-float-prev');
      const floatNextBtn = document.getElementById('pdf-float-next');

      if (currentPageLabel) {
        currentPageLabel.textContent = String(pdfPageNumber);
      }

      if (totalPagesLabel) {
        totalPagesLabel.textContent = String(pdfDocument.numPages);
      }

      if (zoomLabel) {
        zoomLabel.textContent = `${Math.round(pdfScale * 100)}%`;
      }

      if (prevPageBtn) {
        prevPageBtn.disabled = pdfPageNumber <= 1;
      }

      if (nextPageBtn) {
        nextPageBtn.disabled = pdfPageNumber >= pdfDocument.numPages;
      }

      if (floatPrevBtn) {
        floatPrevBtn.disabled = pdfPageNumber <= 1;
      }

      if (floatNextBtn) {
        floatNextBtn.disabled = pdfPageNumber >= pdfDocument.numPages;
      }

      pdfError?.classList.add('hidden');
      window.AiAssistant?.refreshStudyContextPill?.();
    } catch (error) {
      if (error?.name !== 'RenderingCancelledException') {
        console.error('PDF rendering error:', error);

        if (pdfError) {
          pdfError.textContent =
            'Could not render this PDF page. Please refresh and try again.';
          pdfError.classList.remove('hidden');
        }
      }
    } finally {
      pdfRenderTask = null;
    }
  }

  // Transient visual feedback when flipping pages
  let pageFeedbackTimer = null;
  function showPageTurnFeedback(direction) {
    const pill = document.getElementById('pdf-page-turn-pill');
    if (!pill || !pdfDocument) return;

    clearTimeout(pageFeedbackTimer);

    let msg = `Page ${pdfPageNumber} of ${pdfDocument.numPages}`;
    let icon = '';

    if (direction === 'next') {
      icon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>';
      pill.innerHTML = `<span>${msg}</span> ${icon}`;
    } else if (direction === 'prev') {
      icon = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>';
      pill.innerHTML = `${icon} <span>${msg}</span>`;
    } else if (direction === 'start') {
      pill.innerHTML = `<span>First Page (${pdfPageNumber}/${pdfDocument.numPages})</span>`;
    } else if (direction === 'end') {
      pill.innerHTML = `<span>Last Page (${pdfPageNumber}/${pdfDocument.numPages})</span>`;
    }

    pill.classList.remove('hidden');
    pill.style.opacity = '1';

    pageFeedbackTimer = setTimeout(() => {
      pill.style.opacity = '0';
      setTimeout(() => pill.classList.add('hidden'), 250);
    }, 800);
  }

  // Next and Previous Page Navigation Helpers
  async function goToNextPdfPage() {
    if (!pdfDocument) return;
    if (pdfPageNumber < pdfDocument.numPages) {
      pdfPageNumber++;
      await renderPdfPage();
      if (pdfContainer) pdfContainer.scrollTop = 0;
      showPageTurnFeedback('next');
    } else {
      showPageTurnFeedback('end');
    }
  }

  async function goToPrevPdfPage() {
    if (!pdfDocument) return;
    if (pdfPageNumber > 1) {
      pdfPageNumber--;
      await renderPdfPage();
      if (pdfContainer) pdfContainer.scrollTop = 0;
      showPageTurnFeedback('prev');
    } else {
      showPageTurnFeedback('start');
    }
  }

  // PDF Toolbar page navigation
  document.getElementById('pdf-prev-page')?.addEventListener('click', async () => {
    await goToPrevPdfPage();
  });

  document.getElementById('pdf-next-page')?.addEventListener('click', async () => {
    await goToNextPdfPage();
  });

  // Floating prev/next button navigation
  document.getElementById('pdf-float-prev')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    await goToPrevPdfPage();
  });

  document.getElementById('pdf-float-next')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    await goToNextPdfPage();
  });

  // Click on Left side of page (backward) or Right side of page (forward)
  let clickPointerStartX = 0;
  let clickPointerStartY = 0;

  if (pdfContainer) {
    pdfContainer.addEventListener('pointerdown', (e) => {
      clickPointerStartX = e.clientX;
      clickPointerStartY = e.clientY;
    });

    pdfContainer.addEventListener('click', async (e) => {
      if (isScanMode || e.target.closest('.pdf-scan-overlay')) {
        return;
      }

      // Don't trigger if clicked on buttons, toolbar, links, or Ask AI chip
      if (e.target.closest('.pdf-float-nav') || e.target.closest('.pdf-toolbar') || e.target.closest('.bb-selection-ask-btn') || e.target.closest('a') || e.target.closest('button')) {
        return;
      }

      // Preserve highlighted text selection instead of flipping the page
      const selectedStr = window.getSelection ? String(window.getSelection().toString() || '').trim() : '';
      if (selectedStr) return;

      // Ignore drag/selection gestures
      const moveDistance = Math.hypot(e.clientX - clickPointerStartX, e.clientY - clickPointerStartY);
      if (moveDistance > 8) return;

      if (!pdfDocument) return;

      let isRightSide = false;
      if (pdfCanvas && (e.target === pdfCanvas || pdfCanvas.contains(e.target))) {
        const rect = pdfCanvas.getBoundingClientRect();
        isRightSide = (e.clientX - rect.left) > (rect.width / 2);
      } else {
        const rect = pdfContainer.getBoundingClientRect();
        isRightSide = (e.clientX - rect.left) > (rect.width / 2);
      }

      if (isRightSide) {
        await goToNextPdfPage();
      } else {
        await goToPrevPdfPage();
      }
    });

    // Dynamic cursor feedback when moving across canvas
    if (pdfCanvas) {
      pdfCanvas.addEventListener('mousemove', (e) => {
        const rect = pdfCanvas.getBoundingClientRect();
        const isRightSide = (e.clientX - rect.left) > (rect.width / 2);
        if (isRightSide) {
          pdfCanvas.style.cursor = 'e-resize';
          pdfCanvas.title = 'Click right side to go forward (→)';
        } else {
          pdfCanvas.style.cursor = 'w-resize';
          pdfCanvas.title = 'Click left side to go backward (←)';
        }
      });
    }

    pdfContainer.addEventListener('mousemove', (e) => {
      if (e.target === pdfCanvas || e.target.closest('.pdf-float-nav') || e.target.closest('.pdf-toolbar')) return;
      const rect = pdfContainer.getBoundingClientRect();
      const isRightSide = (e.clientX - rect.left) > (rect.width / 2);
      pdfContainer.style.cursor = isRightSide ? 'e-resize' : 'w-resize';
    });
  }

  // Keyboard Navigation: Arrow Keys & Page Keys
  window.addEventListener('keydown', async (e) => {
    // Skip if focus is in an input or contenteditable
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT' || activeEl.isContentEditable)) {
      return;
    }

    const searchModal = document.getElementById('search-modal');
    if (searchModal && !searchModal.classList.contains('hidden')) {
      return;
    }

    if (!pdfDocument || !pdfSection || pdfSection.classList.contains('hidden')) {
      return;
    }

    // Forward Navigation: Right Arrow or PageDown
    if (e.key === 'ArrowRight' || e.key === 'PageDown') {
      e.preventDefault();
      await goToNextPdfPage();
    }
    // Backward Navigation: Left Arrow or PageUp
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
      e.preventDefault();
      await goToPrevPdfPage();
    }
    // First Page: Home
    else if (e.key === 'Home') {
      e.preventDefault();
      if (pdfPageNumber !== 1) {
        pdfPageNumber = 1;
        await renderPdfPage();
        if (pdfContainer) pdfContainer.scrollTop = 0;
        showPageTurnFeedback('start');
      }
    }
    // Last Page: End
    else if (e.key === 'End') {
      e.preventDefault();
      if (pdfPageNumber !== pdfDocument.numPages) {
        pdfPageNumber = pdfDocument.numPages;
        await renderPdfPage();
        if (pdfContainer) pdfContainer.scrollTop = 0;
        showPageTurnFeedback('end');
      }
    }
    // Toggle Full View Mode with 'f' or 'F'
    else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFullViewMode();
    }
    // Exit Full View Mode with 'Escape' when AI panel is closed
    else if (e.key === 'Escape' && !document.body.classList.contains('bb-ai-open') && pdfSection?.classList.contains('full-view-mode')) {
      e.preventDefault();
      toggleFullViewMode(false);
    }
  });

  // Full view mode controls (for Textbooks, Notes & PYQs)
  const fullViewBtn = document.getElementById('pdf-full-view-btn');
  const fullViewText = document.getElementById('pdf-full-view-text');
  const fullViewEnterIcon = document.querySelector('.pdf-full-view-icon-enter');
  const fullViewExitIcon = document.querySelector('.pdf-full-view-icon-exit');

  async function toggleFullViewMode(forceState) {
    if (!pdfSection) return;

    const shouldEnter = typeof forceState === 'boolean'
      ? forceState
      : !pdfSection.classList.contains('full-view-mode');

    if (shouldEnter) {
      pdfSection.classList.add('full-view-mode');
      document.body.classList.add('pdf-full-view-active');
      fullViewEnterIcon?.classList.add('hidden');
      fullViewExitIcon?.classList.remove('hidden');
      if (fullViewText) fullViewText.textContent = 'Exit full view';
      if (fullViewBtn) fullViewBtn.title = 'Exit Full View (Esc or F)';
      UI.showToast('Full View mode active (Press Esc or F to exit)', 'info', 2200);
    } else {
      pdfSection.classList.remove('full-view-mode');
      document.body.classList.remove('pdf-full-view-active');
      fullViewEnterIcon?.classList.remove('hidden');
      fullViewExitIcon?.classList.add('hidden');
      if (fullViewText) fullViewText.textContent = 'Full view';
      if (fullViewBtn) fullViewBtn.title = 'Full view mode (F)';
    }

    // Auto recalculate fit-width for the full screen dimensions
    if (pdfDocument && pdfContainer) {
      setTimeout(async () => {
        try {
          const page = await pdfDocument.getPage(pdfPageNumber);
          pdfScale = getFitWidthScale(page, window.innerWidth <= 768 ? 4 : 48);
          await renderPdfPage();
        } catch (_) {}
      }, 60);
    }
  }

  fullViewBtn?.addEventListener('click', () => {
    toggleFullViewMode();
  });

  // Interactive PDF Question Region Crop & Scan
  pdfScanBtn?.addEventListener('click', () => {
    setScanMode(!isScanMode);
  });
  pdfScanCancelBtn?.addEventListener('click', () => {
    setScanMode(false);
  });

  function isCleanPdfExtractedText(text) {
    const str = String(text || '').trim();
    const compact = str.replace(/\s+/g, '');
    if (compact.length < 10) return false;
    // Reject replacement/Private-Use glyph artifacts from broken PDF font CMaps
    if (/[\uFFFD\uE000-\uF8FF]/.test(str)) return false;

    // Legacy non-Unicode Hindi/Marathi PDFs (KrutiDev / ShreeLipi) encode Devanagari in odd ASCII punctuation/letters
    const subjectMeta = `${activeStudyContext.subject || ''} ${activeStudyContext.title || ''}`;
    const isRegionalSubject = /\b(hindi|marathi|sanskrit)\b/i.test(subjectMeta);
    const hasDevanagari = /[\u0900-\u097F]/.test(str);
    if (isRegionalSubject && !hasDevanagari && /[A-Za-z]{4,}/.test(str) && !/\b(march|july|june|september|board|question|paper|page|marks|section)\b/i.test(str)) {
      return false;
    }

    const alnumCount = (compact.match(/[a-zA-Z0-9\u0900-\u097F]/g) || []).length;
    if (alnumCount < 5) return false;
    const validChars = (compact.match(/[a-zA-Z0-9.,;:?!'"()[\]{}%+\-*/=<>₹$€£¥°±×÷√π^_|&\u0900-\u097F]/g) || []).length;
    return (validChars / compact.length) >= 0.85;
  }

  function extractTextLayerInRect(overlayRect, cssX, cssY, cssW, cssH) {
    if (!pdfTextLayer || !overlayRect) return '';
    const boxLeft = overlayRect.left + cssX;
    const boxTop = overlayRect.top + cssY;
    const boxRight = boxLeft + cssW;
    const boxBottom = boxTop + cssH;

    const range = document.createRange();
    const walker = document.createTreeWalker(pdfTextLayer, NodeFilter.SHOW_TEXT, null);
    const items = [];
    let node;

    while ((node = walker.nextNode())) {
      const value = node.nodeValue;
      if (!value || !value.trim()) continue;
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) continue;

      const interW = Math.max(0, Math.min(r.right, boxRight) - Math.max(r.left, boxLeft));
      const interH = Math.max(0, Math.min(r.bottom, boxBottom) - Math.max(r.top, boxTop));
      if (interW <= 0 || interH <= 0) continue;

      const coverH = interH / r.height;
      const coverW = interW / r.width;
      if (coverH < 0.4 || (coverW < 0.3 && interW < 6)) continue;

      items.push({
        text: value.replace(/\s+/g, ' '),
        left: r.left,
        right: r.right,
        midY: (r.top + r.bottom) / 2,
        height: r.height
      });
    }

    if (items.length === 0) return '';

    // Cluster into reading lines top-to-bottom, then left-to-right within each line
    items.sort((a, b) => a.midY - b.midY || a.left - b.left);
    const lines = [];
    for (const item of items) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(item.midY - lastLine.midY) <= Math.max(4, Math.min(item.height, lastLine.avgH) * 0.55)) {
        lastLine.items.push(item);
        const n = lastLine.items.length;
        lastLine.midY = ((lastLine.midY * (n - 1)) + item.midY) / n;
        lastLine.avgH = ((lastLine.avgH * (n - 1)) + item.height) / n;
      } else {
        lines.push({ midY: item.midY, avgH: item.height, items: [item] });
      }
    }

    const formattedLines = lines.map((line) => {
      line.items.sort((a, b) => a.left - b.left);
      let lineOut = '';
      let prev = null;
      for (const item of line.items) {
        const piece = item.text.trim();
        if (!piece) continue;
        if (prev) {
          const gap = item.left - prev.right;
          if (gap > Math.max(1.2, prev.height * 0.12)) {
            lineOut += gap > prev.height * 1.4 ? '  ' : ' ';
          }
        }
        lineOut += piece;
        prev = item;
      }
      return lineOut.trim();
    }).filter(Boolean);

    return formattedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function enhanceCanvasForOcr(sourceCanvas) {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const pad = 18;
    const upscale = w < 640 ? Math.min(2.0, 760 / Math.max(1, w)) : 1;
    const targetW = Math.round(w * upscale);
    const targetH = Math.round(h * upscale);

    const out = document.createElement('canvas');
    out.width = targetW + pad * 2;
    out.height = targetH + pad * 2;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, 0, 0, w, h, pad, pad, targetW, targetH);

    // Soft adaptive grayscale contrast stretch to whiten colored textbook boxes while keeping thin glyphs sharp
    try {
      const img = ctx.getImageData(0, 0, out.width, out.height);
      const data = img.data;
      const samples = [];
      for (let i = 0; i < data.length; i += 32) {
        samples.push(Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]));
      }
      samples.sort((a, b) => a - b);
      const bgLum = samples.length ? samples[Math.floor(samples.length * 0.85)] : 245;
      const whitePoint = Math.max(165, Math.min(252, bgLum - 12));
      const blackPoint = Math.max(25, Math.round(whitePoint * 0.35));
      const span = Math.max(40, whitePoint - blackPoint);

      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const norm = Math.max(0, Math.min(1, (lum - blackPoint) / span));
        // Gentle S-curve boost keeps punctuation/rupee/fraction strokes intact without eroding thin pixels
        const boosted = norm < 0.5 ? 2 * norm * norm : 1 - Math.pow(-2 * norm + 2, 2) / 2;
        const val = Math.round(boosted * 255);
        data[i] = val;
        data[i + 1] = val;
        data[i + 2] = val;
      }
      ctx.putImageData(img, 0, 0);
    } catch (_) {}

    return out;
  }

  async function capturePdfCrop(cssX, cssY, cssW, cssH) {
    if (!pdfCanvas || !pdfScanOverlay) return null;
    const overlayRect = pdfScanOverlay.getBoundingClientRect();
    if (!overlayRect.width || !overlayRect.height) return null;

    // 1. Try instant exact vector extraction from PDF.js text layer first
    const rawLayerText = extractTextLayerInRect(overlayRect, cssX, cssY, cssW, cssH);
    const exactPdfText = isCleanPdfExtractedText(rawLayerText) ? rawLayerText : '';

    // 2. Render cropped region directly at crisp high DPI when PDF page is available
    let cropSourceCanvas = null;
    if (pdfDocument && typeof pdfDocument.getPage === 'function') {
      try {
        const page = await pdfDocument.getPage(pdfPageNumber);
        let hiResScale = Math.min(4.0, Math.max(3.0, pdfScale * 2.4));
        const maxCropWidthPx = 2200;
        const estWidth = (cssW * hiResScale) / Math.max(0.1, pdfScale);
        if (estWidth > maxCropWidthPx) {
          hiResScale = Math.max(pdfScale, hiResScale * (maxCropWidthPx / estWidth));
        }

        const factor = hiResScale / Math.max(0.1, pdfScale);
        const cw = Math.max(20, Math.ceil(cssW * factor));
        const ch = Math.max(20, Math.ceil(cssH * factor));
        const offsetX = -Math.floor(cssX * factor);
        const offsetY = -Math.floor(cssY * factor);

        const hiCanvas = document.createElement('canvas');
        hiCanvas.width = cw;
        hiCanvas.height = ch;
        const hiCtx = hiCanvas.getContext('2d');
        hiCtx.fillStyle = '#ffffff';
        hiCtx.fillRect(0, 0, cw, ch);

        const hiViewport = page.getViewport({ scale: hiResScale });
        await page.render({
          canvasContext: hiCtx,
          viewport: hiViewport,
          transform: [1, 0, 0, 1, offsetX, offsetY]
        }).promise;
        cropSourceCanvas = hiCanvas;
      } catch (renderCropErr) {
        console.warn('High-DPI crop fallback to display canvas:', renderCropErr);
        cropSourceCanvas = null;
      }
    }

    if (!cropSourceCanvas) {
      const scaleX = pdfCanvas.width / overlayRect.width;
      const scaleY = pdfCanvas.height / overlayRect.height;
      const sx = Math.max(0, Math.floor(cssX * scaleX));
      const sy = Math.max(0, Math.floor(cssY * scaleY));
      const sw = Math.min(pdfCanvas.width - sx, Math.max(10, Math.ceil(cssW * scaleX)));
      const sh = Math.min(pdfCanvas.height - sy, Math.max(10, Math.ceil(cssH * scaleY)));

      const fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.width = sw;
      fallbackCanvas.height = sh;
      const fbCtx = fallbackCanvas.getContext('2d');
      fbCtx.fillStyle = '#ffffff';
      fbCtx.fillRect(0, 0, sw, sh);
      fbCtx.drawImage(pdfCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      cropSourceCanvas = fallbackCanvas;
    }

    // 3. Only generate contrast-enhanced OCR canvas if vector PDF text wasn't available
    let ocrImageSource = '';
    if (!exactPdfText) {
      const ocrCanvas = enhanceCanvasForOcr(cropSourceCanvas);
      ocrImageSource = ocrCanvas.toDataURL('image/png');
    }

    // 4. Crisp preview / diagram-crossword attachment (capped <= 215 KB)
    const maxPreviewW = 1100;
    const prevScale = cropSourceCanvas.width > maxPreviewW ? (maxPreviewW / cropSourceCanvas.width) : 1;
    const prevCanvas = document.createElement('canvas');
    prevCanvas.width = Math.max(1, Math.round(cropSourceCanvas.width * prevScale));
    prevCanvas.height = Math.max(1, Math.round(cropSourceCanvas.height * prevScale));
    const prevCtx = prevCanvas.getContext('2d');
    prevCtx.fillStyle = '#ffffff';
    prevCtx.fillRect(0, 0, prevCanvas.width, prevCanvas.height);
    prevCtx.drawImage(cropSourceCanvas, 0, 0, cropSourceCanvas.width, cropSourceCanvas.height, 0, 0, prevCanvas.width, prevCanvas.height);

    let previewDataUrl = prevCanvas.toDataURL('image/jpeg', 0.86);
    if (previewDataUrl.length > 215000) {
      previewDataUrl = prevCanvas.toDataURL('image/jpeg', 0.72);
    }
    if (previewDataUrl.length > 215000) {
      previewDataUrl = prevCanvas.toDataURL('image/jpeg', 0.58);
    }

    return { ocrImageSource, previewDataUrl, exactPdfText };
  }

  if (pdfScanOverlay && pdfScanRect) {
    let draggingScan = false;
    let scanStartX = 0;
    let scanStartY = 0;

    pdfScanOverlay.addEventListener('pointerdown', (e) => {
      if (!isScanMode) return;
      e.preventDefault();
      e.stopPropagation();

      const bounds = pdfScanOverlay.getBoundingClientRect();
      scanStartX = Math.max(0, Math.min(bounds.width, e.clientX - bounds.left));
      scanStartY = Math.max(0, Math.min(bounds.height, e.clientY - bounds.top));
      draggingScan = true;

      pdfScanRect.style.left = `${scanStartX}px`;
      pdfScanRect.style.top = `${scanStartY}px`;
      pdfScanRect.style.width = '0px';
      pdfScanRect.style.height = '0px';
      pdfScanRect.classList.remove('hidden');

      if (typeof pdfScanOverlay.setPointerCapture === 'function') {
        try { pdfScanOverlay.setPointerCapture(e.pointerId); } catch (_) {}
      }
    });

    pdfScanOverlay.addEventListener('pointermove', (e) => {
      if (!draggingScan || !isScanMode) return;
      e.preventDefault();

      const bounds = pdfScanOverlay.getBoundingClientRect();
      const curX = Math.max(0, Math.min(bounds.width, e.clientX - bounds.left));
      const curY = Math.max(0, Math.min(bounds.height, e.clientY - bounds.top));

      const left = Math.min(scanStartX, curX);
      const top = Math.min(scanStartY, curY);
      const width = Math.abs(curX - scanStartX);
      const height = Math.abs(curY - scanStartY);

      pdfScanRect.style.left = `${left}px`;
      pdfScanRect.style.top = `${top}px`;
      pdfScanRect.style.width = `${width}px`;
      pdfScanRect.style.height = `${height}px`;
    });

    const finishScanDrag = async (e) => {
      if (!draggingScan) return;
      draggingScan = false;

      if (typeof pdfScanOverlay.releasePointerCapture === 'function') {
        try { pdfScanOverlay.releasePointerCapture(e.pointerId); } catch (_) {}
      }

      const left = parseFloat(pdfScanRect.style.left) || 0;
      const top = parseFloat(pdfScanRect.style.top) || 0;
      const width = parseFloat(pdfScanRect.style.width) || 0;
      const height = parseFloat(pdfScanRect.style.height) || 0;

      if (width < 22 || height < 16) {
        pdfScanRect.classList.add('hidden');
        UI.showToast('Drag a larger box over the question you want to scan.', 'info', 2200);
        return;
      }

      const cropped = await capturePdfCrop(left, top, width, height);
      setScanMode(false);
      if (cropped && window.AiAssistant && typeof window.AiAssistant.handleScannedRegion === 'function') {
        await window.AiAssistant.handleScannedRegion(cropped);
      }
    };

    pdfScanOverlay.addEventListener('pointerup', finishScanDrag);
    pdfScanOverlay.addEventListener('pointercancel', () => {
      draggingScan = false;
      pdfScanRect.classList.add('hidden');
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isScanMode) {
      e.preventDefault();
      setScanMode(false);
    }
  });

  // PDF zoom controls
  document.getElementById('pdf-zoom-in')?.addEventListener('click', async () => {
    pdfScale = Math.min(pdfScale + 0.2, 3);
    await renderPdfPage();
  });

  document.getElementById('pdf-zoom-out')?.addEventListener('click', async () => {
    pdfScale = Math.max(pdfScale - 0.2, 0.5);
    await renderPdfPage();
  });

  function getFitWidthScale(page, desktopReservePx = 32) {
    const baseViewport = page.getViewport({ scale: 1 });
    const reserve = window.innerWidth <= 768 ? 4 : desktopReservePx;
    const rawWidth = pdfContainer?.clientWidth || (window.innerWidth <= 768 ? window.innerWidth - 8 : window.innerWidth - 320);
    const availableWidth = Math.max(260, rawWidth - reserve);
    return Math.max(0.5, Math.min(availableWidth / baseViewport.width, 3));
  }

  document.getElementById('pdf-fit-width')?.addEventListener('click', async () => {
    if (!pdfDocument || !pdfContainer) return;

    try {
      const page = await pdfDocument.getPage(pdfPageNumber);
      pdfScale = getFitWidthScale(page);
      await renderPdfPage();
    } catch (error) {
      console.error('Could not fit PDF to width:', error);
    }
  });

  // Re-render when the viewport changes or AI side drawer resizes desktop pane
  let lastWindowWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    if (!pdfDocument) return;

    clearTimeout(pdfResizeTimer);
    pdfResizeTimer = setTimeout(async () => {
      if (Math.abs(window.innerWidth - lastWindowWidth) > 20) {
        lastWindowWidth = window.innerWidth;
        try {
          const page = await pdfDocument.getPage(pdfPageNumber);
          pdfScale = getFitWidthScale(page);
        } catch (_) {}
      }
      renderPdfPage();
    }, 150);
  });

  window.addEventListener('bb-ai-panel-toggle', () => {
    if (!pdfDocument || !pdfContainer || window.innerWidth < 960) return;
    setTimeout(async () => {
      try {
        const page = await pdfDocument.getPage(pdfPageNumber);
        pdfScale = getFitWidthScale(page);
        await renderPdfPage();
      } catch (_) {}
    }, 240);
  });

  window.addEventListener('bb-ai-panel-resized', () => {
    if (!pdfDocument || !pdfContainer || window.innerWidth < 960) return;
    clearTimeout(pdfResizeTimer);
    pdfResizeTimer = setTimeout(async () => {
      try {
        const page = await pdfDocument.getPage(pdfPageNumber);
        pdfScale = getFitWidthScale(page);
        await renderPdfPage();
      } catch (_) {}
    }, 100);
  });

  // Mobile sidebar & Desktop collapsible Chapters sidebar
  const desktopSidebarToggleBtn = document.getElementById('desktop-sidebar-toggle-btn');
  const desktopSidebarToggleLabel = document.getElementById('desktop-sidebar-toggle-label');
  const SIDEBAR_PREF_KEY = 'boardsbuddy_viewer_sidebar_collapsed';

  function applyDesktopSidebarCollapsed(collapsed, refit = true) {
    const root = document.getElementById('viewer-root');
    if (!root) return;
    root.classList.toggle('sidebar-collapsed', Boolean(collapsed));
    if (desktopSidebarToggleBtn) {
      desktopSidebarToggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      desktopSidebarToggleBtn.classList.toggle('is-collapsed', Boolean(collapsed));
    }
    if (desktopSidebarToggleLabel) {
      desktopSidebarToggleLabel.textContent = collapsed ? 'Show Chapters' : 'Chapters';
    }
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, collapsed ? '1' : '0');
    } catch (_) {}

    if (refit && pdfDocument && pdfContainer && window.innerWidth > 900) {
      setTimeout(async () => {
        try {
          const page = await pdfDocument.getPage(pdfPageNumber);
          pdfScale = getFitWidthScale(page);
          await renderPdfPage();
        } catch (_) {}
      }, 240);
    }
  }

  try {
    if (window.innerWidth > 900 && localStorage.getItem(SIDEBAR_PREF_KEY) === '1') {
      applyDesktopSidebarCollapsed(true, false);
    }
  } catch (_) {}

  desktopSidebarToggleBtn?.addEventListener('click', () => {
    const root = document.getElementById('viewer-root');
    const currentlyCollapsed = Boolean(root?.classList.contains('sidebar-collapsed'));
    applyDesktopSidebarCollapsed(!currentlyCollapsed, true);
  });

  document.getElementById('mobile-sidebar-toggle-btn')?.addEventListener('click', () => {
    sidebar?.classList.toggle('drawer-open');
  });

  document.getElementById('close-mobile-sidebar-btn')?.addEventListener('click', () => {
    sidebar?.classList.remove('drawer-open');
  });

  // Fullscreen
  const fullscreenBtn = document.getElementById('fullscreen-toggle-btn');

  fullscreenBtn?.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(error => {
        UI.showToast('Fullscreen not supported: ' + error.message, 'warning');
      });
    } else {
      document.exitFullscreen();
    }
  });

  // Load PDF with PDF.js supporting Supabase Storage, authenticated private streams, and CORS fallbacks
  async function loadPdfDocument(resource) {
    const fileUrl = resource?.file_url || resource?.external_url;
    const bodyContainer = document.getElementById('viewer-body-container');

    if (!resource || !fileUrl || !pdfSection) {
      pdfSection?.classList.add('hidden');
      bodyContainer?.classList.remove('has-pdf');
      return;
    }

    pdfSection.classList.remove('hidden');
    bodyContainer?.classList.add('has-pdf');
    pdfError?.classList.add('hidden');

    // Remove any previous CORS fallback notice
    const existingFallback = document.getElementById('pdf-cors-fallback-box');
    if (existingFallback) existingFallback.remove();

    // Ensure toolbar and canvas container are visible
    const toolbar = pdfSection.querySelector('.pdf-toolbar');
    if (toolbar) toolbar.classList.remove('hidden');
    if (pdfContainer) pdfContainer.classList.remove('hidden');

    // Reset previous tasks
    if (pdfRenderTask) {
      try { pdfRenderTask.cancel(); } catch (_) {}
      pdfRenderTask = null;
    }
    if (pdfLoadTask) {
      try { pdfLoadTask.destroy(); } catch (_) {}
      pdfLoadTask = null;
    }
    pdfDocument = null;

    try {
      if (!window.pdfjsLib) {
        throw new Error('PDF.js library is not available. Please verify your connection.');
      }

      const isExternal = window.StorageService?.isExternalUrl(fileUrl);
      const pdfSource = window.StorageService?.getPdfSource
        ? await window.StorageService.getPdfSource(resource || fileUrl)
        : { type: 'url', url: fileUrl, isExternal };

      let docInitParams;
      if (pdfSource.type === 'data') {
        // Authenticated direct ArrayBuffer load: avoids all CORS and public URL restrictions
        docInitParams = { data: pdfSource.data };
      } else {
        docInitParams = { url: pdfSource.url };
      }

      pdfLoadTask = pdfjsLib.getDocument(docInitParams);
      pdfDocument = await pdfLoadTask.promise;
      pdfPageNumber = 1;

      // Automatically calculate fit-width scale on initial load to extend to full page
      try {
        const firstPage = await pdfDocument.getPage(1);
        pdfScale = Math.min(getFitWidthScale(firstPage), 2.5);
      } catch (_) {
        pdfScale = 1.35;
      }

      const totalPagesLabel = document.getElementById('pdf-total-pages');
      if (totalPagesLabel) {
        totalPagesLabel.textContent = String(pdfDocument.numPages);
      }

      await renderPdfPage();

    } catch (error) {
      console.error('PDF loading error:', error);
      pdfDocument = null;

      const isExternal = window.StorageService?.isExternalUrl(fileUrl);
      const isCorsError = isExternal ||
        (error?.message && /cross-origin|cors|network|access-control|fetch/i.test(error.message)) ||
        (error?.name === 'MissingPDFException') ||
        (error?.name === 'UnexpectedResponseException');

      if (isCorsError && isExternal) {
        await renderCorsErrorState(resource);
      } else {
        if (pdfError) {
          pdfError.textContent =
            `Unable to load PDF: ${error.message || 'Check storage permissions and file accessibility.'}`;
          pdfError.classList.remove('hidden');
        }
      }
    }
  }

  // Render informative CORS fallback card when external server blocks in-browser fetches
  async function renderCorsErrorState(resource) {
    if (!pdfSection) return;

    // Hide canvas and toolbar so user gets clear options
    const toolbar = pdfSection.querySelector('.pdf-toolbar');
    if (toolbar) toolbar.classList.add('hidden');
    if (pdfContainer) pdfContainer.classList.add('hidden');
    if (pdfError) pdfError.classList.add('hidden');

    const prev = document.getElementById('pdf-cors-fallback-box');
    if (prev) prev.remove();

    const isAdmin = await AuthService.checkIsAdmin();
    const fallbackFileUrl = UI.safeHttpUrl(resource.file_url || resource.external_url);
    let hostname = 'external host';
    try {
      if (fallbackFileUrl) hostname = new URL(fallbackFileUrl).hostname;
    } catch (_) {}

    const safeFallbackHref = UI.escapeHtml(fallbackFileUrl || '#');
    const safeHost = UI.escapeHtml(hostname);

    const fallbackDiv = document.createElement('div');
    fallbackDiv.id = 'pdf-cors-fallback-box';
    fallbackDiv.className = 'pdf-cors-fallback';
    fallbackDiv.innerHTML = `
      <div class="pdf-cors-icon">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      </div>
      <h3 class="pdf-cors-title">External PDF Access Restricted</h3>
      <div class="pdf-cors-desc">
        <p>This resource is hosted on an external server (<code>${safeHost}</code>) that does not provide <code>Access-Control-Allow-Origin</code> headers. Web browsers block client-side JavaScript from fetching external documents cross-origin for security.</p>
        <p style="margin-top: 0.5rem; color: var(--text-muted); font-size: 0.85rem;">You can open the original document in a new tab or download it directly to your device:</p>
      </div>

      ${fallbackFileUrl ? `
        <div class="pdf-cors-actions">
          <a href="${safeFallbackHref}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
            <span>Open Resource in New Tab</span>
          </a>
          ${resource.allow_download !== false ? `
            <a href="${safeFallbackHref}" download target="_blank" rel="noopener noreferrer" class="btn btn-secondary">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span>Download PDF</span>
            </a>
          ` : ''}
        </div>
      ` : ''}

      ${isAdmin ? `
        <div class="pdf-cors-admin-box">
          <h4>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <span>Administrator Action: Upload to Supabase Storage</span>
          </h4>
          <p>
            Upload the official textbook PDF to Supabase Storage. Once saved, the custom in-browser PDF.js reader will render it smoothly for all students without CORS restrictions.
          </p>
          <div style="display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap;">
            <input type="file" id="viewer-admin-file-input" accept="application/pdf" style="display: none;">
            <button id="viewer-admin-upload-btn" class="btn btn-sm btn-primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              <span>Upload PDF to Supabase Storage</span>
            </button>
            <span id="viewer-upload-status" style="font-size: 0.8rem; color: var(--text-muted);"></span>
          </div>
        </div>
      ` : ''}
    `;

    pdfSection.appendChild(fallbackDiv);

    if (isAdmin) {
      const fileInput = document.getElementById('viewer-admin-file-input');
      const uploadBtn = document.getElementById('viewer-admin-upload-btn');
      const statusSpan = document.getElementById('viewer-upload-status');

      uploadBtn?.addEventListener('click', () => {
        fileInput?.click();
      });

      fileInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
          StorageService.validateFile(file);
        } catch (vErr) {
          UI.showToast(vErr.message, 'error');
          return;
        }

        if (uploadBtn) uploadBtn.disabled = true;
        if (statusSpan) statusSpan.textContent = `Uploading ${file.name} to Supabase Storage...`;
        UI.showToast(`Uploading ${file.name} to study-materials bucket...`, 'info');

        try {
          const targetBucket = StorageService.getBucketForResourceType(resource.type || 'textbook');
          const uploaded = await StorageService.uploadAndSaveResource(file, resource.id, targetBucket, 'textbooks');
          resource.file_url = uploaded.fullUrl;
          resource.storage_bucket = uploaded.bucket;
          resource.storage_path = uploaded.path;
          UI.showToast('Textbook uploaded to Supabase Storage and saved! Loading in viewer...', 'success');

          const downloadBtn = document.getElementById('download-resource-btn');
          if (downloadBtn) {
            downloadBtn.href = '#';
            downloadBtn.onclick = async (ev) => {
              ev.preventDefault();
              try {
                await StorageService.downloadResourcePdf(resource);
              } catch (dlErr) {
                UI.showToast(dlErr.message, 'error');
              }
            };
            downloadBtn.classList.remove('hidden');
          }

          // Re-load into custom PDF.js viewer
          await loadPdfDocument(resource);
        } catch (uErr) {
          console.error('Failed to upload textbook to storage:', uErr);
          UI.showToast(`Upload failed: ${uErr.message}`, 'error');
          if (uploadBtn) uploadBtn.disabled = false;
          if (statusSpan) statusSpan.textContent = 'Upload failed.';
        }
      });
    }
  }

  try {
    let currentResource = null;

    // Early auth gate for explicitly requested non-textbook content types
    const requestedType = urlParams.get('type');
    if (requestedType && requestedType !== 'textbook') {
      const isEarlyAuthed = await AuthService.requireUserAuth({
        message: 'Please log in or create an account to access this content.'
      });
      if (!isEarlyAuthed) return;
    }

    if (resourceId) {
      try {
        currentResource = await DbService.getResourceById(resourceId);
      } catch (fetchErr) {
        const userCheck = await AuthService.getCurrentUser();
        if (!userCheck) {
          await AuthService.requireUserAuth({
            message: 'Please log in or create an account to access this content.'
          });
          return;
        }
        throw fetchErr;
      }

      if (currentResource) {
        subjectId = currentResource.subject_id;
        chapterId = currentResource.chapter_id;
        contentType = currentResource.type;
      }
    }

    // Access Control: Only Textbooks are publicly accessible without login.
    // Notes, Short Notes, PYQs, Chapter-wise PYQs, and PYQ Solutions require student authentication.
    const effectiveType = currentResource?.type || contentType;
    const isPublic = effectiveType === 'textbook';

    if (!isPublic) {
      const isAuthed = await AuthService.requireUserAuth({
        message: 'Please log in or create an account to access this content.'
      });
      if (!isAuthed) return;
    }

    // Default subject
    if (!subjectId) {
      const subjects = await DbService.getSubjects();
      subjectId = subjects[0]?.id;
    }

    const currentSubject = await DbService.getSubjectById(subjectId);
    const subjectChapters = await DbService.getChapters(subjectId);
    const selectionCtx = await (DbService.getActiveSelectionContext ? DbService.getActiveSelectionContext() : Promise.resolve({}));

    const isPyq = contentType === 'pyq' || currentResource?.type === 'pyq';

    if (!chapterId && subjectChapters.length > 0 && !isPyq) {
      chapterId = subjectChapters[0].id;
    }

    const currentChapter = isPyq
      ? null
      : (subjectChapters.find(chapter => chapter.id === chapterId) || subjectChapters[0]);

    // Load resource for the selected chapter and type
    if (!currentResource) {
      if (isPyq) {
        const matchingResources = await DbService.getResources({
          type: 'pyq',
          subjectId
        });
        currentResource = matchingResources[0] || null;
      } else if (currentChapter) {
        const matchingResources = await DbService.getResources({
          type: contentType,
          subjectId,
          chapterId: currentChapter.id
        });
        currentResource = matchingResources[0] || null;
      }
    }

    // Header and breadcrumbs
    if (subjectBadge) {
      subjectBadge.textContent = currentSubject?.name || 'Subject';
    }

    if (sidebarTitle) {
      sidebarTitle.textContent = currentSubject?.name || 'Chapters';
    }

    if (crumbSubject) {
      crumbSubject.textContent = currentSubject?.name || 'Subject';
    }

    const viewerRoot = document.getElementById('viewer-root');
    const mobileSidebarBtn = document.getElementById('mobile-sidebar-toggle-btn');
    const desktopSidebarBtn = document.getElementById('desktop-sidebar-toggle-btn');
    const crumbChapterSep = document.getElementById('crumb-chapter-sep');

    // 1. Remove chapter list from PYQ tab (PYQs cover whole syllabus, not individual chapters)
    if (isPyq) {
      if (viewerRoot) viewerRoot.classList.add('no-sidebar');
      if (sidebar) sidebar.style.display = 'none';
      if (mobileSidebarBtn) mobileSidebarBtn.style.display = 'none';
      if (desktopSidebarBtn) desktopSidebarBtn.style.display = 'none';

      if (crumbChapter) crumbChapter.style.display = 'none';
      if (crumbChapterSep) crumbChapterSep.style.display = 'none';
      if (crumbType) crumbType.textContent = 'PYQ';
      if (completedBtn) completedBtn.style.display = 'none';
    } else {
      if (viewerRoot) viewerRoot.classList.remove('no-sidebar');
      if (sidebar) sidebar.style.display = '';
      if (mobileSidebarBtn) mobileSidebarBtn.style.display = '';
      if (desktopSidebarBtn) desktopSidebarBtn.style.display = '';

      if (crumbChapter) {
        crumbChapter.style.display = '';
        crumbChapter.textContent = currentChapter
          ? `Ch ${currentChapter.chapter_number}: ${currentChapter.title}`
          : 'General';
      }
      if (crumbChapterSep) crumbChapterSep.style.display = '';
      if (crumbType) {
        crumbType.textContent = contentType.toUpperCase().replaceAll('_', ' ');
      }
      if (completedBtn) completedBtn.style.display = '';
    }

    // Student progress
    const currentUser = await AuthService.getCurrentUser();
    let studentProgress = [];

    if (currentUser) {
      studentProgress = await DbService.getStudentProgress(currentUser.id);
    }

    // Chapter sidebar (rendered only when NOT viewing full PYQs)
    if (sidebarChaptersList) {
      if (isPyq) {
        sidebarChaptersList.innerHTML = '';
      } else {
        sidebarChaptersList.innerHTML = subjectChapters.map(chapter => {
          const isCompleted = studentProgress.some(
            progress =>
              progress.chapter_id === chapter.id &&
              progress.status === 'completed'
          );

          const isActive = currentChapter && chapter.id === currentChapter.id;
          const chapterUrl =
            `viewer.html?subjectId=${encodeURIComponent(subjectId)}&chapterId=${encodeURIComponent(chapter.id)}&type=${encodeURIComponent(contentType)}`;

          return `
            <a href="${chapterUrl}" class="sidebar-chapter-item ${isActive ? 'active' : ''}">
              <span style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;font-size:.75rem;font-weight:700;background:${isActive ? 'var(--primary-600)' : 'var(--bg-surface-muted)'};color:${isActive ? '#fff' : 'var(--text-secondary)'};">
                ${isCompleted ? '✓' : UI.escapeHtml(chapter.chapter_number)}
              </span>
              <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                ${UI.escapeHtml(chapter.title)}
              </span>
            </a>
          `;
        }).join('');
      }
    }

    // Content area
    if (typeBadge) {
      typeBadge.textContent = contentType.toUpperCase().replaceAll('_', ' ');
    }

    // Update exit viewer button destination
    const exitBtn = document.getElementById('exit-viewer-btn');
    if (exitBtn) {
      const exitRoutes = {
        textbook: 'textbooks.html',
        notes: 'notes.html',
        short_notes: 'short-notes.html',
        pyq: 'pyqs.html',
        chapterwise_pyq: 'chapterwise-pyqs.html',
        pyq_solution: 'pyq-solutions.html'
      };
      const targetPage = exitRoutes[contentType] || `custom-tab.html?tab=${encodeURIComponent(String(contentType || '').replace(/_/g, '-'))}`;
      const sep = targetPage.includes('?') ? '&' : '?';
      exitBtn.href = subjectId ? `${targetPage}${sep}subjectId=${encodeURIComponent(subjectId)}` : targetPage;
      exitBtn.title = `Back to ${contentType.toUpperCase().replaceAll('_', ' ')}`;
    }

    if (currentResource) {
      resourceTitle.textContent = currentResource.title || 'Study Resource';
      resourceDesc.textContent = currentResource.description || '';

      activeStudyContext = {
        board: currentResource.boards?.name || currentResource.boards?.code || selectionCtx?.boardName || '',
        boardId: currentResource.board_id || selectionCtx?.boardId || '',
        className: selectionCtx?.className || '',
        classId: currentResource.class_id || selectionCtx?.classId || '',
        subject: currentSubject?.name || '',
        subjectId: currentSubject?.id || currentResource.subject_id || '',
        chapter: currentChapter ? `Ch ${currentChapter.chapter_number}: ${currentChapter.title}` : '',
        chapterId: currentChapter?.id || currentResource.chapter_id || '',
        title: currentResource.title || ''
      };
      window.AiAssistant?.refreshStudyContextPill?.();

      if (yearBadge) {
        const badges = [];
        if (currentResource.boards?.code) badges.push(currentResource.boards.code);
        if (currentResource.year) badges.push(`Exam ${currentResource.year}`);
        if (currentResource.marks) badges.push(`${currentResource.marks} Marks`);
        yearBadge.textContent = badges.length > 0 ? badges.join(' • ') : 'Board Syllabus';
      }

      const formattedText = currentResource.content_text || currentResource.description;
      if (formattedText) {
        formattedContentArea.classList.remove('hidden');
        formattedContentArea.innerHTML =
          UI.formatContent(formattedText);
      } else {
        formattedContentArea.classList.add('hidden');
      }

      // Setup Download button in header using authenticated/short-lived signed download
      const downloadBtn = document.getElementById('download-resource-btn');
      const hasDownloadableSource = Boolean(
        currentResource.file_url ||
        currentResource.external_url ||
        (currentResource.storage_bucket && currentResource.storage_path)
      );
      if (downloadBtn && hasDownloadableSource && currentResource.allow_download !== false) {
        downloadBtn.classList.remove('hidden');
        downloadBtn.href = '#';
        downloadBtn.removeAttribute('download');
        downloadBtn.removeAttribute('target');
        downloadBtn.rel = 'noopener noreferrer';
        downloadBtn.onclick = async (e) => {
          e.preventDefault();
          try {
            await StorageService.downloadResourcePdf(currentResource);
          } catch (dlErr) {
            UI.showToast('Download failed: ' + (dlErr.message || 'Unable to fetch file'), 'error');
          }
        };
      } else if (downloadBtn) {
        downloadBtn.onclick = null;
        downloadBtn.classList.add('hidden');
      }

      // Load PDF with PDF.js (handles Supabase Storage, private access, and external CORS fallbacks)
      await loadPdfDocument(currentResource);
    } else if (currentChapter) {
      activeStudyContext = {
        board: selectionCtx?.boardName || '',
        boardId: selectionCtx?.boardId || '',
        className: selectionCtx?.className || '',
        classId: selectionCtx?.classId || '',
        subject: currentSubject?.name || '',
        subjectId: currentSubject?.id || '',
        chapter: `Ch ${currentChapter.chapter_number}: ${currentChapter.title}`,
        chapterId: currentChapter.id || '',
        title: `${currentChapter.title} (${contentType.replaceAll('_', ' ')})`
      };
      window.AiAssistant?.refreshStudyContextPill?.();

      // Empty / Coming Soon state
      resourceTitle.textContent =
        `${currentChapter.title} — ${contentType.toUpperCase().replaceAll('_', ' ')}`;

      resourceDesc.textContent = currentChapter.description || '';
      formattedContentArea.classList.remove('hidden');

      formattedContentArea.innerHTML = `
        <div style="text-align:center;padding:3rem 1rem;">
          <div style="font-size:2.5rem;margin-bottom:1rem;">📚</div>
          <h2 style="font-size:1.4rem;margin-bottom:.5rem;">
            Study Materials Coming Soon
          </h2>
          <p class="text-muted" style="max-width:500px;margin:0 auto 1.5rem;">
            Our subject experts are reviewing the latest verified notes and
            PYQ solutions for Chapter ${UI.escapeHtml(currentChapter.chapter_number)}
            (${UI.escapeHtml(currentChapter.title)}).
          </p>
          <a href="textbooks.html" class="btn btn-primary">
            <span>Read Textbook for Chapter ${UI.escapeHtml(currentChapter.chapter_number)}</span>
          </a>
        </div>
      `;

      pdfSection?.classList.add('hidden');
    }

    // Previous chapter
    const currentIndex = subjectChapters.findIndex(
      chapter => chapter.id === currentChapter?.id
    );

    if (currentIndex > 0) {
      const previousChapter = subjectChapters[currentIndex - 1];

      if (prevLabel) {
        prevLabel.textContent =
          `Ch ${previousChapter.chapter_number}: ${previousChapter.title}`;
      }

      if (prevBtn) {
        prevBtn.onclick = () => {
          window.location.href =
            `viewer.html?subjectId=${subjectId}&chapterId=${previousChapter.id}&type=${contentType}`;
        };
        prevBtn.disabled = false;
      }
    } else {
      if (prevLabel) prevLabel.textContent = 'First Chapter';
      if (prevBtn) prevBtn.disabled = true;
    }

    // Next chapter
    if (currentIndex >= 0 && currentIndex < subjectChapters.length - 1) {
      const nextChapter = subjectChapters[currentIndex + 1];

      if (nextLabel) {
        nextLabel.textContent =
          `Ch ${nextChapter.chapter_number}: ${nextChapter.title}`;
      }

      if (nextBtn) {
        nextBtn.onclick = () => {
          window.location.href =
            `viewer.html?subjectId=${subjectId}&chapterId=${nextChapter.id}&type=${contentType}`;
        };
        nextBtn.disabled = false;
      }
    } else {
      if (nextLabel) nextLabel.textContent = 'Completed Subject!';
      if (nextBtn) nextBtn.disabled = true;
    }

    // Bookmark toggle
    if (currentUser && currentResource && bookmarkBtn) {
      const bookmarks = await DbService.getBookmarks(currentUser.id);
      const isBookmarked = bookmarks.some(
        bookmark => bookmark.resource_id === currentResource.id
      );

      if (bookmarkLabel) {
        bookmarkLabel.textContent = isBookmarked ? 'Bookmarked' : 'Bookmark';
      }

      if (isBookmarked) bookmarkBtn.classList.add('btn-primary');

      bookmarkBtn.onclick = async () => {
        try {
          const added = await DbService.toggleBookmark(
            currentUser.id,
            currentResource.id
          );

          if (bookmarkLabel) {
            bookmarkLabel.textContent = added ? 'Bookmarked' : 'Bookmark';
          }

          bookmarkBtn.classList.toggle('btn-primary', added);

          UI.showToast(
            added ? 'Added to your bookmarks!' : 'Removed from bookmarks',
            added ? 'success' : 'info'
          );
        } catch (err) {
          console.error('Bookmark error:', err);
          UI.showToast('Could not update bookmark: ' + (err.message || 'Please try again.'), 'error');
        }
      };
    } else if (bookmarkBtn) {
      bookmarkBtn.onclick = () => {
        UI.showToast(
          'Log in to bookmark study materials to your account',
          'info'
        );
      };
    }

    // Mark chapter completed
    if (currentUser && currentChapter && completedBtn) {
      const isDone = studentProgress.some(
        progress =>
          progress.chapter_id === currentChapter.id &&
          progress.status === 'completed'
      );

      if (completedLabel) {
        completedLabel.textContent = isDone ? 'Completed ✓' : 'Mark as Done';
      }

      if (isDone) completedBtn.classList.add('btn-primary');

      completedBtn.onclick = async () => {
        const newStatus = await DbService.toggleChapterProgress(
          currentUser.id,
          currentChapter.id
        );

        const done = newStatus === 'completed';

        if (completedLabel) {
          completedLabel.textContent = done ? 'Completed ✓' : 'Mark as Done';
        }

        completedBtn.classList.toggle('btn-primary', done);

        UI.showToast(
          done
            ? 'Great job! Chapter marked as completed.'
            : 'Chapter marked in progress.',
          'success'
        );
      };
    } else if (completedBtn) {
      completedBtn.onclick = () => {
        UI.showToast(
          'Log in to track your study progress across chapters',
          'info'
        );
      };
    }
  } catch (error) {
    console.error('Failed to load study content in viewer:', error);

    if (resourceTitle) {
      resourceTitle.textContent = 'Error Loading Material';
    }

    if (formattedContentArea) {
      formattedContentArea.innerHTML =
        `<div class="form-error">Could not display study content: ${UI.escapeHtml(error.message)}</div>`;
    }
  }
});

