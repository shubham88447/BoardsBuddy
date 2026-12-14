/**
 * BoardsBuddy - Student Profile Page Controller (pages/profile.html)
 */
function renderAvatarElement(container, avatarUrl, displayName) {
  if (!container) return;
  const safeAvatarUrl = UI.safeHttpUrl(avatarUrl);
  const initialChar = (displayName || 'S').trim().charAt(0).toUpperCase() || 'S';

  container.innerHTML = '';
  if (safeAvatarUrl) {
    const img = document.createElement('img');
    img.src = safeAvatarUrl;
    img.alt = displayName || 'Student avatar';
    img.referrerPolicy = 'no-referrer';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;';
    img.addEventListener('error', () => {
      container.textContent = initialChar;
    });
    container.appendChild(img);
  } else {
    container.textContent = initialChar;
  }
}

function getProfileDisplayInfo(user) {
  const name = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Student';
  const avatarUrl = user?.user_metadata?.avatar_url || user?.user_metadata?.picture || null;
  return { name, avatarUrl };
}

function renderProfileHeader(user) {
  const { name, avatarUrl } = getProfileDisplayInfo(user);
  const nameEl = document.getElementById('profile-name');
  const emailEl = document.getElementById('profile-email');
  if (nameEl) nameEl.textContent = name;
  if (emailEl) emailEl.textContent = user?.email || '';
  renderAvatarElement(document.getElementById('profile-avatar-circle'), avatarUrl, name);
  return { name, avatarUrl };
}

function setupProfileEditModal(initialUser) {
  let activeUser = initialUser;
  const modal = document.getElementById('edit-profile-modal');
  const editBtn = document.getElementById('profile-edit-btn');
  const avatarEditBtn = document.getElementById('profile-avatar-edit-btn');
  const closeBtn = document.getElementById('edit-profile-close-btn');
  const cancelBtn = document.getElementById('edit-profile-cancel-btn');
  const form = document.getElementById('edit-profile-form');
  const nameInput = document.getElementById('edit-display-name');
  const avatarPreview = document.getElementById('edit-avatar-preview');
  const avatarFileInput = document.getElementById('edit-avatar-file');
  const chooseAvatarBtn = document.getElementById('edit-avatar-choose-btn');
  const removeAvatarBtn = document.getElementById('edit-avatar-remove-btn');
  const errorEl = document.getElementById('edit-profile-error');
  const saveBtn = document.getElementById('edit-profile-save-btn');

  let pendingFile = null;
  let pendingPreviewUrl = '';
  let removeAvatarRequested = false;

  function revokePendingPreview() {
    if (pendingPreviewUrl) {
      URL.revokeObjectURL(pendingPreviewUrl);
      pendingPreviewUrl = '';
    }
  }

  function showEditError(message) {
    if (!errorEl) return;
    if (message) {
      errorEl.textContent = message;
      errorEl.style.display = 'block';
    } else {
      errorEl.textContent = '';
      errorEl.style.display = 'none';
    }
  }

  function refreshEditPreview() {
    const { name: savedName, avatarUrl } = getProfileDisplayInfo(activeUser);
    const previewName = nameInput?.value?.trim() || savedName;
    const effectiveUrl = removeAvatarRequested ? null : (pendingPreviewUrl || avatarUrl);
    renderAvatarElement(avatarPreview, effectiveUrl, previewName);
    if (removeAvatarBtn) {
      removeAvatarBtn.style.display = effectiveUrl ? 'inline-flex' : 'none';
    }
  }

  function openEditModal() {
    if (!modal || typeof modal.showModal !== 'function') return;
    pendingFile = null;
    removeAvatarRequested = false;
    revokePendingPreview();
    if (avatarFileInput) avatarFileInput.value = '';
    if (nameInput) nameInput.value = getProfileDisplayInfo(activeUser).name;
    showEditError('');
    refreshEditPreview();
    modal.showModal();
    nameInput?.focus();
  }

  async function closeEditModal() {
    revokePendingPreview();
    pendingFile = null;
    removeAvatarRequested = false;
    if (avatarFileInput) avatarFileInput.value = '';
    showEditError('');
    await UI.closeTopLayer(modal);
  }

  editBtn?.addEventListener('click', openEditModal);
  avatarEditBtn?.addEventListener('click', openEditModal);
  closeBtn?.addEventListener('click', closeEditModal);
  cancelBtn?.addEventListener('click', closeEditModal);
  modal?.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeEditModal();
  });
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeEditModal();
  });

  nameInput?.addEventListener('input', () => {
    showEditError('');
    if (!pendingPreviewUrl && (removeAvatarRequested || !getProfileDisplayInfo(activeUser).avatarUrl)) {
      refreshEditPreview();
    }
  });

  chooseAvatarBtn?.addEventListener('click', () => {
    avatarFileInput?.click();
  });

  avatarFileInput?.addEventListener('change', async () => {
    const file = avatarFileInput.files?.[0];
    if (!file) return;
    showEditError('');
    try {
      if (window.StorageService && typeof window.StorageService.validateFileSignature === 'function') {
        await window.StorageService.validateFileSignature(file, {
          bucketName: 'avatars',
          maxBytes: 2 * 1024 * 1024,
          allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp']
        });
      }
      revokePendingPreview();
      pendingFile = file;
      pendingPreviewUrl = URL.createObjectURL(file);
      removeAvatarRequested = false;
      refreshEditPreview();
    } catch (err) {
      pendingFile = null;
      avatarFileInput.value = '';
      showEditError(err.message || 'Please choose a valid PNG, JPG, or WEBP image under 2 MB.');
    }
  });

  removeAvatarBtn?.addEventListener('click', () => {
    revokePendingPreview();
    pendingFile = null;
    if (avatarFileInput) avatarFileInput.value = '';
    removeAvatarRequested = true;
    showEditError('');
    refreshEditPreview();
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    showEditError('');

    const rawName = nameInput?.value || '';
    const cleanName = rawName.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
    if (cleanName.length < 2 || cleanName.length > 60) {
      showEditError('Please enter a display name between 2 and 60 characters.');
      nameInput?.focus();
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
    }

    try {
      let nextAvatarUrl;
      if (pendingFile) {
        if (!window.StorageService || typeof window.StorageService.uploadStudentAvatar !== 'function') {
          throw new Error('Photo upload service is unavailable right now.');
        }
        const uploaded = await window.StorageService.uploadStudentAvatar(pendingFile);
        nextAvatarUrl = uploaded.publicUrl;
      }

      const updatedUser = await AuthService.updateUserProfile({
        fullName: cleanName,
        avatarUrl: nextAvatarUrl,
        removeAvatar: removeAvatarRequested
      });

      activeUser = updatedUser;
      renderProfileHeader(updatedUser);
      await UI.updateHeaderContext();
      await closeEditModal();
      UI.showToast('Account details updated!', 'success');
    } catch (err) {
      showEditError(err.message || 'Could not update your account details. Please try again.');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Changes';
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('textbooks');

  const user = await AuthService.getCurrentUser();
  if (!user) {
    window.location.href = 'auth.html#login';
    return;
  }

  renderProfileHeader(user);
  setupProfileEditModal(user);

  const joinedEl = document.getElementById('profile-joined-date');
  if (joinedEl && user.created_at) {
    joinedEl.textContent = `• Joined ${new Date(user.created_at).toLocaleDateString()}`;
  }

  const ctx = await DbService.getActiveSelectionContext();
  document.getElementById('profile-curriculum-badge').textContent = `${ctx.boardName} • ${ctx.className}`;
  const progressTitleEl = document.getElementById('progress-title');
  if (progressTitleEl) progressTitleEl.textContent = `${ctx.className} Syllabus Completion`;
  const targetLabelEl = document.getElementById('progress-target-label');
  if (targetLabelEl) targetLabelEl.textContent = `Curriculum: ${ctx.boardName}`;

  const [progress, subjects] = await Promise.all([
    DbService.getStudentProgress(user.id),
    DbService.getSubjects(ctx.boardId, ctx.classId)
  ]);
  const chaptersNested = await Promise.all((subjects || []).map(s => DbService.getChapters(s.id)));
  const allActiveChapterIds = new Set(chaptersNested.flat().map(ch => ch.id));
  const totalChapters = allActiveChapterIds.size || 33;
  const completed = progress.filter(p => p.status === 'completed' && (allActiveChapterIds.size === 0 || allActiveChapterIds.has(p.chapter_id))).length;
  const pct = totalChapters > 0 ? Math.min(100, Math.round((completed / totalChapters) * 100)) : 0;

  document.getElementById('progress-percent').textContent = pct + '%';
  document.getElementById('progress-bar-fill').style.width = pct + '%';
  document.getElementById('progress-chapters-count').textContent = `${completed} of ${totalChapters} chapters completed`;

  try {
    const attempts = await DbService.getUserQuizAttempts(user.id);
    const attemptsContainer = document.getElementById('profile-quiz-attempts-list');
    if (attempts && attempts.length > 0 && attemptsContainer) {
      attemptsContainer.innerHTML = attempts.map(a => `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 0.85rem 1rem; border-bottom: 1px solid var(--border-subtle); gap: 1rem; flex-wrap: wrap;">
          <div>
            <div style="font-weight: 600; font-size: 0.95rem;">${UI.escapeHtml(a.subjects?.name || 'Subject Quiz')}</div>
            <div style="font-size: 0.8rem; color: var(--text-muted);">
              Score: <strong>${a.score}/${a.question_count}</strong> (${Math.round(Number(a.percentage) || 0)}%) • ${UI.escapeHtml((a.difficulty || 'mixed').toUpperCase())} • ${new Date(a.submitted_at).toLocaleDateString()}
            </div>
          </div>
          <a href="quiz.html?reviewAttemptId=${encodeURIComponent(a.id)}" class="btn btn-sm btn-outline">Review Answers &rarr;</a>
        </div>
      `).join('');
    }
  } catch (quizErr) {
    console.warn('Could not load quiz attempts:', quizErr);
  }

  const [bookmarks, quizBookmarks] = await Promise.all([
    DbService.getBookmarks(user.id).catch(() => []),
    DbService.getQuizBookmarks(user.id).catch(() => [])
  ]);
  const bookmarksList = document.getElementById('bookmarks-list');
  const countBadge = document.getElementById('bookmarks-count-badge');

  const resolvedResources = await Promise.all(
    (bookmarks || []).map(async b => {
      if (b.resources) return b.resources;
      try {
        return await DbService.getResourceById(b.resource_id);
      } catch (_) {
        return null;
      }
    })
  );
  const validResources = resolvedResources.filter(Boolean);
  const totalSaved = validResources.length + (quizBookmarks || []).length;
  countBadge.textContent = `${totalSaved} Bookmark${totalSaved === 1 ? '' : 's'}`;

  if (totalSaved > 0) {
    const resItemsHtml = validResources.map(r => `
      <div style="display: flex; align-items: center; justify-content: space-between; padding: 0.85rem 1rem; border-bottom: 1px solid var(--border-subtle); gap: 1rem; flex-wrap: wrap;">
        <div>
          <div style="font-weight: 600; font-size: 0.95rem;">${UI.escapeHtml(r.title)}</div>
          <div style="font-size: 0.8rem; color: var(--text-muted);">${UI.escapeHtml(r.subjects?.name || ctx.className)} • ${UI.escapeHtml(r.type.toUpperCase().replace(/_/g, ' '))}</div>
        </div>
        <div style="display: flex; gap: 0.5rem;">
          <a href="viewer.html?resourceId=${encodeURIComponent(r.id)}&type=${encodeURIComponent(r.type || 'notes')}" class="btn btn-sm btn-primary">Open &rarr;</a>
        </div>
      </div>
    `).join('');

    const quizItemsHtml = (quizBookmarks || []).map(qb => {
      const chIdsParam = Array.isArray(qb.chapter_ids) && qb.chapter_ids.length ? qb.chapter_ids.join(',') : '';
      const targetUrl = qb.bookmark_type === 'question'
        ? `bookmarks.html`
        : `quiz.html?subjectId=${encodeURIComponent(qb.subject_id || '')}&chapterIds=${encodeURIComponent(chIdsParam)}&count=${encodeURIComponent(qb.question_count || 5)}&difficulty=${encodeURIComponent(qb.difficulty || 'mixed')}`;

      return `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 0.85rem 1rem; border-bottom: 1px solid var(--border-subtle); gap: 1rem; flex-wrap: wrap;">
          <div>
            <div style="font-weight: 600; font-size: 0.95rem;">${UI.escapeHtml(qb.title || qb.question?.question_text || qb.subject_name || 'Saved Quiz')}</div>
            <div style="font-size: 0.8rem; color: var(--text-muted);">${UI.escapeHtml(qb.subject_name || 'Quiz')} • ${qb.bookmark_type === 'question' ? 'BOOKMARKED MCQ' : 'SAVED QUIZ'}</div>
          </div>
          <div style="display: flex; gap: 0.5rem;">
            <a href="${targetUrl}" class="btn btn-sm btn-outline">Open &rarr;</a>
          </div>
        </div>
      `;
    }).join('');

    bookmarksList.innerHTML = resItemsHtml + quizItemsHtml;
  }

  document.getElementById('profile-logout-btn').addEventListener('click', () => {
    AuthService.signOut();
  });
});
