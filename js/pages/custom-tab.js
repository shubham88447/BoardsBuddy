/**
 * BoardsBuddy - Dynamic Custom Study Tab Controller (pages/custom-tab.html)
 * Renders resources for any admin-created study tab (?tab=<tab_key>).
 */
document.addEventListener('DOMContentLoaded', async () => {
  const urlParams = new URLSearchParams(window.location.search);
  const tabKey = String(urlParams.get('tab') || '').trim().toLowerCase();

  UI.renderStudyNav(tabKey);

  const crumbEl = document.getElementById('custom-tab-crumb');
  const headingEl = document.getElementById('custom-tab-heading');
  const subheadingEl = document.getElementById('custom-tab-subheading');
  const filterBarEl = document.getElementById('custom-tab-filter-bar');
  const subjectDropdown = document.getElementById('custom-tab-subject-dropdown');
  const countBadge = document.getElementById('custom-tab-count-badge');
  const loadingEl = document.getElementById('custom-tab-loading');
  const containerEl = document.getElementById('custom-tab-container');

  if (loadingEl) UI.renderSkeletonCards(loadingEl, 6);

  try {
    const allTabs = await DbService.getStudyTabs({ visibleOnly: false });
    const tabConfig = (allTabs || []).find(t => t.tab_key === tabKey && t.is_visible !== false);

    if (!tabConfig) {
      if (loadingEl) loadingEl.classList.add('hidden');
      if (filterBarEl) filterBarEl.classList.add('hidden');
      if (containerEl) {
        containerEl.classList.remove('hidden');
        containerEl.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; padding: 3rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
            <h3 style="margin-bottom: 0.5rem;">Section Unavailable</h3>
            <p class="text-muted" style="margin-bottom: 1.25rem;">This study tab is currently hidden or not configured.</p>
            <a href="textbooks.html" class="btn btn-sm btn-primary">Browse Study Materials</a>
          </div>
        `;
      }
      return;
    }

    document.title = `${tabConfig.label} — BoardsBuddy`;
    if (crumbEl) crumbEl.textContent = tabConfig.label;
    if (headingEl) headingEl.textContent = tabConfig.label;
    if (subheadingEl) {
      subheadingEl.textContent = `Browse published ${tabConfig.label} materials organized by board, class, and subject.`;
    }

    if (tabConfig.requires_auth !== false) {
      const isAuthed = await AuthService.requireUserAuth({
        message: 'Please log in or create an account to access this content.'
      });
      if (!isAuthed) return;
    }

    const resourceType = tabConfig.resource_type || tabKey.replace(/-/g, '_');

    const [ctx, currentUser] = await Promise.all([
      DbService.getActiveSelectionContext(),
      window.AuthService ? AuthService.getCurrentUser() : Promise.resolve(null)
    ]);

    const [subjects, allResources, bookmarks] = await Promise.all([
      DbService.getSubjects(ctx.boardId, ctx.classId),
      DbService.getResources({ type: resourceType, boardId: ctx.boardId, classId: ctx.classId }),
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

      const paramSubId = urlParams.get('subjectId') || urlParams.get('subject');
      if (paramSubId) {
        const matched = (subjects || []).find(s => s.id === paramSubId || s.code === paramSubId);
        if (matched) subjectDropdown.value = matched.id;
      }
    }

    if (loadingEl) loadingEl.classList.add('hidden');
    if (containerEl) containerEl.classList.remove('hidden');

    function renderResources(selectedSubjectId = '') {
      const filtered = selectedSubjectId
        ? (allResources || []).filter(r => r.subject_id === selectedSubjectId)
        : (allResources || []);

      if (countBadge) {
        countBadge.textContent = `Showing ${filtered.length} resource${filtered.length === 1 ? '' : 's'}`;
      }

      if (!filtered.length) {
        containerEl.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; padding: 3rem; background: var(--bg-surface); border: 1px dashed var(--border-default); border-radius: var(--radius-lg);">
            <h3 style="margin-bottom: 0.5rem;">No ${UI.escapeHtml(tabConfig.label)} Uploaded Yet</h3>
            <p class="text-muted" style="margin-bottom: 1.25rem;">Resources for this section will appear here once published by an administrator.</p>
            ${selectedSubjectId
              ? '<button type="button" id="reset-custom-subject-btn" class="btn btn-sm btn-primary">Show All Subjects</button>'
              : '<a href="select.html" class="btn btn-sm btn-primary">Switch Board / Class</a>'}
          </div>
        `;
        document.getElementById('reset-custom-subject-btn')?.addEventListener('click', () => {
          if (subjectDropdown) subjectDropdown.value = '';
          renderResources('');
        });
        return;
      }

      containerEl.innerHTML = filtered.map(res => {
        const subject = subjects.find(s => s.id === res.subject_id) || res.subjects || { name: 'Subject' };
        const viewerUrl = `viewer.html?resourceId=${encodeURIComponent(res.id)}&type=${encodeURIComponent(resourceType)}`;
        const isBookmarked = bookmarkedIds.has(res.id);
        const chapterTag = res.chapters?.chapter_number
          ? `Ch. ${res.chapters.chapter_number}`
          : (res.year ? `Exam ${res.year}` : tabConfig.label);

        return `
          <div class="chapter-card" style="cursor: default;">
            <div class="chapter-card-header">
              <span class="chapter-number-badge">${UI.escapeHtml(subject.name || 'Subject')}</span>
              <span class="badge badge-secondary">${UI.escapeHtml(chapterTag)}</span>
            </div>
            <h3>${UI.escapeHtml(res.title)}</h3>
            <p>${UI.escapeHtml(res.description || 'Verified study resource aligned with board exam syllabus.')}</p>
            <div class="chapter-card-footer" style="gap: 0.5rem;">
              <a href="${viewerUrl}" class="btn btn-sm btn-primary" style="flex: 1;">View Resource &rarr;</a>
              ${res.file_url && res.allow_download !== false ? `
                <button type="button" class="btn btn-sm btn-secondary download-custom-btn" data-res-id="${UI.escapeHtml(res.id)}" title="Download PDF">
                  Download
                </button>
              ` : ''}
              <button type="button" class="btn btn-sm btn-outline bookmark-custom-btn" data-res-id="${UI.escapeHtml(res.id)}" title="${isBookmarked ? 'Remove Bookmark' : 'Bookmark'}" aria-pressed="${isBookmarked}">
                ${isBookmarked ? '★' : '☆'}
              </button>
            </div>
          </div>
        `;
      }).join('');
    }

    containerEl.addEventListener('click', async (e) => {
      const bmkBtn = e.target.closest('.bookmark-custom-btn');
      if (bmkBtn) {
        const resId = bmkBtn.getAttribute('data-res-id');
        if (!currentUser) {
          window.location.href = `auth.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
          return;
        }
        try {
          const added = await DbService.toggleBookmark(currentUser.id, resId);
          if (added) bookmarkedIds.add(resId);
          else bookmarkedIds.delete(resId);
          bmkBtn.textContent = added ? '★' : '☆';
          bmkBtn.setAttribute('aria-pressed', String(added));
          UI.showToast(added ? 'Added to Bookmarks' : 'Removed from Bookmarks', 'success');
        } catch (err) {
          UI.showToast(err.message || 'Could not update bookmark', 'error');
        }
        return;
      }

      const dlBtn = e.target.closest('.download-custom-btn');
      if (dlBtn) {
        const resId = dlBtn.getAttribute('data-res-id');
        const res = (allResources || []).find(item => item.id === resId);
        if (!res) return;
        dlBtn.disabled = true;
        try {
          await StorageService.downloadResourcePdf(res);
          UI.showToast('Download started.', 'success');
        } catch (err) {
          UI.showToast(err.message || 'Download failed.', 'error');
        } finally {
          dlBtn.disabled = false;
        }
      }
    });

    if (subjectDropdown) {
      subjectDropdown.addEventListener('change', (e) => {
        const val = e.target.value;
        const nextUrl = new URL(window.location);
        if (val) nextUrl.searchParams.set('subjectId', val);
        else nextUrl.searchParams.delete('subjectId');
        window.history.replaceState({}, '', nextUrl);
        renderResources(val);
      });
    }

    renderResources(subjectDropdown?.value || '');
  } catch (err) {
    console.error('Failed to load custom tab page:', err);
    if (loadingEl) loadingEl.classList.add('hidden');
    if (containerEl) {
      containerEl.classList.remove('hidden');
      containerEl.innerHTML = `<div class="form-error" style="grid-column: 1/-1; text-align: center; padding: 2rem;">Error loading resources: ${UI.escapeHtml(err.message)}</div>`;
    }
  }
});
