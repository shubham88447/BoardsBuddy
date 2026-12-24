/**
 * BoardsBuddy - Student Chapter-Wise Quiz Controller
 * Handles dynamic curriculum selection, chapter multi-select, secure quiz execution
 * (shuffled questions & options without exposing answer keys), server-graded results,
 * answer review, retry incorrect, and attempt history.
 */

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('quiz');

  // Enforce Student Authentication
  const isAuthed = await AuthService.requireUserAuth({
    message: 'Please log in or create an account to access this content.'
  });
  if (!isAuthed) return;

  // Views
  const setupView = document.getElementById('quiz-setup-view');
  const playView = document.getElementById('quiz-play-view');
  const resultsView = document.getElementById('quiz-results-view');

  // Setup Elements
  const subjectSelect = document.getElementById('quiz-subject-select');
  const difficultySelect = document.getElementById('quiz-difficulty-select');
  const chaptersSection = document.getElementById('quiz-chapters-section');
  const chaptersListEl = document.getElementById('quiz-chapters-list');
  const selectedChipsEl = document.getElementById('quiz-selected-chips');
  const selectAllBtn = document.getElementById('quiz-select-all-chapters-btn');
  const clearChaptersBtn = document.getElementById('quiz-clear-chapters-btn');
  const setupNoticeEl = document.getElementById('quiz-setup-notice');
  const availableBadge = document.getElementById('quiz-available-badge');
  const countCards = document.querySelectorAll('.quiz-count-card');
  const countAllNumberEl = document.getElementById('quiz-count-all-number');
  const countMessageEl = document.getElementById('quiz-count-message');
  const bookmarkQuizSetupBtn = document.getElementById('bookmark-quiz-setup-btn');
  const startQuizBtn = document.getElementById('start-quiz-btn');
  const historyCard = document.getElementById('quiz-history-card');
  const historyList = document.getElementById('quiz-history-list');
  const guestNote = document.getElementById('quiz-guest-note');
  const crumbCurriculum = document.getElementById('quiz-crumb-curriculum');

  // Play Elements
  const playSubjectLabel = document.getElementById('quiz-play-subject-label');
  const playProgressBadge = document.getElementById('quiz-play-progress-badge');
  const playAnsweredLabel = document.getElementById('quiz-play-answered-label');
  const playProgressBar = document.getElementById('quiz-play-progress-bar');
  const qChapterBadge = document.getElementById('quiz-q-chapter-badge');
  const qDifficultyBadge = document.getElementById('quiz-q-difficulty-badge');
  const qTextEl = document.getElementById('quiz-q-text');
  const optionsListEl = document.getElementById('quiz-options-list');
  const prevBtn = document.getElementById('quiz-prev-btn');
  const nextBtn = document.getElementById('quiz-next-btn');
  const clearAnsBtn = document.getElementById('quiz-clear-answer-btn');
  const paletteGridEl = document.getElementById('quiz-palette-grid');
  const openSubmitBtn = document.getElementById('quiz-open-submit-btn');

  // Submit Dialog Elements
  const submitDialog = document.getElementById('quiz-submit-dialog');
  const submitSummaryText = document.getElementById('quiz-submit-summary-text');
  const closeSubmitDialogBtn = document.getElementById('close-submit-dialog-btn');
  const cancelSubmitBtn = document.getElementById('cancel-submit-quiz-btn');
  const confirmSubmitBtn = document.getElementById('confirm-submit-quiz-btn');

  // Results Elements
  const resPctText = document.getElementById('res-percentage-text');
  const resScoreText = document.getElementById('res-score-text');
  const resPerfBadge = document.getElementById('res-performance-badge');
  const resPerfTitle = document.getElementById('res-performance-title');
  const resPerfSubtitle = document.getElementById('res-performance-subtitle');
  const resStatTotal = document.getElementById('res-stat-total');
  const resStatCorrect = document.getElementById('res-stat-correct');
  const resStatIncorrect = document.getElementById('res-stat-incorrect');
  const resStatUnanswered = document.getElementById('res-stat-unanswered');
  const resReviewScrollBtn = document.getElementById('res-review-scroll-btn');
  const resBookmarkQuizBtn = document.getElementById('res-bookmark-quiz-btn');
  const resRetryIncorrectBtn = document.getElementById('res-retry-incorrect-btn');
  const resRetakeBtn = document.getElementById('res-retake-btn');
  const resBackSetupBtn = document.getElementById('res-back-setup-btn');
  const reviewListEl = document.getElementById('quiz-review-list');

  // State
  let currentBoardId = null;
  let currentClassId = null;
  let activeSubjects = [];
  let activeChapters = [];
  let chapterQuestionCounts = {};
  let selectedChapterIds = new Set();
  let selectedCount = null; // numeric or 'all'
  let availableQuestionCount = 0;

  function resolveEffectiveCount() {
    if (selectedCount === 'all') return availableQuestionCount;
    return Number(selectedCount) || 0;
  }

  let activeAttempt = null; // { attemptId, guestToken, questions, answers, currentIndex, config }
  let lastQuizConfig = null;
  let lastQuizResult = null;

  const DISPLAY_LETTERS = ['A', 'B', 'C', 'D'];

  function showView(viewName) {
    setupView.classList.toggle('hidden', viewName !== 'setup');
    playView.classList.toggle('hidden', viewName !== 'play');
    resultsView.classList.toggle('hidden', viewName !== 'results');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /* ==========================================================================
     1. Setup Flow: Active Curriculum Context -> Subjects -> Chapters
     ========================================================================== */
  async function initSetup() {
    const ctx = await DbService.getActiveSelectionContext();
    currentBoardId = ctx.boardId;
    currentClassId = ctx.classId;

    if (crumbCurriculum) {
      crumbCurriculum.textContent = `${ctx.boardName} • ${ctx.className}`;
    }

    await loadSubjectsForActiveContext();
    await loadQuizHistory();
  }

  function showSetupNotice(msg) {
    if (!msg) {
      setupNoticeEl.classList.add('hidden');
      setupNoticeEl.innerHTML = '';
    } else {
      setupNoticeEl.innerHTML = msg;
      setupNoticeEl.classList.remove('hidden');
    }
  }

  async function loadSubjectsForActiveContext() {
    showSetupNotice('');
    activeSubjects = [];
    activeChapters = [];
    selectedChapterIds.clear();

    subjectSelect.innerHTML = '<option value="">-- Select Subject --</option>';
    subjectSelect.disabled = true;
    chaptersSection.classList.add('hidden');
    await updateQuestionAvailability();

    if (!currentBoardId || !currentClassId) {
      showSetupNotice('Study materials for this board and class are coming soon. <a href="select.html" style="text-decoration: underline; font-weight: 600;">Switch Board / Class</a>');
      return;
    }

    try {
      activeSubjects = await DbService.getSubjects(currentBoardId, currentClassId, { activeOnly: true });
      if (!activeSubjects.length) {
        subjectSelect.innerHTML = '<option value="">No subjects available</option>';
        showSetupNotice('Study materials for this board and class are coming soon. <a href="select.html" style="text-decoration: underline; font-weight: 600;">Switch Board / Class</a>');
        return;
      }

      activeSubjects.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        subjectSelect.appendChild(opt);
      });
      subjectSelect.disabled = false;
    } catch (err) {
      showSetupNotice('Error loading subjects: ' + UI.escapeHtml(err.message));
    }
  }

  async function onSubjectChange() {
    const subjectId = subjectSelect.value;
    showSetupNotice('');
    // Requirement: When the subject changes, reset previous chapter selection.
    selectedChapterIds.clear();
    activeChapters = [];
    chapterQuestionCounts = {};

    if (!subjectId) {
      chaptersSection.classList.add('hidden');
      renderSelectedChips();
      await updateQuestionAvailability();
      return;
    }

    try {
      const difficulty = difficultySelect.value || 'mixed';
      const [chapters, countsMap] = await Promise.all([
        DbService.getChapters(subjectId, { activeOnly: true }),
        DbService.getChapterQuizCounts(subjectId, difficulty).catch(() => ({}))
      ]);

      activeChapters = chapters || [];
      chapterQuestionCounts = countsMap || {};

      if (!activeChapters.length) {
        chaptersSection.classList.add('hidden');
        showSetupNotice('No chapters found for this subject yet.');
        await updateQuestionAvailability();
        return;
      }

      chaptersSection.classList.remove('hidden');
      renderChaptersGrid();
      renderSelectedChips();
      await updateQuestionAvailability();
    } catch (err) {
      showSetupNotice('Error loading chapters: ' + UI.escapeHtml(err.message));
    }
  }

  async function onDifficultyChange() {
    const subjectId = subjectSelect.value;
    if (subjectId) {
      try {
        chapterQuestionCounts = await DbService.getChapterQuizCounts(subjectId, difficultySelect.value || 'mixed');
        renderChaptersGrid();
      } catch (_) {}
    }
    await updateQuestionAvailability();
  }

  function renderChaptersGrid() {
    chaptersListEl.innerHTML = activeChapters.map(ch => {
      const isSelected = selectedChapterIds.has(ch.id);
      const qCount = chapterQuestionCounts[ch.id] || 0;
      return `
        <button type="button" class="quiz-chapter-card ${isSelected ? 'selected' : ''}" data-chapter-id="${ch.id}" aria-pressed="${isSelected}">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; width: 100%; margin-bottom: 0.35rem;">
            <span class="chapter-number-badge">Ch ${ch.chapter_number}</span>
            <span class="badge ${qCount > 0 ? 'badge-success' : 'badge-secondary'}">${qCount} Q${qCount === 1 ? '' : 's'}</span>
          </div>
          <div style="font-weight: 600; font-size: 0.92rem; text-align: left; color: var(--text-primary);">
            ${UI.escapeHtml(ch.title)}
          </div>
        </button>
      `;
    }).join('');

    chaptersListEl.querySelectorAll('.quiz-chapter-card').forEach(card => {
      card.addEventListener('click', async () => {
        const id = card.dataset.chapterId;
        if (selectedChapterIds.has(id)) selectedChapterIds.delete(id);
        else selectedChapterIds.add(id);
        renderChaptersGrid();
        renderSelectedChips();
        await updateQuestionAvailability();
      });
    });
  }

  function renderSelectedChips() {
    const selectedArr = activeChapters.filter(ch => selectedChapterIds.has(ch.id));
    if (!selectedArr.length) {
      selectedChipsEl.classList.add('hidden');
      selectedChipsEl.innerHTML = '';
      return;
    }

    selectedChipsEl.classList.remove('hidden');
    selectedChipsEl.innerHTML = selectedArr.map(ch => `
      <span class="quiz-chapter-chip">
        <span>Ch ${ch.chapter_number}: ${UI.escapeHtml(ch.title)}</span>
        <button type="button" class="quiz-chip-remove" data-remove-id="${ch.id}" aria-label="Remove Chapter ${ch.chapter_number}">&times;</button>
      </span>
    `).join('');

    selectedChipsEl.querySelectorAll('.quiz-chip-remove').forEach(btn => {
      btn.addEventListener('click', async () => {
        selectedChapterIds.delete(btn.dataset.removeId);
        renderChaptersGrid();
        renderSelectedChips();
        await updateQuestionAvailability();
      });
    });
  }

  async function updateQuestionAvailability() {
    const boardId = currentBoardId;
    const classId = currentClassId;
    const subjectId = subjectSelect.value;
    const chapterIds = Array.from(selectedChapterIds);
    const difficulty = difficultySelect.value || 'mixed';

    if (!boardId || !classId || !subjectId || chapterIds.length === 0) {
      availableQuestionCount = 0;
      availableBadge.className = 'badge badge-secondary';
      availableBadge.textContent = 'Select chapters to check availability';
      countMessageEl.textContent = '';
      if (countAllNumberEl) countAllNumberEl.textContent = 'All';
      selectedCount = null;
      countCards.forEach(c => {
        c.disabled = true;
        c.classList.remove('active');
      });
      if (bookmarkQuizSetupBtn) bookmarkQuizSetupBtn.disabled = true;
      startQuizBtn.disabled = true;
      return;
    }

    try {
      availableQuestionCount = await DbService.getPublishedQuizCount({
        boardId,
        classId,
        subjectId,
        chapterIds,
        difficulty
      });
    } catch (err) {
      console.error('Failed to get published question count:', err);
      availableQuestionCount = 0;
    }

    if (countAllNumberEl) {
      countAllNumberEl.textContent = availableQuestionCount > 0 ? `All (${availableQuestionCount})` : 'All';
    }

    if (availableQuestionCount === 0) {
      availableBadge.className = 'badge badge-warning';
      availableBadge.textContent = '0 Published Questions';
      countMessageEl.textContent = 'No published quiz questions are available for the selected chapter(s) and difficulty yet.';
      countMessageEl.style.color = 'var(--warning-600)';
      selectedCount = null;
    } else {
      availableBadge.className = 'badge badge-success';
      availableBadge.textContent = `${availableQuestionCount} Published Question${availableQuestionCount === 1 ? '' : 's'} Available`;
      countMessageEl.textContent = 'Choose 5, 10, 20, or Solve All available published questions.';
      countMessageEl.style.color = 'var(--text-muted)';
    }

    countCards.forEach(card => {
      const rawVal = card.dataset.count;
      if (rawVal === 'all') {
        card.disabled = availableQuestionCount < 1;
        if (availableQuestionCount < 1 && selectedCount === 'all') selectedCount = null;
      } else {
        const val = parseInt(rawVal, 10);
        const canSelect = availableQuestionCount >= val;
        card.disabled = !canSelect;
        if (!canSelect && selectedCount === val) {
          selectedCount = null;
        }
      }
    });

    // Auto-select 5 (or All when fewer than 5 are available) if none selected yet
    if (selectedCount === null && availableQuestionCount >= 1) {
      selectedCount = availableQuestionCount >= 5 ? 5 : 'all';
    }

    countCards.forEach(card => {
      const rawVal = card.dataset.count;
      const isMatch = rawVal === 'all'
        ? selectedCount === 'all'
        : parseInt(rawVal, 10) === selectedCount;
      card.classList.toggle('active', isMatch && !card.disabled);
    });

    const eff = resolveEffectiveCount();
    if (bookmarkQuizSetupBtn) {
      bookmarkQuizSetupBtn.disabled = !(subjectId && chapterIds.length > 0 && availableQuestionCount > 0);
    }
    startQuizBtn.disabled = !(eff > 0 && availableQuestionCount >= eff);
  }

  /* ==========================================================================
     2. Quiz Execution Flow (Randomized Questions & Shuffled Options)
     ========================================================================== */
  async function launchQuiz({ boardId, classId, subjectId, chapterIds, questionCount, difficulty, retryQuestionIds = null }) {
    startQuizBtn.disabled = true;
    try {
      const started = await DbService.startQuizAttempt({
        boardId,
        classId,
        subjectId,
        chapterIds,
        questionCount,
        difficulty,
        retryQuestionIds
      });

      const rawQuestions = started.questions || [];
      if (!rawQuestions.length) {
        throw new Error('No published questions returned.');
      }

      // Shuffle question order & shuffle options per question while keeping origKey mapping
      const preparedQuestions = shuffleArray(rawQuestions).map(q => {
        const shuffledOptions = shuffleArray([
          { origKey: 'A', text: q.option_a },
          { origKey: 'B', text: q.option_b },
          { origKey: 'C', text: q.option_c },
          { origKey: 'D', text: q.option_d }
        ]);
        return {
          ...q,
          shuffledOptions
        };
      });

      const subObj = activeSubjects.find(s => s.id === subjectId);
      lastQuizConfig = {
        boardId,
        classId,
        subjectId,
        subjectName: subObj?.name || lastQuizConfig?.subjectName || 'Quiz',
        chapterIds,
        questionCount,
        difficulty
      };

      activeAttempt = {
        attemptId: started.attempt_id,
        guestToken: started.guest_token || null,
        questions: preparedQuestions,
        answers: {}, // question_id -> origKey ('A'|'B'|'C'|'D')
        currentIndex: 0,
        config: lastQuizConfig
      };

      showView('play');
      renderActiveQuestion();
      renderPalette();
    } catch (err) {
      UI.showToast(err.message || 'Failed to start quiz.', 'error');
    } finally {
      const eff = resolveEffectiveCount();
      startQuizBtn.disabled = !(eff > 0 && availableQuestionCount >= eff);
    }
  }

  function renderActiveQuestion() {
    if (!activeAttempt) return;
    const total = activeAttempt.questions.length;
    const idx = activeAttempt.currentIndex;
    const q = activeAttempt.questions[idx];
    const answeredCount = Object.values(activeAttempt.answers).filter(Boolean).length;

    playSubjectLabel.textContent = activeAttempt.config.subjectName || 'Chapter-Wise Quiz';
    playProgressBadge.textContent = `Question ${idx + 1} of ${total}`;
    playAnsweredLabel.textContent = `${answeredCount} / ${total} Answered`;
    playProgressBar.style.width = `${Math.round(((idx + 1) / total) * 100)}%`;

    qChapterBadge.textContent = q.chapter_number ? `Ch ${q.chapter_number}: ${q.chapter_title || ''}` : (q.chapter_title || 'Chapter');
    qDifficultyBadge.textContent = (q.difficulty || 'medium').toUpperCase();

    qTextEl.textContent = q.question_text;

    const currentSelectedOrig = activeAttempt.answers[q.id] || null;
    optionsListEl.innerHTML = q.shuffledOptions.map((opt, optIdx) => {
      const displayLetter = DISPLAY_LETTERS[optIdx];
      const isSelected = currentSelectedOrig === opt.origKey;
      return `
        <button type="button" class="quiz-option-btn ${isSelected ? 'selected' : ''}" data-orig-key="${opt.origKey}" role="radio" aria-checked="${isSelected}">
          <span class="quiz-option-letter">${displayLetter}</span>
          <span class="quiz-option-text">${UI.escapeHtml(opt.text)}</span>
        </button>
      `;
    }).join('');

    optionsListEl.querySelectorAll('.quiz-option-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activeAttempt.answers[q.id] = btn.dataset.origKey;
        renderActiveQuestion();
        renderPalette();
      });
    });

    prevBtn.disabled = idx === 0;
    if (idx === total - 1) {
      nextBtn.innerHTML = '<span>Review & Submit</span>';
    } else {
      nextBtn.innerHTML = '<span>Next &rarr;</span>';
    }

    UI.typesetMath(playView);
  }

  function renderPalette() {
    if (!activeAttempt) return;
    paletteGridEl.innerHTML = activeAttempt.questions.map((q, idx) => {
      const isCurrent = idx === activeAttempt.currentIndex;
      const isAnswered = !!activeAttempt.answers[q.id];
      const cls = isCurrent ? 'current' : (isAnswered ? 'answered' : 'unanswered');
      return `
        <button type="button" class="quiz-palette-btn ${cls}" data-q-idx="${idx}" aria-label="Go to question ${idx + 1}">
          ${idx + 1}
        </button>
      `;
    }).join('');

    paletteGridEl.querySelectorAll('.quiz-palette-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activeAttempt.currentIndex = parseInt(btn.dataset.qIdx, 10);
        renderActiveQuestion();
        renderPalette();
      });
    });
  }

  function openSubmitConfirmDialog() {
    if (!activeAttempt) return;
    const total = activeAttempt.questions.length;
    const answered = Object.values(activeAttempt.answers).filter(Boolean).length;
    const unanswered = total - answered;

    submitSummaryText.innerHTML = unanswered > 0
      ? `You have answered <strong>${answered}</strong> of <strong>${total}</strong> questions. <strong>${unanswered}</strong> question(s) are unanswered. Are you sure you want to submit?`
      : `You have answered all <strong>${total}</strong> questions. Ready to submit and view your score?`;

    submitDialog.showModal();
  }

  async function finalizeQuizSubmission() {
    if (!activeAttempt) return;
    confirmSubmitBtn.disabled = true;
    confirmSubmitBtn.textContent = 'Grading...';

    try {
      const answersPayload = activeAttempt.questions.map(q => ({
        question_id: q.id,
        selected_option: activeAttempt.answers[q.id] || null
      }));

      // Preserve shuffled display option mapping so review can show options accurately
      const shuffledLookup = {};
      activeAttempt.questions.forEach(q => {
        shuffledLookup[q.id] = q.shuffledOptions;
      });

      const graded = await DbService.submitQuizAttempt({
        attemptId: activeAttempt.attemptId,
        answers: answersPayload,
        guestToken: activeAttempt.guestToken
      });

      submitDialog.close();
      lastQuizResult = {
        ...graded,
        shuffledLookup
      };

      await renderResults(lastQuizResult);
      showView('results');
      await loadQuizHistory();
    } catch (err) {
      UI.showToast('Submission failed: ' + err.message, 'error');
    } finally {
      confirmSubmitBtn.disabled = false;
      confirmSubmitBtn.textContent = 'Yes, Submit Quiz';
    }
  }

  /* ==========================================================================
     3. Results & Detailed Answer Review
     ========================================================================== */
  async function renderResults(result) {
    const pct = Math.round(Number(result.percentage) || 0);
    resPctText.textContent = `${pct}%`;
    resScoreText.textContent = `${result.score} / ${result.total_questions}`;

    resStatTotal.textContent = result.total_questions;
    resStatCorrect.textContent = result.correct_count;
    resStatIncorrect.textContent = result.incorrect_count;
    resStatUnanswered.textContent = result.unanswered_count;

    if (pct >= 80) {
      resPerfBadge.textContent = 'Outstanding Performance';
      resPerfTitle.textContent = 'Excellent Work!';
      resPerfSubtitle.textContent = 'You have a strong grasp of these chapters. Keep up the momentum!';
    } else if (pct >= 50) {
      resPerfBadge.textContent = 'Good Effort';
      resPerfTitle.textContent = 'Solid Progress!';
      resPerfSubtitle.textContent = 'Review the missed explanations below and retry incorrect questions to master the chapter.';
    } else {
      resPerfBadge.textContent = 'Needs Revision';
      resPerfTitle.textContent = 'Keep Practicing!';
      resPerfSubtitle.textContent = 'Check your chapter notes and review every explanation below before retaking.';
    }

    const incorrectIds = (result.results || [])
      .filter(r => r.selected_option && !r.is_correct)
      .map(r => r.question_id);

    // Also include unanswered in retry if there were no wrong answers? Prompt says "Retry Incorrect Questions" -> incorrect or missed!
    const retryIds = (result.results || [])
      .filter(r => !r.is_correct)
      .map(r => r.question_id);

    resRetryIncorrectBtn.disabled = retryIds.length === 0;
    resRetryIncorrectBtn.dataset.retryCount = String(retryIds.length);
    resRetryIncorrectBtn.textContent = incorrectIds.length > 0
      ? `Retry Incorrect (${incorrectIds.length})`
      : (retryIds.length > 0 ? `Retry Missed (${retryIds.length})` : 'All Correct!');

    const optTextForKey = (item, key) => {
      if (!key) return null;
      return item[`option_${key.toLowerCase()}`] || '';
    };

    const currentUser = window.AuthService ? await AuthService.getCurrentUser() : null;
    const bookmarkedQIds = new Set(
      currentUser
        ? (await DbService.getQuizBookmarks(currentUser.id).catch(() => []))
            .filter(b => b.bookmark_type === 'question' && b.question_id)
            .map(b => b.question_id)
        : []
    );

    reviewListEl.innerHTML = (result.results || []).map((item, idx) => {
      const statusClass = item.is_correct
        ? 'review-correct'
        : (item.selected_option ? 'review-incorrect' : 'review-unanswered');
      const statusLabel = item.is_correct
        ? 'Correct'
        : (item.selected_option ? 'Incorrect' : 'Unanswered');
      const statusBadgeCls = item.is_correct
        ? 'badge-success'
        : (item.selected_option ? 'badge-danger' : 'badge-warning');
      const isBookmarkedQ = bookmarkedQIds.has(item.question_id);

      const optionsToShow = (result.shuffledLookup && result.shuffledLookup[item.question_id])
        ? result.shuffledLookup[item.question_id]
        : [
            { origKey: 'A', text: item.option_a },
            { origKey: 'B', text: item.option_b },
            { origKey: 'C', text: item.option_c },
            { origKey: 'D', text: item.option_d }
          ];

      const selectedText = optTextForKey(item, item.selected_option);
      const correctText = optTextForKey(item, item.correct_option);

      return `
        <article class="quiz-review-card ${statusClass}">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem;">
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span class="chapter-number-badge">Q${idx + 1}</span>
              ${item.chapter_number ? `<span class="badge badge-secondary">Ch ${item.chapter_number}: ${UI.escapeHtml(item.chapter_title || '')}</span>` : ''}
            </div>
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <button type="button" class="btn btn-sm ${isBookmarkedQ ? 'btn-primary' : 'btn-ghost'} review-bmk-q-btn" data-qid="${item.question_id}" title="${isBookmarkedQ ? 'Remove Question Bookmark' : 'Bookmark Question'}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="${isBookmarkedQ ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
                <span>${isBookmarkedQ ? 'Bookmarked' : 'Bookmark MCQ'}</span>
              </button>
              <span class="badge ${statusBadgeCls}">${statusLabel}</span>
            </div>
          </div>

          <div class="quiz-review-question">${UI.escapeHtml(item.question_text)}</div>

          <div class="quiz-review-options">
            ${optionsToShow.map((opt, optIdx) => {
              const isCorrectOpt = opt.origKey === item.correct_option;
              const isSelectedOpt = opt.origKey === item.selected_option;
              let optStateCls = '';
              if (isCorrectOpt) optStateCls = 'opt-correct';
              else if (isSelectedOpt && !isCorrectOpt) optStateCls = 'opt-wrong';

              return `
                <div class="quiz-review-opt ${optStateCls}">
                  <span class="quiz-option-letter">${DISPLAY_LETTERS[optIdx]}</span>
                  <span style="flex:1;">${UI.escapeHtml(opt.text)}</span>
                  ${isCorrectOpt ? '<span class="badge badge-success">Correct Answer</span>' : ''}
                  ${isSelectedOpt && !isCorrectOpt ? '<span class="badge badge-danger">Your Answer</span>' : ''}
                </div>
              `;
            }).join('')}
          </div>

          <div class="quiz-review-meta">
            <span><strong>Your Answer:</strong> ${selectedText ? UI.escapeHtml(selectedText) : '<em>Not answered</em>'}</span>
            <span><strong>Correct Answer:</strong> ${UI.escapeHtml(correctText || '')}</span>
          </div>

          ${item.explanation ? `
            <div class="quiz-explanation-box">
              <strong>Explanation:</strong>
              <div style="margin-top: 0.25rem;">${UI.escapeHtml(item.explanation)}</div>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');

    reviewListEl.querySelectorAll('.review-bmk-q-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!currentUser) {
          UI.showToast('Please log in to bookmark quiz questions.', 'warning');
          window.location.href = `auth.html?redirect=${encodeURIComponent(window.location.href)}`;
          return;
        }
        const qId = btn.dataset.qid;
        const item = (result.results || []).find(r => r.question_id === qId) || {};
        btn.disabled = true;
        try {
          const isAdded = await DbService.toggleQuizQuestionBookmark(currentUser.id, qId, {
            title: item.chapter_title ? `MCQ • ${item.chapter_title}` : 'Bookmarked MCQ',
            boardId: lastQuizConfig?.boardId || currentBoardId,
            classId: lastQuizConfig?.classId || currentClassId,
            subjectId: lastQuizConfig?.subjectId || subjectSelect.value || null,
            chapterIds: item.chapter_id ? [item.chapter_id] : (lastQuizConfig?.chapterIds || []),
            difficulty: item.difficulty || lastQuizConfig?.difficulty || 'mixed'
          });
          btn.className = `btn btn-sm ${isAdded ? 'btn-primary' : 'btn-ghost'} review-bmk-q-btn`;
          const svg = btn.querySelector('svg');
          const lbl = btn.querySelector('span');
          if (svg) svg.setAttribute('fill', isAdded ? 'currentColor' : 'none');
          if (lbl) lbl.textContent = isAdded ? 'Bookmarked' : 'Bookmark MCQ';
          UI.showToast(isAdded ? 'MCQ saved to Bookmarks!' : 'Question bookmark removed.', isAdded ? 'success' : 'info');
        } catch (err) {
          UI.showToast('Could not bookmark question: ' + err.message, 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

    UI.typesetMath(resultsView);
  }

  /* ==========================================================================
     4. Quiz Attempt History (Logged-in Students)
     ========================================================================== */
  async function loadQuizHistory() {
    const user = window.AuthService ? await AuthService.getCurrentUser() : null;
    if (!user) {
      historyCard.classList.add('hidden');
      guestNote.classList.remove('hidden');
      return;
    }

    guestNote.classList.add('hidden');
    try {
      const attempts = await DbService.getUserQuizAttempts(user.id);
      if (!attempts || !attempts.length) {
        historyCard.classList.add('hidden');
        return;
      }

      historyCard.classList.remove('hidden');
      historyList.innerHTML = attempts.map(a => `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 0.8rem 0.5rem; border-bottom: 1px solid var(--border-subtle); gap: 1rem; flex-wrap: wrap;">
          <div>
            <div style="font-weight: 600; font-size: 0.95rem;">${UI.escapeHtml(a.subjects?.name || 'Subject Quiz')}</div>
            <div style="font-size: 0.8rem; color: var(--text-muted);">
              Score: <strong>${a.score}/${a.question_count}</strong> (${Math.round(Number(a.percentage) || 0)}%) • ${UI.escapeHtml((a.difficulty || 'mixed').toUpperCase())} • ${new Date(a.submitted_at).toLocaleDateString()}
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-outline review-past-attempt-btn" data-attempt-id="${a.id}">
            Review Answers &rarr;
          </button>
        </div>
      `).join('');

      historyList.querySelectorAll('.review-past-attempt-btn').forEach(btn => {
        btn.addEventListener('click', () => openPastAttemptReview(btn.dataset.attemptId));
      });
    } catch (err) {
      console.warn('Could not load quiz history:', err);
    }
  }

  async function openPastAttemptReview(attemptId) {
    try {
      const review = await DbService.getQuizAttemptReview(attemptId);
      lastQuizConfig = {
        boardId: review.board_id,
        classId: review.class_id,
        subjectId: review.subject_id,
        subjectName: review.subject_name || 'Subject Quiz',
        chapterIds: review.selected_chapter_ids || [],
        questionCount: review.total_questions,
        difficulty: review.difficulty || 'mixed'
      };
      lastQuizResult = review;
      await renderResults(review);
      showView('results');
    } catch (err) {
      UI.showToast('Unable to open quiz review: ' + err.message, 'error');
    }
  }

  /* ==========================================================================
     5. Event Bindings
     ========================================================================== */
  subjectSelect.addEventListener('change', onSubjectChange);
  difficultySelect.addEventListener('change', onDifficultyChange);

  selectAllBtn.addEventListener('click', async () => {
    activeChapters.forEach(ch => selectedChapterIds.add(ch.id));
    renderChaptersGrid();
    renderSelectedChips();
    await updateQuestionAvailability();
  });

  clearChaptersBtn.addEventListener('click', async () => {
    selectedChapterIds.clear();
    renderChaptersGrid();
    renderSelectedChips();
    await updateQuestionAvailability();
  });

  countCards.forEach(card => {
    card.addEventListener('click', () => {
      if (card.disabled) return;
      const rawVal = card.dataset.count;
      selectedCount = rawVal === 'all' ? 'all' : parseInt(rawVal, 10);
      countCards.forEach(c => c.classList.toggle('active', c === card));
      const eff = resolveEffectiveCount();
      startQuizBtn.disabled = !(eff > 0 && availableQuestionCount >= eff);
    });
  });

  startQuizBtn.addEventListener('click', async () => {
    const eff = resolveEffectiveCount();
    if (!eff || availableQuestionCount < eff) return;
    await launchQuiz({
      boardId: currentBoardId,
      classId: currentClassId,
      subjectId: subjectSelect.value,
      chapterIds: Array.from(selectedChapterIds),
      questionCount: eff,
      difficulty: difficultySelect.value || 'mixed'
    });
  });

  prevBtn.addEventListener('click', () => {
    if (!activeAttempt || activeAttempt.currentIndex <= 0) return;
    activeAttempt.currentIndex--;
    renderActiveQuestion();
    renderPalette();
  });

  nextBtn.addEventListener('click', () => {
    if (!activeAttempt) return;
    if (activeAttempt.currentIndex < activeAttempt.questions.length - 1) {
      activeAttempt.currentIndex++;
      renderActiveQuestion();
      renderPalette();
    } else {
      openSubmitConfirmDialog();
    }
  });

  clearAnsBtn.addEventListener('click', () => {
    if (!activeAttempt) return;
    const q = activeAttempt.questions[activeAttempt.currentIndex];
    delete activeAttempt.answers[q.id];
    renderActiveQuestion();
    renderPalette();
  });

  openSubmitBtn.addEventListener('click', openSubmitConfirmDialog);
  closeSubmitDialogBtn.addEventListener('click', () => submitDialog.close());
  cancelSubmitBtn.addEventListener('click', () => submitDialog.close());
  confirmSubmitBtn.addEventListener('click', finalizeQuizSubmission);

  async function handleSaveQuizBookmark(cfg, btnEl) {
    const user = window.AuthService ? await AuthService.getCurrentUser() : null;
    if (!user) {
      UI.showToast('Please log in to bookmark quizzes.', 'warning');
      window.location.href = `auth.html?redirect=${encodeURIComponent(window.location.href)}`;
      return;
    }
    if (!cfg || !cfg.subjectId || !cfg.chapterIds || cfg.chapterIds.length === 0) {
      UI.showToast('Select a subject and at least one chapter first.', 'warning');
      return;
    }
    if (btnEl) btnEl.disabled = true;
    try {
      await DbService.saveQuizConfigBookmark(user.id, cfg);
      if (btnEl) {
        const lbl = btnEl.querySelector('span');
        if (lbl) lbl.textContent = 'Quiz Bookmarked';
        else btnEl.textContent = 'Quiz Bookmarked';
      }
      UI.showToast('Quiz saved to Bookmarks! Open it anytime from the Bookmarks tab.', 'success');
    } catch (err) {
      UI.showToast('Could not bookmark quiz: ' + err.message, 'error');
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  if (bookmarkQuizSetupBtn) {
    bookmarkQuizSetupBtn.addEventListener('click', async () => {
      const subObj = activeSubjects.find(s => s.id === subjectSelect.value);
      const countVal = resolveEffectiveCount() || (availableQuestionCount >= 10 ? 10 : availableQuestionCount);
      await handleSaveQuizBookmark({
        title: `${subObj ? subObj.name : 'Subject'} Quiz (${selectedChapterIds.size} Ch)`,
        boardId: currentBoardId,
        classId: currentClassId,
        subjectId: subjectSelect.value,
        chapterIds: Array.from(selectedChapterIds),
        difficulty: difficultySelect.value || 'mixed',
        questionCount: countVal
      }, bookmarkQuizSetupBtn);
    });
  }

  if (resBookmarkQuizBtn) {
    resBookmarkQuizBtn.addEventListener('click', async () => {
      if (!lastQuizConfig) return;
      await handleSaveQuizBookmark({
        title: `${lastQuizConfig.subjectName || 'Subject Quiz'} (${(lastQuizConfig.chapterIds || []).length} Ch)`,
        boardId: lastQuizConfig.boardId || currentBoardId,
        classId: lastQuizConfig.classId || currentClassId,
        subjectId: lastQuizConfig.subjectId,
        chapterIds: lastQuizConfig.chapterIds || [],
        difficulty: lastQuizConfig.difficulty || 'mixed',
        questionCount: lastQuizConfig.questionCount || 10
      }, resBookmarkQuizBtn);
    });
  }

  resReviewScrollBtn.addEventListener('click', () => {
    document.getElementById('quiz-review-section')?.scrollIntoView({ behavior: 'smooth' });
  });

  resRetryIncorrectBtn.addEventListener('click', async () => {
    if (!lastQuizResult || !lastQuizConfig) return;
    const retryIds = (lastQuizResult.results || []).filter(r => !r.is_correct).map(r => r.question_id);
    if (!retryIds.length) return;
    await launchQuiz({
      ...lastQuizConfig,
      questionCount: retryIds.length,
      retryQuestionIds: retryIds
    });
  });

  resRetakeBtn.addEventListener('click', async () => {
    if (!lastQuizConfig) return;
    await launchQuiz(lastQuizConfig);
  });

  resBackSetupBtn.addEventListener('click', async () => {
    activeAttempt = null;
    showView('setup');
    await updateQuestionAvailability();
  });

  // Initialize Setup or Direct Attempt Review / Bookmarked Quiz Preload from URL
  await initSetup();
  const params = new URLSearchParams(window.location.search);
  const reviewAttemptId = params.get('reviewAttemptId');
  if (reviewAttemptId) {
    await openPastAttemptReview(reviewAttemptId);
    return;
  }

  const preSubjectId = params.get('subjectId');
  const preDifficulty = params.get('difficulty');
  const preChapters = (params.get('chapterIds') || '').split(',').map(s => s.trim()).filter(Boolean);
  const preCount = parseInt(params.get('count') || '', 10);

  if (preDifficulty && difficultySelect) {
    difficultySelect.value = preDifficulty;
  }
  if (preSubjectId && subjectSelect && Array.from(subjectSelect.options).some(o => o.value === preSubjectId)) {
    subjectSelect.value = preSubjectId;
    await onSubjectChange();
    if (preChapters.length > 0) {
      const validIds = new Set(activeChapters.map(ch => ch.id));
      preChapters.forEach(cid => {
        if (validIds.has(cid)) selectedChapterIds.add(cid);
      });
      renderChaptersGrid();
      renderSelectedChips();
      await updateQuestionAvailability();
      if (params.get('count') === 'all' && availableQuestionCount > 0) {
        selectedCount = 'all';
        countCards.forEach(c => c.classList.toggle('active', c.dataset.count === 'all' && !c.disabled));
        startQuizBtn.disabled = false;
      } else if ([5, 10, 20].includes(preCount) && availableQuestionCount >= preCount) {
        selectedCount = preCount;
        countCards.forEach(c => c.classList.toggle('active', parseInt(c.dataset.count, 10) === selectedCount && !c.disabled));
        startQuizBtn.disabled = !(selectedCount && availableQuestionCount >= selectedCount);
      } else if (preCount > 0 && availableQuestionCount >= preCount) {
        selectedCount = 'all';
        countCards.forEach(c => c.classList.toggle('active', c.dataset.count === 'all' && !c.disabled));
        startQuizBtn.disabled = false;
      }
    }
  }
});
