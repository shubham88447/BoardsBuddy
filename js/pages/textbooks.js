/**
 * BoardsBuddy - Textbooks Page Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('textbooks');

  const container = document.getElementById('textbooks-container');
  const loading = document.getElementById('textbooks-loading');

  try {
    const ctx = await DbService.getActiveSelectionContext();
    const [subjects, resources] = await Promise.all([
      DbService.getSubjects(ctx.boardId, ctx.classId),
      DbService.getResources({ type: 'textbook', boardId: ctx.boardId, classId: ctx.classId })
    ]);
    const currentUser = window.AuthService ? await AuthService.getCurrentUser() : null;
    const bookmarkedIds = new Set(
      currentUser ? (await DbService.getBookmarks(currentUser.id).catch(() => [])).map(b => b.resource_id) : []
    );

    loading.classList.add('hidden');
    container.classList.remove('hidden');

    if (!resources || resources.length === 0) {
      container.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 3rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
          <h3 style="margin-bottom: 0.5rem;">Coming Soon</h3>
          <p class="text-muted" style="margin-bottom: 1.25rem;">Study materials for this board and class are coming soon.</p>
          <a href="select.html" class="btn btn-sm btn-primary">Switch Board / Class</a>
        </div>
      `;
      return;
    }

    // Palette gradients for mock book covers
    const gradients = [
      'linear-gradient(135deg, #4338ca, #6366f1)',
      'linear-gradient(135deg, #0e7490, #06b6d4)',
      'linear-gradient(135deg, #1d4ed8, #3b82f6)',
      'linear-gradient(135deg, #047857, #10b981)'
    ];

    container.innerHTML = resources.map((tb, idx) => {
      const subject = subjects.find(s => s.id === tb.subject_id) || { name: 'Subject', code: 'SUB' };
      const coverGradient = gradients[idx % gradients.length];
      const viewerUrl = `viewer.html?resourceId=${encodeURIComponent(tb.id)}&type=textbook`;
      const safeFileUrl = UI.safeHttpUrl(tb.file_url);

      return `
        <div class="textbook-card">
          <div class="textbook-cover-wrapper">
            <div class="textbook-mock-book" style="background: ${coverGradient};">
              <div style="font-size: 0.7rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; opacity: 0.9;">
                ${UI.escapeHtml(ctx.boardName)}
              </div>
              <div style="font-size: 1rem; font-weight: 800; line-height: 1.25;">
                ${UI.escapeHtml(subject.name)}
              </div>
              <div style="font-size: 0.75rem; opacity: 0.85; font-weight: 600;">
                ${UI.escapeHtml(ctx.className)}
              </div>
            </div>
          </div>
          <div class="textbook-card-body">
            <div style="margin-bottom: 0.5rem;">
              <span class="badge badge-primary">${UI.escapeHtml(ctx.className)}</span>
            </div>
            <h3>${UI.escapeHtml(tb.title)}</h3>
            <p>${UI.escapeHtml(tb.description || 'Complete official textbook for board examinations.')}</p>
            <div style="display: flex; gap: 0.5rem; margin-top: auto;">
              <a href="${viewerUrl}" class="btn btn-primary" style="flex: 1;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                <span>Open Textbook</span>
              </a>
              <button type="button" class="btn ${bookmarkedIds.has(tb.id) ? 'btn-primary' : 'btn-secondary'} btn-icon-only textbook-bmk-btn" data-resource-id="${UI.escapeHtml(tb.id)}" title="${bookmarkedIds.has(tb.id) ? 'Remove Bookmark' : 'Bookmark PDF'}" aria-label="Bookmark Textbook">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="${bookmarkedIds.has(tb.id) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              </button>
              ${safeFileUrl && tb.allow_download !== false ? `
                <a href="${UI.escapeHtml(safeFileUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-icon-only" title="Open Source / Download PDF">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                </a>
              ` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.textbook-bmk-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!currentUser) {
          UI.showToast('Please log in to bookmark PDFs.', 'warning');
          window.location.href = `auth.html?redirect=${encodeURIComponent(window.location.href)}`;
          return;
        }
        const resId = btn.dataset.resourceId;
        btn.disabled = true;
        try {
          const isAdded = await DbService.toggleBookmark(currentUser.id, resId);
          if (isAdded) bookmarkedIds.add(resId);
          else bookmarkedIds.delete(resId);
          btn.className = `btn ${isAdded ? 'btn-primary' : 'btn-secondary'} btn-icon-only textbook-bmk-btn`;
          btn.title = isAdded ? 'Remove Bookmark' : 'Bookmark PDF';
          const svg = btn.querySelector('svg');
          if (svg) svg.setAttribute('fill', isAdded ? 'currentColor' : 'none');
          UI.showToast(isAdded ? 'PDF bookmarked! View it anytime in Bookmarks.' : 'Bookmark removed.', isAdded ? 'success' : 'info');
        } catch (err) {
          UI.showToast('Could not update bookmark: ' + err.message, 'error');
        } finally {
          btn.disabled = false;
        }
      });
    });

  } catch (err) {
    console.error('Error loading textbooks:', err);
    loading.innerHTML = `<div class="form-error">Failed to load textbooks: ${UI.escapeHtml(err.message)}</div>`;
  }
});
