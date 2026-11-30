/**
 * BoardsBuddy - Textbooks Page Controller
 */

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('textbooks');

  const container = document.getElementById('textbooks-container');
  const loading = document.getElementById('textbooks-loading');
  const subjectDropdown = document.getElementById('textbooks-subject-dropdown');
  const countBadge = document.getElementById('textbooks-count-badge');

  if (loading) UI.renderSkeletonCards(loading, 6);

  try {
    const [ctx, currentUser] = await Promise.all([
      DbService.getActiveSelectionContext(),
      window.AuthService ? AuthService.getCurrentUser() : Promise.resolve(null)
    ]);
    const [subjects, allResources, bookmarks] = await Promise.all([
      DbService.getSubjects(ctx.boardId, ctx.classId),
      DbService.getResources({ type: 'textbook', boardId: ctx.boardId, classId: ctx.classId }),
      currentUser ? DbService.getBookmarks(currentUser.id).catch(() => []) : Promise.resolve([])
    ]);
    const bookmarkedIds = new Set((bookmarks || []).map(b => b.resource_id));

    if (subjectDropdown) {
      (subjects || []).forEach(sub => {
        const opt = document.createElement('option');
        opt.value = sub.id;
        opt.textContent = sub.name;
        subjectDropdown.appendChild(opt);
      });

      const urlParams = new URLSearchParams(window.location.search);
      const paramSubId = urlParams.get('subjectId') || urlParams.get('subject');
      if (paramSubId) {
        const matched = (subjects || []).find(s => s.id === paramSubId || s.code === paramSubId);
        if (matched) subjectDropdown.value = matched.id;
      }
    }

    loading.classList.add('hidden');
    container.classList.remove('hidden');

    const gradients = [
      'linear-gradient(135deg, #4338ca, #6366f1)',
      'linear-gradient(135deg, #0e7490, #06b6d4)',
      'linear-gradient(135deg, #1d4ed8, #3b82f6)',
      'linear-gradient(135deg, #047857, #10b981)'
    ];

    function renderTextbooks(selectedSubjectId = '') {
      const resources = selectedSubjectId
        ? (allResources || []).filter(tb => tb.subject_id === selectedSubjectId)
        : (allResources || []);

      if (countBadge) {
        countBadge.textContent = `Showing ${resources.length} textbook${resources.length === 1 ? '' : 's'}`;
      }

      if (!resources.length) {
        const isFiltered = Boolean(selectedSubjectId);
        container.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; padding: 3rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
            <h3 style="margin-bottom: 0.5rem;">${isFiltered ? 'No Textbooks for Selected Subject' : 'Coming Soon'}</h3>
            <p class="text-muted" style="margin-bottom: 1.25rem;">${isFiltered ? 'No textbooks are uploaded for this subject yet. Choose another subject or view all subjects.' : 'Study materials for this board and class are coming soon.'}</p>
            ${isFiltered
              ? '<button type="button" id="reset-textbook-subject-btn" class="btn btn-sm btn-primary">Show All Subjects</button>'
              : '<a href="select.html" class="btn btn-sm btn-primary">Switch Board / Class</a>'}
          </div>
        `;
        document.getElementById('reset-textbook-subject-btn')?.addEventListener('click', () => {
          if (subjectDropdown) subjectDropdown.value = '';
          renderTextbooks('');
        });
        return;
      }

      container.innerHTML = resources.map((tb, idx) => {
        const subject = subjects.find(s => s.id === tb.subject_id) || { name: 'Subject', code: 'SUB' };
        const coverGradient = gradients[idx % gradients.length];
        const viewerUrl = `viewer.html?resourceId=${encodeURIComponent(tb.id)}&type=textbook`;
        const hasDownload = Boolean((tb.file_url || tb.external_url || (tb.storage_bucket && tb.storage_path)) && tb.allow_download !== false);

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
                ${hasDownload ? `
                  <button type="button" class="btn btn-secondary btn-icon-only textbook-dl-btn" data-resource-id="${UI.escapeHtml(tb.id)}" title="Download PDF" aria-label="Download Textbook">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  </button>
                ` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');

      container.querySelectorAll('.textbook-dl-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const resId = btn.dataset.resourceId;
          const tb = resources.find(item => item.id === resId);
          if (!tb) return;
          btn.disabled = true;
          try {
            if (window.StorageService?.downloadResourcePdf) {
              await window.StorageService.downloadResourcePdf(tb);
            } else {
              const safeUrl = UI.safeHttpUrl(tb.file_url || tb.external_url);
              if (!safeUrl) throw new Error('No downloadable file URL configured.');
              window.open(safeUrl, '_blank', 'noopener,noreferrer');
            }
          } catch (err) {
            UI.showToast('Download failed: ' + err.message, 'error');
          } finally {
            btn.disabled = false;
          }
        });
      });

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
    }

    subjectDropdown?.addEventListener('change', () => {
      renderTextbooks(subjectDropdown.value);
    });

    renderTextbooks(subjectDropdown?.value || '');
  } catch (err) {
    console.error('Error loading textbooks:', err);
    loading.innerHTML = `<div class="form-error">Failed to load textbooks: ${UI.escapeHtml(err.message)}</div>`;
  }
});
