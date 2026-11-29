/**
 * BoardsBuddy - Bookmarks Page Controller
 * Displays all bookmarked PDFs/study materials and bookmarked Quizzes/MCQ questions.
 */

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('bookmarks');

  const isAuthed = await AuthService.requireUserAuth({
    message: 'Please log in or create an account to view your bookmarked PDFs and quizzes.'
  });
  if (!isAuthed) return;

  const user = await AuthService.getCurrentUser();
  if (!user) return;

  const loadingEl = document.getElementById('bookmarks-loading');
  const contentEl = document.getElementById('bookmarks-content');
  const pdfSection = document.getElementById('bookmarked-pdfs-section');
  const quizSection = document.getElementById('bookmarked-quizzes-section');
  const pdfGrid = document.getElementById('bookmarked-pdfs-grid');
  const quizGrid = document.getElementById('bookmarked-quizzes-grid');

  const countAllEl = document.getElementById('bmk-count-all');
  const countPdfsEl = document.getElementById('bmk-count-pdfs');
  const countQuizzesEl = document.getElementById('bmk-count-quizzes');
  const pdfBadge = document.getElementById('pdf-bookmarks-badge');
  const quizBadge = document.getElementById('quiz-bookmarks-badge');

  let resourceBookmarks = [];
  let quizBookmarks = [];
  let activeFilter = 'all';

  async function loadAllBookmarks() {
    try {
      const [rawResBookmarks, rawQuizBookmarks] = await Promise.all([
        DbService.getBookmarks(user.id),
        DbService.getQuizBookmarks(user.id).catch(() => [])
      ]);

      // Resolve any rows missing nested resource gracefully without letting one failure break the list
      const resolvedRes = await Promise.all(
        (rawResBookmarks || []).map(async (b) => {
          if (b.resources) return { ...b, resource: b.resources };
          try {
            const res = await DbService.getResourceById(b.resource_id);
            return res ? { ...b, resource: res } : null;
          } catch (_) {
            return null;
          }
        })
      );

      resourceBookmarks = resolvedRes.filter(Boolean);
      quizBookmarks = rawQuizBookmarks || [];

      loadingEl.classList.add('hidden');
      contentEl.classList.remove('hidden');

      renderAll();
    } catch (err) {
      console.error('Failed to load bookmarks:', err);
      loadingEl.innerHTML = `<div class="form-error">Could not load bookmarks: ${UI.escapeHtml(err.message)}</div>`;
    }
  }

  function renderAll() {
    countPdfsEl.textContent = resourceBookmarks.length;
    countQuizzesEl.textContent = quizBookmarks.length;
    countAllEl.textContent = resourceBookmarks.length + quizBookmarks.length;

    pdfBadge.textContent = `${resourceBookmarks.length} Saved`;
    quizBadge.textContent = `${quizBookmarks.length} Saved`;

    pdfSection.classList.toggle('hidden', activeFilter === 'quizzes');
    quizSection.classList.toggle('hidden', activeFilter === 'pdfs');

    // Render PDF & Study Resource Bookmarks
    if (!resourceBookmarks.length) {
      pdfGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 2.25rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
          <p class="text-muted" style="margin-bottom: 0.85rem;">No bookmarked PDFs or study materials yet. Open any textbook, note, or PYQ and click <strong>Bookmark</strong>.</p>
          <a href="textbooks.html" class="btn btn-sm btn-primary">Explore Textbooks</a>
        </div>
      `;
    } else {
      pdfGrid.innerHTML = resourceBookmarks.map(b => {
        const r = b.resource;
        const typeLabel = (r.type || 'resource').toUpperCase().replace(/_/g, ' ');
        const subName = r.subjects?.name || 'Study Resource';
        const chLabel = r.chapters ? ` • Ch ${r.chapters.chapter_number}: ${r.chapters.title}` : '';
        const viewerUrl = `viewer.html?resourceId=${encodeURIComponent(r.id)}&type=${encodeURIComponent(r.type || 'notes')}`;

        return `
          <div class="chapter-card" style="cursor: default;">
            <div class="chapter-card-header">
              <span class="badge badge-primary">${UI.escapeHtml(typeLabel)}</span>
              ${r.year ? `<span class="badge badge-secondary">${UI.escapeHtml(r.year)}</span>` : ''}
            </div>
            <h3>${UI.escapeHtml(r.title)}</h3>
            <p>${UI.escapeHtml(subName + chLabel)}</p>
            <div class="chapter-card-footer" style="gap: 0.5rem;">
              <a href="${viewerUrl}" class="btn btn-sm btn-primary" style="flex: 1;">Open ${r.file_url ? 'PDF' : 'Material'} &rarr;</a>
              <button type="button" class="btn btn-sm btn-ghost remove-res-bmk-btn" data-resource-id="${r.id}" title="Remove Bookmark">Remove</button>
            </div>
          </div>
        `;
      }).join('');

      pdfGrid.querySelectorAll('.remove-res-bmk-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await DbService.toggleBookmark(user.id, btn.dataset.resourceId);
            resourceBookmarks = resourceBookmarks.filter(b => b.resource_id !== btn.dataset.resourceId);
            UI.showToast('Removed from bookmarks.', 'info');
            renderAll();
          } catch (err) {
            UI.showToast('Could not remove bookmark: ' + err.message, 'error');
          }
        });
      });
    }

    // Render Bookmarked Quizzes & Questions
    if (!quizBookmarks.length) {
      quizGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 2.25rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
          <p class="text-muted" style="margin-bottom: 0.85rem;">No bookmarked quizzes or MCQs yet. Save any quiz or review question from the Quiz section.</p>
          <a href="quiz.html" class="btn btn-sm btn-primary">Open Quiz</a>
        </div>
      `;
    } else {
      quizGrid.innerHTML = quizBookmarks.map(qb => {
        if (qb.bookmark_type === 'question' && qb.question) {
          const q = qb.question;
          const correctText = q.correct_option ? q[`option_${q.correct_option.toLowerCase()}`] : null;
          return `
            <div class="chapter-card" style="cursor: default;">
              <div class="chapter-card-header">
                <span class="badge badge-warning">Bookmarked MCQ</span>
                <span class="badge badge-secondary">${UI.escapeHtml((q.difficulty || 'medium').toUpperCase())}</span>
              </div>
              <h3 style="font-size: 0.98rem;">${UI.escapeHtml(q.question_text)}</h3>
              <p style="font-size: 0.82rem;">
                ${UI.escapeHtml(qb.subject_name || 'Subject')}
                ${q.chapter_number ? ` • Ch ${q.chapter_number}: ${UI.escapeHtml(q.chapter_title || '')}` : ''}
              </p>
              ${correctText ? `
                <div class="quiz-explanation-box" style="margin-top: 0; margin-bottom: 0.85rem;">
                  <div><strong>Answer (${UI.escapeHtml(q.correct_option)}):</strong> ${UI.escapeHtml(correctText)}</div>
                  ${q.explanation ? `<div style="margin-top: 0.35rem;">${UI.escapeHtml(q.explanation)}</div>` : ''}
                </div>
              ` : ''}
              <div class="chapter-card-footer" style="gap: 0.5rem;">
                <a href="quiz.html?subjectId=${encodeURIComponent(qb.subject_id || '')}" class="btn btn-sm btn-outline" style="flex: 1;">Practice Subject Quiz &rarr;</a>
                <button type="button" class="btn btn-sm btn-ghost remove-quiz-bmk-btn" data-bmk-id="${qb.id}">Remove</button>
              </div>
            </div>
          `;
        }

        const chIdsParam = Array.isArray(qb.chapter_ids) && qb.chapter_ids.length ? qb.chapter_ids.join(',') : '';
        const quizUrl = `quiz.html?subjectId=${encodeURIComponent(qb.subject_id || '')}&chapterIds=${encodeURIComponent(chIdsParam)}&count=${encodeURIComponent(qb.question_count || 5)}&difficulty=${encodeURIComponent(qb.difficulty || 'mixed')}`;

        return `
          <div class="chapter-card" style="cursor: default;">
            <div class="chapter-card-header">
              <span class="badge badge-primary">Saved Quiz</span>
              <span class="badge badge-secondary">${qb.question_count || 5} Questions</span>
            </div>
            <h3>${UI.escapeHtml(qb.title || qb.subject_name || 'Chapter-Wise Quiz')}</h3>
            <p>${UI.escapeHtml(qb.subject_name || 'Subject')} • Difficulty: ${UI.escapeHtml((qb.difficulty || 'mixed').toUpperCase())}</p>
            <div class="chapter-card-footer" style="gap: 0.5rem;">
              <a href="${quizUrl}" class="btn btn-sm btn-primary" style="flex: 1;">Open Saved Quiz &rarr;</a>
              <button type="button" class="btn btn-sm btn-ghost remove-quiz-bmk-btn" data-bmk-id="${qb.id}">Remove</button>
            </div>
          </div>
        `;
      }).join('');

      quizGrid.querySelectorAll('.remove-quiz-bmk-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            await DbService.removeQuizBookmark(user.id, btn.dataset.bmkId);
            quizBookmarks = quizBookmarks.filter(b => b.id !== btn.dataset.bmkId);
            UI.showToast('Quiz bookmark removed.', 'info');
            renderAll();
          } catch (err) {
            UI.showToast('Could not remove quiz bookmark: ' + err.message, 'error');
          }
        });
      });

      UI.typesetMath(quizGrid);
    }
  }

  document.querySelectorAll('[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('active', b === btn));
      renderAll();
    });
  });

  await loadAllBookmarks();
});
