/**
 * BoardsBuddy - Admin Animated Video Manager & AI Prep Controller (admin/index.html)
 * Keeps all Video Lessons CRUD, Asset Replacement, Preview Player, Subtitles/Transcripts,
 * Related Resource Linking, Analytics Display, and Admin-Only AI Prep Studio modular.
 */
const AdminVideos = (function () {
  let cachedLessons = [];
  let analyticsMap = {};
  let cachedAiPreps = [];
  let previewPlayer = null;
  let activePrepDraft = null;
  let renderedMedia = null;
  let prepAudioClips = null;
  let prepFullAudioFile = null;
  let ctx = {
    getBoards: () => [],
    getClasses: () => [],
    getSubjects: () => [],
    getChapters: () => [],
    syncCascadeSelects: () => {}
  };

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function init(contextHelpers) {
    if (contextHelpers) ctx = contextHelpers;
    bindEvents();
  }

  function syncFilterSelects() {
    ctx.syncCascadeSelects({
      boardSel: document.getElementById('admin-video-board-filter'),
      classSel: document.getElementById('admin-video-class-filter'),
      subjectSel: document.getElementById('admin-video-subject-filter'),
      isFilter: true
    });
  }

  async function load() {
    syncFilterSelects();
    const tbody = document.getElementById('admin-videos-tbody');
    const alertEl = document.getElementById('admin-videos-schema-alert');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted" style="padding: 2rem;">Loading animated lessons...</td></tr>';

    try {
      const filters = {
        boardId: document.getElementById('admin-video-board-filter')?.value || null,
        classId: document.getElementById('admin-video-class-filter')?.value || null,
        subjectId: document.getElementById('admin-video-subject-filter')?.value || null,
        status: document.getElementById('admin-video-status-filter')?.value || null,
        search: document.getElementById('admin-video-search-input')?.value || '',
        publishedOnly: false
      };

      const [lessons, aMap, preps] = await Promise.all([
        DbService.getVideoLessons(filters),
        DbService.getVideoAnalyticsMap().catch(() => ({})),
        DbService.getVideoAiPrepList().catch(() => [])
      ]);

      cachedLessons = Array.isArray(lessons) ? lessons : [];
      analyticsMap = aMap || {};
      cachedAiPreps = Array.isArray(preps) ? preps : [];

      if (alertEl) alertEl.style.display = lessons?._schemaMissing ? 'block' : 'none';
      const badge = document.getElementById('admin-videos-count-badge');
      if (badge) {
        const pub = cachedLessons.filter(l => l.status === 'published').length;
        badge.textContent = `${cachedLessons.length} Lesson${cachedLessons.length === 1 ? '' : 's'} (${pub} Published)`;
      }

      renderTable();
      renderAiPrepHistory();
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" class="text-center form-error" style="padding: 1.5rem;">Failed to load video lessons: ${UI.escapeHtml(err.message)}</td></tr>`;
    }
  }

  function renderTable() {
    const tbody = document.getElementById('admin-videos-tbody');
    if (!tbody) return;
    if (!cachedLessons.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted" style="padding: 2rem;">No animated video lessons yet. Click "+ Add Video Lesson" or use AI Video Prep Studio.</td></tr>';
      return;
    }

    const boards = ctx.getBoards();
    const classes = ctx.getClasses();

    tbody.innerHTML = cachedLessons.map(l => {
      const board = l.boards || boards.find(b => b.id === l.board_id);
      const cls = l.classes || classes.find(c => c.id === l.class_id);
      const stats = analyticsMap[l.id] || { view_count: 0, completion_count: 0 };
      const safeThumb = l.thumbnail_url ? UI.safeHttpUrl(l.thumbnail_url, { allowBlob: false }) : '';
      const hasVideo = Boolean(l.video_url || l.video_storage_path);
      const srcBadge = l.video_storage_bucket
        ? '<span class="badge badge-primary" style="font-size:0.7rem;">Supabase Clips</span>'
        : (hasVideo ? `<span class="badge badge-secondary" style="font-size:0.7rem;">External (${UI.escapeHtml((l.stream_type || 'mp4').toUpperCase())})</span>` : '<span class="badge badge-warning" style="font-size:0.7rem;">No Video Asset</span>');

      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:0.7rem;">
              <div style="width:64px;height:36px;border-radius:6px;overflow:hidden;background:linear-gradient(135deg,#173B78,#08A9D6);flex-shrink:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:0.7rem;font-weight:700;">
                ${safeThumb ? `<img src="${UI.escapeHtml(safeThumb)}" alt="" style="width:100%;height:100%;object-fit:cover;">` : 'VIDEO'}
              </div>
              <div>
                <div style="font-weight:600;">${UI.escapeHtml(l.title)}</div>
                <div style="display:flex;gap:0.35rem;flex-wrap:wrap;margin-top:0.2rem;">
                  ${srcBadge}
                  ${l.is_premium ? '<span class="badge badge-warning" style="font-size:0.7rem;">Plus</span>' : ''}
                </div>
              </div>
            </div>
          </td>
          <td style="font-size:0.82rem;">
            <div style="font-weight:600;">${UI.escapeHtml(l.subjects?.name || 'Subject')}</div>
            <div class="text-muted">${l.chapters ? `Ch ${UI.escapeHtml(l.chapters.chapter_number)}: ${UI.escapeHtml(l.chapters.title)}` : 'Chapter'}</div>
            <div class="text-muted">${UI.escapeHtml(board?.code || '')} ${cls ? '• ' + UI.escapeHtml(cls.name) : ''}</div>
          </td>
          <td style="font-size:0.82rem;">
            <div>${UI.escapeHtml(formatDuration(l.duration_seconds || 0))}</div>
            <div class="text-muted">${UI.escapeHtml(l.language || 'English')} • ${UI.escapeHtml((l.difficulty || 'medium').toUpperCase())}</div>
          </td>
          <td style="font-size:0.82rem;">
            <div><strong>${Number(stats.view_count) || 0}</strong> views</div>
            <div class="text-muted">${Number(stats.completion_count) || 0} completed</div>
          </td>
          <td>
            <span class="badge ${l.status === 'published' ? 'badge-success' : 'badge-warning'}">
              ${l.status === 'published' ? 'Published' : 'Draft'}
            </span>
          </td>
          <td>
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" data-video-action="preview" data-id="${UI.escapeHtml(l.id)}">Preview</button>
              <button type="button" class="btn btn-sm ${l.status === 'published' ? 'btn-ghost' : 'btn-outline'}" data-video-action="togglePublish" data-id="${UI.escapeHtml(l.id)}" data-arg="${l.status !== 'published'}">
                ${l.status === 'published' ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-sm btn-secondary" data-video-action="edit" data-id="${UI.escapeHtml(l.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-outline" data-video-action="replaceAsset" data-id="${UI.escapeHtml(l.id)}">Replace Video</button>
              <button type="button" class="btn btn-sm btn-danger" data-video-action="delete" data-id="${UI.escapeHtml(l.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  function renderAiPrepHistory() {
    const tbody = document.getElementById('admin-video-prep-history-tbody');
    if (!tbody) return;
    if (!cachedAiPreps.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted" style="padding:1rem;">No saved AI prep drafts yet.</td></tr>';
      return;
    }
    tbody.innerHTML = cachedAiPreps.map(p => `
      <tr>
        <td style="font-weight:600;">${UI.escapeHtml(p.topic)}</td>
        <td>${UI.escapeHtml(p.language || 'English')}</td>
        <td><span class="badge ${p.human_verified ? 'badge-success' : 'badge-warning'}">${p.human_verified ? 'Human Verified' : 'Needs Review'}</span></td>
        <td>
          <div style="display:flex;gap:0.4rem;">
            <button type="button" class="btn btn-sm btn-outline" data-video-action="loadPrepToLesson" data-id="${UI.escapeHtml(p.id)}">Create Lesson Draft</button>
            <button type="button" class="btn btn-sm btn-danger" data-video-action="deletePrep" data-id="${UI.escapeHtml(p.id)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  async function populateRelatedResourcesSelector(subjectId, chapterId, selectedLinks = []) {
    const box = document.getElementById('vid-related-resources-box');
    if (!box) return;
    if (!subjectId) {
      box.innerHTML = '<span class="text-muted" style="font-size:0.84rem;">Choose a subject to link Notes &amp; PYQs.</span>';
      return;
    }
    box.innerHTML = '<span class="text-muted" style="font-size:0.84rem;">Loading subject materials...</span>';
    try {
      const resources = await DbService.getResources({ subjectId, publishedOnly: false });
      const matching = (resources || []).filter(r => !chapterId || !r.chapter_id || r.chapter_id === chapterId);
      const selectedIds = new Set((selectedLinks || []).map(l => l.resource_id).filter(Boolean));
      const hasQuizLink = (selectedLinks || []).some(l => l.link_type === 'quiz');

      const quizToggleEl = document.getElementById('vid-link-chapter-quiz');
      if (quizToggleEl) quizToggleEl.checked = hasQuizLink || selectedLinks.length === 0;

      if (!matching.length) {
        box.innerHTML = '<span class="text-muted" style="font-size:0.84rem;">No study PDFs/notes found for this chapter yet.</span>';
        return;
      }

      box.innerHTML = matching.map(r => `
        <label style="display:flex;align-items:center;gap:0.5rem;padding:0.35rem 0.25rem;cursor:pointer;font-size:0.86rem;">
          <input type="checkbox" class="vid-related-res-cb" value="${UI.escapeHtml(r.id)}" data-type="${UI.escapeHtml(r.type)}" data-title="${UI.escapeHtml(r.title)}" ${selectedIds.has(r.id) ? 'checked' : ''}>
          <span class="badge badge-secondary" style="font-size:0.7rem;">${UI.escapeHtml(r.type)}</span>
          <span>${UI.escapeHtml(r.title)}</span>
        </label>
      `).join('');
    } catch (err) {
      box.innerHTML = `<span class="form-error">${UI.escapeHtml(err.message)}</span>`;
    }
  }

  function formatCuesToLines(cuesJson) {
    if (!Array.isArray(cuesJson) || !cuesJson.length) return '';
    return cuesJson.map(c => `${formatDuration(c.start_sec || 0)} | ${c.text || ''}`).join('\n');
  }

  function parseCuesFromLines(raw) {
    return String(raw || '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const parts = line.split('|');
        if (parts.length < 2) return null;
        const timeStr = parts[0].trim();
        const text = parts.slice(1).join('|').trim();
        const segs = timeStr.split(':').map(n => parseInt(n, 10));
        let sec = 0;
        if (segs.length === 2 && !isNaN(segs[0]) && !isNaN(segs[1])) sec = segs[0] * 60 + segs[1];
        else if (segs.length === 1 && !isNaN(segs[0])) sec = segs[0];
        return text ? { start_sec: sec, end_sec: sec + 10, text } : null;
      })
      .filter(Boolean);
  }

  async function openLessonModal(lessonId = null, prefill = null) {
    const form = document.getElementById('video-lesson-form');
    const modal = document.getElementById('video-lesson-modal');
    if (!form || !modal) return;
    form.reset();
    document.getElementById('vid-edit-id').value = lessonId || '';
    document.getElementById('video-lesson-modal-title').textContent = lessonId ? 'Edit Animated Video Lesson' : 'Create Animated Video Lesson';

    const boardSel = document.getElementById('vid-board-select');
    const classSel = document.getElementById('vid-class-select');
    const subSel = document.getElementById('vid-subject-select');
    const chSel = document.getElementById('vid-chapter-select');

    let detail = null;
    if (lessonId) {
      detail = await DbService.getVideoLessonDetail(lessonId);
    } else if (prefill) {
      detail = prefill;
    }

    ctx.syncCascadeSelects({ boardSel, classSel, subjectSel: subSel, chapterSel: chSel, isFilter: false });
    if (detail?.board_id) {
      boardSel.value = detail.board_id;
      ctx.syncCascadeSelects({ boardSel, classSel, subjectSel: subSel, chapterSel: chSel, isFilter: false });
    }
    if (detail?.class_id) {
      classSel.value = detail.class_id;
      ctx.syncCascadeSelects({ boardSel, classSel, subjectSel: subSel, chapterSel: chSel, isFilter: false });
    }
    if (detail?.subject_id) {
      subSel.value = detail.subject_id;
      ctx.syncCascadeSelects({ boardSel, classSel, subjectSel: subSel, chapterSel: chSel, isFilter: false });
    }
    if (detail?.chapter_id) {
      chSel.value = detail.chapter_id;
    }

    document.getElementById('vid-title-input').value = detail?.title || '';
    document.getElementById('vid-desc-input').value = detail?.description || '';
    document.getElementById('vid-thumb-url-input').value = detail?.thumbnail_url || '';
    document.getElementById('vid-video-url-input').value = detail?.video_url || '';
    document.getElementById('vid-stream-type-select').value = detail?.stream_type || 'mp4';
    document.getElementById('vid-duration-input').value = Number(detail?.duration_seconds || 0);
    document.getElementById('vid-language-input').value = detail?.language || 'English';
    document.getElementById('vid-difficulty-select').value = detail?.difficulty || 'medium';
    document.getElementById('vid-threshold-input').value = Number(detail?.completion_threshold_pct || 90);
    document.getElementById('vid-status-select').value = detail?.status || 'draft';
    document.getElementById('vid-premium-checkbox').checked = Boolean(detail?.is_premium);
    document.getElementById('vid-objectives-input').value = Array.isArray(detail?.learning_objectives) ? detail.learning_objectives.join('\n') : '';
    document.getElementById('vid-formulas-input').value = detail?.key_formulas_definitions || '';
    document.getElementById('vid-refs-input').value = detail?.textbook_page_refs || '';

    const primarySub = Array.isArray(detail?.subtitles) ? detail.subtitles[0] : null;
    document.getElementById('vid-sub-lang-input').value = primarySub?.srclang || 'en';
    document.getElementById('vid-sub-label-input').value = primarySub?.label || 'English';
    document.getElementById('vid-sub-vtt-input').value = primarySub?.vtt_content || '';

    document.getElementById('vid-transcript-input').value = detail?.transcript?.transcript_text || '';
    document.getElementById('vid-cues-input').value = formatCuesToLines(detail?.transcript?.cues_json || []);

    await populateRelatedResourcesSelector(subSel.value, chSel.value, detail?.resources || []);
    modal.showModal();
  }

  async function openPreviewModal(lessonId) {
    const modal = document.getElementById('video-preview-modal');
    const mountEl = document.getElementById('admin-video-preview-mount');
    const titleEl = document.getElementById('admin-video-preview-title');
    if (!modal || !mountEl) return;

    try {
      const detail = await DbService.getVideoLessonDetail(lessonId);
      if (!detail) return;
      if (titleEl) titleEl.textContent = `Preview: ${detail.title}`;
      let playableUrl = '';
      let streamType = detail.stream_type || 'mp4';
      try {
        const src = await StorageService.getVideoSource(detail);
        playableUrl = src.url;
        streamType = src.type;
      } catch (_) {}

      if (previewPlayer) previewPlayer.destroy();
      modal.showModal();
      previewPlayer = window.VideoPlayer.mount(mountEl, {
        title: detail.title,
        sourceUrl: playableUrl,
        streamType,
        posterUrl: detail.thumbnail_url || '',
        subtitles: detail.subtitles || [],
        durationHintSec: detail.duration_seconds || 0
      });
    } catch (err) {
      UI.showToast('Preview failed: ' + err.message, 'error');
    }
  }

  function openReplaceAssetModal(lessonId) {
    const lesson = cachedLessons.find(l => l.id === lessonId);
    if (!lesson) return;
    document.getElementById('vid-replace-lesson-id').value = lesson.id;
    document.getElementById('vid-replace-lesson-name').textContent = lesson.title;
    document.getElementById('vid-replace-url-input').value = lesson.video_url || '';
    document.getElementById('vid-replace-stream-select').value = lesson.stream_type || 'mp4';
    document.getElementById('video-replace-modal').showModal();
  }

  function openAiPrepModal() {
    const modal = document.getElementById('video-ai-prep-modal');
    if (!modal) return;
    ctx.syncCascadeSelects({
      boardSel: document.getElementById('prep-board-select'),
      classSel: document.getElementById('prep-class-select'),
      subjectSel: document.getElementById('prep-subject-select'),
      chapterSel: document.getElementById('prep-chapter-select'),
      isFilter: false
    });
    modal.showModal();
  }

  function bindEvents() {
    document.getElementById('admin-add-video-btn')?.addEventListener('click', () => openLessonModal(null));
    document.getElementById('admin-open-video-prep-btn')?.addEventListener('click', openAiPrepModal);

    document.getElementById('admin-video-board-filter')?.addEventListener('change', () => {
      syncFilterSelects();
      load();
    });
    document.getElementById('admin-video-class-filter')?.addEventListener('change', () => {
      syncFilterSelects();
      load();
    });
    document.getElementById('admin-video-subject-filter')?.addEventListener('change', load);
    document.getElementById('admin-video-status-filter')?.addEventListener('change', load);
    document.getElementById('admin-video-search-input')?.addEventListener('input', load);

    // Lesson form cascade changes
    ['vid-board-select', 'vid-class-select', 'vid-subject-select', 'vid-chapter-select'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', async () => {
        ctx.syncCascadeSelects({
          boardSel: document.getElementById('vid-board-select'),
          classSel: document.getElementById('vid-class-select'),
          subjectSel: document.getElementById('vid-subject-select'),
          chapterSel: document.getElementById('vid-chapter-select'),
          isFilter: false
        });
        await populateRelatedResourcesSelector(
          document.getElementById('vid-subject-select')?.value,
          document.getElementById('vid-chapter-select')?.value
        );
      });
    });

    // AI Prep cascade changes
    ['prep-board-select', 'prep-class-select', 'prep-subject-select'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => {
        ctx.syncCascadeSelects({
          boardSel: document.getElementById('prep-board-select'),
          classSel: document.getElementById('prep-class-select'),
          subjectSel: document.getElementById('prep-subject-select'),
          chapterSel: document.getElementById('prep-chapter-select'),
          isFilter: false
        });
      });
    });

    // Upload Thumbnail directly to chapter-thumbnails
    document.getElementById('vid-thumb-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        UI.showToast('Validating & uploading thumbnail...', 'info');
        const uploaded = await StorageService.uploadFile(file, 'chapter-thumbnails', 'videos');
        document.getElementById('vid-thumb-url-input').value = uploaded.fullUrl;
        UI.showToast('Thumbnail uploaded!', 'success');
      } catch (err) {
        UI.showToast('Thumbnail upload failed: ' + err.message, 'error');
      } finally {
        e.target.value = '';
      }
    });

    // Optional small compressed clip upload (<= 20MB) inside Lesson Modal
    document.getElementById('vid-video-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        UI.showToast('Validating video signature & uploading clip (<=20MB)...', 'info');
        const uploaded = await StorageService.uploadFile(file, 'video-assets', 'lessons');
        document.getElementById('vid-video-url-input').value = uploaded.storageRef;
        document.getElementById('vid-stream-type-select').value = uploaded.path.endsWith('.webm') ? 'webm' : 'mp4';
        UI.showToast('Compressed video clip uploaded securely!', 'success');
      } catch (err) {
        UI.showToast('Video upload failed: ' + err.message, 'error');
      } finally {
        e.target.value = '';
      }
    });

    // Load local .vtt subtitle file cleanly into textarea
    document.getElementById('vid-sub-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      document.getElementById('vid-sub-vtt-input').value = text.slice(0, 50000);
      UI.showToast('WebVTT captions loaded into editor.', 'info');
      e.target.value = '';
    });

    // Save Lesson Bundle Form
    document.getElementById('video-lesson-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('save-video-lesson-btn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        const objectives = document.getElementById('vid-objectives-input').value
          .split('\n')
          .map(s => s.trim())
          .filter(Boolean);

        const vttText = document.getElementById('vid-sub-vtt-input').value.trim();
        const subtitles = vttText
          ? [{
              srclang: document.getElementById('vid-sub-lang-input').value.trim() || 'en',
              label: document.getElementById('vid-sub-label-input').value.trim() || 'English',
              vtt_content: vttText,
              is_default: true
            }]
          : [];

        const cuesJson = parseCuesFromLines(document.getElementById('vid-cues-input').value);
        const transcriptText = document.getElementById('vid-transcript-input').value.trim();
        const transcript = (transcriptText || cuesJson.length)
          ? {
              language: document.getElementById('vid-language-input').value.trim() || 'English',
              transcript_text: transcriptText,
              cues_json: cuesJson
            }
          : null;

        const resources = [];
        document.querySelectorAll('.vid-related-res-cb:checked').forEach(cb => {
          resources.push({
            link_type: cb.getAttribute('data-type') === 'chapterwise_pyq' ? 'pyq' : (cb.getAttribute('data-type') || 'notes'),
            resource_id: cb.value,
            title: cb.getAttribute('data-title') || 'Linked Resource'
          });
        });
        if (document.getElementById('vid-link-chapter-quiz')?.checked) {
          resources.push({
            link_type: 'quiz',
            quiz_chapter_id: document.getElementById('vid-chapter-select').value,
            title: 'Chapter Practice Quiz'
          });
        }

        const payload = {
          id: document.getElementById('vid-edit-id').value.trim() || undefined,
          board_id: document.getElementById('vid-board-select').value,
          class_id: document.getElementById('vid-class-select').value,
          subject_id: document.getElementById('vid-subject-select').value,
          chapter_id: document.getElementById('vid-chapter-select').value,
          title: document.getElementById('vid-title-input').value.trim(),
          description: document.getElementById('vid-desc-input').value.trim(),
          thumbnail_url: document.getElementById('vid-thumb-url-input').value.trim() || null,
          video_url: document.getElementById('vid-video-url-input').value.trim() || null,
          stream_type: document.getElementById('vid-stream-type-select').value,
          duration_seconds: parseInt(document.getElementById('vid-duration-input').value, 10) || 0,
          language: document.getElementById('vid-language-input').value.trim() || 'English',
          difficulty: document.getElementById('vid-difficulty-select').value,
          completion_threshold_pct: parseInt(document.getElementById('vid-threshold-input').value, 10) || 90,
          is_premium: document.getElementById('vid-premium-checkbox').checked,
          status: document.getElementById('vid-status-select').value,
          learning_objectives: objectives,
          key_formulas_definitions: document.getElementById('vid-formulas-input').value.trim() || null,
          textbook_page_refs: document.getElementById('vid-refs-input').value.trim() || null,
          subtitles,
          transcript,
          resources
        };

        await DbService.saveVideoLessonBundle(payload);
        UI.showToast('Animated video lesson saved!', 'success');
        document.getElementById('video-lesson-modal').close();
        await load();
      } catch (err) {
        UI.showToast('Error saving lesson: ' + err.message, 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });

    // Replace Video Asset Modal Form
    document.getElementById('vid-replace-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        UI.showToast('Validating & uploading replacement clip...', 'info');
        const uploaded = await StorageService.uploadFile(file, 'video-assets', 'lessons');
        document.getElementById('vid-replace-url-input').value = uploaded.storageRef;
        document.getElementById('vid-replace-stream-select').value = uploaded.path.endsWith('.webm') ? 'webm' : 'mp4';
        UI.showToast('Replacement clip uploaded! Click Save Asset to apply.', 'success');
      } catch (err) {
        UI.showToast('Upload failed: ' + err.message, 'error');
      } finally {
        e.target.value = '';
      }
    });

    document.getElementById('video-replace-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await DbService.replaceVideoLessonAsset(document.getElementById('vid-replace-lesson-id').value, {
          video_url: document.getElementById('vid-replace-url-input').value.trim(),
          stream_type: document.getElementById('vid-replace-stream-select').value
        });
        UI.showToast('Video asset replaced cleanly while keeping lesson ID & progress!', 'success');
        document.getElementById('video-replace-modal').close();
        await load();
      } catch (err) {
        UI.showToast('Could not replace video asset: ' + err.message, 'error');
      }
    });

    // Cleanup preview player when preview modal closes
    document.getElementById('video-preview-modal')?.addEventListener('close', () => {
      if (previewPlayer) {
        previewPlayer.destroy();
        previewPlayer = null;
      }
      const mount = document.getElementById('admin-video-preview-mount');
      if (mount) mount.innerHTML = '';
    });

    // Stop AI preview canvas when AI Studio modal closes
    document.getElementById('video-ai-prep-modal')?.addEventListener('close', () => {
      if (window.AiVideoStudio) window.AiVideoStudio.stopPreview();
    });

    document.getElementById('prep-play-preview-btn')?.addEventListener('click', () => {
      const canvas = document.getElementById('prep-animation-canvas');
      if (!activePrepDraft || !canvas || !window.AiVideoStudio) return;
      const prog = document.getElementById('prep-render-progress');
      const speakPreview = Boolean(document.getElementById('prep-voice-preview-cb')?.checked);
      window.AiVideoStudio.playPreview({
        canvas,
        prep: activePrepDraft,
        speakPreview,
        onProgress: (pct, elapsed, total) => {
          if (prog) prog.textContent = `Previewing Animation: ${Math.floor(elapsed)}s / ${Math.floor(total)}s (${pct}%)`;
        },
        onEnded: () => {
          if (prog) prog.textContent = 'Preview finished — click Render Real Video (.webm) to export';
        }
      });
    });

    document.getElementById('prep-stop-preview-btn')?.addEventListener('click', () => {
      if (window.AiVideoStudio) window.AiVideoStudio.stopPreview();
      const prog = document.getElementById('prep-render-progress');
      if (prog) prog.textContent = 'Preview paused';
    });

    document.getElementById('prep-audio-file-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      prepFullAudioFile = file;
      prepAudioClips = null;
      const statusEl = document.getElementById('prep-audio-status');
      if (statusEl) statusEl.textContent = `Attached voiceover track: ${file.name} — ready to mix into .webm video.`;
      UI.showToast('Audio track attached! Click Render Real Video (.webm) to embed it.', 'success');
      e.target.value = '';
    });

    document.getElementById('prep-gen-audio-btn')?.addEventListener('click', async () => {
      if (!activePrepDraft?.storyboard_json?.length) return;
      const genAudioBtn = document.getElementById('prep-gen-audio-btn');
      const statusEl = document.getElementById('prep-audio-status');
      if (genAudioBtn) {
        genAudioBtn.disabled = true;
        genAudioBtn.textContent = 'Generating AI Voice...';
      }
      try {
        const token = await AuthService.getAccessToken();
        if (!token) {
          throw new Error('AI server voiceover requires live Admin login. You can attach an MP3/WAV file, or students still get automatic synced Voice: Auto playback.');
        }
        const scenes = activePrepDraft.storyboard_json;
        const clips = [];
        for (let i = 0; i < scenes.length; i++) {
          if (statusEl) statusEl.textContent = `Synthesizing AI explanation voiceover (${i + 1}/${scenes.length})...`;
          const resp = await fetch('/api/ai-video-prep', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ action: 'tts', text: scenes[i].narration || scenes[i].heading })
          });
          const data = await resp.json().catch(() => null);
          if (!resp.ok || !data?.ok || !data?.audioBase64) {
            throw new Error(data?.error || 'AI TTS voice generation unavailable right now.');
          }
          clips.push({ audioBase64: data.audioBase64, mimeType: data.mimeType || 'audio/wav' });
        }
        prepAudioClips = clips;
        prepFullAudioFile = null;
        if (statusEl) statusEl.textContent = `AI Voiceover ready for all ${clips.length} scenes! Click Render Real Video (.webm) to bake audio into the video.`;
        UI.showToast('AI explanation audio ready! Now click Render Real Video (.webm).', 'success');
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message;
        UI.showToast(err.message, 'warning');
      } finally {
        if (genAudioBtn) {
          genAudioBtn.disabled = false;
          genAudioBtn.textContent = 'Generate AI Voiceover Audio';
        }
      }
    });

    document.getElementById('prep-render-webm-btn')?.addEventListener('click', async () => {
      const canvas = document.getElementById('prep-animation-canvas');
      const renderBtn = document.getElementById('prep-render-webm-btn');
      const prog = document.getElementById('prep-render-progress');
      const renderedBox = document.getElementById('prep-rendered-video-box');
      const videoEl = document.getElementById('prep-rendered-video-el');
      const dlLink = document.getElementById('prep-download-webm-link');
      const metaEl = document.getElementById('prep-rendered-file-meta');
      if (!activePrepDraft || !canvas || !window.AiVideoStudio) return;

      if (renderBtn) {
        renderBtn.disabled = true;
        renderBtn.textContent = 'Rendering Video...';
      }
      try {
        const result = await window.AiVideoStudio.renderWebmVideo({
          canvas,
          prep: activePrepDraft,
          audioClips: prepAudioClips,
          fullAudioFile: prepFullAudioFile,
          onProgress: (pct, elapsed, total) => {
            if (prog) prog.textContent = `Rendering .webm Video: ${Math.floor(elapsed)}s / ${Math.floor(total)}s (${pct}%)`;
          }
        });
        renderedMedia = result;
        if (result.starterVtt) {
          activePrepDraft.starter_vtt = result.starterVtt;
          activePrepDraft.voiceover_cues_json = result.cuesJson;
          const vttEl = document.getElementById('prep-vtt-out');
          if (vttEl) vttEl.value = result.starterVtt;
        }
        const sizeMb = (result.videoFile.size / (1024 * 1024)).toFixed(2);
        const audioTag = result.hasEmbeddedAudio ? 'With Embedded Voiceover Audio' : 'Silent Visual + Synced Captions';
        if (videoEl) videoEl.src = result.videoBlobUrl;
        if (dlLink) {
          dlLink.href = result.videoBlobUrl;
          dlLink.download = result.videoFile.name;
        }
        if (metaEl) metaEl.textContent = `${result.videoFile.name} • ${sizeMb} MB / 20 MB • ${result.durationSeconds}s • ${audioTag}`;
        renderedBox?.classList.remove('hidden');
        if (prog) prog.textContent = `Video ready (${sizeMb} MB WebM • ${audioTag})!`;
        UI.showToast('Animated WebM video generated! Preview, download, or attach to Lesson Draft.', 'success');
      } catch (err) {
        if (prog) prog.textContent = 'Render failed';
        UI.showToast(err.message || 'Could not render WebM video.', 'error');
      } finally {
        if (renderBtn) {
          renderBtn.disabled = false;
          renderBtn.textContent = 'Render Real Video (.webm)';
        }
      }
    });

    function getPrepFormInput() {
      const boardSel = document.getElementById('prep-board-select');
      const classSel = document.getElementById('prep-class-select');
      const subSel = document.getElementById('prep-subject-select');
      const chSel = document.getElementById('prep-chapter-select');
      return {
        reqPayload: {
          board: boardSel?.selectedOptions?.[0]?.textContent || '',
          className: classSel?.selectedOptions?.[0]?.textContent || '',
          subject: subSel?.selectedOptions?.[0]?.textContent || '',
          chapter: chSel?.selectedOptions?.[0]?.textContent || '',
          topic: document.getElementById('prep-topic-input').value.trim() || 'Core Concept',
          language: document.getElementById('prep-language-input').value.trim() || 'English',
          difficulty: document.getElementById('prep-difficulty-select').value,
          targetMinutes: document.getElementById('prep-minutes-input').value,
          notes: document.getElementById('prep-notes-input').value.trim()
        },
        board_id: boardSel?.value || null,
        class_id: classSel?.value || null,
        subject_id: subSel?.value || null,
        chapter_id: chSel?.value || null
      };
    }

    function populateAndPlayPrepDraft(prepData, meta) {
      const resultBox = document.getElementById('prep-output-box');
      const prog = document.getElementById('prep-render-progress');
      document.getElementById('prep-error-box')?.classList.add('hidden');

      activePrepDraft = {
        ...prepData,
        topic: meta.reqPayload.topic,
        board_id: meta.board_id,
        class_id: meta.class_id,
        subject_id: meta.subject_id,
        chapter_id: meta.chapter_id
      };

      document.getElementById('prep-script-out').value = activePrepDraft.script_text || '';
      document.getElementById('prep-vtt-out').value = activePrepDraft.starter_vtt || '';
      document.getElementById('prep-storyboard-out').textContent = JSON.stringify(activePrepDraft.storyboard_json || [], null, 2);
      resultBox?.classList.remove('hidden');

      const canvas = document.getElementById('prep-animation-canvas');
      if (canvas && window.AiVideoStudio) {
        window.AiVideoStudio.playPreview({
          canvas,
          prep: activePrepDraft,
          speakPreview: Boolean(document.getElementById('prep-voice-preview-cb')?.checked),
          onProgress: (pct, elapsed, total) => {
            if (prog) prog.textContent = `Previewing Animation: ${Math.floor(elapsed)}s / ${Math.floor(total)}s (${pct}%)`;
          },
          onEnded: () => {
            if (prog) prog.textContent = 'Preview finished — click Render Real Video (.webm) to export';
          }
        });
      }
    }

    document.getElementById('prep-template-btn')?.addEventListener('click', () => {
      if (!window.AiVideoStudio) return;
      const meta = getPrepFormInput();
      if (meta.reqPayload.topic.length < 3) {
        UI.showToast('Please enter a Concept Topic (at least 3 characters) first.', 'warning');
        return;
      }
      renderedMedia = null;
      prepAudioClips = null;
      prepFullAudioFile = null;
      document.getElementById('prep-rendered-video-box')?.classList.add('hidden');
      const templatePrep = window.AiVideoStudio.generateLocalDemoPrep(meta.reqPayload);
      populateAndPlayPrepDraft(templatePrep, meta);
      UI.showToast('Starter animation loaded! Preview, customize script/VTT, or click Render Real Video (.webm).', 'success');
    });

    // AI Prep Studio Form Submit
    document.getElementById('video-ai-prep-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('prep-generate-btn');
      const renderedBox = document.getElementById('prep-rendered-video-box');
      const errBox = document.getElementById('prep-error-box');
      const errText = document.getElementById('prep-error-text');
      renderedMedia = null;
      prepAudioClips = null;
      prepFullAudioFile = null;
      const audioStatusEl = document.getElementById('prep-audio-status');
      if (audioStatusEl) audioStatusEl.textContent = 'No voiceover audio track attached yet (students still hear synced WebVTT Voice: Auto explanations, or generate/attach voiceover above to bake audio into the .webm file).';
      renderedBox?.classList.add('hidden');
      errBox?.classList.add('hidden');
      if (window.AiVideoStudio) window.AiVideoStudio.stopPreview();

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Generating Animated Scenes & Script...';
      }
      try {
        const meta = getPrepFormInput();
        if (meta.reqPayload.topic.length < 3) {
          throw new Error('Please provide a concept topic (at least 3 characters).');
        }

        const bridge = window.BoardsBuddyClient;
        const allowDemo = Boolean(bridge && typeof bridge.isDemoAllowed === 'function' && bridge.isDemoAllowed());
        const token = await AuthService.getAccessToken();

        let prepData = null;
        if (!token) {
          if (allowDemo && window.AiVideoStudio) {
            prepData = window.AiVideoStudio.generateLocalDemoPrep(meta.reqPayload);
            UI.showToast('Using local demo storyboard generator (configure Supabase + Gemini env keys for live AI).', 'info');
          } else {
            throw new Error('Admin session token unavailable. Please sign in with your administrator account.');
          }
        } else {
          const resp = await fetch('/api/ai-video-prep', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify(meta.reqPayload)
          });
          const data = await resp.json().catch(() => null);
          if (resp.status === 503 && allowDemo && window.AiVideoStudio) {
            prepData = window.AiVideoStudio.generateLocalDemoPrep(meta.reqPayload);
            UI.showToast('Local server missing .env Gemini/Supabase keys — generated starter animation storyboard.', 'info');
          } else if (!resp.ok || !data?.ok) {
            throw new Error(data?.error || `AI request failed (HTTP ${resp.status}).`);
          } else {
            prepData = data.prep;
          }
        }

        populateAndPlayPrepDraft(prepData, meta);
        UI.showToast('Animated storyboard generated! Watch live preview or click Render Real Video (.webm).', 'success');
      } catch (err) {
        const msg = err.message || 'AI Video generation failed.';
        if (errText) errText.textContent = msg;
        errBox?.classList.remove('hidden');
        UI.showToast(msg, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Generate AI Animated Video & Script';
        }
      }
    });

    document.getElementById('prep-save-draft-btn')?.addEventListener('click', async () => {
      if (!activePrepDraft) return;
      try {
        activePrepDraft.script_text = document.getElementById('prep-script-out').value;
        activePrepDraft.starter_vtt = document.getElementById('prep-vtt-out').value;
        activePrepDraft.human_verified = document.getElementById('prep-verified-checkbox').checked;
        await DbService.saveVideoAiPrep(activePrepDraft);
        UI.showToast('Saved to AI Video Prep queue.', 'success');
        await load();
      } catch (err) {
        UI.showToast('Could not save prep draft: ' + err.message, 'error');
      }
    });

    document.getElementById('prep-use-in-lesson-btn')?.addEventListener('click', async () => {
      if (!activePrepDraft) return;
      const useBtn = document.getElementById('prep-use-in-lesson-btn');
      if (useBtn) useBtn.disabled = true;
      try {
        if (window.AiVideoStudio) window.AiVideoStudio.stopPreview();
        let attachedVideoUrl = '';
        let attachedThumbUrl = '';
        let streamType = 'webm';
        let durationSec = Number(activePrepDraft.duration_seconds || 0);

        if (renderedMedia?.videoFile) {
          UI.showToast('Uploading rendered WebM video & thumbnail to lesson draft...', 'info');
          const vidUp = await StorageService.uploadFile(renderedMedia.videoFile, 'video-assets', 'lessons');
          attachedVideoUrl = vidUp.storageRef;
          durationSec = renderedMedia.durationSeconds || durationSec;
          if (renderedMedia.thumbnailFile) {
            const thumbUp = await StorageService.uploadFile(renderedMedia.thumbnailFile, 'chapter-thumbnails', 'videos');
            attachedThumbUrl = (window.BoardsBuddyClient?.isLive?.() ? thumbUp.fullUrl : thumbUp.storageRef) || '';
          }
        }

        document.getElementById('video-ai-prep-modal').close();
        await openLessonModal(null, {
          board_id: activePrepDraft.board_id,
          class_id: activePrepDraft.class_id,
          subject_id: activePrepDraft.subject_id,
          chapter_id: activePrepDraft.chapter_id,
          title: activePrepDraft.title || activePrepDraft.topic,
          description: activePrepDraft.description || '',
          thumbnail_url: attachedThumbUrl,
          video_url: attachedVideoUrl,
          stream_type: streamType,
          duration_seconds: durationSec,
          language: activePrepDraft.language || 'English',
          difficulty: document.getElementById('prep-difficulty-select')?.value || 'medium',
          learning_objectives: activePrepDraft.learning_objectives || [],
          key_formulas_definitions: activePrepDraft.key_formulas_definitions || '',
          status: 'draft',
          subtitles: [{ srclang: 'en', label: activePrepDraft.language || 'English', vtt_content: document.getElementById('prep-vtt-out').value || activePrepDraft.starter_vtt || '' }],
          transcript: {
            language: activePrepDraft.language || 'English',
            transcript_text: document.getElementById('prep-script-out').value || activePrepDraft.script_text || '',
            cues_json: activePrepDraft.voiceover_cues_json || []
          }
        });
      } catch (err) {
        UI.showToast('Could not attach video to lesson draft: ' + err.message, 'error');
      } finally {
        if (useBtn) useBtn.disabled = false;
      }
    });

    // Delegated table actions
    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-video-action]');
      if (!btn) return;
      const action = btn.getAttribute('data-video-action');
      const id = btn.getAttribute('data-id');
      const arg = btn.getAttribute('data-arg');

      if (action === 'edit') return openLessonModal(id);
      if (action === 'preview') return openPreviewModal(id);
      if (action === 'replaceAsset') return openReplaceAssetModal(id);
      if (action === 'togglePublish') {
        try {
          await DbService.togglePublishVideoLesson(id, arg === 'true');
          UI.showToast(arg === 'true' ? 'Video lesson published!' : 'Video lesson moved to draft.', 'success');
          await load();
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      } else if (action === 'delete') {
        if (!confirm('Delete this animated video lesson and its subtitles/transcripts?')) return;
        try {
          await DbService.deleteVideoLesson(id);
          UI.showToast('Video lesson deleted.', 'info');
          await load();
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      } else if (action === 'loadPrepToLesson') {
        const prep = cachedAiPreps.find(p => p.id === id);
        if (!prep) return;
        await openLessonModal(null, {
          board_id: prep.board_id,
          class_id: prep.class_id,
          subject_id: prep.subject_id,
          chapter_id: prep.chapter_id,
          title: prep.topic,
          language: prep.language || 'English',
          status: 'draft',
          subtitles: prep.starter_vtt ? [{ srclang: 'en', label: prep.language || 'English', vtt_content: prep.starter_vtt }] : [],
          transcript: { language: prep.language || 'English', transcript_text: prep.script_text || '', cues_json: prep.voiceover_cues_json || [] }
        });
      } else if (action === 'deletePrep') {
        await DbService.deleteVideoAiPrep(id);
        await load();
      }
    });
  }

  return { init, load };
})();

window.AdminVideos = AdminVideos;
