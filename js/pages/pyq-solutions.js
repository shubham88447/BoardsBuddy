/**
 * BoardsBuddy - PYQ Solutions Page Controller
 * Displays step-by-step solved board questions with Student Auth Guard
 */

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('pyq-solutions');

  // Enforce Student Authentication
  const isAuthed = await AuthService.requireUserAuth({
    message: 'Please log in or create an account to access this content.'
  });
  if (!isAuthed) return;

  const dropdown = document.getElementById('solutions-subject-dropdown');
  const promptBox = document.getElementById('solutions-unselected-prompt');
  const loading = document.getElementById('solutions-loading');
  const container = document.getElementById('solutions-container');

  try {
    const ctx = await DbService.getActiveSelectionContext();
    const subjects = await DbService.getSubjects(ctx.boardId, ctx.classId);

    dropdown.innerHTML = '<option value="">Choose a subject</option>';
    subjects.forEach(sub => {
      const opt = document.createElement('option');
      opt.value = sub.id;
      opt.textContent = sub.name;
      dropdown.appendChild(opt);
    });

    if (subjects.length === 0) {
      promptBox.innerHTML = `
        <div class="selection-card-header">
          <div class="icon-circle">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          </div>
          <h2>Coming Soon</h2>
          <p>Study materials for this board and class are coming soon.</p>
          <a href="select.html" class="btn btn-sm btn-primary" style="margin-top: 1rem;">Switch Board / Class</a>
        </div>
      `;
      promptBox.classList.remove('hidden');
      container.classList.add('hidden');
      return;
    }

    async function selectSubject(subjectId) {
      if (!subjectId) {
        promptBox.classList.remove('hidden');
        container.classList.add('hidden');
        dropdown.value = '';

        const url = new URL(window.location);
        url.searchParams.delete('subjectId');
        url.searchParams.delete('subject');
        window.history.replaceState({}, '', url);
        return;
      }

      dropdown.value = subjectId;
      promptBox.classList.add('hidden');
      container.classList.add('hidden');
      UI.renderSkeletonCards(loading, 6);
      loading.classList.remove('hidden');

      const url = new URL(window.location);
      url.searchParams.set('subjectId', subjectId);
      window.history.replaceState({}, '', url);
      localStorage.setItem(BOARDSBUDDY_CONFIG.STORAGE_KEYS.SELECTED_SUBJECT, subjectId);

      const [chapters, solutions] = await Promise.all([
        DbService.getChapters(subjectId),
        DbService.getResources({ type: 'pyq_solution', subjectId: subjectId })
      ]);

      loading.classList.add('hidden');
      container.classList.remove('hidden');

      if (!solutions || solutions.length === 0) {
        container.innerHTML = `
          <div style="text-align: center; padding: 3rem; background: var(--bg-surface); border-radius: var(--radius-lg); border: 1px dashed var(--border-default);">
            <p class="text-muted">No published solutions available for this subject yet. You can add step-by-step solutions via the Admin Panel.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = solutions.map(sol => {
        const chapter = chapters.find(c => c.id === sol.chapter_id);
        const viewerUrl = `viewer.html?resourceId=${encodeURIComponent(sol.id)}&type=pyq_solution`;

        return `
          <div class="solution-box" id="sol-${UI.escapeHtml(sol.id)}">
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; border-bottom: 1px solid var(--border-subtle); padding-bottom: 0.75rem;">
              <div>
                <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.4rem;">
                  <span class="badge badge-warning">Exam ${UI.escapeHtml(sol.year || 'Board')}</span>
                  ${chapter ? `<span class="badge badge-secondary">Ch ${UI.escapeHtml(chapter.chapter_number)}: ${UI.escapeHtml(chapter.title)}</span>` : ''}
                </div>
                <h3 style="font-size: 1.15rem; line-height: 1.35;">${UI.escapeHtml(sol.title)}</h3>
              </div>
              <a href="${viewerUrl}" class="btn btn-sm btn-outline" title="Open in dedicated viewer with chapter sidebar">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                <span>Full Viewer</span>
              </a>
            </div>

            <div style="line-height: 1.7; font-size: 0.95rem;">
              ${UI.formatContent(sol.content_text || sol.description || '')}
            </div>
          </div>
        `;
      }).join('');
    }

    dropdown.addEventListener('change', (e) => selectSubject(e.target.value));

    const urlParams = new URLSearchParams(window.location.search);
    const paramSubjectId = urlParams.get('subjectId');
    const paramSubjectCode = urlParams.get('subject');

    let initialSubjectId = null;
    if (paramSubjectId && subjects.some(s => s.id === paramSubjectId)) {
      initialSubjectId = paramSubjectId;
    } else if (paramSubjectCode) {
      const found = subjects.find(s => s.code.toLowerCase() === paramSubjectCode.toLowerCase());
      if (found) initialSubjectId = found.id;
    }

    if (initialSubjectId) {
      selectSubject(initialSubjectId);
    } else {
      dropdown.value = '';
      promptBox.classList.remove('hidden');
      container.classList.add('hidden');
    }

  } catch (err) {
    console.error('Error loading PYQ solutions:', err);
    loading.innerHTML = `<div class="form-error">Error: ${UI.escapeHtml(err.message)}</div>`;
  }
});
