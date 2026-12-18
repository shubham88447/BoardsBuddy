/**
 * BoardsBuddy - Animated Concepts Student Controller (pages/animated-concepts.html)
 * Handles board/class/subject/chapter filters, concept search, lazy thumbnails,
 * HTML5 VideoPlayer playback, resume progress tracking, captions, transcripts,
 * related notes/PYQs, and chapter practice questions.
 */
document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('animated-concepts');

  const isAuthed = await AuthService.requireUserAuth({
    message: 'Please log in or create an account to watch Animated Concepts video lessons.'
  });
  if (!isAuthed) return;

  const user = await AuthService.getCurrentUser();
  if (!user) return;

  const browseView = document.getElementById('ac-browse-view');
  const lessonView = document.getElementById('ac-lesson-view');

  const boardFilter = document.getElementById('ac-board-filter');
  const classFilter = document.getElementById('ac-class-filter');
  const subjectFilter = document.getElementById('ac-subject-filter');
  const chapterFilter = document.getElementById('ac-chapter-filter');
  const difficultyFilter = document.getElementById('ac-difficulty-filter');
  const progressFilter = document.getElementById('ac-progress-filter');
  const searchInput = document.getElementById('ac-search-input');

  const resumeSection = document.getElementById('ac-resume-section');
  const resumeStrip = document.getElementById('ac-resume-strip');
  const loadingState = document.getElementById('ac-loading-state');
  const emptyState = document.getElementById('ac-empty-state');
  const lessonsGrid = document.getElementById('ac-lessons-grid');
  const countBadge = document.getElementById('ac-lessons-count');
  const statTotal = document.getElementById('ac-stat-total');
  const statCompleted = document.getElementById('ac-stat-completed');

  const backBtn = document.getElementById('ac-back-btn');
  const playerMount = document.getElementById('ac-player-mount');
  const markCompleteBtn = document.getElementById('ac-mark-complete-btn');
  const completionPill = document.getElementById('ac-lesson-completion-pill');

  let boards = [];
  let classes = [];
  let subjects = [];
  let chapters = [];
  let allLessons = [];
  let progressMap = {};
  let activePlayer = null;
  let activeLesson = null;

  function formatDuration(sec) {
    return window.VideoPlayer ? window.VideoPlayer.formatTime(sec) : `${Math.floor((sec || 0) / 60)}m`;
  }

  async function initFilters() {
    const ctx = await DbService.getActiveSelectionContext();
    boards = await DbService.getBoards({ activeOnly: true });
    classes = await DbService.getClasses(null, { activeOnly: true });

    boardFilter.innerHTML = '<option value="">All Boards</option>' +
      boards.map(b => `<option value="${UI.escapeHtml(b.id)}">${UI.escapeHtml(b.name)}</option>`).join('');

    if (ctx?.boardId && boards.some(b => b.id === ctx.boardId)) {
      boardFilter.value = ctx.boardId;
    }

    syncClassOptions(ctx?.classId || '');
    await syncSubjectOptions();
  }

  function syncClassOptions(preferredClassId = '') {
    const bId = boardFilter.value;
    const filtered = bId ? classes.filter(c => c.board_id === bId) : classes;
    classFilter.innerHTML = '<option value="">All Classes</option>' +
      filtered.map(c => `<option value="${UI.escapeHtml(c.id)}">${UI.escapeHtml(c.name)}</option>`).join('');
    if (preferredClassId && filtered.some(c => c.id === preferredClassId)) {
      classFilter.value = preferredClassId;
    }
  }

  async function syncSubjectOptions() {
    const bId = boardFilter.value || null;
    const cId = classFilter.value || null;
    subjects = await DbService.getSubjects(bId, cId);
    subjectFilter.innerHTML = '<option value="">All Subjects</option>' +
      (subjects || []).map(s => `<option value="${UI.escapeHtml(s.id)}">${UI.escapeHtml(s.name)}</option>`).join('');
    await syncChapterOptions();
  }

  async function syncChapterOptions() {
    const sId = subjectFilter.value || null;
    if (!sId) {
      chapters = [];
      chapterFilter.innerHTML = '<option value="">All Chapters</option>';
      return;
    }
    chapters = await DbService.getChapters(sId);
    chapterFilter.innerHTML = '<option value="">All Chapters</option>' +
      (chapters || []).map(ch => `<option value="${UI.escapeHtml(ch.id)}">Ch ${UI.escapeHtml(ch.chapter_number)}: ${UI.escapeHtml(ch.title)}</option>`).join('');
  }

  function renderLessonCard(lesson, isResumeVariant = false) {
    const prog = progressMap[lesson.id] || {};
    const pct = Math.min(100, Math.round(Number(prog.watched_pct) || 0));
    const isCompleted = Boolean(prog.is_completed);
    const hasResume = !isCompleted && Number(prog.last_position_sec) > 5;
    const safeThumb = lesson.thumbnail_url ? UI.safeHttpUrl(lesson.thumbnail_url, { allowBlob: false }) : '';
    const chapterText = lesson.chapters
      ? `Ch ${lesson.chapters.chapter_number}: ${lesson.chapters.title}`
      : 'Chapter Concept';

    const statusBadge = isCompleted
      ? '<span class="ac-status-pill is-done">Completed ✓</span>'
      : (hasResume ? `<span class="ac-status-pill is-resume">Resume ${formatDuration(prog.last_position_sec)}</span>` : '');

    return `
      <article class="ac-lesson-card">
        <div class="ac-card-thumb">
          ${safeThumb
            ? `<img src="${UI.escapeHtml(safeThumb)}" alt="${UI.escapeHtml(lesson.title)} thumbnail" loading="lazy">`
            : `<div class="ac-thumb-fallback">
                 <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2.5"/><polygon points="10 8 15.5 11 10 14 10 8" fill="currentColor" stroke="none"/></svg>
                 <span>${UI.escapeHtml(lesson.subjects?.name || 'Concept Animation')}</span>
               </div>`}
          ${statusBadge}
          <span class="ac-duration-pill">${UI.escapeHtml(formatDuration(lesson.duration_seconds || 0))}</span>
        </div>
        <div class="ac-card-progress-track">
          <div class="ac-card-progress-fill" style="width: ${isCompleted ? 100 : pct}%;"></div>
        </div>
        <header>
          <div class="ac-card-badges">
            <span class="badge ac-badge-navy">${UI.escapeHtml(lesson.language || 'English')}</span>
            <span class="badge ac-badge-teal">${UI.escapeHtml((lesson.difficulty || 'medium').toUpperCase())}</span>
            ${lesson.is_premium ? '<span class="badge badge-warning">Plus</span>' : ''}
          </div>
          <h3>${UI.escapeHtml(lesson.title)}</h3>
        </header>
        <div class="ac-card-content">
          <div class="ac-card-meta-line">${UI.escapeHtml(lesson.subjects?.name || '')} • ${UI.escapeHtml(chapterText)}</div>
          <p class="ac-card-desc">${UI.escapeHtml(lesson.description || 'Visual animated board concept lesson.')}</p>
        </div>
        <footer>
          <button type="button" class="btn btn-sm ${hasResume ? 'btn-primary' : 'btn-outline'} ac-open-lesson-btn" data-lesson-id="${UI.escapeHtml(lesson.id)}" style="flex: 1;">
            ${isResumeVariant || hasResume ? 'Resume Lesson &rarr;' : (isCompleted ? 'Rewatch Lesson &rarr;' : 'Watch Lesson &rarr;')}
          </button>
        </footer>
      </article>
    `;
  }

  function renderBrowseLists() {
    const query = (searchInput.value || '').trim().toLowerCase();
    const diffVal = difficultyFilter.value;
    const progVal = progressFilter.value;

    const filtered = allLessons.filter(l => {
      if (boardFilter.value && l.board_id !== boardFilter.value) return false;
      if (classFilter.value && l.class_id !== classFilter.value) return false;
      if (subjectFilter.value && l.subject_id !== subjectFilter.value) return false;
      if (chapterFilter.value && l.chapter_id !== chapterFilter.value) return false;
      if (diffVal && l.difficulty !== diffVal) return false;

      const prog = progressMap[l.id] || {};
      if (progVal === 'completed' && !prog.is_completed) return false;
      if (progVal === 'resume' && (prog.is_completed || !(Number(prog.last_position_sec) > 5))) return false;

      if (query) {
        const hay = `${l.title || ''} ${l.description || ''} ${l.textbook_page_refs || ''} ${l.chapters?.title || ''} ${l.subjects?.name || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const completedTotal = allLessons.filter(l => progressMap[l.id]?.is_completed).length;
    if (statTotal) statTotal.textContent = String(allLessons.length);
    if (statCompleted) statCompleted.textContent = String(completedTotal);

    // Continue Watching strip
    const resumeLessons = allLessons
      .filter(l => progressMap[l.id] && !progressMap[l.id].is_completed && Number(progressMap[l.id].last_position_sec) > 5)
      .sort((a, b) => new Date(progressMap[b.id].last_activity_at || 0) - new Date(progressMap[a.id].last_activity_at || 0))
      .slice(0, 3);

    if (resumeLessons.length > 0 && !query && !progVal) {
      resumeSection.classList.remove('hidden');
      resumeStrip.innerHTML = resumeLessons.map(l => renderLessonCard(l, true)).join('');
    } else {
      resumeSection.classList.add('hidden');
      resumeStrip.innerHTML = '';
    }

    loadingState.classList.add('hidden');
    countBadge.textContent = `${filtered.length} Lesson${filtered.length === 1 ? '' : 's'}`;

    if (!filtered.length) {
      lessonsGrid.classList.add('hidden');
      emptyState.classList.remove('hidden');
      emptyState.innerHTML = `
        <div class="selection-card-header">
          <h2>No Animated Lessons Match These Filters</h2>
          <p>Try clearing your search or choosing another subject/chapter. New animated concepts are published regularly.</p>
          <button type="button" id="ac-reset-filters-btn" class="btn btn-sm btn-primary" style="margin-top: 1rem;">Reset Filters</button>
        </div>
      `;
      document.getElementById('ac-reset-filters-btn')?.addEventListener('click', () => {
        subjectFilter.value = '';
        chapterFilter.value = '';
        difficultyFilter.value = '';
        progressFilter.value = '';
        searchInput.value = '';
        renderBrowseLists();
      });
      return;
    }

    emptyState.classList.add('hidden');
    lessonsGrid.classList.remove('hidden');
    lessonsGrid.innerHTML = filtered.map(l => renderLessonCard(l, false)).join('');
  }

  async function loadAllLessons() {
    UI.renderSkeletonCards(loadingState, 6);
    loadingState.classList.remove('hidden');
    lessonsGrid.classList.add('hidden');
    emptyState.classList.add('hidden');

    try {
      const [lessons, pMap] = await Promise.all([
        DbService.getVideoLessons({ publishedOnly: true }),
        DbService.getStudentVideoProgressMap(user.id).catch(() => ({}))
      ]);
      allLessons = Array.isArray(lessons) ? lessons : [];
      progressMap = pMap || {};
      renderBrowseLists();

      const urlParams = new URLSearchParams(window.location.search);
      const deepLessonId = urlParams.get('lessonId');
      if (deepLessonId) {
        await openLesson(deepLessonId);
      }
    } catch (err) {
      loadingState.classList.add('hidden');
      emptyState.classList.remove('hidden');
      emptyState.innerHTML = `<div class="form-error">Could not load animated lessons: ${UI.escapeHtml(err.message)}</div>`;
    }
  }

  function updateProgressAside(lesson, prog) {
    const pct = Math.min(100, Math.round(Number(prog?.watched_pct) || 0));
    const isCompleted = Boolean(prog?.is_completed);
    const threshold = Number(lesson?.completion_threshold_pct) || 90;

    if (completionPill) {
      completionPill.className = `badge ${isCompleted ? 'badge-success' : 'badge-secondary'}`;
      completionPill.textContent = isCompleted ? 'Completed ✓' : `${pct}% Watched`;
    }
    if (markCompleteBtn) {
      markCompleteBtn.textContent = isCompleted ? 'Completed ✓ (Unmark)' : 'Mark as Completed';
      markCompleteBtn.className = `btn btn-sm ${isCompleted ? 'btn-secondary' : 'btn-primary'}`;
    }
    document.getElementById('ac-aside-pct').textContent = `${pct}%`;
    document.getElementById('ac-aside-watched').textContent = formatDuration(prog?.total_watched_sec || 0);
    document.getElementById('ac-aside-threshold').textContent = `${threshold}% watched or manual mark`;
    document.getElementById('ac-aside-quiz').textContent = prog?.quiz_score !== null && prog?.quiz_score !== undefined
      ? `${Math.round(Number(prog.quiz_score))}%`
      : 'Not attempted';
    document.getElementById('ac-aside-last').textContent = prog?.last_activity_at
      ? new Date(prog.last_activity_at).toLocaleString()
      : 'Just now';
  }

  function renderTranscript(transcriptObj, query = '') {
    const body = document.getElementById('ac-transcript-body');
    if (!body) return;
    const cues = Array.isArray(transcriptObj?.cues_json) ? transcriptObj.cues_json : [];
    const text = String(transcriptObj?.transcript_text || '').trim();
    const q = query.trim().toLowerCase();

    if (cues.length > 0) {
      const filteredCues = q ? cues.filter(c => String(c.text || '').toLowerCase().includes(q)) : cues;
      if (!filteredCues.length) {
        body.innerHTML = '<p class="text-muted">No transcript lines match your search.</p>';
        return;
      }
      body.innerHTML = filteredCues.map(c => `
        <button type="button" class="ac-cue-btn" data-seek-sec="${Number(c.start_sec) || 0}">
          <span class="ac-cue-time">${UI.escapeHtml(formatDuration(c.start_sec || 0))}</span>
          <span>${UI.escapeHtml(c.text || '')}</span>
        </button>
      `).join('');
      return;
    }

    if (text) {
      body.innerHTML = `<div style="white-space: pre-wrap; line-height: 1.7; color: var(--text-secondary);">${UI.escapeHtml(text)}</div>`;
    } else {
      body.innerHTML = '<p class="text-muted">No transcript has been added for this lesson yet.</p>';
    }
  }

  async function renderRelatedAndPractice(detail) {
    const linksBox = document.getElementById('ac-related-links');
    const practiceBox = document.getElementById('ac-inline-practice-container');
    const fullQuizBtn = document.getElementById('ac-open-full-quiz-btn');

    const chapterId = detail.chapter_id;
    const subjectId = detail.subject_id;
    if (fullQuizBtn) {
      fullQuizBtn.href = `quiz.html?subjectId=${encodeURIComponent(subjectId || '')}&chapterIds=${encodeURIComponent(chapterId || '')}`;
    }

    const explicitLinks = Array.isArray(detail.resources) ? detail.resources : [];
    let resolvedLinks = [...explicitLinks];

    // Also auto-discover same-chapter Notes / Short Notes / PYQs when admin didn't manually attach links
    if (resolvedLinks.length === 0 && chapterId) {
      try {
        const chapterRes = await DbService.getResources({ chapterId, publishedOnly: true });
        resolvedLinks = (chapterRes || [])
          .filter(r => ['notes', 'short_notes', 'chapterwise_pyq', 'pyq_solution'].includes(r.type))
          .slice(0, 6)
          .map(r => ({
            link_type: r.type === 'chapterwise_pyq' ? 'pyq' : r.type,
            resource_id: r.id,
            title: r.title
          }));
      } catch (_) {}
    }

    if (linksBox) {
      if (!resolvedLinks.length) {
        linksBox.innerHTML = '<p class="text-muted">No linked notes or PYQs attached yet.</p>';
      } else {
        linksBox.innerHTML = resolvedLinks.map(item => {
          let href = '#';
          if (item.resource_id) {
            href = `viewer.html?resourceId=${encodeURIComponent(item.resource_id)}&type=${encodeURIComponent(item.link_type || 'notes')}`;
          } else if (item.link_type === 'quiz') {
            href = `quiz.html?subjectId=${encodeURIComponent(subjectId || '')}&chapterIds=${encodeURIComponent(item.quiz_chapter_id || chapterId || '')}`;
          } else if (item.url) {
            href = UI.safeHttpUrl(item.url, { allowBlob: false }) || '#';
          }
          const safeHref = UI.escapeHtml(href);
          const isExternal = /^https?:\/\//i.test(href);
          return `
            <div class="ac-resource-link-item">
              <div>
                <span class="badge badge-secondary" style="margin-right: 0.45rem;">${UI.escapeHtml((item.link_type || 'resource').toUpperCase().replace(/_/g, ' '))}</span>
                <strong>${UI.escapeHtml(item.title)}</strong>
              </div>
              <a href="${safeHref}" class="btn btn-sm btn-outline" ${isExternal ? 'target="_blank" rel="noopener noreferrer"' : ''}>Open &rarr;</a>
            </div>
          `;
        }).join('');
      }
    }

    if (practiceBox) {
      practiceBox.innerHTML = '<p class="text-muted">Checking chapter practice questions...</p>';
      try {
        const count = chapterId
          ? await DbService.getPublishedQuizCount({ boardId: detail.board_id, classId: detail.class_id, subjectId, chapterIds: [chapterId], difficulty: 'mixed' })
          : 0;
        if (!count) {
          practiceBox.innerHTML = '<p class="text-muted">No practice MCQs published for this chapter yet.</p>';
          return;
        }
        const qCount = Math.min(3, count);
        practiceBox.innerHTML = `
          <p style="font-size: 0.9rem; color: var(--text-secondary); margin-bottom: 0.75rem;">
            ${count} verified board MCQ${count === 1 ? '' : 's'} available for this chapter.
          </p>
          <button type="button" id="ac-start-quick-check-btn" class="btn btn-sm btn-primary">Start Quick ${qCount}-Question Check</button>
        `;
        document.getElementById('ac-start-quick-check-btn')?.addEventListener('click', async () => {
          practiceBox.innerHTML = '<p class="text-muted">Loading chapter questions...</p>';
          try {
            const attempt = await DbService.startQuizAttempt({
              boardId: detail.board_id,
              classId: detail.class_id,
              subjectId,
              chapterIds: [chapterId],
              questionCount: qCount,
              difficulty: 'mixed'
            });
            const qs = attempt?.questions || [];
            practiceBox.innerHTML = `
              <form id="ac-quick-quiz-form">
                ${qs.map((q, idx) => `
                  <div style="margin-bottom: 1rem;">
                    <div style="font-weight: 600; margin-bottom: 0.45rem;">Q${idx + 1}. ${UI.escapeHtml(q.question_text)}</div>
                    ${['A', 'B', 'C', 'D'].map(letter => `
                      <label class="ac-practice-opt">
                        <input type="radio" name="q_${UI.escapeHtml(q.id)}" value="${letter}">
                        <span><strong>${letter}.</strong> ${UI.escapeHtml(q['option_' + letter.toLowerCase()])}</span>
                      </label>
                    `).join('')}
                  </div>
                `).join('')}
                <button type="submit" class="btn btn-sm btn-primary">Submit Practice Check</button>
              </form>
            `;
            UI.typesetMath(practiceBox);
            document.getElementById('ac-quick-quiz-form')?.addEventListener('submit', async (ev) => {
              ev.preventDefault();
              const answers = qs.map(q => {
                const chosen = practiceBox.querySelector(`input[name="q_${CSS.escape(q.id)}"]:checked`)?.value || null;
                return { question_id: q.id, selected_option: chosen };
              });
              const result = await DbService.submitQuizAttempt({ attemptId: attempt.attempt_id, answers, guestToken: attempt.guest_token });
              const scorePct = Math.round(Number(result.percentage) || 0);
              const savedProg = await DbService.saveStudentVideoProgress({
                lessonId: detail.id,
                lastPositionSec: progressMap[detail.id]?.last_position_sec || 0,
                watchedPct: progressMap[detail.id]?.watched_pct || 0,
                quizScore: scorePct,
                userId: user.id
              });
              if (savedProg) progressMap[detail.id] = savedProg;
              updateProgressAside(detail, progressMap[detail.id]);

              practiceBox.innerHTML = `
                <div class="ac-formulas-box" style="margin-bottom: 0.85rem;">
                  <strong>Practice Score: ${result.correct_count}/${result.total_questions} (${scorePct}%)</strong>
                </div>
                ${(result.results || []).map((r, i) => `
                  <div style="margin-bottom: 0.75rem; font-size: 0.88rem; padding: 0.65rem; border-radius: var(--radius-md); border: 1px solid var(--border-subtle);">
                    <div><strong>Q${i + 1}:</strong> ${r.is_correct ? '<span style="color:var(--success-600);font-weight:700;">Correct ✓</span>' : `<span style="color:var(--danger-500);font-weight:700;">Incorrect (Answer: ${UI.escapeHtml(r.correct_option)})</span>`}</div>
                    ${r.explanation ? `<div class="text-muted" style="margin-top: 0.25rem;">${UI.escapeHtml(r.explanation)}</div>` : ''}
                  </div>
                `).join('')}
              `;
              UI.typesetMath(practiceBox);
            });
          } catch (qErr) {
            practiceBox.innerHTML = `<div class="form-error">${UI.escapeHtml(qErr.message)}</div>`;
          }
        });
      } catch (err) {
        practiceBox.innerHTML = `<div class="form-error">${UI.escapeHtml(err.message)}</div>`;
      }
    }
  }

  async function openLesson(lessonId) {
    try {
      const detail = await DbService.getVideoLessonDetail(lessonId);
      if (!detail) {
        UI.showToast('Video lesson could not be found or requires access.', 'warning');
        return;
      }
      activeLesson = detail;
      if (activePlayer) {
        activePlayer.destroy();
        activePlayer = null;
      }

      browseView.classList.add('hidden');
      lessonView.classList.remove('hidden');

      const u = new URL(window.location.href);
      u.searchParams.set('lessonId', lessonId);
      window.history.replaceState({}, '', u);

      // Metadata & Details
      const chBadge = detail.chapters ? `Ch ${detail.chapters.chapter_number}: ${detail.chapters.title}` : 'Concept Lesson';
      document.getElementById('ac-detail-badges').innerHTML = `
        <span class="badge ac-badge-navy">${UI.escapeHtml(detail.subjects?.name || 'Subject')}</span>
        <span class="badge badge-secondary">${UI.escapeHtml(chBadge)}</span>
        <span class="badge ac-badge-teal">${UI.escapeHtml(detail.language || 'English')}</span>
        <span class="badge badge-secondary">${UI.escapeHtml((detail.difficulty || 'medium').toUpperCase())}</span>
        <span class="badge badge-secondary">${UI.escapeHtml(formatDuration(detail.duration_seconds || 0))}</span>
      `;
      document.getElementById('ac-detail-title').textContent = detail.title;
      document.getElementById('ac-detail-desc').textContent = detail.description || '';

      const objs = Array.isArray(detail.learning_objectives) ? detail.learning_objectives : [];
      document.getElementById('ac-detail-objectives').innerHTML = objs.length
        ? objs.map(o => `<li>${UI.escapeHtml(o)}</li>`).join('')
        : '<li>Understand the core board concept visually and connect it to exam problems.</li>';

      const formulasEl = document.getElementById('ac-detail-formulas');
      formulasEl.innerHTML = detail.key_formulas_definitions
        ? UI.formatContent(detail.key_formulas_definitions)
        : '<span class="text-muted">No formulas attached to this lesson.</span>';
      UI.typesetMath(formulasEl);

      document.getElementById('ac-detail-refs').textContent = detail.textbook_page_refs || 'Aligned with official textbook chapter';

      renderTranscript(detail.transcript, '');
      await renderRelatedAndPractice(detail);

      const currentProg = progressMap[detail.id] || {};
      updateProgressAside(detail, currentProg);

      // Resolve playable video source (private signed URL or external HTTPS/HLS)
      let playableUrl = '';
      let streamType = detail.stream_type || 'mp4';
      try {
        const srcInfo = await StorageService.getVideoSource(detail);
        playableUrl = srcInfo.url;
        streamType = srcInfo.type;
      } catch (_) {
        playableUrl = '';
      }

      activePlayer = window.VideoPlayer.mount(playerMount, {
        title: detail.title,
        sourceUrl: playableUrl,
        streamType,
        posterUrl: detail.thumbnail_url || '',
        subtitles: detail.subtitles || [],
        resumePositionSec: Number(currentProg.last_position_sec) || 0,
        durationHintSec: Number(detail.duration_seconds) || 0,
        onProgressSave: async ({ positionSec, deltaWatchedSec, watchedPct, isNewView }) => {
          try {
            const saved = await DbService.saveStudentVideoProgress({
              lessonId: detail.id,
              lastPositionSec: positionSec,
              deltaWatchedSec,
              watchedPct,
              isNewView,
              userId: user.id
            });
            if (saved) {
              progressMap[detail.id] = saved;
              updateProgressAside(detail, saved);
            }
          } catch (_) {}
        }
      });

      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      UI.showToast('Unable to open lesson: ' + (err.message || 'Access denied'), 'error');
    }
  }

  // Event Wiring
  boardFilter.addEventListener('change', async () => {
    syncClassOptions();
    await syncSubjectOptions();
    renderBrowseLists();
  });
  classFilter.addEventListener('change', async () => {
    await syncSubjectOptions();
    renderBrowseLists();
  });
  subjectFilter.addEventListener('change', async () => {
    await syncChapterOptions();
    renderBrowseLists();
  });
  chapterFilter.addEventListener('change', renderBrowseLists);
  difficultyFilter.addEventListener('change', renderBrowseLists);
  progressFilter.addEventListener('change', renderBrowseLists);
  searchInput.addEventListener('input', renderBrowseLists);

  document.addEventListener('click', (e) => {
    const openBtn = e.target.closest('.ac-open-lesson-btn');
    if (openBtn) {
      openLesson(openBtn.getAttribute('data-lesson-id'));
      return;
    }

    const cueBtn = e.target.closest('.ac-cue-btn');
    if (cueBtn && activePlayer) {
      activePlayer.seekTo(Number(cueBtn.getAttribute('data-seek-sec') || 0));
      return;
    }

    const tabBtn = e.target.closest('[data-ac-tab]');
    if (tabBtn) {
      const targetTab = tabBtn.getAttribute('data-ac-tab');
      document.querySelectorAll('[data-ac-tab]').forEach(btn => {
        btn.setAttribute('aria-selected', btn === tabBtn ? 'true' : 'false');
      });
      ['overview', 'transcript', 'resources'].forEach(panel => {
        document.getElementById(`panel-${panel}`)?.classList.toggle('hidden', panel !== targetTab);
      });
    }
  });

  document.getElementById('ac-transcript-search')?.addEventListener('input', (e) => {
    if (activeLesson) renderTranscript(activeLesson.transcript, e.target.value || '');
  });

  markCompleteBtn?.addEventListener('click', async () => {
    if (!activeLesson) return;
    const prev = progressMap[activeLesson.id] || {};
    const nextManual = !Boolean(prev.is_completed);
    try {
      const saved = await DbService.saveStudentVideoProgress({
        lessonId: activeLesson.id,
        lastPositionSec: prev.last_position_sec || 0,
        watchedPct: nextManual ? 100 : Math.min(89, Number(prev.watched_pct || 0)),
        manualCompleted: nextManual,
        userId: user.id
      });
      if (saved) {
        progressMap[activeLesson.id] = saved;
        updateProgressAside(activeLesson, saved);
        UI.showToast(nextManual ? 'Lesson marked as completed!' : 'Completion mark removed.', 'success');
      }
    } catch (err) {
      UI.showToast('Could not update completion status: ' + err.message, 'error');
    }
  });

  backBtn?.addEventListener('click', () => {
    if (activePlayer) {
      activePlayer.destroy();
      activePlayer = null;
    }
    activeLesson = null;
    lessonView.classList.add('hidden');
    browseView.classList.remove('hidden');
    const u = new URL(window.location.href);
    u.searchParams.delete('lessonId');
    window.history.replaceState({}, '', u);
    renderBrowseLists();
  });

  await initFilters();
  await loadAllLessons();
});
