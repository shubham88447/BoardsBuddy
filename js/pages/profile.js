/**
 * BoardsBuddy - Student Profile Page Controller (pages/profile.html)
 */
document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('textbooks');

  const user = await AuthService.getCurrentUser();
  if (!user) {
    window.location.href = 'auth.html#login';
    return;
  }

  const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Student';
  const avatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || null;
  document.getElementById('profile-name').textContent = name;
  document.getElementById('profile-email').textContent = user.email || '';

  const avatarCircle = document.getElementById('profile-avatar-circle');
  const safeAvatarUrl = UI.safeHttpUrl(avatarUrl);
  const initialChar = (name || 'S').charAt(0).toUpperCase();
  if (safeAvatarUrl) {
    avatarCircle.innerHTML = '';
    const img = document.createElement('img');
    img.src = safeAvatarUrl;
    img.alt = name;
    img.referrerPolicy = 'no-referrer';
    img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;';
    img.addEventListener('error', () => {
      avatarCircle.textContent = initialChar;
    });
    avatarCircle.appendChild(img);
  } else {
    avatarCircle.textContent = initialChar;
  }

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
