/**
 * BoardsBuddy - PYQs (Previous-Year Papers) Page Controller
 * Manages Year-Wise Complete Question Papers (Wireframe 7)
 */

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('pyqs');

  // Enforce Student Authentication
  const isAuthed = await AuthService.requireUserAuth({
    message: 'Please log in or create an account to access this content.'
  });
  if (!isAuthed) return;

  const subjectFilter = document.getElementById('pyqs-subject-filter');
  const yearFilter = document.getElementById('pyqs-year-filter');
  const loading = document.getElementById('pyqs-loading');
  const container = document.getElementById('pyqs-container');
  const countBadge = document.getElementById('pyq-count-badge');

  try {
    if (loading) UI.renderSkeletonCards(loading, 6);
    const [ctx, currentUser] = await Promise.all([
      DbService.getActiveSelectionContext(),
      window.AuthService ? AuthService.getCurrentUser() : Promise.resolve(null)
    ]);
    const [subjects, bookmarks] = await Promise.all([
      DbService.getSubjects(ctx.boardId, ctx.classId),
      currentUser ? DbService.getBookmarks(currentUser.id).catch(() => []) : Promise.resolve([])
    ]);
    const bookmarkedIds = new Set((bookmarks || []).map(b => b.resource_id));

    subjects.forEach(sub => {
      const opt = document.createElement('option');
      opt.value = sub.id;
      opt.textContent = sub.name;
      subjectFilter.appendChild(opt);
    });

    // Check URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('subjectId')) subjectFilter.value = urlParams.get('subjectId');
    if (urlParams.get('year')) yearFilter.value = urlParams.get('year');

    async function loadPapers() {
      container.classList.add('hidden');
      UI.renderSkeletonCards(loading, 6);
      loading.classList.remove('hidden');

      const subjectId = subjectFilter.value || null;
      const year = yearFilter.value || null;

      const papers = await DbService.getResources({
        type: 'pyq',
        boardId: ctx.boardId,
        classId: ctx.classId,
        subjectId: subjectId,
        year: year
      });

      loading.classList.add('hidden');
      container.classList.remove('hidden');

      countBadge.textContent = `Showing ${papers.length} question paper${papers.length === 1 ? '' : 's'}`;

      if (!papers || papers.length === 0) {
        container.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; padding: 3rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
            <p class="text-muted">${subjects.length === 0 ? 'Study materials for this board and class are coming soon.' : 'No question papers found matching your filters. Try selecting another year or subject.'}</p>
            ${subjects.length === 0 ? '<a href="select.html" class="btn btn-sm btn-primary" style="margin-top: 1rem;">Switch Board / Class</a>' : ''}
          </div>
        `;
        return;
      }

      container.innerHTML = papers.map(paper => {
        const subject = subjects.find(s => s.id === paper.subject_id) || { name: 'Subject' };
        const viewerUrl = `viewer.html?resourceId=${encodeURIComponent(paper.id)}&type=pyq`;

        return `
          <div class="pyq-paper-card">
            <div class="pyq-paper-header">
              <span class="year-pill">Exam ${UI.escapeHtml(paper.year || 'Board')}</span>
              <span class="badge badge-primary">Marks: ${UI.escapeHtml(paper.marks || 40)}</span>
            </div>
            <div style="font-size: 0.8rem; font-weight: 600; color: var(--primary-600); margin-bottom: 0.35rem;">
              ${UI.escapeHtml(subject.name)}
            </div>
            <h3>${UI.escapeHtml(paper.title)}</h3>
            <p style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 1rem; flex: 1;">
              ${UI.escapeHtml(paper.description || 'Complete official board paper with all sections.')}
            </p>
            <div class="pyq-actions">
              <a href="${viewerUrl}" class="btn btn-primary" style="flex: 1;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                <span>Open Paper</span>
              </a>
              <button type="button" class="btn ${bookmarkedIds.has(paper.id) ? 'btn-primary' : 'btn-secondary'} btn-icon-only pyq-bmk-btn" data-resource-id="${UI.escapeHtml(paper.id)}" title="${bookmarkedIds.has(paper.id) ? 'Remove Bookmark' : 'Bookmark Paper'}" aria-label="Bookmark Question Paper">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="${bookmarkedIds.has(paper.id) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              </button>
              ${(paper.file_url || paper.storage_path) && paper.allow_download !== false ? `
                <button type="button" class="btn btn-secondary btn-icon-only pyq-download-btn" data-resource-id="${UI.escapeHtml(paper.id)}" title="Download PDF" aria-label="Download Question Paper PDF">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                </button>
              ` : ''}
            </div>
          </div>
        `;
      }).join('');

      container.querySelectorAll('.pyq-download-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const resId = btn.dataset.resourceId;
          const paper = papers.find(p => p.id === resId);
          if (!paper || !window.StorageService?.downloadResourcePdf) return;
          btn.disabled = true;
          try {
            await StorageService.downloadResourcePdf(paper);
          } catch (err) {
            UI.showToast('Download failed: ' + err.message, 'error');
          } finally {
            btn.disabled = false;
          }
        });
      });

      container.querySelectorAll('.pyq-bmk-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!currentUser) {
            UI.showToast('Please log in to bookmark question papers.', 'warning');
            window.location.href = `auth.html?redirect=${encodeURIComponent(window.location.href)}`;
            return;
          }
          const resId = btn.dataset.resourceId;
          btn.disabled = true;
          try {
            const isAdded = await DbService.toggleBookmark(currentUser.id, resId);
            if (isAdded) bookmarkedIds.add(resId);
            else bookmarkedIds.delete(resId);
            btn.className = `btn ${isAdded ? 'btn-primary' : 'btn-secondary'} btn-icon-only pyq-bmk-btn`;
            btn.title = isAdded ? 'Remove Bookmark' : 'Bookmark Paper';
            const svg = btn.querySelector('svg');
            if (svg) svg.setAttribute('fill', isAdded ? 'currentColor' : 'none');
            UI.showToast(isAdded ? 'Paper bookmarked! View it anytime in Bookmarks.' : 'Bookmark removed.', isAdded ? 'success' : 'info');
          } catch (err) {
            UI.showToast('Could not update bookmark: ' + err.message, 'error');
          } finally {
            btn.disabled = false;
          }
        });
      });
    }

    subjectFilter.addEventListener('change', loadPapers);
    yearFilter.addEventListener('change', loadPapers);

    loadPapers();

  } catch (err) {
    console.error('Error loading PYQs:', err);
    loading.innerHTML = `<div class="form-error">Error: ${UI.escapeHtml(err.message)}</div>`;
  }
});
