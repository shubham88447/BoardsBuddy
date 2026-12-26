/**
 * BoardsBuddy - Complete Private Admin Panel Controller
 * Handles Overview, Boards & Classes, Subjects, Chapters, Content Manager,
 * Quiz Management (with CSV/JSON Bulk Upload), File Uploads, and Live Preview.
 */

const Admin = (function () {
  let currentTab = 'overview';
  let cachedBoards = [];
  let cachedClasses = [];
  let cachedSubjects = [];
  let cachedChapters = [];
  let cachedQuizQuestions = [];
  let cachedContactMessages = [];
  let cachedStudyTabs = [];
  let activeContactMsgId = null;
  let bulkParsedValidRows = [];
  let bulkResourceQueue = [];
  let contentBulkSelector = null;
  let quizBulkSelector = null;
  let checklistViewMode = 'matrix';
  let checklistDataset = { resources: [], quizQuestions: [], videoLessons: [] };
  let checklistLastExportRows = [];
  let checklistLastExportCols = [];

  const ADMIN_RES_CTX_KEY = 'boardsbuddy_admin_last_res_ctx';

  function getStorageFolderForType(type) {
    const map = {
      textbook: 'textbooks',
      pyq: 'pyqs',
      notes: 'notes',
      short_notes: 'short-notes',
      chapterwise_pyq: 'chapterwise-pyqs',
      pyq_solution: 'pyq-solutions'
    };
    if (map[type]) return map[type];
    const clean = String(type || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/_/g, '-');
    return clean || 'uploads';
  }

  function saveLastResourceContext({ boardId, classId, subjectId, type }) {
    try {
      localStorage.setItem(ADMIN_RES_CTX_KEY, JSON.stringify({ boardId, classId, subjectId, type }));
    } catch (_) {}
  }

  function applyStickyResourceContext(boardSel, classSel, subjectSel, typeSel, chapterSel = null, chapterOptionalLabel = null) {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(ADMIN_RES_CTX_KEY) || '{}');
    } catch (_) {}

    const filterBoard = document.getElementById('admin-content-board-filter')?.value;
    const filterClass = document.getElementById('admin-content-class-filter')?.value;
    const filterSubject = document.getElementById('admin-content-subject-filter')?.value;
    const filterType = document.getElementById('admin-content-type-filter')?.value;

    const firstActiveBoard = cachedBoards.find(b => b.is_active !== false) || cachedBoards[0];
    const targetBoard = filterBoard || saved.boardId || firstActiveBoard?.id || '';
    if (boardSel && targetBoard && cachedBoards.some(b => b.id === targetBoard)) {
      boardSel.value = targetBoard;
    }

    syncCascadeSelects({ boardSel, classSel, subjectSel, chapterSel, isFilter: false, chapterOptionalLabel });

    const targetClass = filterClass || saved.classId;
    if (classSel && targetClass && Array.from(classSel.options).some(o => o.value === targetClass)) {
      classSel.value = targetClass;
      syncCascadeSelects({ boardSel, classSel, subjectSel, chapterSel, isFilter: false, chapterOptionalLabel });
    } else if (classSel && !classSel.value) {
      const firstActiveCls = cachedClasses.find(c => c.board_id === boardSel?.value && c.is_active !== false);
      if (firstActiveCls) {
        classSel.value = firstActiveCls.id;
        syncCascadeSelects({ boardSel, classSel, subjectSel, chapterSel, isFilter: false, chapterOptionalLabel });
      }
    }

    const targetSubject = filterSubject || saved.subjectId;
    if (subjectSel && targetSubject && Array.from(subjectSel.options).some(o => o.value === targetSubject)) {
      subjectSel.value = targetSubject;
      syncCascadeSelects({ boardSel, classSel, subjectSel, chapterSel, isFilter: false, chapterOptionalLabel });
    }

    const targetType = filterType || saved.type;
    if (typeSel && targetType && Array.from(typeSel.options).some(o => o.value === targetType)) {
      typeSel.value = targetType;
    }
  }

  function parsePdfFilenameMetadata(filename, subjectId) {
    const base = String(filename || '').replace(/\.pdf$/i, '').trim();
    const subjectChapters = cachedChapters.filter(ch => ch.subject_id === subjectId);

    // Detect chapter number from patterns like ch1, ch_02, chapter-3, or leading 01_
    let matchedChapter = null;
    const chMatch = base.match(/(?:^|[\s._-])(?:ch(?:apter)?[\s._-]*)(\d{1,2})(?=[\s._-]|$)/i) || base.match(/^(\d{1,2})[\s._-]+/);
    if (chMatch) {
      const num = parseInt(chMatch[1], 10);
      matchedChapter = subjectChapters.find(ch => ch.chapter_number === num) || null;
    }

    // Fallback: match chapter title words if chapter number wasn't explicit
    if (!matchedChapter && subjectChapters.length) {
      const normalizedFile = base.toLowerCase().replace(/[_-]+/g, ' ');
      matchedChapter = subjectChapters.find(ch => normalizedFile.includes(ch.title.toLowerCase())) || null;
    }

    // Detect exam year (2015..2030)
    let year = '';
    const yearMatch = base.match(/\b(201\d|202\d|2030)\b/);
    if (yearMatch) {
      year = parseInt(yearMatch[1], 10);
    }

    // Clean human-friendly title
    const cleanTitle = base
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled PDF Resource';

    return {
      title: cleanTitle,
      chapterId: matchedChapter ? matchedChapter.id : '',
      year
    };
  }

  // DOM Elements
  const navItems = document.querySelectorAll('.admin-nav-item');
  const tabPanes = document.querySelectorAll('.admin-tab-pane');
  const pageTitle = document.getElementById('admin-page-title');
  const userEmailSpan = document.getElementById('admin-user-email');

  async function init() {
    const isAuthorized = await AuthService.requireAdminAuth('login.html');
    if (!isAuthorized) return;
    document.body.style.visibility = 'visible';

    const user = await AuthService.getCurrentUser();
    if (userEmailSpan) userEmailSpan.textContent = user.email || 'Admin User';

    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const tab = item.getAttribute('data-tab');
        switchTab(tab);
      });
    });

    document.getElementById('admin-menu-toggle')?.addEventListener('click', () => {
      document.getElementById('admin-sidebar').classList.toggle('open');
    });

    document.getElementById('admin-logout-btn')?.addEventListener('click', () => {
      AuthService.signOut();
    });

    await refreshHierarchyCaches();
    await loadOverview();
    setupModalsAndEvents();
    bindDelegatedUiActions();
    window.AdminVideos?.init({
      getBoards: () => cachedBoards,
      getClasses: () => cachedClasses,
      getSubjects: () => cachedSubjects,
      getChapters: () => cachedChapters,
      syncCascadeSelects
    });
  }

  function bindDelegatedUiActions() {
    document.addEventListener('click', (e) => {
      const switchEl = e.target.closest('[data-switch-tab]');
      if (switchEl) {
        switchTab(switchEl.getAttribute('data-switch-tab'));
        return;
      }

      const closeEl = e.target.closest('[data-close-dialog]');
      if (closeEl) {
        const dlgId = closeEl.getAttribute('data-close-dialog');
        document.getElementById(dlgId)?.close();
        return;
      }

      const triggerEl = e.target.closest('[data-trigger-click]');
      if (triggerEl) {
        const targetId = triggerEl.getAttribute('data-trigger-click');
        document.getElementById(targetId)?.click();
        return;
      }

      const actionEl = e.target.closest('[data-admin-action]');
      if (!actionEl) return;
      const action = actionEl.getAttribute('data-admin-action');
      const id = actionEl.getAttribute('data-id');
      const arg = actionEl.getAttribute('data-arg');
      const boolArg = arg === 'true';

      switch (action) {
        case 'filterClassesByBoard': return filterClassesByBoard(id);
        case 'toggleBoardActive': return toggleBoardActive(id, boolArg);
        case 'editBoard': return editBoard(id);
        case 'deleteBoard': return deleteBoard(id);
        case 'viewSubjectsForClass': return viewSubjectsForClass(id, arg);
        case 'toggleClassActive': return toggleClassActive(id, boolArg);
        case 'editClass': return editClass(id);
        case 'deleteClass': return deleteClass(id);
        case 'editSubject': return editSubject(id);
        case 'deleteSubject': return deleteSubject(id);
        case 'editChapter': return editChapter(id);
        case 'deleteChapter': return deleteChapter(id);
        case 'uploadPdfForResource': return uploadPdfForResource(id);
        case 'togglePublish': return togglePublish(id, boolArg);
        case 'editResource': return editResource(id);
        case 'deleteResource': return deleteResource(id);
        case 'toggleQuizStatus': return toggleQuizStatus(id, arg);
        case 'editQuizQuestion': return editQuizQuestion(id);
        case 'deleteQuizQuestion': return deleteQuizQuestion(id);
        case 'openContactMessageModal': return openContactMessageModal(id);
        case 'updateMessageStatus': return updateMessageStatus(id, arg);
        case 'deleteContactMessage': return deleteContactMessage(id);
        case 'editStudyTab': return editStudyTab(id);
        case 'toggleStudyTabVisibility': return toggleStudyTabVisibility(id, boolArg);
        case 'deleteStudyTab': return deleteStudyTab(id);
        case 'checklistDrillDown': return checklistDrillDown(id, arg);
        case 'checklistQuickUpload': {
          const [bId, cId, sId, chId, colKey] = String(id || '').split('|');
          return checklistQuickUpload(bId, cId, sId, chId, colKey);
        }
        case 'checklistInspectCell': {
          const [bId, cId, sId, chId, colKey] = String(id || '').split('|');
          return checklistInspectCell(bId, cId, sId, chId, colKey);
        }
        case 'checklistGoToChapters': {
          const [bId, cId, sId] = String(id || '').split('|');
          return checklistGoToChapters(bId, cId, sId);
        }
      }
    });

    document.getElementById('migrate-textbooks-btn')?.addEventListener('click', migrateLegacyTextbooks);

    contentBulkSelector = createTableBulkSelector({
      tableBodyId: 'resources-table-body',
      selectAllIds: ['content-select-all', 'content-select-all-bar'],
      countBadgeId: 'content-selected-count',
      clearBtnId: 'content-clear-selection-btn',
      deleteBtnId: 'content-bulk-delete-btn',
      checkboxClass: 'content-row-checkbox',
      itemLabel: 'study resource',
      onDeleteIds: async (ids) => {
        try {
          const deleted = await DbService.deleteResourcesBulk(ids);
          UI.showToast(`Deleted ${deleted} study resource${deleted === 1 ? '' : 's'}.`, 'info');
          await loadContent();
          await loadOverview();
        } catch (err) {
          UI.showToast('Error deleting study resources: ' + err.message, 'error');
        }
      }
    });

    quizBulkSelector = createTableBulkSelector({
      tableBodyId: 'quiz-questions-table-body',
      selectAllIds: ['quiz-select-all', 'quiz-select-all-bar'],
      countBadgeId: 'quiz-selected-count',
      clearBtnId: 'quiz-clear-selection-btn',
      deleteBtnId: 'quiz-bulk-delete-btn',
      checkboxClass: 'quiz-row-checkbox',
      itemLabel: 'quiz question',
      onDeleteIds: async (ids) => {
        try {
          const deleted = await DbService.deleteQuizQuestionsBulk(ids);
          UI.showToast(`Deleted ${deleted} quiz question${deleted === 1 ? '' : 's'}.`, 'info');
          await loadQuizQuestions();
          await loadOverview();
        } catch (err) {
          UI.showToast('Error deleting quiz questions: ' + err.message, 'error');
        }
      }
    });
  }

  /** Creates reusable Select-All, indeterminate, counter, and Bulk-Delete state for admin tables. */
  function createTableBulkSelector({
    tableBodyId,
    selectAllIds,
    countBadgeId,
    clearBtnId,
    deleteBtnId,
    checkboxClass,
    itemLabel,
    onDeleteIds
  }) {
    const selectedIds = new Set();
    const getBody = () => document.getElementById(tableBodyId);
    const getRowCheckboxes = () => Array.from(getBody()?.querySelectorAll(`input.${checkboxClass}`) || []);

    function sync() {
      const checkboxes = getRowCheckboxes();
      const total = checkboxes.length;
      const visibleSelected = checkboxes.filter(cb => selectedIds.has(cb.dataset.id)).length;
      const count = selectedIds.size;
      const allChecked = total > 0 && visibleSelected === total;
      const isIndeterminate = visibleSelected > 0 && visibleSelected < total;

      selectAllIds.forEach((elId) => {
        const master = document.getElementById(elId);
        if (!master) return;
        master.disabled = total === 0;
        master.checked = allChecked;
        master.indeterminate = isIndeterminate;
      });

      const badge = document.getElementById(countBadgeId);
      if (badge) {
        badge.textContent = `${count} selected`;
        badge.className = count > 0 ? 'badge badge-primary' : 'badge badge-secondary';
      }

      const clearBtn = document.getElementById(clearBtnId);
      if (clearBtn) clearBtn.classList.toggle('hidden', count === 0);

      const delBtn = document.getElementById(deleteBtnId);
      if (delBtn) {
        delBtn.disabled = count === 0;
        delBtn.textContent = count > 0 ? `Delete Selected (${count})` : 'Delete Selected';
      }
    }

    function reset() {
      selectedIds.clear();
      sync();
    }

    selectAllIds.forEach((elId) => {
      document.getElementById(elId)?.addEventListener('change', (e) => {
        const checked = e.target.checked;
        getRowCheckboxes().forEach((cb) => {
          cb.checked = checked;
          if (checked) selectedIds.add(cb.dataset.id);
          else selectedIds.delete(cb.dataset.id);
        });
        sync();
      });
    });

    getBody()?.addEventListener('change', (e) => {
      const cb = e.target.closest(`input.${checkboxClass}`);
      if (!cb) return;
      if (cb.checked) selectedIds.add(cb.dataset.id);
      else selectedIds.delete(cb.dataset.id);
      sync();
    });

    document.getElementById(clearBtnId)?.addEventListener('click', reset);

    document.getElementById(deleteBtnId)?.addEventListener('click', async () => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;
      const noun = ids.length === 1 ? itemLabel : `${itemLabel}s`;
      if (!confirm(`Delete ${ids.length} selected ${noun} permanently? This destructive action cannot be undone.`)) return;

      const delBtn = document.getElementById(deleteBtnId);
      if (delBtn) {
        delBtn.disabled = true;
        delBtn.textContent = 'Deleting...';
      }
      try {
        await onDeleteIds(ids);
      } finally {
        sync();
      }
    });

    return { reset, sync };
  }

  function switchTab(tabKey) {
    currentTab = tabKey;
    navItems.forEach(i => i.classList.toggle('active', i.getAttribute('data-tab') === tabKey));
    tabPanes.forEach(p => p.classList.toggle('active', p.id === `tab-${tabKey}`));

    const titles = {
      overview: 'Overview Dashboard',
      boards: 'Manage Education Boards & Classes',
      subjects: 'Manage Subjects',
      chapters: 'Manage Chapters',
      content: 'Content Manager',
      checklist: 'Content Upload Checklist',
      videos: 'Animated Video Lessons Manager',
      quiz: 'Quiz Question Bank Management',
      messages: 'Student Messages & Support Inbox',
      'study-tabs': 'Manage Study Tabs',
      'ai-assistant': 'AI Study Assistant Controls & Quota',
      uploads: 'Upload Manager (Storage)',
      preview: 'Student Viewer Simulator'
    };
    if (pageTitle) pageTitle.textContent = titles[tabKey] || 'Admin Portal';

    if (tabKey === 'overview') loadOverview();
    if (tabKey === 'boards') loadBoardsAndClasses();
    if (tabKey === 'subjects') loadSubjects();
    if (tabKey === 'chapters') loadChapters();
    if (tabKey === 'content') loadContent();
    if (tabKey === 'checklist') loadContentChecklist({ forceRefresh: true });
    if (tabKey === 'videos') window.AdminVideos?.load();
    if (tabKey === 'quiz') loadQuizQuestions();
    if (tabKey === 'messages') loadContactMessages();
    if (tabKey === 'study-tabs') loadStudyTabs();
    if (tabKey === 'ai-assistant') loadAiUsageDashboard();
    if (tabKey === 'preview') updatePreview();
  }

  /* ==========================================================================
     Hierarchy Caches & Shared Cascading Dropdown Helpers
     ========================================================================== */
  async function refreshHierarchyCaches() {
    const [boards, classes, subjects, chapters, studyTabs] = await Promise.all([
      DbService.getBoards({ activeOnly: false }),
      DbService.getClasses(null, { activeOnly: false }),
      DbService.getSubjects(null, null, { activeOnly: false }),
      DbService.getChapters(null, { activeOnly: false }),
      DbService.getStudyTabs ? DbService.getStudyTabs({ visibleOnly: false }) : Promise.resolve([])
    ]);
    cachedBoards = boards || [];
    cachedClasses = classes || [];
    cachedSubjects = subjects || [];
    cachedChapters = chapters || [];
    cachedStudyTabs = studyTabs || [];

    syncAllCurriculumFilters();
    syncResourceTypeSelects();
  }

  function fillSelect(selectEl, items, { placeholder = null, labelFn = i => i.name, valueFn = i => i.id, preserveValue = true } = {}) {
    if (!selectEl) return;
    const prev = preserveValue ? selectEl.value : '';
    selectEl.innerHTML = '';
    if (placeholder !== null) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = placeholder;
      selectEl.appendChild(opt);
    }
    items.forEach(item => {
      const opt = document.createElement('option');
      opt.value = valueFn(item);
      opt.textContent = labelFn(item);
      selectEl.appendChild(opt);
    });
    if (preserveValue && prev && Array.from(selectEl.options).some(o => o.value === prev)) {
      selectEl.value = prev;
    }
  }

  function syncCascadeSelects({ boardSel, classSel, subjectSel, chapterSel, isFilter = true, chapterOptionalLabel = null }) {
    if (boardSel) {
      fillSelect(boardSel, cachedBoards, {
        placeholder: isFilter ? 'All Boards' : '-- Select Board --',
        labelFn: b => b.is_active === false ? `${b.name} (${b.code}) [Inactive]` : `${b.name} (${b.code})`
      });
      if (!isFilter && !boardSel.value && cachedBoards.length > 0) {
        boardSel.value = cachedBoards[0].id;
      }
    }

    const selectedBoardId = boardSel?.value || null;
    const filteredClasses = selectedBoardId
      ? cachedClasses.filter(c => c.board_id === selectedBoardId)
      : cachedClasses;

    if (classSel) {
      fillSelect(classSel, filteredClasses, {
        placeholder: isFilter ? 'All Classes' : '-- Select Class --',
        labelFn: c => c.is_active === false ? `${c.name} [Inactive]` : c.name
      });
      if (!isFilter && !classSel.value && filteredClasses.length > 0) {
        classSel.value = filteredClasses[0].id;
      }
    }

    const selectedClassId = classSel?.value || null;
    const filteredSubjects = cachedSubjects.filter(s => {
      if (selectedBoardId && s.board_id !== selectedBoardId) return false;
      if (selectedClassId && s.class_id !== selectedClassId) return false;
      return true;
    });

    if (subjectSel) {
      fillSelect(subjectSel, filteredSubjects, {
        placeholder: isFilter ? 'All Subjects' : (filteredSubjects.length ? '-- Select Subject --' : 'No subjects in class'),
        labelFn: s => s.name
      });
      if (!isFilter && !subjectSel.value && filteredSubjects.length > 0) {
        subjectSel.value = filteredSubjects[0].id;
      }
    }

    const selectedSubjectId = subjectSel?.value || null;
    const filteredChapters = selectedSubjectId
      ? cachedChapters.filter(ch => ch.subject_id === selectedSubjectId)
      : (isFilter ? [] : []);

    if (chapterSel) {
      fillSelect(chapterSel, filteredChapters, {
        placeholder: chapterOptionalLabel || (isFilter ? 'All Chapters' : '-- Select Chapter --'),
        labelFn: ch => `Ch ${ch.chapter_number}: ${ch.title}`
      });
    }
  }

  function syncAllCurriculumFilters() {
    // Classes tab board filter + modal
    fillSelect(document.getElementById('admin-class-board-filter'), cachedBoards, { placeholder: 'All Education Boards' });
    fillSelect(document.getElementById('class-board-select'), cachedBoards, {
      placeholder: null,
      labelFn: b => `${b.name} (${b.code})`
    });

    // Subjects tab filter + modal
    syncCascadeSelects({
      boardSel: document.getElementById('admin-subject-board-filter'),
      classSel: document.getElementById('admin-subject-class-filter'),
      isFilter: true
    });
    syncCascadeSelects({
      boardSel: document.getElementById('sub-board-select'),
      classSel: document.getElementById('sub-class-select'),
      isFilter: false
    });

    // Chapters tab filter + modal
    syncCascadeSelects({
      boardSel: document.getElementById('admin-chapter-board-filter'),
      classSel: document.getElementById('admin-chapter-class-filter'),
      subjectSel: document.getElementById('admin-chapter-subject-filter'),
      isFilter: true
    });
    syncCascadeSelects({
      boardSel: document.getElementById('chap-board-select'),
      classSel: document.getElementById('chap-class-select'),
      subjectSel: document.getElementById('chap-subject-select'),
      isFilter: false
    });

    // Content tab filter + modal
    syncCascadeSelects({
      boardSel: document.getElementById('admin-content-board-filter'),
      classSel: document.getElementById('admin-content-class-filter'),
      subjectSel: document.getElementById('admin-content-subject-filter'),
      isFilter: true
    });

    // Checklist tab filters
    syncCascadeSelects({
      boardSel: document.getElementById('admin-checklist-board-filter'),
      classSel: document.getElementById('admin-checklist-class-filter'),
      subjectSel: document.getElementById('admin-checklist-subject-filter'),
      isFilter: true
    });
    syncCascadeSelects({
      boardSel: document.getElementById('res-board-select'),
      classSel: document.getElementById('res-class-select'),
      subjectSel: document.getElementById('res-subject-select'),
      chapterSel: document.getElementById('res-chapter-select'),
      isFilter: false,
      chapterOptionalLabel: '-- General / No Chapter --'
    });

    // Quiz tab filter + question modal + bulk modal
    syncCascadeSelects({
      boardSel: document.getElementById('admin-quiz-board-filter'),
      classSel: document.getElementById('admin-quiz-class-filter'),
      subjectSel: document.getElementById('admin-quiz-subject-filter'),
      chapterSel: document.getElementById('admin-quiz-chapter-filter'),
      isFilter: true
    });
    syncCascadeSelects({
      boardSel: document.getElementById('qq-board-select'),
      classSel: document.getElementById('qq-class-select'),
      subjectSel: document.getElementById('qq-subject-select'),
      chapterSel: document.getElementById('qq-chapter-select'),
      isFilter: false
    });
    syncCascadeSelects({
      boardSel: document.getElementById('bulk-board-select'),
      classSel: document.getElementById('bulk-class-select'),
      subjectSel: document.getElementById('bulk-subject-select'),
      chapterSel: document.getElementById('bulk-chapter-select'),
      isFilter: false,
      chapterOptionalLabel: '-- From File / Auto --'
    });
    syncCascadeSelects({
      boardSel: document.getElementById('bulk-res-board-select'),
      classSel: document.getElementById('bulk-res-class-select'),
      subjectSel: document.getElementById('bulk-res-subject-select'),
      isFilter: false
    });
  }

  function getConfiguredResourceTypeOptions() {
    const fallback = [
      { value: 'textbook', label: 'Textbook', isVisible: true },
      { value: 'notes', label: 'Notes', isVisible: true },
      { value: 'short_notes', label: 'Short Notes', isVisible: true },
      { value: 'pyq', label: 'PYQ', isVisible: true },
      { value: 'chapterwise_pyq', label: 'Chapterwise PYQ', isVisible: true },
      { value: 'pyq_solution', label: 'PYQ Solution', isVisible: true }
    ];
    if (!Array.isArray(cachedStudyTabs) || cachedStudyTabs.length === 0) return fallback;

    const seen = new Set();
    const list = [];
    cachedStudyTabs.forEach(tab => {
      if (!tab.resource_type) return;
      if (seen.has(tab.resource_type)) return;
      seen.add(tab.resource_type);
      list.push({
        value: tab.resource_type,
        label: tab.is_visible === false ? `${tab.label} (Hidden)` : tab.label,
        isVisible: tab.is_visible !== false
      });
    });
    return list.length ? list : fallback;
  }

  function syncResourceTypeSelects() {
    const options = getConfiguredResourceTypeOptions();
    const targets = [
      { el: document.getElementById('admin-content-type-filter'), includeAll: true },
      { el: document.getElementById('res-type-select'), includeAll: false },
      { el: document.getElementById('bulk-res-type-select'), includeAll: false }
    ];

    targets.forEach(({ el, includeAll }) => {
      if (!el) return;
      const prev = el.value;
      el.innerHTML = '';
      if (includeAll) {
        const allOpt = document.createElement('option');
        allOpt.value = '';
        allOpt.textContent = 'All Types';
        el.appendChild(allOpt);
      }
      options.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.value;
        opt.textContent = item.label;
        el.appendChild(opt);
      });
      if (prev && Array.from(el.options).some(o => o.value === prev)) {
        el.value = prev;
      } else if (!includeAll && options.length) {
        el.value = options[0].value;
      }
    });
  }

  function updateMessageBadgeCount(newCount) {
    const num = Number(newCount) || 0;
    const statEl = document.getElementById('stat-new-messages');
    const navBadge = document.getElementById('admin-nav-msg-badge');
    if (statEl) statEl.textContent = num;
    if (navBadge) {
      navBadge.textContent = num;
      navBadge.classList.toggle('hidden', num <= 0);
    }
  }

  /* ==========================================================================
     Tab 1: Overview
     ========================================================================== */
  async function loadOverview() {
    try {
      const stats = await DbService.getAdminOverviewStats();
      document.getElementById('stat-total-subjects').textContent = stats.totalSubjects;
      document.getElementById('stat-total-chapters').textContent = stats.totalChapters;
      document.getElementById('stat-total-resources').textContent = stats.totalResources;
      document.getElementById('stat-published-drafts').textContent = `${stats.publishedResources} / ${stats.draftResources}`;
      updateMessageBadgeCount(stats.newMessagesCount || 0);

      const recentSlice = await DbService.getResources({ onlyPublished: false, limit: 6 });
      const recentTable = document.getElementById('overview-recent-table-body');

      if (recentSlice.length === 0) {
        recentTable.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No materials created yet.</td></tr>`;
        return;
      }

      recentTable.innerHTML = recentSlice.map(r => `
        <tr>
          <td style="font-weight: 600;">${UI.escapeHtml(r.title)}</td>
          <td><span class="badge badge-primary">${UI.escapeHtml(r.type.toUpperCase())}</span></td>
          <td>${UI.escapeHtml(r.subjects?.name || 'Subject')}</td>
          <td>
            <span class="badge ${r.is_published ? 'badge-success' : 'badge-warning'}">
              ${r.is_published ? 'Published' : 'Draft'}
            </span>
          </td>
          <td style="font-size: 0.8rem; color: var(--text-muted);">${new Date(r.created_at).toLocaleDateString()}</td>
        </tr>
      `).join('');
    } catch (e) {
      console.error('Failed to load overview:', e);
    }
  }

  /* ==========================================================================
     Tab 2: Boards & Classes Management
     ========================================================================== */
  async function loadBoardsAndClasses() {
    await refreshHierarchyCaches();
    renderBoardsTable();
    renderClassesTable();
  }

  function renderBoardsTable() {
    const tableBody = document.getElementById('boards-table-body');
    if (!cachedBoards.length) {
      tableBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No education boards configured yet. Click "+ Add Education Board" to create one.</td></tr>`;
      return;
    }

    tableBody.innerHTML = cachedBoards.map(b => {
      const boardClasses = cachedClasses.filter(c => c.board_id === b.id);
      const activeCount = boardClasses.filter(c => c.is_active !== false).length;
      const classesSummary = boardClasses.length
        ? boardClasses.map(c => `<span class="badge ${c.is_active !== false ? 'badge-secondary' : 'badge-warning'}" style="margin-right: 0.25rem; margin-bottom: 0.2rem;">${UI.escapeHtml(c.name)}</span>`).join('')
        : '<span class="text-muted" style="font-size:0.82rem;">No classes yet</span>';

      return `
        <tr>
          <td style="font-weight: 600;">${UI.escapeHtml(b.name)}</td>
          <td><code>${UI.escapeHtml(b.code)}</code></td>
          <td style="font-size: 0.82rem; color: var(--text-secondary); max-width: 240px;">${UI.escapeHtml(b.description || '—')}</td>
          <td>
            <div>${classesSummary}</div>
            <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.25rem;">${activeCount} active / ${boardClasses.length} total</div>
          </td>
          <td>
            <span class="badge ${b.is_active !== false ? 'badge-success' : 'badge-warning'}">
              ${b.is_active !== false ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
              <button type="button" class="btn btn-sm btn-outline" data-admin-action="filterClassesByBoard" data-id="${UI.escapeHtml(b.id)}">Classes</button>
              <button type="button" class="btn btn-sm btn-ghost" data-admin-action="toggleBoardActive" data-id="${UI.escapeHtml(b.id)}" data-arg="${b.is_active === false}">
                ${b.is_active !== false ? 'Deactivate' : 'Activate'}
              </button>
              <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editBoard" data-id="${UI.escapeHtml(b.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteBoard" data-id="${UI.escapeHtml(b.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    contentBulkSelector?.sync();
  }

  function renderClassesTable() {
    const tableBody = document.getElementById('classes-table-body');
    const boardFilter = document.getElementById('admin-class-board-filter')?.value || '';
    const list = boardFilter ? cachedClasses.filter(c => c.board_id === boardFilter) : cachedClasses;

    if (!list.length) {
      tableBody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No classes found for the selected education board.</td></tr>`;
      return;
    }

    tableBody.innerHTML = list.map(c => {
      const board = cachedBoards.find(b => b.id === c.board_id);
      const classSubjects = cachedSubjects.filter(s => s.class_id === c.id);

      return `
        <tr>
          <td style="font-weight: 600;">${UI.escapeHtml(c.name)}</td>
          <td><code>${UI.escapeHtml(c.code)}</code></td>
          <td>${UI.escapeHtml(board?.name || c.boards?.name || '—')}</td>
          <td>
            <span class="badge badge-primary">${classSubjects.length} Subject${classSubjects.length === 1 ? '' : 's'}</span>
          </td>
          <td>
            <span class="badge ${c.is_active !== false ? 'badge-success' : 'badge-warning'}">
              ${c.is_active !== false ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
              <button type="button" class="btn btn-sm btn-outline" data-admin-action="viewSubjectsForClass" data-id="${UI.escapeHtml(c.board_id)}" data-arg="${UI.escapeHtml(c.id)}">View Subjects</button>
              <button type="button" class="btn btn-sm btn-ghost" data-admin-action="toggleClassActive" data-id="${UI.escapeHtml(c.id)}" data-arg="${c.is_active === false}">
                ${c.is_active !== false ? 'Deactivate' : 'Activate'}
              </button>
              <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editClass" data-id="${UI.escapeHtml(c.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteClass" data-id="${UI.escapeHtml(c.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    contentBulkSelector?.sync();
  }

  function filterClassesByBoard(boardId) {
    const sel = document.getElementById('admin-class-board-filter');
    if (sel) sel.value = boardId;
    renderClassesTable();
    document.getElementById('classes-table-body')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function viewSubjectsForClass(boardId, classId) {
    switchTab('subjects');
    const bSel = document.getElementById('admin-subject-board-filter');
    const cSel = document.getElementById('admin-subject-class-filter');
    if (bSel) bSel.value = boardId;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, isFilter: true });
    if (cSel) cSel.value = classId;
    loadSubjects();
  }

  /* ==========================================================================
     Tab 3: Subjects
     ========================================================================== */
  async function loadSubjects() {
    await refreshHierarchyCaches();
    const boardId = document.getElementById('admin-subject-board-filter')?.value || '';
    const classId = document.getElementById('admin-subject-class-filter')?.value || '';

    const list = cachedSubjects.filter(s => {
      if (boardId && s.board_id !== boardId) return false;
      if (classId && s.class_id !== classId) return false;
      return true;
    });

    const countBadge = document.getElementById('admin-subjects-count');
    if (countBadge) countBadge.textContent = `${list.length} Subject${list.length === 1 ? '' : 's'}`;

    const tableBody = document.getElementById('subjects-table-body');
    if (!list.length) {
      tableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">No subjects found for this board/class filter.</td></tr>`;
      return;
    }

    tableBody.innerHTML = list.map(s => {
      const board = cachedBoards.find(b => b.id === s.board_id);
      const cls = cachedClasses.find(c => c.id === s.class_id);
      return `
        <tr>
          <td>${s.display_order ?? 0}</td>
          <td style="font-weight: 600;">${UI.escapeHtml(s.name)}</td>
          <td><code>${UI.escapeHtml(s.code)}</code></td>
          <td style="font-size: 0.82rem;">
            <div><strong>${UI.escapeHtml(board?.code || board?.name || 'Board')}</strong></div>
            <div class="text-muted">${UI.escapeHtml(cls?.name || 'Class')}</div>
          </td>
          <td>
            <span style="display: inline-block; width: 14px; height: 14px; border-radius: 50%; background: ${UI.escapeHtml(s.color || '#4f46e5')}; vertical-align: middle; margin-right: 6px;"></span>
            <span>${UI.escapeHtml(s.icon || 'book')}</span>
          </td>
          <td>
            <span class="badge ${s.is_active !== false ? 'badge-success' : 'badge-warning'}">
              ${s.is_active !== false ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div style="display: flex; gap: 0.4rem;">
              <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editSubject" data-id="${UI.escapeHtml(s.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteSubject" data-id="${UI.escapeHtml(s.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    contentBulkSelector?.sync();
  }

  /* ==========================================================================
     Tab 4: Chapters
     ========================================================================== */
  async function loadChapters() {
    const subjectFilter = document.getElementById('admin-chapter-subject-filter');
    const subjectId = subjectFilter?.value || null;
    const tableBody = document.getElementById('chapters-table-body');
    const countBadge = document.getElementById('admin-chapters-count');

    if (!subjectId) {
      const boardId = document.getElementById('admin-chapter-board-filter')?.value || '';
      const classId = document.getElementById('admin-chapter-class-filter')?.value || '';
      const matchingSubs = cachedSubjects.filter(s => (!boardId || s.board_id === boardId) && (!classId || s.class_id === classId));
      const subIds = new Set(matchingSubs.map(s => s.id));
      const chapters = cachedChapters.filter(ch => subIds.has(ch.subject_id));
      countBadge.textContent = `${chapters.length} Chapters`;
      renderChapterRows(chapters, tableBody);
      return;
    }

    const chapters = await DbService.getChapters(subjectId, { activeOnly: false });
    countBadge.textContent = `${chapters.length} Chapters`;
    renderChapterRows(chapters, tableBody);
  }

  function renderChapterRows(chapters, tableBody) {
    if (!chapters.length) {
      tableBody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No chapters found for this selection.</td></tr>`;
      return;
    }
    tableBody.innerHTML = chapters.map(ch => {
      const sub = cachedSubjects.find(s => s.id === ch.subject_id);
      return `
        <tr>
          <td><span class="chapter-number-badge">Ch ${ch.chapter_number}</span></td>
          <td style="font-weight: 600;">
            <div>${UI.escapeHtml(ch.title)}</div>
            ${sub ? `<div style="font-size:0.75rem; color: var(--text-muted);">${UI.escapeHtml(sub.name)}</div>` : ''}
          </td>
          <td style="font-size: 0.85rem; color: var(--text-secondary); max-width: 320px;">${UI.escapeHtml(ch.description || '—')}</td>
          <td><span class="badge ${ch.is_active !== false ? 'badge-success' : 'badge-warning'}">${ch.is_active !== false ? 'Active' : 'Inactive'}</span></td>
          <td>
            <div style="display: flex; gap: 0.4rem;">
              <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editChapter" data-id="${UI.escapeHtml(ch.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteChapter" data-id="${UI.escapeHtml(ch.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    contentBulkSelector?.sync();
  }

  /* ==========================================================================
     Tab 5B: Dynamic Content Upload Checklist (Per Board, Class & Tab)
     ========================================================================== */
  const SUBJECT_WIDE_RESOURCE_TYPES = new Set(['textbook', 'pyq', 'pyq_solution']);

  function buildChecklistColumns(includeHidden) {
    const cols = [];
    const seenKeys = new Set();

    const sortedTabs = [...(cachedStudyTabs || [])]
      .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0));

    sortedTabs.forEach(tab => {
      const key = String(tab.tab_key || '').toLowerCase();
      if (key === 'bookmarks') return; // Personal student bookmarks are not uploaded curriculum content
      const isVisible = tab.is_visible !== false;
      const url = String(tab.target_url || '').toLowerCase();

      if (tab.resource_type) {
        const colKey = `res:${tab.resource_type}`;
        if (seenKeys.has(colKey)) return;
        seenKeys.add(colKey);
        cols.push({
          colKey,
          kind: 'resource',
          resourceType: tab.resource_type,
          tabKey: key,
          label: tab.label || tab.resource_type,
          isVisible,
          isBuiltIn: Boolean(tab.is_built_in),
          isExtra: false
        });
        return;
      }

      if (key === 'quiz') {
        if (!seenKeys.has('quiz')) {
          seenKeys.add('quiz');
          cols.push({
            colKey: 'quiz',
            kind: 'quiz',
            resourceType: null,
            tabKey: 'quiz',
            label: tab.label || 'Quiz',
            isVisible,
            isBuiltIn: Boolean(tab.is_built_in),
            isExtra: false
          });
        }
        return;
      }

      if (key === 'animated-concepts' || url.includes('animated-concepts')) {
        if (!seenKeys.has('video')) {
          seenKeys.add('video');
          cols.push({
            colKey: 'video',
            kind: 'video',
            resourceType: null,
            tabKey: key || 'animated-concepts',
            label: tab.label || 'Animated Videos',
            isVisible,
            isBuiltIn: Boolean(tab.is_built_in),
            isExtra: false
          });
        }
      }
    });

    // Include any resource types already present in DB even if their tab was deleted or unconfigured
    (checklistDataset.resources || []).forEach(r => {
      if (!r?.type) return;
      const colKey = `res:${r.type}`;
      if (seenKeys.has(colKey)) return;
      seenKeys.add(colKey);
      cols.push({
        colKey,
        kind: 'resource',
        resourceType: r.type,
        tabKey: r.type.replace(/_/g, '-'),
        label: r.type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
        isVisible: true,
        isBuiltIn: false,
        isExtra: true
      });
    });

    if ((checklistDataset.videoLessons || []).length > 0 && !seenKeys.has('video')) {
      seenKeys.add('video');
      cols.push({
        colKey: 'video',
        kind: 'video',
        resourceType: null,
        tabKey: 'animated-concepts',
        label: 'Animated Videos',
        isVisible: true,
        isBuiltIn: false,
        isExtra: true
      });
    }

    return cols.filter(c => includeHidden || c.isVisible || c.isExtra);
  }

  function syncChecklistTabFilterSelect(columns) {
    const sel = document.getElementById('admin-checklist-tab-filter');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">All Study Tabs</option>';
    columns.forEach(col => {
      const opt = document.createElement('option');
      opt.value = col.colKey;
      opt.textContent = col.isVisible === false ? `${col.label} (Hidden)` : col.label;
      sel.appendChild(opt);
    });
    if (prev && columns.some(c => c.colKey === prev)) {
      sel.value = prev;
    } else {
      sel.value = '';
    }
  }

  function indexChecklistItems() {
    const chapterMap = new Map();
    const subjectMap = new Map();

    const bump = (map, key, isPublished) => {
      if (!key) return;
      const curr = map.get(key) || { pub: 0, draft: 0 };
      if (isPublished) curr.pub += 1;
      else curr.draft += 1;
      map.set(key, curr);
    };

    (checklistDataset.resources || []).forEach(r => {
      if (!r?.subject_id || !r?.type) return;
      const colKey = `res:${r.type}`;
      const isPub = r.is_published !== false;
      if (r.chapter_id) {
        bump(chapterMap, `${r.chapter_id}::${colKey}`, isPub);
      } else {
        bump(subjectMap, `${r.subject_id}::${colKey}`, isPub);
      }
    });

    (checklistDataset.quizQuestions || []).forEach(q => {
      if (!q?.subject_id) return;
      const isPub = q.status === 'published';
      if (q.chapter_id) {
        bump(chapterMap, `${q.chapter_id}::quiz`, isPub);
      } else {
        bump(subjectMap, `${q.subject_id}::quiz`, isPub);
      }
    });

    (checklistDataset.videoLessons || []).forEach(v => {
      if (!v?.subject_id) return;
      const isPub = v.status === 'published';
      if (v.chapter_id) {
        bump(chapterMap, `${v.chapter_id}::video`, isPub);
      } else {
        bump(subjectMap, `${v.subject_id}::video`, isPub);
      }
    });

    return { chapterMap, subjectMap };
  }

  function evaluateChecklistCell(col, subjectId, chapterId, counts) {
    const chStat = counts.chapterMap.get(`${chapterId}::${col.colKey}`) || { pub: 0, draft: 0 };
    const subStat = counts.subjectMap.get(`${subjectId}::${col.colKey}`) || { pub: 0, draft: 0 };

    if (chStat.pub > 0) {
      return {
        status: 'done',
        isCovered: true,
        pub: chStat.pub,
        draft: chStat.draft,
        text: `&#10003; ${chStat.pub} Pub${chStat.draft > 0 ? ` (+${chStat.draft}D)` : ''}`,
        title: `${chStat.pub} published in this chapter — click to view`
      };
    }
    if (chStat.draft > 0) {
      return {
        status: 'draft',
        isCovered: false,
        pub: 0,
        draft: chStat.draft,
        text: `Draft (${chStat.draft})`,
        title: `${chStat.draft} draft saved in this chapter — click to publish`
      };
    }
    if (SUBJECT_WIDE_RESOURCE_TYPES.has(col.resourceType) && subStat.pub > 0) {
      return {
        status: 'subject',
        isCovered: true,
        pub: subStat.pub,
        draft: subStat.draft,
        text: `&#10003; Subject (${subStat.pub})`,
        title: `${subStat.pub} subject-level ${col.label} uploaded — click to view`
      };
    }
    return {
      status: 'missing',
      isCovered: false,
      pub: 0,
      draft: 0,
      text: '+ Missing',
      title: `No ${col.label} uploaded — click to upload now`
    };
  }

  async function loadContentChecklist({ forceRefresh = false } = {}) {
    const container = document.getElementById('checklist-content-container');
    if (container && forceRefresh) {
      container.innerHTML = `<div class="table-container" style="padding: 2.5rem; text-align: center; color: var(--text-muted);">Loading content inventory across all boards, classes &amp; tabs...</div>`;
    }

    try {
      await refreshHierarchyCaches();
      const [resources, quizQuestions, videoLessons] = await Promise.all([
        DbService.getResources({ onlyPublished: false }),
        DbService.getQuizQuestions ? DbService.getQuizQuestions({}) : Promise.resolve([]),
        DbService.getVideoLessons
          ? DbService.getVideoLessons({ publishedOnly: false }).catch(() => [])
          : Promise.resolve([])
      ]);

      checklistDataset = {
        resources: Array.isArray(resources) ? resources : [],
        quizQuestions: Array.isArray(quizQuestions) ? quizQuestions : [],
        videoLessons: Array.isArray(videoLessons) ? videoLessons : []
      };

      renderContentChecklist();
    } catch (err) {
      if (container) {
        container.innerHTML = `<div class="table-container" style="padding: 2rem; text-align: center; color: var(--danger-500);">Failed to load checklist: ${UI.escapeHtml(err.message)}</div>`;
      }
    }
  }

  function renderChecklistCellButton({ boardId, classId, subjectId, chapterId, col, cell }) {
    const payload = `${boardId}|${classId}|${subjectId}|${chapterId}|${col.colKey}`;
    const action = cell.status === 'missing' ? 'checklistQuickUpload' : 'checklistInspectCell';
    const clsMap = {
      done: 'is-done',
      draft: 'is-draft',
      subject: 'is-subject',
      missing: 'is-missing'
    };
    return `<button type="button" class="checklist-pill ${clsMap[cell.status] || 'is-missing'}" data-admin-action="${action}" data-id="${UI.escapeHtml(payload)}" title="${UI.escapeHtml(cell.title)}">${cell.text}</button>`;
  }

  function renderContentChecklist() {
    const container = document.getElementById('checklist-content-container');
    if (!container) return;

    const boardFilter = document.getElementById('admin-checklist-board-filter')?.value || '';
    const classFilter = document.getElementById('admin-checklist-class-filter')?.value || '';
    const subjectFilter = document.getElementById('admin-checklist-subject-filter')?.value || '';
    const includeHidden = Boolean(document.getElementById('admin-checklist-include-hidden')?.checked);
    const statusFilter = document.getElementById('admin-checklist-status-filter')?.value || 'all';

    const allColumns = buildChecklistColumns(includeHidden);
    syncChecklistTabFilterSelect(allColumns);
    const tabFilter = document.getElementById('admin-checklist-tab-filter')?.value || '';
    const activeColumns = tabFilter ? allColumns.filter(c => c.colKey === tabFilter) : allColumns;

    const hintEl = document.getElementById('checklist-active-tabs-hint');
    if (hintEl) {
      hintEl.textContent = `Tracking ${activeColumns.length} dynamic content tab${activeColumns.length === 1 ? '' : 's'}: ${activeColumns.map(c => c.label).join(', ')}`;
    }

    const counts = indexChecklistItems();

    // Filter boards & classes cleanly so each Board + Class stays separate
    const filteredClasses = (cachedClasses || []).filter(cls => {
      if (boardFilter && cls.board_id !== boardFilter) return false;
      if (classFilter && cls.id !== classFilter) return false;
      return true;
    });

    const boardMap = new Map((cachedBoards || []).map(b => [b.id, b]));
    let totalSlots = 0;
    let coveredSlots = 0;
    let totalMissingSlots = 0;
    let totalDraftSlots = 0;
    let totalPublishedItems = 0;
    let totalDraftItems = 0;

    // Count raw uploaded items matching board/class/subject/tab filter
    const allowedColKeys = new Set(activeColumns.map(c => c.colKey));
    const matchesScope = (item) => {
      if (boardFilter && item.board_id !== boardFilter) return false;
      if (classFilter && item.class_id !== classFilter) return false;
      if (subjectFilter && item.subject_id !== subjectFilter) return false;
      return true;
    };

    (checklistDataset.resources || []).forEach(r => {
      if (!matchesScope(r) || !allowedColKeys.has(`res:${r.type}`)) return;
      if (r.is_published !== false) totalPublishedItems += 1;
      else totalDraftItems += 1;
    });
    if (allowedColKeys.has('quiz')) {
      (checklistDataset.quizQuestions || []).forEach(q => {
        if (!matchesScope(q)) return;
        if (q.status === 'published') totalPublishedItems += 1;
        else totalDraftItems += 1;
      });
    }
    if (allowedColKeys.has('video')) {
      (checklistDataset.videoLessons || []).forEach(v => {
        if (!matchesScope(v)) return;
        if (v.status === 'published') totalPublishedItems += 1;
        else totalDraftItems += 1;
      });
    }

    // Build structured tree grouped by (Board -> Class -> Subjects -> Chapters)
    const exportRows = [];
    const boardClassGroups = filteredClasses.map(cls => {
      const board = boardMap.get(cls.board_id) || { id: cls.board_id, name: 'Board', code: '' };
      const classSubjects = (cachedSubjects || [])
        .filter(s => s.board_id === cls.board_id && s.class_id === cls.id && (!subjectFilter || s.id === subjectFilter))
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''));

      let bcTotalSlots = 0;
      let bcCoveredSlots = 0;
      let bcMissingSlots = 0;
      let bcDraftSlots = 0;
      let bcChapterCount = 0;

      const tabBreakdown = new Map();
      activeColumns.forEach(col => {
        tabBreakdown.set(col.colKey, { col, covered: 0, missing: 0, draft: 0, total: 0 });
      });

      const subjectBlocks = classSubjects.map(sub => {
        const subChapters = (cachedChapters || [])
          .filter(ch => ch.subject_id === sub.id)
          .sort((a, b) => (Number(a.chapter_number) || 0) - (Number(b.chapter_number) || 0));

        bcChapterCount += subChapters.length;

        let subTotalSlots = subChapters.length * activeColumns.length;
        let subCoveredSlots = 0;
        let subMissingSlots = 0;
        let subDraftSlots = 0;

        const chapterRows = [];
        subChapters.forEach(ch => {
          const cells = activeColumns.map(col => {
            const evalCell = evaluateChecklistCell(col, sub.id, ch.id, counts);
            totalSlots += 1;
            bcTotalSlots += 1;
            const tb = tabBreakdown.get(col.colKey);
            if (tb) tb.total += 1;

            if (evalCell.isCovered) {
              coveredSlots += 1;
              bcCoveredSlots += 1;
              subCoveredSlots += 1;
              if (tb) tb.covered += 1;
            } else {
              totalMissingSlots += 1;
              bcMissingSlots += 1;
              subMissingSlots += 1;
              if (tb) tb.missing += 1;
              if (evalCell.status === 'draft') {
                totalDraftSlots += 1;
                bcDraftSlots += 1;
                subDraftSlots += 1;
                if (tb) tb.draft += 1;
              }
            }
            return { col, cell: evalCell };
          });

          const rowCovered = cells.filter(c => c.cell.isCovered).length;
          const rowMissing = cells.filter(c => !c.cell.isCovered).length;
          const rowHasDraft = cells.some(c => c.cell.status === 'draft');
          const rowPct = cells.length ? Math.round((rowCovered / cells.length) * 100) : 0;

          exportRows.push({
            board: board.name || '',
            className: cls.name || '',
            subject: sub.name || '',
            chapter: `Ch ${ch.chapter_number}: ${ch.title}`,
            pct: `${rowPct}%`,
            covered: rowCovered,
            missing: rowMissing,
            cells
          });

          const includeRow = (
            statusFilter === 'all' ||
            (statusFilter === 'pending' && rowMissing > 0) ||
            (statusFilter === 'draft' && rowHasDraft) ||
            (statusFilter === 'complete' && cells.length > 0 && rowMissing === 0)
          );
          if (includeRow) {
            chapterRows.push({ ch, cells, rowCovered, rowMissing, rowPct });
          }
        });

        // Subject-level general uploads (chapter_id === null)
        const subjectGeneralSummary = activeColumns.map(col => {
          const st = counts.subjectMap.get(`${sub.id}::${col.colKey}`) || { pub: 0, draft: 0 };
          return { col, pub: st.pub, draft: st.draft };
        }).filter(item => item.pub > 0 || item.draft > 0);

        const subPct = subTotalSlots > 0 ? Math.round((subCoveredSlots / subTotalSlots) * 100) : 0;
        return {
          sub,
          totalChapters: subChapters.length,
          chapterRows,
          subjectGeneralSummary,
          subTotalSlots,
          subCoveredSlots,
          subMissingSlots,
          subDraftSlots,
          subPct
        };
      });

      // Filter subjects in matrix view when statusFilter hides all chapters (except keep 0-chapter subjects visible under 'all' or 'pending')
      const visibleSubjectBlocks = subjectBlocks.filter(sb => {
        if (statusFilter === 'all') return true;
        if (sb.totalChapters === 0) return statusFilter === 'pending';
        return sb.chapterRows.length > 0;
      });

      const bcPct = bcTotalSlots > 0 ? Math.round((bcCoveredSlots / bcTotalSlots) * 100) : 0;
      return {
        board,
        cls,
        subjectBlocks: visibleSubjectBlocks,
        allSubjectCount: classSubjects.length,
        bcChapterCount,
        bcTotalSlots,
        bcCoveredSlots,
        bcMissingSlots,
        bcDraftSlots,
        bcPct,
        tabBreakdown: Array.from(tabBreakdown.values())
      };
    });

    checklistLastExportRows = exportRows;
    checklistLastExportCols = activeColumns;

    // Update KPI Cards
    const overallPct = totalSlots > 0 ? Math.round((coveredSlots / totalSlots) * 100) : 0;
    const covEl = document.getElementById('checklist-kpi-coverage');
    const covSubEl = document.getElementById('checklist-kpi-coverage-sub');
    const pubEl = document.getElementById('checklist-kpi-published');
    const pubSubEl = document.getElementById('checklist-kpi-published-sub');
    const draftEl = document.getElementById('checklist-kpi-drafts');
    const draftSubEl = document.getElementById('checklist-kpi-drafts-sub');
    const missEl = document.getElementById('checklist-kpi-missing');
    const missSubEl = document.getElementById('checklist-kpi-missing-sub');

    if (covEl) covEl.textContent = `${overallPct}%`;
    if (covSubEl) covSubEl.textContent = `${coveredSlots} / ${totalSlots} chapter slots covered`;
    if (pubEl) pubEl.textContent = totalPublishedItems;
    if (pubSubEl) pubSubEl.textContent = `Across ${filteredClasses.length} board-class section${filteredClasses.length === 1 ? '' : 's'}`;
    if (draftEl) draftEl.textContent = totalDraftItems;
    if (draftSubEl) draftSubEl.textContent = `${totalDraftSlots} chapter slot${totalDraftSlots === 1 ? '' : 's'} waiting publish`;
    if (missEl) missEl.textContent = totalMissingSlots;
    if (missSubEl) missSubEl.textContent = 'Click any Missing pill to upload directly';

    if (filteredClasses.length === 0) {
      container.innerHTML = `<div class="table-container" style="padding: 2.5rem; text-align: center; color: var(--text-muted);">No Boards or Classes match the current filter.</div>`;
      return;
    }

    if (checklistViewMode === 'summary') {
      container.innerHTML = renderChecklistSummaryCards(boardClassGroups);
    } else {
      container.innerHTML = renderChecklistMatrixGroups(boardClassGroups, activeColumns, statusFilter);
    }
  }

  function renderChecklistSummaryCards(groups) {
    return `
      <div class="checklist-summary-grid">
        ${groups.map(g => `
          <div class="checklist-summary-card">
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem;">
              <div>
                <div style="font-size: 0.76rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--primary-600);">
                  ${UI.escapeHtml(g.board.name)} ${g.board.code ? `(${UI.escapeHtml(g.board.code)})` : ''}
                </div>
                <h3 style="margin: 0.2rem 0 0; font-size: 1.08rem;">${UI.escapeHtml(g.cls.name)}</h3>
                <div class="text-muted" style="font-size: 0.8rem; margin-top: 0.2rem;">
                  ${g.allSubjectCount} Subject${g.allSubjectCount === 1 ? '' : 's'} &bull; ${g.bcChapterCount} Chapter${g.bcChapterCount === 1 ? '' : 's'}
                </div>
              </div>
              <span class="badge ${g.bcPct >= 80 ? 'badge-success' : (g.bcPct >= 40 ? 'badge-warning' : 'badge-secondary')}" style="font-size: 0.82rem;">
                ${g.bcPct}% Done
              </span>
            </div>

            <div class="checklist-progress-wrap">
              <div class="checklist-progress-track">
                <div class="checklist-progress-fill" style="width: ${g.bcPct}%;"></div>
              </div>
              <span class="text-muted" style="font-size: 0.76rem; white-space: nowrap;">${g.bcCoveredSlots}/${g.bcTotalSlots} slots</span>
            </div>

            <div>
              ${g.tabBreakdown.map(tb => {
                const tabPct = tb.total > 0 ? Math.round((tb.covered / tb.total) * 100) : 0;
                return `
                  <div class="checklist-summary-tab-row">
                    <span style="font-weight: 600;">
                      ${UI.escapeHtml(tb.col.label)}
                      ${tb.col.isVisible === false ? '<span class="text-muted" style="font-size: 0.72rem;">(Hidden)</span>' : ''}
                    </span>
                    <div style="display: flex; align-items: center; gap: 0.45rem;">
                      <span class="badge badge-success" style="font-size: 0.7rem;">${tb.covered} Done</span>
                      ${tb.draft > 0 ? `<span class="badge badge-warning" style="font-size: 0.7rem;">${tb.draft} Draft</span>` : ''}
                      ${tb.missing > 0 ? `<span class="badge badge-danger" style="font-size: 0.7rem;">${tb.missing} Left</span>` : ''}
                      <span class="text-muted" style="font-size: 0.74rem; min-width: 34px; text-align: right;">${tabPct}%</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>

            <div style="display: flex; justify-content: flex-end; padding-top: 0.25rem;">
              <button type="button" class="btn btn-sm btn-primary" data-admin-action="checklistDrillDown" data-id="${UI.escapeHtml(g.board.id)}" data-arg="${UI.escapeHtml(g.cls.id)}">
                Inspect Chapters &rarr;
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderChecklistMatrixGroups(groups, columns, statusFilter) {
    const htmlParts = groups.map(g => {
      let bodyHtml = '';
      if (g.allSubjectCount === 0) {
        bodyHtml = `<div class="checklist-subject-card" style="padding: 1.4rem; text-align: center; color: var(--text-muted);">No subjects created for <strong>${UI.escapeHtml(g.board.name)} &rsaquo; ${UI.escapeHtml(g.cls.name)}</strong> yet.</div>`;
      } else if (g.subjectBlocks.length === 0) {
        bodyHtml = `<div class="checklist-subject-card" style="padding: 1.4rem; text-align: center; color: var(--text-muted);">No chapters match the selected status filter under <strong>${UI.escapeHtml(g.cls.name)}</strong>.</div>`;
      } else {
        bodyHtml = g.subjectBlocks.map(sb => {
          const generalBar = sb.subjectGeneralSummary.length > 0
            ? sb.subjectGeneralSummary.map(item => `
                <button type="button" class="checklist-pill is-subject"
                  data-admin-action="checklistInspectCell"
                  data-id="${UI.escapeHtml(`${g.board.id}|${g.cls.id}|${sb.sub.id}||${item.col.colKey}`)}"
                  title="Subject-wide uploads without chapter assignment">
                  ${UI.escapeHtml(item.col.label)}: ${item.pub} Pub${item.draft > 0 ? ` / ${item.draft} Draft` : ''}
                </button>
              `).join('')
            : '<span class="text-muted">None uploaded at whole-subject level</span>';

          let tableHtml = '';
          if (sb.totalChapters === 0) {
            tableHtml = `
              <div style="padding: 1.25rem; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.75rem;">
                <span style="color: var(--warning-600); font-weight: 600; font-size: 0.88rem;">
                  No chapters created yet for ${UI.escapeHtml(sb.sub.name)}. Add syllabus chapters to track per-chapter uploads.
                </span>
                <button type="button" class="btn btn-sm btn-outline" data-admin-action="checklistGoToChapters" data-id="${UI.escapeHtml(`${g.board.id}|${g.cls.id}|${sb.sub.id}`)}">
                  + Add Chapters
                </button>
              </div>
            `;
          } else if (sb.chapterRows.length === 0) {
            tableHtml = `<div style="padding: 1.1rem; color: var(--text-muted); font-size: 0.85rem;">No chapters match "${UI.escapeHtml(statusFilter)}".</div>`;
          } else {
            tableHtml = `
              <div class="checklist-matrix-scroll">
                <table class="admin-table checklist-matrix-table">
                  <thead>
                    <tr>
                      <th>Chapter</th>
                      ${columns.map(col => `
                        <th>
                          ${UI.escapeHtml(col.label)}
                          ${col.isVisible === false ? '<div style="font-size:0.65rem;font-weight:500;opacity:0.75;">(Hidden)</div>' : ''}
                        </th>
                      `).join('')}
                      <th style="width: 90px;">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${sb.chapterRows.map(row => `
                      <tr>
                        <td>
                          <div style="font-weight: 600; color: var(--text-primary);">Ch ${row.ch.chapter_number}: ${UI.escapeHtml(row.ch.title)}</div>
                        </td>
                        ${row.cells.map(c => `
                          <td>
                            ${renderChecklistCellButton({
                              boardId: g.board.id,
                              classId: g.cls.id,
                              subjectId: sb.sub.id,
                              chapterId: row.ch.id,
                              col: c.col,
                              cell: c.cell
                            })}
                          </td>
                        `).join('')}
                        <td>
                          <span class="badge ${row.rowMissing === 0 ? 'badge-success' : (row.rowCovered > 0 ? 'badge-warning' : 'badge-danger')}">
                            ${row.rowCovered}/${row.cells.length}
                          </span>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `;
          }

          return `
            <div class="checklist-subject-card">
              <div class="checklist-subject-header">
                <div>
                  <h3 style="margin: 0; font-size: 1rem;">${UI.escapeHtml(sb.sub.name)}</h3>
                  <div class="text-muted" style="font-size: 0.79rem; margin-top: 0.15rem;">
                    ${sb.totalChapters} chapter${sb.totalChapters === 1 ? '' : 's'} &bull; ${sb.subCoveredSlots} uploaded &bull; ${sb.subMissingSlots} missing${sb.subDraftSlots > 0 ? ` &bull; ${sb.subDraftSlots} draft` : ''}
                  </div>
                </div>
                <div class="checklist-progress-wrap">
                  <div class="checklist-progress-track">
                    <div class="checklist-progress-fill" style="width: ${sb.subPct}%;"></div>
                  </div>
                  <span style="font-size: 0.8rem; font-weight: 700; min-width: 38px; text-align: right;">${sb.subPct}%</span>
                </div>
              </div>
              <div class="checklist-subject-general">
                <strong style="color: var(--text-secondary);">Subject-Wide Files (No Chapter):</strong>
                ${generalBar}
              </div>
              ${tableHtml}
            </div>
          `;
        }).join('');
      }

      return `
        <div class="checklist-board-section">
          <div class="checklist-board-header">
            <div style="display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap;">
              <span class="badge badge-primary">${UI.escapeHtml(g.board.code || g.board.name)}</span>
              <strong style="font-size: 1rem;">${UI.escapeHtml(g.board.name)} &rsaquo; ${UI.escapeHtml(g.cls.name)}</strong>
              <span class="text-muted" style="font-size: 0.83rem;">(${g.allSubjectCount} subjects, ${g.bcChapterCount} chapters)</span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <span class="badge badge-success">${g.bcCoveredSlots} Covered</span>
              ${g.bcDraftSlots > 0 ? `<span class="badge badge-warning">${g.bcDraftSlots} Draft</span>` : ''}
              <span class="badge ${g.bcMissingSlots > 0 ? 'badge-danger' : 'badge-success'}">${g.bcMissingSlots} Missing</span>
              <span class="badge badge-secondary">${g.bcPct}%</span>
            </div>
          </div>
          ${bodyHtml}
        </div>
      `;
    });

    return htmlParts.join('');
  }

  function checklistDrillDown(boardId, classId) {
    const bSel = document.getElementById('admin-checklist-board-filter');
    const cSel = document.getElementById('admin-checklist-class-filter');
    const sSel = document.getElementById('admin-checklist-subject-filter');
    if (bSel) bSel.value = boardId || '';
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: true });
    if (cSel) cSel.value = classId || '';
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: true });

    checklistViewMode = 'matrix';
    document.querySelectorAll('[data-checklist-view]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-checklist-view') === 'matrix');
    });
    renderContentChecklist();
  }

  function checklistQuickUpload(boardId, classId, subjectId, chapterId, colKey) {
    if (colKey === 'quiz') {
      document.getElementById('quiz-modal-title').textContent = 'Add Quiz Question';
      document.getElementById('quiz-question-form')?.reset();
      document.getElementById('qq-edit-id').value = '';
      document.getElementById('qq-math-preview-box')?.classList.add('hidden');
      const bSel = document.getElementById('qq-board-select');
      const cSel = document.getElementById('qq-class-select');
      const sSel = document.getElementById('qq-subject-select');
      const chSel = document.getElementById('qq-chapter-select');
      if (bSel) bSel.value = boardId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
      if (cSel) cSel.value = classId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
      if (sSel) sSel.value = subjectId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
      if (chSel && chapterId) chSel.value = chapterId;
      document.getElementById('quiz-question-modal')?.showModal();
      return;
    }

    if (colKey === 'video') {
      switchTab('videos');
      return;
    }

    if (colKey && colKey.startsWith('res:')) {
      const resType = colKey.slice(4);
      document.getElementById('resource-modal-title').textContent = 'Create Study Resource';
      document.getElementById('resource-modal-form')?.reset();
      document.getElementById('res-edit-id').value = '';
      const bSel = document.getElementById('res-board-select');
      const cSel = document.getElementById('res-class-select');
      const sSel = document.getElementById('res-subject-select');
      const chSel = document.getElementById('res-chapter-select');
      const tSel = document.getElementById('res-type-select');
      if (bSel) bSel.value = boardId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false, chapterOptionalLabel: '-- General / No Chapter --' });
      if (cSel) cSel.value = classId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false, chapterOptionalLabel: '-- General / No Chapter --' });
      if (sSel) sSel.value = subjectId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false, chapterOptionalLabel: '-- General / No Chapter --' });
      if (chSel && chapterId) chSel.value = chapterId;
      if (tSel && resType) tSel.value = resType;
      document.getElementById('resource-modal')?.showModal();
    }
  }

  function checklistInspectCell(boardId, classId, subjectId, chapterId, colKey) {
    if (colKey === 'quiz') {
      const bSel = document.getElementById('admin-quiz-board-filter');
      const cSel = document.getElementById('admin-quiz-class-filter');
      const sSel = document.getElementById('admin-quiz-subject-filter');
      const chSel = document.getElementById('admin-quiz-chapter-filter');
      if (bSel) bSel.value = boardId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: true });
      if (cSel) cSel.value = classId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: true });
      if (sSel) sSel.value = subjectId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: true });
      if (chSel) chSel.value = chapterId || '';
      switchTab('quiz');
      return;
    }

    if (colKey === 'video') {
      switchTab('videos');
      return;
    }

    if (colKey && colKey.startsWith('res:')) {
      const resType = colKey.slice(4);
      const bSel = document.getElementById('admin-content-board-filter');
      const cSel = document.getElementById('admin-content-class-filter');
      const sSel = document.getElementById('admin-content-subject-filter');
      const tSel = document.getElementById('admin-content-type-filter');
      if (bSel) bSel.value = boardId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: true });
      if (cSel) cSel.value = classId || '';
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: true });
      if (sSel) sSel.value = subjectId || '';
      if (tSel) tSel.value = resType || '';
      switchTab('content');
    }
  }

  function checklistGoToChapters(boardId, classId, subjectId) {
    const bSel = document.getElementById('admin-chapter-board-filter');
    const cSel = document.getElementById('admin-chapter-class-filter');
    const sSel = document.getElementById('admin-chapter-subject-filter');
    if (bSel) bSel.value = boardId || '';
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: true });
    if (cSel) cSel.value = classId || '';
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: true });
    if (sSel) sSel.value = subjectId || '';
    switchTab('chapters');
  }

  function escapeChecklistCsvCell(val) {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
  }

  function exportChecklistCsv() {
    if (!checklistLastExportRows.length) {
      UI.showToast('No chapter checklist rows available to export for current filter.', 'warning');
      return;
    }

    const headers = [
      'Board',
      'Class',
      'Subject',
      'Chapter',
      'Completion %',
      'Covered Tabs',
      'Missing Tabs',
      ...checklistLastExportCols.map(c => c.label)
    ];

    const lines = [headers.map(escapeChecklistCsvCell).join(',')];
    checklistLastExportRows.forEach(row => {
      const cellTexts = row.cells.map(c => {
        if (c.cell.status === 'done') return `Published (${c.cell.pub})`;
        if (c.cell.status === 'subject') return `Subject-Wide (${c.cell.pub})`;
        if (c.cell.status === 'draft') return `Draft (${c.cell.draft})`;
        return 'Missing';
      });
      const vals = [row.board, row.className, row.subject, row.chapter, row.pct, row.covered, row.missing, ...cellTexts];
      lines.push(vals.map(escapeChecklistCsvCell).join(','));
    });

    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boardsbuddy-content-checklist-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    UI.showToast('Content checklist CSV exported!', 'success');
  }

  /* ==========================================================================
     Tab 5: Content Manager
     ========================================================================== */
  async function loadContent() {
    const boardId = document.getElementById('admin-content-board-filter')?.value || null;
    const classId = document.getElementById('admin-content-class-filter')?.value || null;
    const subjectId = document.getElementById('admin-content-subject-filter')?.value || null;
    const type = document.getElementById('admin-content-type-filter')?.value || null;
    const tableBody = document.getElementById('resources-table-body');

    const resources = await DbService.getResources({
      type,
      boardId,
      classId,
      subjectId,
      onlyPublished: false
    });

    contentBulkSelector?.reset();

    if (resources.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">No study materials found for selected filters.</td></tr>`;
      contentBulkSelector?.sync();
      return;
    }

    tableBody.innerHTML = resources.map(r => {
      const isExternal = window.StorageService?.isExternalUrl(r.file_url);
      const isStorage = window.StorageService?.isSupabaseStorageUrl(r.file_url);
      const board = cachedBoards.find(b => b.id === r.board_id);
      const cls = cachedClasses.find(c => c.id === r.class_id);

      let storageBadge = '';
      if (isStorage) {
        storageBadge = '<span class="badge badge-success" style="font-size: 0.7rem; margin-top: 0.25rem; display: inline-block;">Supabase Storage</span>';
      } else if (isExternal) {
        storageBadge = '<span class="badge badge-warning" style="font-size: 0.7rem; margin-top: 0.25rem; display: inline-block;" title="External URL — cross-origin requests blocked by browser CORS">External URL</span>';
      }

      return `
        <tr>
          <td style="text-align: center;">
            <input type="checkbox" class="content-row-checkbox" data-id="${UI.escapeHtml(r.id)}" aria-label="Select ${UI.escapeHtml(r.title)}">
          </td>
          <td style="font-weight: 600;">
            <div>${UI.escapeHtml(r.title)}</div>
            ${r.year ? `<span style="font-size: 0.75rem; color: var(--text-muted);">Year: ${r.year}</span>` : ''}
            ${r.marks ? `<span style="font-size: 0.75rem; color: var(--text-muted); margin-left: 0.5rem;">Marks: ${r.marks}</span>` : ''}
            ${storageBadge ? `<div>${storageBadge}</div>` : ''}
          </td>
          <td><span class="badge badge-primary">${UI.escapeHtml(r.type.toUpperCase().replace(/_/g, ' '))}</span></td>
          <td style="font-size: 0.82rem;">
            <div style="font-weight: 600;">${UI.escapeHtml(r.subjects?.name || 'Subject')}</div>
            <div class="text-muted">${UI.escapeHtml(board?.code || '')} ${cls ? '• ' + UI.escapeHtml(cls.name) : ''}</div>
          </td>
          <td>${r.chapters ? `Ch ${r.chapters.chapter_number}` : '—'}</td>
          <td>
            <span class="badge ${r.is_published ? 'badge-success' : 'badge-warning'}">
              ${r.is_published ? 'Published' : 'Draft'}
            </span>
          </td>
          <td>
            <div style="display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap;">
              ${isExternal ? `
                <button type="button" class="btn btn-sm btn-primary" data-admin-action="uploadPdfForResource" data-id="${UI.escapeHtml(r.id)}" title="Upload local PDF to Supabase Storage to fix CORS">
                  Upload to Storage
                </button>
              ` : ''}
              <button type="button" class="btn btn-sm ${r.is_published ? 'btn-ghost' : 'btn-outline'}" data-admin-action="togglePublish" data-id="${UI.escapeHtml(r.id)}" data-arg="${!r.is_published}">
                ${r.is_published ? 'Unpublish' : 'Publish'}
              </button>
              <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editResource" data-id="${UI.escapeHtml(r.id)}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteResource" data-id="${UI.escapeHtml(r.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');
    contentBulkSelector?.sync();
  }

  /* ==========================================================================
     Tab 6: Quiz Question Bank Management
     ========================================================================== */
  async function loadQuizQuestions() {
    const tableBody = document.getElementById('quiz-questions-table-body');
    const countBadge = document.getElementById('admin-quiz-count-badge');

    const filters = {
      boardId: document.getElementById('admin-quiz-board-filter')?.value || null,
      classId: document.getElementById('admin-quiz-class-filter')?.value || null,
      subjectId: document.getElementById('admin-quiz-subject-filter')?.value || null,
      chapterId: document.getElementById('admin-quiz-chapter-filter')?.value || null,
      difficulty: document.getElementById('admin-quiz-difficulty-filter')?.value || null,
      status: document.getElementById('admin-quiz-status-filter')?.value || null,
      search: document.getElementById('admin-quiz-search-input')?.value || ''
    };

    try {
      cachedQuizQuestions = await DbService.getQuizQuestions(filters);
      quizBulkSelector?.reset();
      if (countBadge) {
        const pubCount = cachedQuizQuestions.filter(q => q.status === 'published').length;
        countBadge.textContent = `${cachedQuizQuestions.length} Question${cachedQuizQuestions.length === 1 ? '' : 's'} (${pubCount} Published)`;
      }

      if (!cachedQuizQuestions.length) {
        tableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted" style="padding: 2rem;">No quiz questions match these filters. Add a question or bulk upload CSV/JSON!</td></tr>`;
        quizBulkSelector?.sync();
        return;
      }

      tableBody.innerHTML = cachedQuizQuestions.map(q => {
        const board = q.boards || cachedBoards.find(b => b.id === q.board_id);
        const cls = q.classes || cachedClasses.find(c => c.id === q.class_id);
        const sub = q.subjects || cachedSubjects.find(s => s.id === q.subject_id);
        const ch = q.chapters || cachedChapters.find(c => c.id === q.chapter_id);
        const diffColors = { easy: 'badge-success', medium: 'badge-warning', hard: 'badge-primary' };

        return `
          <tr>
            <td style="text-align: center;">
              <input type="checkbox" class="quiz-row-checkbox" data-id="${UI.escapeHtml(q.id)}" aria-label="Select question">
            </td>
            <td style="max-width: 340px;">
              <div class="quiz-math-cell" style="font-weight: 600; font-size: 0.88rem; margin-bottom: 0.25rem;">${UI.escapeHtml(q.question_text)}</div>
              <div style="font-size: 0.76rem; color: var(--text-muted);">
                A: ${UI.escapeHtml(q.option_a)} | B: ${UI.escapeHtml(q.option_b)} | C: ${UI.escapeHtml(q.option_c)} | D: ${UI.escapeHtml(q.option_d)}
              </div>
            </td>
            <td style="font-size: 0.8rem;">
              <div style="font-weight: 600;">${UI.escapeHtml(sub?.name || 'Subject')}</div>
              <div class="text-muted">${ch ? `Ch ${ch.chapter_number}: ${UI.escapeHtml(ch.title)}` : 'Chapter'}</div>
              <div class="text-muted">${UI.escapeHtml(board?.code || '')} ${cls ? '• ' + UI.escapeHtml(cls.name) : ''}</div>
            </td>
            <td><span class="badge ${diffColors[q.difficulty] || 'badge-secondary'}">${UI.escapeHtml(q.difficulty)}</span></td>
            <td><span class="badge badge-secondary">Option ${UI.escapeHtml(q.correct_option)}</span></td>
            <td>
              <span class="badge ${q.status === 'published' ? 'badge-success' : 'badge-warning'}">
                ${q.status === 'published' ? 'Published' : 'Draft'}
              </span>
            </td>
            <td>
              <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
                <button type="button" class="btn btn-sm ${q.status === 'published' ? 'btn-ghost' : 'btn-outline'}" data-admin-action="toggleQuizStatus" data-id="${UI.escapeHtml(q.id)}" data-arg="${q.status === 'published' ? 'draft' : 'published'}">
                  ${q.status === 'published' ? 'Unpublish' : 'Publish'}
                </button>
                <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editQuizQuestion" data-id="${UI.escapeHtml(q.id)}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteQuizQuestion" data-id="${UI.escapeHtml(q.id)}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      UI.typesetMath(tableBody);
      quizBulkSelector?.sync();
    } catch (err) {
      console.error('Failed to load quiz questions:', err);
      tableBody.innerHTML = `<tr><td colspan="7" class="text-center text-muted" style="color: var(--danger-500);">Could not load quiz questions: ${UI.escapeHtml(err.message)}. Ensure the quiz database migration has been applied.</td></tr>`;
      quizBulkSelector?.reset();
    }
  }

  /* ==========================================================================
     CSV & JSON Bulk Parser and Validator
     ========================================================================== */
  function parseCsvText(text) {
    const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentField += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentField += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          currentRow.push(currentField.trim());
          currentField = '';
        } else if (ch === '\n') {
          currentRow.push(currentField.trim());
          if (currentRow.some(cell => cell !== '')) {
            rows.push(currentRow);
          }
          currentRow = [];
          currentField = '';
        } else {
          currentField += ch;
        }
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField.trim());
      if (currentRow.some(cell => cell !== '')) {
        rows.push(currentRow);
      }
    }

    if (rows.length < 2) return [];
    const headers = rows[0].map(h => h.toLowerCase().trim().replace(/\s+/g, '_'));
    const FORBIDDEN_CSV_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
    return rows.slice(1).map(cols => {
      const obj = Object.create(null);
      headers.forEach((h, idx) => {
        if (!h || FORBIDDEN_CSV_KEYS.has(h)) return;
        obj[h] = cols[idx] !== undefined ? cols[idx] : '';
      });
      return obj;
    });
  }

  function normalizeQuestionKey(chapterId, questionText) {
    return `${chapterId}::${String(questionText || '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
  }

  async function processBulkUploadFile(file) {
    const summaryEl = document.getElementById('bulk-validation-summary');
    const previewContainer = document.getElementById('bulk-preview-container');
    const tbody = document.getElementById('bulk-preview-tbody');
    const importBtn = document.getElementById('bulk-import-submit-btn');

    bulkParsedValidRows = [];
    importBtn.disabled = true;

    const text = await file.text();
    let rawRows = [];

    try {
      if (file.name.toLowerCase().endsWith('.json') || file.type.includes('json')) {
        const parsed = JSON.parse(text);
        rawRows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.questions) ? parsed.questions : []);
      } else {
        rawRows = parseCsvText(text);
      }
    } catch (parseErr) {
      summaryEl.innerHTML = `<div class="form-error">File parse error: ${UI.escapeHtml(parseErr.message)}</div>`;
      summaryEl.classList.remove('hidden');
      previewContainer.classList.add('hidden');
      return;
    }

    if (!rawRows.length) {
      summaryEl.innerHTML = `<div class="form-error">No question rows found in the uploaded file.</div>`;
      summaryEl.classList.remove('hidden');
      previewContainer.classList.add('hidden');
      return;
    }

    // Fetch existing questions for duplicate detection
    let existingQuestions = [];
    try {
      existingQuestions = await DbService.getQuizQuestions({});
    } catch (_) {
      existingQuestions = cachedQuizQuestions || [];
    }
    const existingKeys = new Set(existingQuestions.map(q => normalizeQuestionKey(q.chapter_id, q.question_text)));
    const fileSeenKeys = new Set();

    const defaultBoardId = document.getElementById('bulk-board-select')?.value || '';
    const defaultClassId = document.getElementById('bulk-class-select')?.value || '';
    const defaultSubjectId = document.getElementById('bulk-subject-select')?.value || '';
    const defaultChapterId = document.getElementById('bulk-chapter-select')?.value || '';
    const publishImmediate = document.getElementById('bulk-publish-checkbox')?.checked === true;

    const previewRows = [];

    rawRows.forEach((row, idx) => {
      const rowNum = idx + 1;
      const errors = [];

      const qText = (row.question_text || row.question || '').trim();
      const optA = (row.option_a || row.a || '').trim();
      const optB = (row.option_b || row.b || '').trim();
      const optC = (row.option_c || row.c || '').trim();
      const optD = (row.option_d || row.d || '').trim();
      const correct = (row.correct_option || row.correct || row.answer || '').trim().toUpperCase();
      const diff = (row.difficulty || 'medium').trim().toLowerCase();
      const explanation = (row.explanation || '').trim();

      if (!qText) errors.push('Missing question_text');
      if (!optA || !optB || !optC || !optD) errors.push('All 4 options (A-D) are required');
      if (!['A', 'B', 'C', 'D'].includes(correct)) errors.push(`Invalid correct_option "${correct}" (must be A, B, C, or D)`);
      if (!['easy', 'medium', 'hard'].includes(diff)) errors.push(`Invalid difficulty "${diff}" (easy/medium/hard)`);

      // Resolve Board
      let boardObj = null;
      if (row.board_id) boardObj = cachedBoards.find(b => b.id === row.board_id);
      else if (row.board_code) boardObj = cachedBoards.find(b => b.code.toUpperCase() === String(row.board_code).trim().toUpperCase());
      else if (row.board) boardObj = cachedBoards.find(b => b.name.toLowerCase() === String(row.board).trim().toLowerCase() || b.code.toUpperCase() === String(row.board).trim().toUpperCase());
      else if (defaultBoardId) boardObj = cachedBoards.find(b => b.id === defaultBoardId);

      // Resolve Class
      let classObj = null;
      if (row.class_id) classObj = cachedClasses.find(c => c.id === row.class_id);
      else if (row.class_code && boardObj) classObj = cachedClasses.find(c => c.board_id === boardObj.id && c.code.toUpperCase() === String(row.class_code).trim().toUpperCase());
      else if (row.class_name && boardObj) classObj = cachedClasses.find(c => c.board_id === boardObj.id && c.name.toLowerCase() === String(row.class_name).trim().toLowerCase());
      else if (defaultClassId) classObj = cachedClasses.find(c => c.id === defaultClassId);

      // Resolve Subject
      let subjectObj = null;
      if (row.subject_id) subjectObj = cachedSubjects.find(s => s.id === row.subject_id);
      else if (row.subject_code) {
        subjectObj = cachedSubjects.find(s =>
          s.code.toUpperCase() === String(row.subject_code).trim().toUpperCase() &&
          (!classObj || s.class_id === classObj.id)
        );
      } else if (row.subject) {
        subjectObj = cachedSubjects.find(s =>
          (s.name.toLowerCase() === String(row.subject).trim().toLowerCase() || s.code.toUpperCase() === String(row.subject).trim().toUpperCase()) &&
          (!classObj || s.class_id === classObj.id)
        );
      } else if (defaultSubjectId) {
        subjectObj = cachedSubjects.find(s => s.id === defaultSubjectId);
      }

      // Resolve Chapter
      let chapterObj = null;
      if (row.chapter_id) chapterObj = cachedChapters.find(ch => ch.id === row.chapter_id);
      else if (row.chapter_number !== undefined && row.chapter_number !== '' && subjectObj) {
        const chNum = parseInt(row.chapter_number, 10);
        chapterObj = cachedChapters.find(ch => ch.subject_id === subjectObj.id && ch.chapter_number === chNum);
      } else if (row.chapter && subjectObj) {
        chapterObj = cachedChapters.find(ch => ch.subject_id === subjectObj.id && ch.title.toLowerCase() === String(row.chapter).trim().toLowerCase());
      } else if (defaultChapterId) {
        chapterObj = cachedChapters.find(ch => ch.id === defaultChapterId);
      }

      // Validate parent-child relationships
      if (!boardObj) errors.push('Board not found');
      if (!classObj) errors.push('Class not found');
      else if (boardObj && classObj.board_id !== boardObj.id) errors.push('Class does not belong to Board');

      if (!subjectObj) errors.push('Subject not found');
      else if (classObj && subjectObj.class_id !== classObj.id) errors.push('Subject does not belong to Class');

      if (!chapterObj) errors.push('Chapter not found');
      else if (subjectObj && chapterObj.subject_id !== subjectObj.id) errors.push('Chapter does not belong to Subject');

      // Duplicate check
      if (chapterObj && qText) {
        const key = normalizeQuestionKey(chapterObj.id, qText);
        if (existingKeys.has(key)) {
          errors.push('Duplicate of existing question in chapter');
        } else if (fileSeenKeys.has(key)) {
          errors.push('Duplicate within uploaded file');
        } else {
          fileSeenKeys.add(key);
        }
      }

      const isValid = errors.length === 0;
      if (isValid) {
        bulkParsedValidRows.push({
          board_id: boardObj.id,
          class_id: classObj.id,
          subject_id: subjectObj.id,
          chapter_id: chapterObj.id,
          question_text: qText,
          option_a: optA,
          option_b: optB,
          option_c: optC,
          option_d: optD,
          correct_option: correct,
          explanation: explanation || null,
          difficulty: diff,
          status: publishImmediate ? 'published' : 'draft'
        });
      }

      previewRows.push({
        rowNum,
        qText: qText || '(Empty)',
        correct: correct || '—',
        chapterLabel: chapterObj ? `Ch ${chapterObj.chapter_number}: ${chapterObj.title}` : 'Unresolved',
        isValid,
        errors
      });
    });

    const invalidCount = previewRows.length - bulkParsedValidRows.length;
    summaryEl.innerHTML = `
      <div style="display:flex; gap:0.75rem; flex-wrap:wrap; align-items:center;">
        <span class="badge badge-primary">Total: ${previewRows.length}</span>
        <span class="badge badge-success">Valid: ${bulkParsedValidRows.length}</span>
        ${invalidCount > 0 ? `<span class="badge badge-warning">Skipped / Errors: ${invalidCount}</span>` : ''}
        <span class="text-muted">Import Status: <strong>${publishImmediate ? 'Published' : 'Draft'}</strong></span>
      </div>
    `;
    summaryEl.classList.remove('hidden');

    tbody.innerHTML = previewRows.map(r => `
      <tr>
        <td>#${r.rowNum}</td>
        <td style="max-width: 280px;">${UI.escapeHtml(r.qText.slice(0, 100))}${r.qText.length > 100 ? '...' : ''}</td>
        <td><strong>${UI.escapeHtml(r.correct)}</strong></td>
        <td>${UI.escapeHtml(r.chapterLabel)}</td>
        <td>
          ${r.isValid
            ? '<span class="badge badge-success">Valid</span>'
            : `<span class="badge badge-warning" style="white-space: normal;">${UI.escapeHtml(r.errors.join('; '))}</span>`}
        </td>
      </tr>
    `).join('');

    previewContainer.classList.remove('hidden');
    importBtn.disabled = bulkParsedValidRows.length === 0;
  }

  function downloadSampleTemplate(format) {
    let content = '';
    let filename = '';
    let mime = '';

    if (format === 'json') {
      filename = 'boardsbuddy-quiz-template.json';
      mime = 'application/json';
      content = JSON.stringify([
        {
          subject_code: 'MATH1',
          chapter_number: 1,
          question_text: 'For simultaneous equations in $x$ and $y$, if $D_x = 49$, $D = 7$, find $x$.',
          option_a: '7',
          option_b: '-7',
          option_c: '9',
          option_d: '-9',
          correct_option: 'A',
          explanation: 'Using Cramer\'s rule, $x = D_x / D = 49 / 7 = 7$.',
          difficulty: 'easy'
        }
      ], null, 2);
    } else {
      filename = 'boardsbuddy-quiz-template.csv';
      mime = 'text/csv;charset=utf-8';
      content = [
        'subject_code,chapter_number,question_text,option_a,option_b,option_c,option_d,correct_option,explanation,difficulty',
        'MATH1,1,"For simultaneous equations in x and y, if Dx = 49 and D = 7, find x.",7,-7,9,-9,A,"By Cramer\'s rule, x = Dx / D = 49 / 7 = 7.",easy'
      ].join('\n');
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /* ==========================================================================
     Tab 7: Upload Manager (Storage)
     ========================================================================== */
  function setupUploadManager() {
    const dropzone = document.getElementById('upload-dropzone');
    const fileInput = document.getElementById('file-input-picker');
    const progressWrapper = document.getElementById('upload-progress-wrapper');
    const progressPercent = document.getElementById('upload-progress-percent');
    const progressFill = document.getElementById('admin-upload-fill');
    const fileNameSpan = document.getElementById('uploading-file-name');
    const uploadsTable = document.getElementById('uploads-table-body');

    ['dragenter', 'dragover'].forEach(name => {
      dropzone?.addEventListener(name, (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(name => {
      dropzone?.addEventListener(name, (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });

    dropzone?.addEventListener('drop', (e) => {
      const files = e.dataTransfer.files;
      if (files.length > 0) handleFileUpload(files[0]);
    });

    fileInput?.addEventListener('change', (e) => {
      if (e.target.files.length > 0) handleFileUpload(e.target.files[0]);
    });

    async function handleFileUpload(file) {
      try {
        StorageService.validateFile(file);
      } catch (err) {
        UI.showToast(err.message, 'error');
        return;
      }

      progressWrapper.classList.remove('hidden');
      fileNameSpan.textContent = `Uploading ${file.name}...`;
      progressPercent.textContent = '30%';
      progressFill.style.width = '30%';

      try {
        setTimeout(() => { progressPercent.textContent = '75%'; progressFill.style.width = '75%'; }, 300);
        const uploaded = await StorageService.uploadFile(file);
        progressPercent.textContent = '100%';
        progressFill.style.width = '100%';
        UI.showToast(`Uploaded ${file.name} successfully to storage!`, 'success');

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td style="font-weight: 600;">${UI.escapeHtml(uploaded.fileName || file.name)}</td>
          <td><span class="badge badge-secondary">${UI.escapeHtml(file.type || 'PDF')}</span></td>
          <td>${(file.size / 1024 / 1024).toFixed(2)} MB</td>
          <td><code style="font-size: 0.8rem; word-break: break-all;">${UI.escapeHtml(uploaded.fullUrl || uploaded.storageRef)}</code></td>
          <td>
            <button type="button" class="btn btn-sm btn-primary copy-uploaded-url-btn">
              Copy Path
            </button>
          </td>
        `;
        tr.querySelector('.copy-uploaded-url-btn')?.addEventListener('click', () => {
          navigator.clipboard.writeText(uploaded.fullUrl || uploaded.storageRef || '');
          UI.showToast('File path copied to clipboard!', 'success');
        });

        if (uploadsTable.querySelector('td[colspan]')) {
          uploadsTable.innerHTML = '';
        }
        uploadsTable.prepend(tr);
        document.getElementById('res-file-url-input').value = uploaded.fullUrl;

        setTimeout(() => {
          progressWrapper.classList.add('hidden');
          progressFill.style.width = '0%';
        }, 1200);
      } catch (err) {
        UI.showToast('Upload failed: ' + err.message, 'error');
        progressWrapper.classList.add('hidden');
      }
    }
  }

  function updatePreview() {
    const iframe = document.getElementById('admin-preview-iframe');
    if (iframe) iframe.src = '../pages/viewer.html';
  }

  /* ==========================================================================
     Modals & Event Handlers
     ========================================================================== */
  function setupModalsAndEvents() {
    // Boards & Classes tab events
    document.getElementById('admin-class-board-filter')?.addEventListener('change', renderClassesTable);

    document.getElementById('add-board-btn')?.addEventListener('click', () => {
      document.getElementById('board-modal-title').textContent = 'Add Education Board';
      document.getElementById('board-modal-form').reset();
      document.getElementById('board-edit-id').value = '';
      document.getElementById('board-active-checkbox').checked = true;
      document.getElementById('board-modal').showModal();
    });

    document.getElementById('board-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('save-board-submit-btn');
      btn.disabled = true;
      try {
        await DbService.saveBoard({
          id: document.getElementById('board-edit-id').value.trim() || undefined,
          name: document.getElementById('board-name-input').value,
          code: document.getElementById('board-code-input').value,
          description: document.getElementById('board-desc-input').value,
          is_active: document.getElementById('board-active-checkbox').checked
        });
        UI.showToast('Education Board saved successfully!', 'success');
        document.getElementById('board-modal').close();
        await loadBoardsAndClasses();
        await loadOverview();
      } catch (err) {
        UI.showToast('Error saving board: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('add-class-btn')?.addEventListener('click', () => {
      if (!cachedBoards.length) {
        UI.showToast('Create an Education Board first before adding a Class.', 'warning');
        return;
      }
      document.getElementById('class-modal-title').textContent = 'Add Class';
      document.getElementById('class-modal-form').reset();
      document.getElementById('class-edit-id').value = '';
      document.getElementById('class-active-checkbox').checked = true;
      const filterBoard = document.getElementById('admin-class-board-filter')?.value;
      if (filterBoard) document.getElementById('class-board-select').value = filterBoard;
      document.getElementById('class-modal').showModal();
    });

    document.getElementById('class-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('save-class-submit-btn');
      btn.disabled = true;
      try {
        await DbService.saveClass({
          id: document.getElementById('class-edit-id').value.trim() || undefined,
          board_id: document.getElementById('class-board-select').value,
          name: document.getElementById('class-name-input').value,
          code: document.getElementById('class-code-input').value,
          is_active: document.getElementById('class-active-checkbox').checked
        });
        UI.showToast('Class saved successfully!', 'success');
        document.getElementById('class-modal').close();
        await loadBoardsAndClasses();
        await loadOverview();
      } catch (err) {
        UI.showToast('Error saving class: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });

    // Subjects tab cascade & modal
    document.getElementById('admin-subject-board-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-subject-board-filter'),
        classSel: document.getElementById('admin-subject-class-filter'),
        isFilter: true
      });
      loadSubjects();
    });
    document.getElementById('admin-subject-class-filter')?.addEventListener('change', loadSubjects);

    document.getElementById('sub-board-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('sub-board-select'),
        classSel: document.getElementById('sub-class-select'),
        isFilter: false
      });
    });

    document.getElementById('add-subject-btn')?.addEventListener('click', () => {
      document.getElementById('subject-modal-title').textContent = 'Add New Subject';
      document.getElementById('subject-modal-form').reset();
      document.getElementById('sub-edit-id').value = '';
      document.getElementById('sub-active-checkbox').checked = true;
      document.getElementById('sub-color-input').value = '#4f46e5';

      const bSel = document.getElementById('sub-board-select');
      const cSel = document.getElementById('sub-class-select');
      const filterBoard = document.getElementById('admin-subject-board-filter')?.value;
      const filterClass = document.getElementById('admin-subject-class-filter')?.value;
      if (filterBoard) bSel.value = filterBoard;
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, isFilter: false });
      if (filterClass) cSel.value = filterClass;

      document.getElementById('subject-modal').showModal();
    });

    document.getElementById('subject-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('sub-edit-id').value.trim();
      const boardId = document.getElementById('sub-board-select').value;
      const classId = document.getElementById('sub-class-select').value;
      const name = document.getElementById('sub-name-input').value.trim();
      const code = document.getElementById('sub-code-input').value.trim().toUpperCase();
      const order = parseInt(document.getElementById('sub-order-input').value || '0', 10);
      const color = document.getElementById('sub-color-input').value.trim() || '#4f46e5';
      const desc = document.getElementById('sub-desc-input').value.trim() || null;
      const isActive = document.getElementById('sub-active-checkbox').checked;

      const subjectPayload = {
        board_id: boardId,
        class_id: classId,
        name,
        code,
        display_order: isNaN(order) ? 0 : order,
        color,
        description: desc,
        is_active: isActive
      };
      if (editId) subjectPayload.id = editId;

      try {
        await DbService.saveSubject(subjectPayload);
        UI.showToast('Subject saved!', 'success');
        document.getElementById('subject-modal').close();
        await loadSubjects();
        await loadOverview();
      } catch (err) {
        UI.showToast('Error saving subject: ' + err.message, 'error');
      }
    });

    // Chapters tab cascade & modal
    document.getElementById('admin-chapter-board-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-chapter-board-filter'),
        classSel: document.getElementById('admin-chapter-class-filter'),
        subjectSel: document.getElementById('admin-chapter-subject-filter'),
        isFilter: true
      });
      loadChapters();
    });
    document.getElementById('admin-chapter-class-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-chapter-board-filter'),
        classSel: document.getElementById('admin-chapter-class-filter'),
        subjectSel: document.getElementById('admin-chapter-subject-filter'),
        isFilter: true
      });
      loadChapters();
    });
    document.getElementById('admin-chapter-subject-filter')?.addEventListener('change', loadChapters);

    document.getElementById('chap-board-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('chap-board-select'),
        classSel: document.getElementById('chap-class-select'),
        subjectSel: document.getElementById('chap-subject-select'),
        isFilter: false
      });
    });
    document.getElementById('chap-class-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('chap-board-select'),
        classSel: document.getElementById('chap-class-select'),
        subjectSel: document.getElementById('chap-subject-select'),
        isFilter: false
      });
    });

    document.getElementById('add-chapter-btn')?.addEventListener('click', () => {
      document.getElementById('chapter-modal-title').textContent = 'Add New Chapter';
      document.getElementById('chapter-modal-form').reset();
      document.getElementById('chap-edit-id').value = '';

      const bSel = document.getElementById('chap-board-select');
      const cSel = document.getElementById('chap-class-select');
      const sSel = document.getElementById('chap-subject-select');
      const fb = document.getElementById('admin-chapter-board-filter')?.value;
      const fc = document.getElementById('admin-chapter-class-filter')?.value;
      const fs = document.getElementById('admin-chapter-subject-filter')?.value;
      if (fb) bSel.value = fb;
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: false });
      if (fc) {
        cSel.value = fc;
        syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: false });
      }
      if (fs) sSel.value = fs;

      document.getElementById('chapter-modal').showModal();
    });

    document.getElementById('chapter-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('chap-edit-id').value.trim();
      const subjectId = document.getElementById('chap-subject-select').value;
      const num = parseInt(document.getElementById('chap-number-input').value, 10);
      const title = document.getElementById('chap-title-input').value.trim();
      const desc = document.getElementById('chap-desc-input').value.trim() || null;

      const chapterPayload = {
        subject_id: subjectId,
        chapter_number: num,
        title,
        description: desc,
        is_active: true
      };
      if (editId) chapterPayload.id = editId;

      try {
        await DbService.saveChapter(chapterPayload);
        UI.showToast('Chapter saved successfully!', 'success');
        document.getElementById('chapter-modal').close();
        await refreshHierarchyCaches();
        await loadChapters();
        await loadOverview();
      } catch (err) {
        UI.showToast('Error saving chapter: ' + err.message, 'error');
      }
    });

    // Bulk Upload Chapters Controller
    let bulkChapterValidRows = [];
    let lastBulkChapterRawRows = [];

    function parsePastedChapterLines(rawText, existingMaxNum = 0) {
      const lines = String(rawText || '')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(Boolean);
      let nextAutoNum = Math.max(1, existingMaxNum + 1);
      return lines.map(line => {
        const pipeParts = line.split('|').map(p => p.trim());
        let num = null;
        let title = '';
        let description = '';

        if (pipeParts.length >= 2 && /^\d{1,3}$/.test(pipeParts[0])) {
          num = parseInt(pipeParts[0], 10);
          title = pipeParts[1] || '';
          description = pipeParts.slice(2).join(' | ');
        } else {
          const leadMatch = pipeParts[0].match(/^(\d{1,3})\s*[.):\-]\s*(.+)$/);
          if (leadMatch) {
            num = parseInt(leadMatch[1], 10);
            title = leadMatch[2].trim();
          } else {
            num = nextAutoNum++;
            title = pipeParts[0];
          }
          if (pipeParts.length >= 2) {
            description = pipeParts.slice(1).join(' | ');
          }
        }
        if (num >= nextAutoNum) nextAutoNum = num + 1;
        return { chapter_number: num, title, description };
      });
    }

    function parseChapterCsvSmart(text, subjectId) {
      const cleanText = String(text || '').replace(/^\uFEFF/, '');
      const firstLine = cleanText.split(/\r?\n/).find(l => l.trim()) || '';
      const normalized = (!firstLine.includes(',') && firstLine.includes(';'))
        ? cleanText.replace(/;/g, ',')
        : cleanText;
      let rows = parseCsvText(normalized);
      if (rows.length > 0) return rows;

      // Fallback: treat plain line/single-column files without header via line parser
      const maxExisting = (cachedChapters || [])
        .filter(c => c.subject_id === subjectId)
        .reduce((mx, c) => Math.max(mx, Number(c.chapter_number) || 0), 0);
      return parsePastedChapterLines(cleanText, maxExisting);
    }

    function previewBulkChapterRows(rawRows) {
      lastBulkChapterRawRows = Array.isArray(rawRows) ? rawRows : [];
      const subjectId = document.getElementById('bulk-chap-subject-select')?.value || '';
      const skipExisting = Boolean(document.getElementById('bulk-chap-skip-existing')?.checked);
      const summaryEl = document.getElementById('bulk-chap-summary');
      const wrapEl = document.getElementById('bulk-chap-preview-wrap');
      const tbody = document.getElementById('bulk-chap-preview-tbody');
      const submitBtn = document.getElementById('bulk-chap-submit-btn');

      bulkChapterValidRows = [];
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Import Valid Chapters';
      }

      if (!subjectId) {
        if (summaryEl) {
          summaryEl.innerHTML = '<div class="form-error">Please select a target Board, Class, and Subject first.</div>';
          summaryEl.classList.remove('hidden');
        }
        wrapEl?.classList.add('hidden');
        return;
      }

      const existingNums = new Set(
        (cachedChapters || [])
          .filter(c => c.subject_id === subjectId)
          .map(c => Number(c.chapter_number))
      );
      const seenInBatch = new Set();
      let readyCount = 0;
      let skippedCount = 0;
      let errorCount = 0;

      const htmlRows = (lastBulkChapterRawRows || []).map((row, idx) => {
        const rawNum = row.chapter_number ?? row.number ?? row.ch ?? row.chapter_no ?? row.chap_no ?? row.ch_no ?? row.sr_no ?? row.sno ?? row.chapter;
        const chNum = parseInt(rawNum !== undefined && rawNum !== '' ? rawNum : (idx + 1), 10);
        const title = String(row.title ?? row.chapter_title ?? row.chapter_name ?? row.name ?? row.topic ?? '').trim();
        const desc = String(row.description ?? row.desc ?? row.summary ?? row.details ?? '').trim();
        let statusHtml = '<span class="badge badge-success">Ready</span>';
        let valid = true;

        if (isNaN(chNum) || chNum < 1 || chNum > 100) {
          statusHtml = '<span class="badge badge-danger">Invalid # (1-100)</span>';
          valid = false;
          errorCount++;
        } else if (title.length < 2 || title.length > 180) {
          statusHtml = '<span class="badge badge-danger">Title 2-180 chars</span>';
          valid = false;
          errorCount++;
        } else if (seenInBatch.has(chNum)) {
          statusHtml = '<span class="badge badge-warning">Duplicate in list</span>';
          valid = false;
          skippedCount++;
        } else if (skipExisting && existingNums.has(chNum)) {
          statusHtml = '<span class="badge badge-warning">Exists (Skipped)</span>';
          valid = false;
          skippedCount++;
        }

        if (valid) {
          seenInBatch.add(chNum);
          readyCount++;
          bulkChapterValidRows.push({
            subject_id: subjectId,
            chapter_number: chNum,
            title,
            description: desc || null,
            is_active: true
          });
        }

        return `
          <tr>
            <td><strong>${isNaN(chNum) ? '—' : chNum}</strong></td>
            <td>${UI.escapeHtml(title || '(Missing)')}</td>
            <td class="text-muted">${UI.escapeHtml(desc || '—')}</td>
            <td>${statusHtml}</td>
          </tr>
        `;
      });

      if (tbody) tbody.innerHTML = htmlRows.join('');
      if (summaryEl) {
        if (!htmlRows.length) {
          summaryEl.innerHTML = '<div class="form-error">No chapter rows found. Use columns <code>chapter_number, title, description</code> or one chapter per line.</div>';
        } else {
          summaryEl.innerHTML = `<strong>Preview:</strong> <span style="color:var(--success-600,#10b981);">${readyCount} ready</span> • <span style="color:var(--warning-500,#f59e0b);">${skippedCount} skipped</span> • <span style="color:var(--danger-500,#ef4444);">${errorCount} invalid</span>`;
        }
        summaryEl.classList.remove('hidden');
      }
      wrapEl?.classList.toggle('hidden', htmlRows.length === 0);
      if (submitBtn) {
        submitBtn.disabled = readyCount === 0;
        submitBtn.textContent = readyCount > 0 ? `Import ${readyCount} Chapter${readyCount === 1 ? '' : 's'}` : 'Import Valid Chapters';
      }
    }

    document.getElementById('open-bulk-chapter-btn')?.addEventListener('click', () => {
      bulkChapterValidRows = [];
      lastBulkChapterRawRows = [];
      const bSel = document.getElementById('bulk-chap-board-select');
      const cSel = document.getElementById('bulk-chap-class-select');
      const sSel = document.getElementById('bulk-chap-subject-select');
      const fb = document.getElementById('admin-chapter-board-filter')?.value;
      const fc = document.getElementById('admin-chapter-class-filter')?.value;
      const fs = document.getElementById('admin-chapter-subject-filter')?.value;
      if (fb) bSel.value = fb;
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: false });
      if (fc) {
        cSel.value = fc;
        syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: false });
      }
      if (fs) sSel.value = fs;

      document.getElementById('bulk-chap-paste-input').value = '';
      document.getElementById('bulk-chap-file-input').value = '';
      document.getElementById('bulk-chap-summary')?.classList.add('hidden');
      document.getElementById('bulk-chap-preview-wrap')?.classList.add('hidden');
      const submitBtn = document.getElementById('bulk-chap-submit-btn');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Import Valid Chapters';
      }
      document.getElementById('chapter-bulk-modal').showModal();
    });

    ['bulk-chap-board-select', 'bulk-chap-class-select'].forEach(selId => {
      document.getElementById(selId)?.addEventListener('change', () => {
        syncCascadeSelects({
          boardSel: document.getElementById('bulk-chap-board-select'),
          classSel: document.getElementById('bulk-chap-class-select'),
          subjectSel: document.getElementById('bulk-chap-subject-select'),
          isFilter: false
        });
        if (lastBulkChapterRawRows.length) previewBulkChapterRows(lastBulkChapterRawRows);
      });
    });

    ['bulk-chap-subject-select', 'bulk-chap-skip-existing'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => {
        if (lastBulkChapterRawRows.length) previewBulkChapterRows(lastBulkChapterRawRows);
      });
    });

    document.getElementById('bulk-chap-parse-paste-btn')?.addEventListener('click', () => {
      const subId = document.getElementById('bulk-chap-subject-select')?.value || '';
      const maxExisting = (cachedChapters || [])
        .filter(c => c.subject_id === subId)
        .reduce((mx, c) => Math.max(mx, Number(c.chapter_number) || 0), 0);
      const parsed = parsePastedChapterLines(document.getElementById('bulk-chap-paste-input')?.value, maxExisting);
      previewBulkChapterRows(parsed);
    });

    document.getElementById('bulk-chap-file-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const summaryEl = document.getElementById('bulk-chap-summary');
      try {
        const subId = document.getElementById('bulk-chap-subject-select')?.value || '';
        const text = await file.text();
        let rows = [];
        if (file.name.toLowerCase().endsWith('.json') || file.type.includes('json')) {
          const parsed = JSON.parse(text);
          rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.chapters) ? parsed.chapters : []);
        } else {
          rows = parseChapterCsvSmart(text, subId);
        }
        previewBulkChapterRows(rows);
      } catch (err) {
        if (summaryEl) {
          summaryEl.innerHTML = `<div class="form-error">Could not parse file: ${UI.escapeHtml(err.message)}</div>`;
          summaryEl.classList.remove('hidden');
        }
        UI.showToast('Could not parse file: ' + err.message, 'error');
      }
    });

    document.getElementById('download-chap-csv-btn')?.addEventListener('click', () => {
      const csv = 'chapter_number,title,description\n1,"Linear Equations in Two Variables","Graphical and determinant (Cramer) method"\n2,"Quadratic Equations","Factorization, completing square and formula"\n3,"Arithmetic Progression","nth term and sum of first n terms"\n';
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'chapters_template.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
    });

    document.getElementById('bulk-chap-submit-btn')?.addEventListener('click', async () => {
      if (!bulkChapterValidRows.length) return;
      const btn = document.getElementById('bulk-chap-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Importing...';
      try {
        const inserted = await DbService.bulkInsertChapters(bulkChapterValidRows);
        UI.showToast(`Imported ${inserted.length} chapter(s) successfully!`, 'success');
        document.getElementById('chapter-bulk-modal').close();
        await refreshHierarchyCaches();
        await loadChapters();
        await loadOverview();
      } catch (err) {
        UI.showToast('Bulk chapter import failed: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Import Valid Chapters';
      }
    });

    // Content Manager filters & modal cascade
    document.getElementById('admin-content-board-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-content-board-filter'),
        classSel: document.getElementById('admin-content-class-filter'),
        subjectSel: document.getElementById('admin-content-subject-filter'),
        isFilter: true
      });
      loadContent();
    });
    document.getElementById('admin-content-class-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-content-board-filter'),
        classSel: document.getElementById('admin-content-class-filter'),
        subjectSel: document.getElementById('admin-content-subject-filter'),
        isFilter: true
      });
      loadContent();
    });
    document.getElementById('admin-content-type-filter')?.addEventListener('change', loadContent);
    document.getElementById('admin-content-subject-filter')?.addEventListener('change', loadContent);

    // Checklist filters & view controls
    document.getElementById('admin-checklist-board-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-checklist-board-filter'),
        classSel: document.getElementById('admin-checklist-class-filter'),
        subjectSel: document.getElementById('admin-checklist-subject-filter'),
        isFilter: true
      });
      renderContentChecklist();
    });
    document.getElementById('admin-checklist-class-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-checklist-board-filter'),
        classSel: document.getElementById('admin-checklist-class-filter'),
        subjectSel: document.getElementById('admin-checklist-subject-filter'),
        isFilter: true
      });
      renderContentChecklist();
    });
    document.getElementById('admin-checklist-subject-filter')?.addEventListener('change', renderContentChecklist);
    document.getElementById('admin-checklist-tab-filter')?.addEventListener('change', renderContentChecklist);
    document.getElementById('admin-checklist-status-filter')?.addEventListener('change', renderContentChecklist);
    document.getElementById('admin-checklist-include-hidden')?.addEventListener('change', renderContentChecklist);
    document.getElementById('checklist-refresh-btn')?.addEventListener('click', () => loadContentChecklist({ forceRefresh: true }));
    document.getElementById('checklist-export-csv-btn')?.addEventListener('click', exportChecklistCsv);

    document.querySelectorAll('[data-checklist-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        checklistViewMode = btn.getAttribute('data-checklist-view') === 'summary' ? 'summary' : 'matrix';
        document.querySelectorAll('[data-checklist-view]').forEach(b => {
          b.classList.toggle('active', b === btn);
        });
        renderContentChecklist();
      });
    });

    document.getElementById('res-board-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('res-board-select'),
        classSel: document.getElementById('res-class-select'),
        subjectSel: document.getElementById('res-subject-select'),
        chapterSel: document.getElementById('res-chapter-select'),
        isFilter: false,
        chapterOptionalLabel: '-- General / No Chapter --'
      });
    });
    document.getElementById('res-class-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('res-board-select'),
        classSel: document.getElementById('res-class-select'),
        subjectSel: document.getElementById('res-subject-select'),
        chapterSel: document.getElementById('res-chapter-select'),
        isFilter: false,
        chapterOptionalLabel: '-- General / No Chapter --'
      });
    });
    document.getElementById('res-subject-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('res-board-select'),
        classSel: document.getElementById('res-class-select'),
        subjectSel: document.getElementById('res-subject-select'),
        chapterSel: document.getElementById('res-chapter-select'),
        isFilter: false,
        chapterOptionalLabel: '-- General / No Chapter --'
      });
    });

    document.getElementById('create-resource-btn')?.addEventListener('click', () => {
      document.getElementById('resource-modal-title').textContent = 'Create Study Resource';
      document.getElementById('resource-modal-form').reset();
      document.getElementById('res-edit-id').value = '';
      const statusEl = document.getElementById('res-file-upload-status');
      if (statusEl) {
        statusEl.innerHTML = 'External URLs (e.g. eBalbharati) may be blocked by browser CORS policy. For embedded in-browser reading, upload the PDF directly to our Supabase <code>study-materials</code> bucket.';
      }
      applyStickyResourceContext(
        document.getElementById('res-board-select'),
        document.getElementById('res-class-select'),
        document.getElementById('res-subject-select'),
        document.getElementById('res-type-select'),
        document.getElementById('res-chapter-select'),
        '-- General / No Chapter --'
      );
      document.getElementById('resource-modal').showModal();
    });

    document.getElementById('res-pdf-file-picker')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const statusEl = document.getElementById('res-file-upload-status');
      try {
        StorageService.validateFile(file);
        const resType = document.getElementById('res-type-select').value;
        const subjectId = document.getElementById('res-subject-select').value;
        const meta = parsePdfFilenameMetadata(file.name, subjectId);

        // Auto-fill empty fields from filename before/during upload
        const titleInput = document.getElementById('res-title-input');
        const chapSelect = document.getElementById('res-chapter-select');
        const yearInput = document.getElementById('res-year-input');
        if (titleInput && !titleInput.value.trim()) titleInput.value = meta.title;
        if (chapSelect && !chapSelect.value && meta.chapterId) chapSelect.value = meta.chapterId;
        if (yearInput && !yearInput.value && meta.year) yearInput.value = meta.year;

        const folder = getStorageFolderForType(resType);
        const targetBucket = StorageService.getBucketForResourceType(resType);
        if (statusEl) statusEl.textContent = `Uploading ${file.name} to Supabase Storage (${targetBucket}/${folder})...`;
        UI.showToast(`Uploading ${file.name} to ${targetBucket}/${folder}...`, 'info');
        const uploaded = await StorageService.uploadFile(file, targetBucket, folder);
        document.getElementById('res-file-url-input').value = uploaded.fullUrl;
        const formEl = document.getElementById('resource-modal-form');
        if (formEl) {
          formEl.dataset.storageBucket = uploaded.bucket || '';
          formEl.dataset.storagePath = uploaded.path || '';
        }
        if (statusEl) {
          statusEl.innerHTML = `<span style="color: var(--success-600); font-weight: 600;">✓ Uploaded "${UI.escapeHtml(file.name)}" to Supabase ${uploaded.isPublic ? 'Public' : 'Private'} Storage! File reference updated.</span>`;
        }
        UI.showToast(`Uploaded ${file.name} to Supabase Storage successfully!`, 'success');
      } catch (err) {
        UI.showToast('Upload failed: ' + err.message, 'error');
        if (statusEl) statusEl.innerHTML = `<span style="color: var(--danger-500);">Upload failed: ${UI.escapeHtml(err.message)}</span>`;
      }
    });

    document.getElementById('resource-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = document.getElementById('save-resource-submit-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      const editId = document.getElementById('res-edit-id').value.trim();
      const boardId = document.getElementById('res-board-select').value;
      const classId = document.getElementById('res-class-select').value;
      const type = document.getElementById('res-type-select').value;
      const subjectId = document.getElementById('res-subject-select').value;
      const chapterId = document.getElementById('res-chapter-select').value || null;
      const year = document.getElementById('res-year-input').value ? parseInt(document.getElementById('res-year-input').value, 10) : null;
      const marks = document.getElementById('res-marks-input').value ? parseInt(document.getElementById('res-marks-input').value, 10) : null;
      const title = document.getElementById('res-title-input').value.trim();
      const desc = document.getElementById('res-desc-input').value.trim() || null;
      const fileUrl = document.getElementById('res-file-url-input').value.trim() || null;
      const contentText = document.getElementById('res-content-input').value || null;
      const isPublished = document.getElementById('res-publish-checkbox').checked;
      const allowDownload = document.getElementById('res-download-checkbox').checked;

      const resourcePayload = {
        type,
        board_id: boardId,
        class_id: classId,
        subject_id: subjectId,
        chapter_id: chapterId,
        year,
        marks,
        title,
        description: desc,
        file_url: fileUrl,
        content_text: contentText,
        is_published: isPublished,
        allow_download: allowDownload
      };
      if (editId) resourcePayload.id = editId;

      try {
        await DbService.saveResource(resourcePayload);
        saveLastResourceContext({ boardId, classId, subjectId, type });
        UI.showToast(`Resource "${title}" saved successfully!`, 'success');
        document.getElementById('resource-modal').close();
        await loadContent();
        await loadOverview();
        if (currentTab === 'checklist') await loadContentChecklist();
      } catch (err) {
        UI.showToast('Error saving resource: ' + err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save Resource';
      }
    });

    // Multi-PDF Bulk Uploader Events
    function renderBulkResourceTable() {
      const previewContainer = document.getElementById('bulk-res-preview-container');
      const tbody = document.getElementById('bulk-res-preview-tbody');
      const submitBtn = document.getElementById('bulk-res-submit-btn');
      const summaryBadge = document.getElementById('bulk-res-summary-badge');
      const subjectId = document.getElementById('bulk-res-subject-select')?.value || '';
      const subjectChapters = cachedChapters.filter(ch => ch.subject_id === subjectId);

      if (!bulkResourceQueue.length) {
        previewContainer.classList.add('hidden');
        tbody.innerHTML = '';
        submitBtn.disabled = true;
        summaryBadge.textContent = '0 PDFs queued';
        return;
      }

      previewContainer.classList.remove('hidden');
      const readyCount = bulkResourceQueue.filter(item => !item.error && item.status !== 'saved').length;
      const savedCount = bulkResourceQueue.filter(item => item.status === 'saved').length;
      summaryBadge.textContent = `${bulkResourceQueue.length} PDF(s) • ${readyCount} Ready • ${savedCount} Saved`;
      submitBtn.disabled = readyCount === 0 || !subjectId;

      tbody.innerHTML = bulkResourceQueue.map((item, idx) => {
        const chapterOptions = [
          `<option value="">-- General / No Chapter --</option>`,
          ...subjectChapters.map(ch =>
            `<option value="${ch.id}" ${item.chapterId === ch.id ? 'selected' : ''}>Ch ${ch.chapter_number}: ${UI.escapeHtml(ch.title)}</option>`
          )
        ].join('');

        let statusBadge = '<span class="badge badge-secondary">Ready</span>';
        if (item.error) statusBadge = `<span class="badge badge-danger" style="white-space:normal;">${UI.escapeHtml(item.error)}</span>`;
        else if (item.status === 'uploading') statusBadge = '<span class="badge badge-primary">Uploading...</span>';
        else if (item.status === 'saved') statusBadge = '<span class="badge badge-success">Saved ✓</span>';

        const disabledAttr = item.status === 'saved' || item.status === 'uploading' ? 'disabled' : '';

        return `
          <tr>
            <td style="min-width: 175px; max-width: 240px;">
              <div style="font-weight: 600; white-space: normal; overflow-wrap: anywhere; line-height: 1.3;">${UI.escapeHtml(item.file.name)}</div>
              <div style="font-size: 0.72rem; color: var(--text-muted); margin-top: 0.15rem;">${(item.file.size / 1024 / 1024).toFixed(2)} MB</div>
            </td>
            <td style="min-width: 220px;">
              <input type="text" class="form-control bulk-res-title-input" data-idx="${idx}" value="${UI.escapeHtml(item.title)}" ${disabledAttr} style="width: 100%; padding: 0.4rem 0.6rem; font-size: 0.82rem;">
            </td>
            <td style="min-width: 195px;">
              <select class="form-select bulk-res-chapter-select" data-idx="${idx}" ${disabledAttr} style="width: 100%; padding: 0.4rem 0.6rem; font-size: 0.82rem;">
                ${chapterOptions}
              </select>
            </td>
            <td style="width: 96px; min-width: 90px;">
              <input type="number" class="form-control bulk-res-year-input" data-idx="${idx}" value="${item.year || ''}" placeholder="Year" min="2000" max="2030" ${disabledAttr} style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.82rem;">
            </td>
            <td style="min-width: 88px; white-space: nowrap;">${statusBadge}</td>
            <td style="width: 44px; text-align: center; white-space: nowrap;">
              <button type="button" class="btn btn-sm btn-ghost bulk-res-remove-btn" data-idx="${idx}" ${item.status === 'uploading' ? 'disabled' : ''} title="Remove">&times;</button>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.bulk-res-title-input').forEach(inp => {
        inp.addEventListener('input', () => {
          const i = parseInt(inp.dataset.idx, 10);
          if (bulkResourceQueue[i]) bulkResourceQueue[i].title = inp.value;
        });
      });
      tbody.querySelectorAll('.bulk-res-chapter-select').forEach(sel => {
        sel.addEventListener('change', () => {
          const i = parseInt(sel.dataset.idx, 10);
          if (bulkResourceQueue[i]) bulkResourceQueue[i].chapterId = sel.value;
        });
      });
      tbody.querySelectorAll('.bulk-res-year-input').forEach(inp => {
        inp.addEventListener('input', () => {
          const i = parseInt(inp.dataset.idx, 10);
          if (bulkResourceQueue[i]) bulkResourceQueue[i].year = inp.value ? parseInt(inp.value, 10) : '';
        });
      });
      tbody.querySelectorAll('.bulk-res-remove-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const i = parseInt(btn.dataset.idx, 10);
          bulkResourceQueue.splice(i, 1);
          renderBulkResourceTable();
        });
      });
    }

    function addFilesToBulkResourceQueue(fileList) {
      const subjectId = document.getElementById('bulk-res-subject-select')?.value || '';
      Array.from(fileList || []).forEach(file => {
        let validationError = null;
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
          validationError = 'Only PDF files are supported';
        } else {
          try {
            StorageService.validateFile(file);
          } catch (vErr) {
            validationError = vErr.message;
          }
        }
        const meta = parsePdfFilenameMetadata(file.name, subjectId);
        bulkResourceQueue.push({
          file,
          title: meta.title,
          chapterId: meta.chapterId,
          year: meta.year,
          status: validationError ? 'error' : 'pending',
          error: validationError
        });
      });
      renderBulkResourceTable();
    }

    document.getElementById('open-bulk-resource-btn')?.addEventListener('click', () => {
      bulkResourceQueue = [];
      document.getElementById('bulk-res-file-input').value = '';
      document.getElementById('bulk-res-progress-wrap').classList.add('hidden');
      applyStickyResourceContext(
        document.getElementById('bulk-res-board-select'),
        document.getElementById('bulk-res-class-select'),
        document.getElementById('bulk-res-subject-select'),
        document.getElementById('bulk-res-type-select')
      );
      renderBulkResourceTable();
      document.getElementById('bulk-resource-modal').showModal();
    });

    document.getElementById('bulk-res-board-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('bulk-res-board-select'),
        classSel: document.getElementById('bulk-res-class-select'),
        subjectSel: document.getElementById('bulk-res-subject-select'),
        isFilter: false
      });
      const subId = document.getElementById('bulk-res-subject-select')?.value || '';
      bulkResourceQueue.forEach(item => {
        if (item.status !== 'saved') item.chapterId = parsePdfFilenameMetadata(item.file.name, subId).chapterId;
      });
      renderBulkResourceTable();
    });

    document.getElementById('bulk-res-class-select')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('bulk-res-board-select'),
        classSel: document.getElementById('bulk-res-class-select'),
        subjectSel: document.getElementById('bulk-res-subject-select'),
        isFilter: false
      });
      const subId = document.getElementById('bulk-res-subject-select')?.value || '';
      bulkResourceQueue.forEach(item => {
        if (item.status !== 'saved') item.chapterId = parsePdfFilenameMetadata(item.file.name, subId).chapterId;
      });
      renderBulkResourceTable();
    });

    document.getElementById('bulk-res-subject-select')?.addEventListener('change', () => {
      const subId = document.getElementById('bulk-res-subject-select')?.value || '';
      bulkResourceQueue.forEach(item => {
        if (item.status !== 'saved') item.chapterId = parsePdfFilenameMetadata(item.file.name, subId).chapterId;
      });
      renderBulkResourceTable();
    });

    const bulkResDropzone = document.getElementById('bulk-res-dropzone');
    ['dragenter', 'dragover'].forEach(evt => {
      bulkResDropzone?.addEventListener(evt, (e) => {
        e.preventDefault();
        bulkResDropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      bulkResDropzone?.addEventListener(evt, (e) => {
        e.preventDefault();
        bulkResDropzone.classList.remove('dragover');
      });
    });
    bulkResDropzone?.addEventListener('drop', (e) => {
      if (e.dataTransfer?.files?.length) addFilesToBulkResourceQueue(e.dataTransfer.files);
    });
    document.getElementById('bulk-res-file-input')?.addEventListener('change', (e) => {
      if (e.target.files?.length) addFilesToBulkResourceQueue(e.target.files);
      e.target.value = '';
    });

    document.getElementById('bulk-res-submit-btn')?.addEventListener('click', async () => {
      const boardId = document.getElementById('bulk-res-board-select').value;
      const classId = document.getElementById('bulk-res-class-select').value;
      const subjectId = document.getElementById('bulk-res-subject-select').value;
      const type = document.getElementById('bulk-res-type-select').value;
      const isPublished = document.getElementById('bulk-res-publish-checkbox').checked;
      const allowDownload = document.getElementById('bulk-res-download-checkbox').checked;

      try {
        await DbService.validateHierarchy({ boardId, classId, subjectId });
      } catch (hErr) {
        UI.showToast(hErr.message, 'error');
        return;
      }

      saveLastResourceContext({ boardId, classId, subjectId, type });

      const pendingItems = bulkResourceQueue.filter(item => !item.error && item.status !== 'saved');
      if (!pendingItems.length) return;

      const submitBtn = document.getElementById('bulk-res-submit-btn');
      const progressWrap = document.getElementById('bulk-res-progress-wrap');
      const progressLabel = document.getElementById('bulk-res-progress-label');
      const progressPct = document.getElementById('bulk-res-progress-pct');
      const progressFill = document.getElementById('bulk-res-progress-fill');

      submitBtn.disabled = true;
      submitBtn.textContent = 'Uploading...';
      progressWrap.classList.remove('hidden');

      const folder = getStorageFolderForType(type);
      const targetBucket = StorageService.getBucketForResourceType(type);
      let completed = 0;
      let succeeded = 0;

      for (const item of pendingItems) {
        item.status = 'uploading';
        item.error = null;
        progressLabel.textContent = `Uploading ${completed + 1} of ${pendingItems.length}: ${item.file.name}`;
        progressPct.textContent = `${Math.round((completed / pendingItems.length) * 100)}%`;
        progressFill.style.width = `${Math.round((completed / pendingItems.length) * 100)}%`;
        renderBulkResourceTable();

        try {
          const uploaded = await StorageService.uploadFile(item.file, targetBucket, folder);
          await DbService.saveResource({
            type,
            board_id: boardId,
            class_id: classId,
            subject_id: subjectId,
            chapter_id: item.chapterId || null,
            year: item.year ? parseInt(item.year, 10) : null,
            title: (item.title || '').trim() || item.file.name.replace(/\.pdf$/i, ''),
            file_url: uploaded.fullUrl,
            storage_bucket: uploaded.bucket,
            storage_path: uploaded.path,
            is_published: isPublished,
            allow_download: allowDownload
          });
          item.status = 'saved';
          succeeded++;
        } catch (err) {
          item.status = 'error';
          item.error = err.message || 'Upload failed';
        }
        completed++;
        progressPct.textContent = `${Math.round((completed / pendingItems.length) * 100)}%`;
        progressFill.style.width = `${Math.round((completed / pendingItems.length) * 100)}%`;
        renderBulkResourceTable();
      }

      progressLabel.textContent = `Finished: ${succeeded} of ${pendingItems.length} PDF(s) uploaded & saved.`;
      UI.showToast(`Uploaded & saved ${succeeded} of ${pendingItems.length} PDF(s)!`, succeeded === pendingItems.length ? 'success' : 'warning');

      submitBtn.textContent = 'Upload & Save All PDFs';
      await loadContent();
      await loadOverview();
    });

    // Quiz Management tab filters & modals
    document.getElementById('admin-quiz-board-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-quiz-board-filter'),
        classSel: document.getElementById('admin-quiz-class-filter'),
        subjectSel: document.getElementById('admin-quiz-subject-filter'),
        chapterSel: document.getElementById('admin-quiz-chapter-filter'),
        isFilter: true
      });
      loadQuizQuestions();
    });
    document.getElementById('admin-quiz-class-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-quiz-board-filter'),
        classSel: document.getElementById('admin-quiz-class-filter'),
        subjectSel: document.getElementById('admin-quiz-subject-filter'),
        chapterSel: document.getElementById('admin-quiz-chapter-filter'),
        isFilter: true
      });
      loadQuizQuestions();
    });
    document.getElementById('admin-quiz-subject-filter')?.addEventListener('change', () => {
      syncCascadeSelects({
        boardSel: document.getElementById('admin-quiz-board-filter'),
        classSel: document.getElementById('admin-quiz-class-filter'),
        subjectSel: document.getElementById('admin-quiz-subject-filter'),
        chapterSel: document.getElementById('admin-quiz-chapter-filter'),
        isFilter: true
      });
      loadQuizQuestions();
    });
    document.getElementById('admin-quiz-chapter-filter')?.addEventListener('change', loadQuizQuestions);
    document.getElementById('admin-quiz-difficulty-filter')?.addEventListener('change', loadQuizQuestions);
    document.getElementById('admin-quiz-status-filter')?.addEventListener('change', loadQuizQuestions);

    let quizSearchTimer = null;
    document.getElementById('admin-quiz-search-input')?.addEventListener('input', () => {
      clearTimeout(quizSearchTimer);
      quizSearchTimer = setTimeout(loadQuizQuestions, 250);
    });

    // Quiz Question Modal cascade
    ['qq-board-select', 'qq-class-select', 'qq-subject-select'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => {
        syncCascadeSelects({
          boardSel: document.getElementById('qq-board-select'),
          classSel: document.getElementById('qq-class-select'),
          subjectSel: document.getElementById('qq-subject-select'),
          chapterSel: document.getElementById('qq-chapter-select'),
          isFilter: false
        });
      });
    });

    document.getElementById('qq-preview-math-btn')?.addEventListener('click', () => {
      const box = document.getElementById('qq-math-preview-box');
      const txt = document.getElementById('qq-question-input').value;
      box.textContent = txt || '(Nothing to preview)';
      box.classList.remove('hidden');
      UI.typesetMath(box);
    });

    document.getElementById('add-quiz-question-btn')?.addEventListener('click', () => {
      document.getElementById('quiz-modal-title').textContent = 'Add Quiz Question';
      document.getElementById('quiz-question-form').reset();
      document.getElementById('qq-edit-id').value = '';
      document.getElementById('qq-math-preview-box').classList.add('hidden');

      const bSel = document.getElementById('qq-board-select');
      const cSel = document.getElementById('qq-class-select');
      const sSel = document.getElementById('qq-subject-select');
      const chSel = document.getElementById('qq-chapter-select');
      const fb = document.getElementById('admin-quiz-board-filter')?.value;
      const fc = document.getElementById('admin-quiz-class-filter')?.value;
      const fs = document.getElementById('admin-quiz-subject-filter')?.value;
      const fch = document.getElementById('admin-quiz-chapter-filter')?.value;
      if (fb) bSel.value = fb;
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
      if (fc) { cSel.value = fc; syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false }); }
      if (fs) { sSel.value = fs; syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false }); }
      if (fch) chSel.value = fch;

      document.getElementById('quiz-question-modal').showModal();
    });

    document.getElementById('quiz-question-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('save-qq-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        await DbService.saveQuizQuestion({
          id: document.getElementById('qq-edit-id').value.trim() || undefined,
          board_id: document.getElementById('qq-board-select').value,
          class_id: document.getElementById('qq-class-select').value,
          subject_id: document.getElementById('qq-subject-select').value,
          chapter_id: document.getElementById('qq-chapter-select').value,
          question_text: document.getElementById('qq-question-input').value,
          option_a: document.getElementById('qq-option-a').value,
          option_b: document.getElementById('qq-option-b').value,
          option_c: document.getElementById('qq-option-c').value,
          option_d: document.getElementById('qq-option-d').value,
          correct_option: document.getElementById('qq-correct-select').value,
          difficulty: document.getElementById('qq-difficulty-select').value,
          status: document.getElementById('qq-status-select').value,
          explanation: document.getElementById('qq-explanation-input').value
        });
        UI.showToast('Quiz question saved successfully!', 'success');
        document.getElementById('quiz-question-modal').close();
        await loadQuizQuestions();
        if (currentTab === 'checklist') await loadContentChecklist();
      } catch (err) {
        UI.showToast('Error saving quiz question: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Question';
      }
    });

    // Bulk Upload Modal Events
    ['bulk-board-select', 'bulk-class-select', 'bulk-subject-select'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => {
        syncCascadeSelects({
          boardSel: document.getElementById('bulk-board-select'),
          classSel: document.getElementById('bulk-class-select'),
          subjectSel: document.getElementById('bulk-subject-select'),
          chapterSel: document.getElementById('bulk-chapter-select'),
          isFilter: false,
          chapterOptionalLabel: '-- From File / Auto --'
        });
        const fileInput = document.getElementById('quiz-bulk-file-input');
        if (fileInput?.files?.length) processBulkUploadFile(fileInput.files[0]);
      });
    });

    document.getElementById('bulk-chapter-select')?.addEventListener('change', () => {
      const fileInput = document.getElementById('quiz-bulk-file-input');
      if (fileInput?.files?.length) processBulkUploadFile(fileInput.files[0]);
    });

    document.getElementById('bulk-publish-checkbox')?.addEventListener('change', () => {
      const fileInput = document.getElementById('quiz-bulk-file-input');
      if (fileInput?.files?.length) processBulkUploadFile(fileInput.files[0]);
    });

    document.getElementById('open-quiz-bulk-btn')?.addEventListener('click', () => {
      bulkParsedValidRows = [];
      document.getElementById('quiz-bulk-file-input').value = '';
      document.getElementById('bulk-publish-checkbox').checked = false;
      document.getElementById('bulk-validation-summary').classList.add('hidden');
      document.getElementById('bulk-preview-container').classList.add('hidden');
      document.getElementById('bulk-import-submit-btn').disabled = true;
      syncCascadeSelects({
        boardSel: document.getElementById('bulk-board-select'),
        classSel: document.getElementById('bulk-class-select'),
        subjectSel: document.getElementById('bulk-subject-select'),
        chapterSel: document.getElementById('bulk-chapter-select'),
        isFilter: false,
        chapterOptionalLabel: '-- From File / Auto --'
      });
      document.getElementById('quiz-bulk-modal').showModal();
    });

    document.getElementById('quiz-bulk-file-input')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) processBulkUploadFile(file);
    });

    document.getElementById('download-csv-template-btn')?.addEventListener('click', () => downloadSampleTemplate('csv'));
    document.getElementById('download-json-template-btn')?.addEventListener('click', () => downloadSampleTemplate('json'));

    document.getElementById('bulk-import-submit-btn')?.addEventListener('click', async () => {
      if (!bulkParsedValidRows.length) return;
      const btn = document.getElementById('bulk-import-submit-btn');
      btn.disabled = true;
      btn.textContent = 'Importing...';
      try {
        const inserted = await DbService.bulkInsertQuizQuestions(bulkParsedValidRows);
        UI.showToast(`Successfully imported ${inserted.length} question(s)!`, 'success');
        document.getElementById('quiz-bulk-modal').close();
        await loadQuizQuestions();
      } catch (err) {
        UI.showToast('Bulk import failed: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Import Valid Questions';
      }
    });

    setupUploadManager();

    // Messages Inbox filters & modal actions
    document.getElementById('admin-msg-status-filter')?.addEventListener('change', loadContactMessages);
    document.getElementById('admin-msg-search-input')?.addEventListener('input', loadContactMessages);
    document.getElementById('admin-msg-refresh-btn')?.addEventListener('click', loadContactMessages);

    document.getElementById('msg-modal-save-status-btn')?.addEventListener('click', async () => {
      if (!activeContactMsgId) return;
      const nextStatus = document.getElementById('msg-modal-status-select').value;
      await updateMessageStatus(activeContactMsgId, nextStatus);
      document.getElementById('contact-message-modal').close();
    });

    document.getElementById('msg-modal-delete-btn')?.addEventListener('click', async () => {
      if (!activeContactMsgId) return;
      const targetId = activeContactMsgId;
      await deleteContactMessage(targetId);
      if (activeContactMsgId === null) {
        document.getElementById('contact-message-modal').close();
      }
    });

    // Study Tabs management modal & controls
    document.getElementById('open-add-study-tab-btn')?.addEventListener('click', openAddStudyTabModal);

    const tabLabelInput = document.getElementById('tab-label-input');
    const tabKeyInput = document.getElementById('tab-key-input');
    const tabModeSelect = document.getElementById('tab-mode-select');
    const tabUrlGroup = document.getElementById('tab-url-group');
    const tabUrlInput = document.getElementById('tab-url-input');

    const syncTabModalModeFields = () => {
      const isLink = tabModeSelect?.value === 'link';
      if (tabUrlGroup) tabUrlGroup.style.display = isLink ? 'block' : 'none';
      if (tabUrlInput) tabUrlInput.required = isLink;
    };

    tabModeSelect?.addEventListener('change', syncTabModalModeFields);

    tabKeyInput?.addEventListener('input', () => {
      tabKeyInput.dataset.manuallyEdited = 'true';
    });

    tabLabelInput?.addEventListener('input', () => {
      const isEdit = Boolean(document.getElementById('tab-edit-id')?.value);
      const isBuiltIn = document.getElementById('tab-edit-builtin')?.value === 'true';
      if (isEdit || isBuiltIn || !tabKeyInput || tabKeyInput.dataset.manuallyEdited === 'true') return;
      const slug = String(tabLabelInput.value || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
      tabKeyInput.value = slug;
    });

    document.getElementById('study-tab-modal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('save-study-tab-btn');
      if (saveBtn) saveBtn.disabled = true;

      try {
        const editId = document.getElementById('tab-edit-id').value.trim() || undefined;
        const isBuiltIn = document.getElementById('tab-edit-builtin').value === 'true';
        const existingTab = cachedStudyTabs.find(t => t.id === editId || t.tab_key === document.getElementById('tab-key-input').value.trim());

        const payload = {
          id: editId,
          is_built_in: isBuiltIn,
          tab_key: document.getElementById('tab-key-input').value.trim().toLowerCase(),
          label: document.getElementById('tab-label-input').value.trim(),
          mode: isBuiltIn ? (existingTab?.resource_type ? 'resource' : 'link') : document.getElementById('tab-mode-select').value,
          icon_key: document.getElementById('tab-icon-select').value,
          target_url: isBuiltIn ? existingTab?.target_url : document.getElementById('tab-url-input').value.trim(),
          resource_type: isBuiltIn ? existingTab?.resource_type : undefined,
          display_order: parseInt(document.getElementById('tab-order-input').value, 10) || 90,
          is_visible: document.getElementById('tab-visible-checkbox').checked,
          requires_auth: isBuiltIn && existingTab?.tab_key === 'textbooks'
            ? false
            : document.getElementById('tab-auth-checkbox').checked
        };

        await DbService.saveStudyTab(payload);
        UI.showToast('Study tab saved successfully!', 'success');
        document.getElementById('study-tab-modal').close();
        await refreshHierarchyCaches();
        await loadStudyTabs();
      } catch (err) {
        UI.showToast('Error saving study tab: ' + err.message, 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });

    // AI Study Assistant settings form & cooldown controls
    document.getElementById('admin-ai-refresh-btn')?.addEventListener('click', loadAiUsageDashboard);

    document.getElementById('admin-ai-clear-cooldown-btn')?.addEventListener('click', async () => {
      try {
        await DbService.saveAdminAiSettings({
          is_enabled: document.getElementById('ai-setting-enabled')?.checked !== false,
          vision_enabled: document.getElementById('ai-setting-vision-enabled')?.checked === true,
          daily_user_limit: document.getElementById('ai-setting-user-limit')?.value,
          daily_global_limit: document.getElementById('ai-setting-global-limit')?.value,
          max_input_words: document.getElementById('ai-setting-max-words')?.value,
          max_output_tokens: document.getElementById('ai-setting-max-tokens')?.value,
          clearCooldown: true
        });
        UI.showToast('Provider cooldown cleared.', 'success');
        await loadAiUsageDashboard();
      } catch (err) {
        UI.showToast('Failed to clear cooldown: ' + err.message, 'error');
      }
    });

    document.getElementById('admin-ai-settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('save-ai-settings-btn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        await DbService.saveAdminAiSettings({
          is_enabled: document.getElementById('ai-setting-enabled')?.checked !== false,
          vision_enabled: document.getElementById('ai-setting-vision-enabled')?.checked === true,
          daily_user_limit: document.getElementById('ai-setting-user-limit')?.value,
          daily_global_limit: document.getElementById('ai-setting-global-limit')?.value,
          max_input_words: document.getElementById('ai-setting-max-words')?.value,
          max_output_tokens: document.getElementById('ai-setting-max-tokens')?.value
        });
        UI.showToast('AI Study Assistant settings saved!', 'success');
        await loadAiUsageDashboard();
      } catch (err) {
        UI.showToast('Failed to save AI settings: ' + err.message, 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });

    document.getElementById('admin-sync-textbooks-btn')?.addEventListener('click', () => syncTextbooksToAiKnowledge(false));
    document.getElementById('admin-resync-all-textbooks-btn')?.addEventListener('click', () => syncTextbooksToAiKnowledge(true));
  }

  async function extractTextbookPdfPages(resource) {
    if (!window.pdfjsLib) {
      throw new Error('PDF.js library is still loading. Please try again in a moment.');
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

    const pdfSource = await StorageService.getPdfSource(resource);
    let docParams;
    if (pdfSource && (pdfSource.type === 'data' || pdfSource.data instanceof ArrayBuffer || pdfSource.data instanceof Uint8Array)) {
      docParams = { data: pdfSource.data };
    } else if (pdfSource && typeof pdfSource.url === 'string' && pdfSource.url) {
      docParams = { url: pdfSource.url };
    } else if (typeof pdfSource === 'string' && pdfSource) {
      docParams = { url: pdfSource };
    } else {
      throw new Error('No accessible PDF source found.');
    }

    const loadingTask = window.pdfjsLib.getDocument(docParams);
    const pdfDoc = await loadingTask.promise;
    const totalPages = Math.min(pdfDoc.numPages || 0, 80);
    const pages = [];

    try {
      for (let p = 1; p <= totalPages; p++) {
        const page = await pdfDoc.getPage(p);
        const tc = await page.getTextContent();
        const text = (tc.items || [])
          .map(item => item?.str || '')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 3500);

        if (text.length >= 15) {
          pages.push({ p, text });
        }
      }
    } finally {
      if (typeof pdfDoc.destroy === 'function') {
        await pdfDoc.destroy().catch(() => {});
      }
    }
    return pages;
  }

  async function syncTextbooksToAiKnowledge(forceAll = false) {
    const syncBtn = document.getElementById('admin-sync-textbooks-btn');
    const resyncBtn = document.getElementById('admin-resync-all-textbooks-btn');
    const progressEl = document.getElementById('admin-sync-textbooks-progress');
    if (syncBtn) syncBtn.disabled = true;
    if (resyncBtn) resyncBtn.disabled = true;
    if (progressEl) {
      progressEl.style.display = 'block';
      progressEl.textContent = 'Checking published textbook chapters...';
    }

    try {
      const status = await DbService.getTextbookIndexStatus();
      if (status._schemaMissing) {
        throw new Error('Run migration 20261216010000_textbook_knowledge_grounding.sql in Supabase SQL Editor first.');
      }

      const queue = forceAll
        ? status.textbooks
        : status.textbooks.filter(tb => !status.indexedIds.has(tb.id));

      if (queue.length === 0) {
        if (progressEl) progressEl.textContent = 'All published textbooks are already indexed for AI grounding.';
        UI.showToast('All textbook chapters are already up to date.', 'success');
        return;
      }

      let synced = 0;
      let failed = 0;
      let scannedOnly = 0;
      let firstErrorMsg = '';
      for (let i = 0; i < queue.length; i++) {
        const res = queue[i];
        const label = res.chapters?.title || res.title || `Textbook ${i + 1}`;
        if (progressEl) {
          progressEl.textContent = `Indexing (${i + 1}/${queue.length}): ${label}...`;
        }
        try {
          const pagesJson = await extractTextbookPdfPages(res);
          if (!pagesJson || pagesJson.length === 0) {
            scannedOnly++;
            continue;
          }
          await DbService.saveTextbookExtract({
            resourceId: res.id,
            boardId: res.board_id,
            classId: res.class_id,
            subjectId: res.subject_id,
            chapterId: res.chapter_id,
            chapterTitle: res.chapters ? `Ch ${res.chapters.chapter_number}: ${res.chapters.title}` : (res.title || null),
            subjectName: res.subjects?.name || null,
            pagesJson
          });
          synced++;
        } catch (itemErr) {
          console.warn(`Textbook index skipped (${label}):`, itemErr);
          if (!firstErrorMsg) firstErrorMsg = itemErr?.message || String(itemErr);
          failed++;
        }
      }

      if (progressEl) {
        const extra = [
          scannedOnly ? `${scannedOnly} image-only PDF(s)` : '',
          failed ? `${failed} failed${firstErrorMsg ? ` (${firstErrorMsg})` : ''}` : ''
        ].filter(Boolean).join(', ');
        progressEl.textContent = `Completed: ${synced} chapter(s) indexed${extra ? ` (${extra})` : ''}.`;
      }
      UI.showToast(`Indexed ${synced} official textbook chapter(s) for AI grounding!`, 'success');
      await loadAiUsageDashboard();
    } catch (err) {
      if (progressEl) progressEl.textContent = 'Sync failed: ' + (err.message || 'Unknown error');
      UI.showToast(err.message || 'Failed to index textbooks.', 'error');
    } finally {
      if (syncBtn) syncBtn.disabled = false;
      if (resyncBtn) resyncBtn.disabled = false;
    }
  }

  /* ==========================================================================
     Tab 9B: AI Study Assistant Settings & Quota Dashboard
     ========================================================================== */
  async function loadAiUsageDashboard() {
    const alertBox = document.getElementById('ai-migration-alert');
    const historyTbody = document.getElementById('admin-ai-history-tbody');
    const cooldownBanner = document.getElementById('ai-cooldown-banner');
    const cooldownDetail = document.getElementById('ai-cooldown-detail');

    try {
      const summary = await DbService.getAdminAiUsageSummary();
      const st = summary?.settings || {};
      const today = summary?.today || {};

      if (alertBox) {
        alertBox.style.display = summary?._schemaMissing ? 'block' : 'none';
      }

      const enabledChk = document.getElementById('ai-setting-enabled');
      const visionChk = document.getElementById('ai-setting-vision-enabled');
      const userLimitIn = document.getElementById('ai-setting-user-limit');
      const globalLimitIn = document.getElementById('ai-setting-global-limit');
      const maxWordsIn = document.getElementById('ai-setting-max-words');
      const maxTokensIn = document.getElementById('ai-setting-max-tokens');

      if (enabledChk) enabledChk.checked = st.is_enabled !== false;
      if (visionChk) visionChk.checked = st.vision_enabled === true;
      if (userLimitIn) userLimitIn.value = Number(st.daily_user_limit) || 3;
      if (globalLimitIn) globalLimitIn.value = Number(st.daily_global_limit) || 30;
      if (maxWordsIn) maxWordsIn.value = Number(st.max_input_words) || 300;
      if (maxTokensIn) maxTokensIn.value = Number(st.max_output_tokens) || 700;

      const reqEl = document.getElementById('ai-stat-today-requests');
      const stuEl = document.getElementById('ai-stat-active-students');
      const tokEl = document.getElementById('ai-stat-tokens-today');
      const statusEl = document.getElementById('ai-stat-status-text');

      const globalLimit = Number(st.daily_global_limit) || 30;
      const globalUsed = Number(today.global_used) || 0;
      const totalTokensToday = (Number(today.approx_tokens_in) || 0) + (Number(today.approx_tokens_out) || 0);
      const cooldownUntil = st.global_cooldown_until ? new Date(st.global_cooldown_until) : null;
      const cooldownActive = Boolean(cooldownUntil && cooldownUntil.getTime() > Date.now());

      if (reqEl) reqEl.textContent = `${globalUsed} / ${globalLimit}`;
      if (stuEl) stuEl.textContent = String(Number(today.active_students) || 0);
      if (tokEl) tokEl.textContent = totalTokensToday.toLocaleString();

      if (statusEl) {
        if (st.is_enabled === false) {
          statusEl.textContent = 'Disabled';
          statusEl.style.color = 'var(--danger-600)';
        } else if (cooldownActive) {
          statusEl.textContent = 'Cooldown';
          statusEl.style.color = 'var(--warning-600)';
        } else if (globalUsed >= globalLimit) {
          statusEl.textContent = 'Daily Cap Hit';
          statusEl.style.color = 'var(--warning-600)';
        } else {
          statusEl.textContent = 'Active';
          statusEl.style.color = 'var(--success-600)';
        }
      }

      if (cooldownBanner && cooldownDetail) {
        cooldownBanner.style.display = cooldownActive ? 'flex' : 'none';
        if (cooldownActive) {
          cooldownDetail.textContent = `Paused until ${cooldownUntil.toLocaleTimeString()} — ${st.last_quota_error_message || 'Gemini free-tier quota reached.'}`;
        }
      }

      if (historyTbody) {
        const days = Array.isArray(summary?.recent_days) ? summary.recent_days : [];
        if (days.length === 0) {
          historyTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:1.5rem;">No AI requests recorded in the last 7 days.</td></tr>';
        } else {
          historyTbody.innerHTML = days.map(d => `
            <tr>
              <td style="font-weight:600;">${UI.escapeHtml(d.usage_date)}</td>
              <td>${Number(d.requests) || 0}</td>
              <td>${Number(d.students) || 0}</td>
              <td>${(Number(d.tokens_in) || 0).toLocaleString()}</td>
              <td>${(Number(d.tokens_out) || 0).toLocaleString()}</td>
            </tr>
          `).join('');
        }
      }

      const tbStatusEl = document.getElementById('admin-textbook-index-status');
      if (tbStatusEl && typeof DbService.getTextbookIndexStatus === 'function') {
        DbService.getTextbookIndexStatus().then(tbStat => {
          if (tbStat._schemaMissing) {
            tbStatusEl.textContent = 'Run migration 20261216010000_textbook_knowledge_grounding.sql in Supabase SQL Editor to enable textbook chapter indexing.';
          } else {
            tbStatusEl.textContent = `${tbStat.totalIndexed} of ${tbStat.totalTextbooks} published textbook chapter PDFs indexed for strict AI textbook answers.`;
          }
        }).catch(() => {});
      }
    } catch (err) {
      if (historyTbody) {
        historyTbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--danger-500);padding:1.5rem;">Failed to load AI usage: ${UI.escapeHtml(err.message)}</td></tr>`;
      }
    }
  }

  /* ==========================================================================
     Tab 9: Study Tabs Management
     ========================================================================== */
  async function loadStudyTabs() {
    const tbody = document.getElementById('admin-study-tabs-tbody');
    const alertBox = document.getElementById('study-tabs-migration-alert');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:2rem;">Loading study tabs...</td></tr>';

    try {
      const tabs = await DbService.getStudyTabs({ visibleOnly: false });
      cachedStudyTabs = Array.isArray(tabs) ? tabs : [];
      syncResourceTypeSelects();

      if (alertBox) {
        alertBox.style.display = tabs?._schemaMissing ? 'block' : 'none';
      }

      if (cachedStudyTabs.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:2rem;">No study tabs configured yet.</td></tr>';
        return;
      }

      tbody.innerHTML = cachedStudyTabs.map(tab => {
        const iconHtml = typeof UI.getTabIconSvg === 'function' ? UI.getTabIconSvg(tab.icon_key) : '';
        const modeBadge = tab.resource_type
          ? `<span class="badge badge-primary">Material (${UI.escapeHtml(tab.resource_type)})</span>`
          : '<span class="badge badge-secondary">Page Link</span>';
        const accessBadge = tab.requires_auth === false
          ? '<span class="badge badge-success">Public</span>'
          : '<span class="badge badge-warning">Sign-In Required</span>';
        const visBadge = tab.is_visible !== false
          ? '<span class="badge badge-success">Visible</span>'
          : '<span class="badge badge-danger">Hidden</span>';
        const toggleText = tab.is_visible !== false ? 'Hide' : 'Show';
        const nextVis = tab.is_visible === false;
        const typeTag = tab.is_built_in
          ? '<span style="font-size:0.72rem;color:var(--text-muted);margin-left:0.35rem;">(Built-in)</span>'
          : '<span style="font-size:0.72rem;color:var(--primary-500);margin-left:0.35rem;">(Custom)</span>';

        return `
          <tr>
            <td style="font-weight:600;width:70px;">#${Number(tab.display_order) || 0}</td>
            <td>
              <div style="display:flex;align-items:center;gap:0.5rem;font-weight:600;">
                <span style="display:inline-flex;color:var(--primary-500);">${iconHtml}</span>
                <span>${UI.escapeHtml(tab.label)}</span>
                ${typeTag}
              </div>
            </td>
            <td style="font-size:0.82rem;">
              <div><code>${UI.escapeHtml(tab.tab_key)}</code></div>
              <div class="text-muted">${UI.escapeHtml(tab.target_url)}</div>
            </td>
            <td>${modeBadge}</td>
            <td>${accessBadge}</td>
            <td>${visBadge}</td>
            <td>
              <div class="action-buttons-cell">
                <button type="button" class="btn btn-sm ${tab.is_visible !== false ? 'btn-ghost' : 'btn-outline'}" data-admin-action="toggleStudyTabVisibility" data-id="${UI.escapeHtml(tab.id || tab.tab_key)}" data-arg="${nextVis}">${toggleText}</button>
                <button type="button" class="btn btn-sm btn-secondary" data-admin-action="editStudyTab" data-id="${UI.escapeHtml(tab.id || tab.tab_key)}">Edit</button>
                ${tab.is_built_in ? '' : `<button type="button" class="btn btn-sm btn-danger" data-admin-action="deleteStudyTab" data-id="${UI.escapeHtml(tab.id)}">Delete</button>`}
              </div>
            </td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--danger-500);padding:2rem;">Failed to load study tabs: ${UI.escapeHtml(err.message)}</td></tr>`;
    }
  }

  function openAddStudyTabModal() {
    const form = document.getElementById('study-tab-modal-form');
    form?.reset();
    document.getElementById('study-tab-modal-title').textContent = 'Add New Study Tab';
    document.getElementById('tab-edit-id').value = '';
    document.getElementById('tab-edit-builtin').value = 'false';

    const keyInput = document.getElementById('tab-key-input');
    const modeSelect = document.getElementById('tab-mode-select');
    const urlGroup = document.getElementById('tab-url-group');
    const urlInput = document.getElementById('tab-url-input');
    const authCheckbox = document.getElementById('tab-auth-checkbox');

    if (keyInput) {
      keyInput.disabled = false;
      keyInput.value = '';
      delete keyInput.dataset.manuallyEdited;
    }
    if (modeSelect) {
      modeSelect.disabled = false;
      modeSelect.value = 'resource';
    }
    if (urlGroup) urlGroup.style.display = 'none';
    if (urlInput) {
      urlInput.required = false;
      urlInput.value = '';
    }
    if (authCheckbox) {
      authCheckbox.disabled = false;
      authCheckbox.checked = true;
    }

    const nextOrder = cachedStudyTabs.length
      ? Math.max(...cachedStudyTabs.map(t => Number(t.display_order) || 0)) + 10
      : 90;
    document.getElementById('tab-order-input').value = nextOrder;
    document.getElementById('tab-visible-checkbox').checked = true;
    document.getElementById('tab-icon-select').value = 'file';
    document.getElementById('study-tab-modal').showModal();
  }

  function editStudyTab(idOrKey) {
    const tab = cachedStudyTabs.find(t => t.id === idOrKey || t.tab_key === idOrKey);
    if (!tab) return;

    document.getElementById('study-tab-modal-title').textContent = tab.is_built_in
      ? `Customize Built-in Tab: ${tab.label}`
      : `Edit Study Tab: ${tab.label}`;
    document.getElementById('tab-edit-id').value = tab.id || '';
    document.getElementById('tab-edit-builtin').value = tab.is_built_in ? 'true' : 'false';
    document.getElementById('tab-label-input').value = tab.label || '';

    const keyInput = document.getElementById('tab-key-input');
    const modeSelect = document.getElementById('tab-mode-select');
    const urlGroup = document.getElementById('tab-url-group');
    const urlInput = document.getElementById('tab-url-input');
    const authCheckbox = document.getElementById('tab-auth-checkbox');

    if (keyInput) {
      keyInput.value = tab.tab_key || '';
      keyInput.disabled = Boolean(tab.is_built_in);
      keyInput.dataset.manuallyEdited = 'true';
    }

    const mode = tab.resource_type ? 'resource' : 'link';
    if (modeSelect) {
      modeSelect.value = mode;
      modeSelect.disabled = Boolean(tab.is_built_in);
    }

    const showUrl = !tab.is_built_in && mode === 'link';
    if (urlGroup) urlGroup.style.display = showUrl ? 'block' : 'none';
    if (urlInput) {
      urlInput.value = tab.target_url || '';
      urlInput.required = showUrl;
    }

    document.getElementById('tab-icon-select').value = tab.icon_key || 'file';
    document.getElementById('tab-order-input').value = Number(tab.display_order) || 10;
    document.getElementById('tab-visible-checkbox').checked = tab.is_visible !== false;

    if (authCheckbox) {
      authCheckbox.checked = tab.requires_auth !== false;
      authCheckbox.disabled = Boolean(tab.is_built_in && tab.tab_key === 'textbooks');
    }

    document.getElementById('study-tab-modal').showModal();
  }

  async function toggleStudyTabVisibility(idOrKey, nextVisible) {
    try {
      await DbService.toggleStudyTabVisibility(idOrKey, nextVisible);
      UI.showToast(nextVisible ? 'Tab is now visible to students.' : 'Tab hidden from student navigation.', 'info');
      await refreshHierarchyCaches();
      await loadStudyTabs();
    } catch (err) {
      UI.showToast('Failed to update tab visibility: ' + err.message, 'error');
    }
  }

  async function deleteStudyTab(id) {
    if (!confirm('Delete this custom study tab? Existing resources using this type will remain in the database.')) return;
    try {
      await DbService.deleteStudyTab(id);
      UI.showToast('Custom study tab deleted.', 'info');
      await refreshHierarchyCaches();
      await loadStudyTabs();
    } catch (err) {
      UI.showToast('Failed to delete study tab: ' + err.message, 'error');
    }
  }

  /* ==========================================================================
     Tab 8: Contact Messages Inbox
     ========================================================================== */
  async function loadContactMessages() {
    const tbody = document.getElementById('admin-messages-table-body');
    if (!tbody) return;

    const statusFilter = document.getElementById('admin-msg-status-filter')?.value || '';
    const searchVal = document.getElementById('admin-msg-search-input')?.value || '';
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">Loading messages...</td></tr>`;

    try {
      const list = await DbService.getContactMessages({ status: statusFilter, search: searchVal });
      cachedContactMessages = list || [];

      const newCount = cachedContactMessages.filter(m => m.status === 'new').length;
      if (!statusFilter && !searchVal) {
        updateMessageBadgeCount(newCount);
      }

      if (cachedContactMessages.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No messages found.</td></tr>`;
        return;
      }

      tbody.innerHTML = cachedContactMessages.map(msg => {
        const previewText = (msg.message || '').length > 90
          ? msg.message.slice(0, 90) + '...'
          : (msg.message || '');
        const badgeCls = msg.status === 'resolved'
          ? 'badge-success'
          : (msg.status === 'reviewed' ? 'badge-primary' : 'badge-warning');

        return `
          <tr>
            <td>
              <div style="font-weight: 600;">${UI.escapeHtml(msg.name)}</div>
              <div style="font-size: 0.78rem; color: var(--text-muted);">${UI.escapeHtml(msg.email)}</div>
            </td>
            <td>
              <div style="font-weight: 500;">${UI.escapeHtml(msg.topic)}</div>
              ${msg.board_class_context ? `<div style="font-size: 0.78rem; color: var(--text-muted);">${UI.escapeHtml(msg.board_class_context)}</div>` : ''}
            </td>
            <td style="max-width: 280px; font-size: 0.85rem; color: var(--text-secondary);">
              ${UI.escapeHtml(previewText)}
            </td>
            <td style="font-size: 0.8rem; color: var(--text-muted); white-space: nowrap;">
              ${new Date(msg.created_at).toLocaleString()}
            </td>
            <td>
              <span class="badge ${badgeCls}">${UI.escapeHtml((msg.status || 'new').toUpperCase())}</span>
            </td>
            <td>
              <div class="action-buttons-cell">
                <button type="button" class="btn btn-sm btn-outline" data-admin-action="openContactMessageModal" data-id="${UI.escapeHtml(msg.id)}">View</button>
                ${msg.status !== 'resolved' ? `<button type="button" class="btn btn-sm btn-ghost" data-admin-action="updateMessageStatus" data-id="${UI.escapeHtml(msg.id)}" data-arg="resolved">Resolve</button>` : ''}
                <button type="button" class="btn btn-sm btn-ghost" style="color: var(--danger-500);" data-admin-action="deleteContactMessage" data-id="${UI.escapeHtml(msg.id)}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    } catch (err) {
      console.error('Error loading contact messages:', err);
      const safeErr = UI.escapeHtml(err?.message || 'Unable to load contact messages.');
      tbody.innerHTML = `<tr><td colspan="6" class="text-center form-error">Could not load messages: ${safeErr} (Make sure 20261129020000_contact_messages.sql has been run in Supabase.)</td></tr>`;
    }
  }

  function openContactMessageModal(id) {
    const msg = cachedContactMessages.find(m => m.id === id);
    if (!msg) return;
    activeContactMsgId = msg.id;

    document.getElementById('msg-modal-topic').textContent = msg.topic || 'Contact Message';
    document.getElementById('msg-modal-sender').textContent = msg.name || '';
    document.getElementById('msg-modal-email').textContent = msg.email || '';
    document.getElementById('msg-modal-board').textContent = msg.board_class_context || 'Not specified';
    document.getElementById('msg-modal-date').textContent = new Date(msg.created_at).toLocaleString();
    document.getElementById('msg-modal-body').textContent = msg.message || '';
    document.getElementById('msg-modal-status-select').value = msg.status || 'new';

    const mailLink = document.getElementById('msg-modal-mailto-link');
    if (mailLink) {
      const cleanAddr = (msg.email || '').trim().replace(/[<>"'\s?&#]/g, '');
      const subject = `Re: ${msg.topic || 'BoardsBuddy Inquiry'}`;
      mailLink.href = `mailto:${cleanAddr}?subject=${encodeURIComponent(subject)}`;
    }

    document.getElementById('contact-message-modal').showModal();
  }

  async function updateMessageStatus(id, nextStatus) {
    try {
      await DbService.updateContactMessageStatus(id, nextStatus);
      UI.showToast(`Message marked as ${nextStatus}.`, 'success');
      await loadContactMessages();
      const stats = await DbService.getAdminOverviewStats();
      updateMessageBadgeCount(stats.newMessagesCount || 0);
    } catch (err) {
      UI.showToast('Error updating message status: ' + err.message, 'error');
    }
  }

  async function deleteContactMessage(id) {
    if (!confirm('Delete this contact message permanently?')) return;
    try {
      await DbService.deleteContactMessage(id);
      if (activeContactMsgId === id) activeContactMsgId = null;
      UI.showToast('Contact message deleted.', 'info');
      await loadContactMessages();
      const stats = await DbService.getAdminOverviewStats();
      updateMessageBadgeCount(stats.newMessagesCount || 0);
    } catch (err) {
      UI.showToast('Error deleting message: ' + err.message, 'error');
    }
  }

  /* ==========================================================================
     CRUD Helper Actions Called from Table Buttons
     ========================================================================== */
  async function editBoard(id) {
    const b = cachedBoards.find(item => item.id === id);
    if (!b) return;
    document.getElementById('board-modal-title').textContent = 'Edit Education Board';
    document.getElementById('board-edit-id').value = b.id;
    document.getElementById('board-name-input').value = b.name;
    document.getElementById('board-code-input').value = b.code;
    document.getElementById('board-desc-input').value = b.description || '';
    document.getElementById('board-active-checkbox').checked = b.is_active !== false;
    document.getElementById('board-modal').showModal();
  }

  async function toggleBoardActive(id, isActive) {
    try {
      await DbService.toggleBoardActive(id, isActive);
      UI.showToast(`Board ${isActive ? 'activated' : 'deactivated'}.`, 'success');
      await loadBoardsAndClasses();
    } catch (err) {
      UI.showToast('Error updating board status: ' + err.message, 'error');
    }
  }

  async function deleteBoard(id) {
    try {
      const deps = await DbService.getBoardDependencyCounts(id);
      if (deps.classes > 0 || deps.subjects > 0 || deps.resources > 0 || deps.quizQuestions > 0) {
        UI.showToast(`Cannot delete board safely: ${deps.classes} class(es), ${deps.subjects} subject(s), ${deps.resources} resource(s), ${deps.quizQuestions} quiz question(s) exist under it. Deactivate it instead.`, 'warning', 5000);
        return;
      }
      if (confirm('Are you sure you want to delete this empty education board?')) {
        await DbService.deleteBoard(id);
        UI.showToast('Education board deleted.', 'info');
        await loadBoardsAndClasses();
        await loadOverview();
      }
    } catch (err) {
      UI.showToast(err.message, 'error', 5000);
    }
  }

  async function editClass(id) {
    const c = cachedClasses.find(item => item.id === id);
    if (!c) return;
    document.getElementById('class-modal-title').textContent = 'Edit Class';
    document.getElementById('class-edit-id').value = c.id;
    document.getElementById('class-board-select').value = c.board_id;
    document.getElementById('class-name-input').value = c.name;
    document.getElementById('class-code-input').value = c.code;
    document.getElementById('class-active-checkbox').checked = c.is_active !== false;
    document.getElementById('class-modal').showModal();
  }

  async function toggleClassActive(id, isActive) {
    try {
      await DbService.toggleClassActive(id, isActive);
      UI.showToast(`Class ${isActive ? 'activated' : 'deactivated'}.`, 'success');
      await loadBoardsAndClasses();
    } catch (err) {
      UI.showToast('Error updating class status: ' + err.message, 'error');
    }
  }

  async function deleteClass(id) {
    try {
      const deps = await DbService.getClassDependencyCounts(id);
      if (deps.subjects > 0 || deps.resources > 0 || deps.quizQuestions > 0) {
        UI.showToast(`Cannot delete class safely: ${deps.subjects} subject(s), ${deps.resources} resource(s), ${deps.quizQuestions} quiz question(s) exist under it. Deactivate it instead.`, 'warning', 5000);
        return;
      }
      if (confirm('Are you sure you want to delete this empty class?')) {
        await DbService.deleteClass(id);
        UI.showToast('Class deleted.', 'info');
        await loadBoardsAndClasses();
        await loadOverview();
      }
    } catch (err) {
      UI.showToast(err.message, 'error', 5000);
    }
  }

  async function editSubject(id) {
    const s = cachedSubjects.find(sub => sub.id === id);
    if (!s) return;

    document.getElementById('subject-modal-title').textContent = 'Edit Subject';
    document.getElementById('sub-edit-id').value = s.id;
    const bSel = document.getElementById('sub-board-select');
    const cSel = document.getElementById('sub-class-select');
    bSel.value = s.board_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, isFilter: false });
    cSel.value = s.class_id;

    document.getElementById('sub-name-input').value = s.name;
    document.getElementById('sub-code-input').value = s.code;
    document.getElementById('sub-order-input').value = s.display_order ?? 1;
    document.getElementById('sub-color-input').value = s.color || '#4f46e5';
    document.getElementById('sub-desc-input').value = s.description || '';
    document.getElementById('sub-active-checkbox').checked = s.is_active !== false;

    document.getElementById('subject-modal').showModal();
  }

  async function deleteSubject(id) {
    if (confirm('Are you sure you want to delete this subject? All chapters and study resources under it will be deleted.')) {
      await DbService.deleteSubject(id);
      UI.showToast('Subject deleted.', 'info');
      await loadSubjects();
      await loadOverview();
    }
  }

  async function editChapter(id) {
    const ch = cachedChapters.find(c => c.id === id);
    if (!ch) return;
    const sub = cachedSubjects.find(s => s.id === ch.subject_id);

    document.getElementById('chapter-modal-title').textContent = 'Edit Chapter';
    document.getElementById('chap-edit-id').value = ch.id;

    const bSel = document.getElementById('chap-board-select');
    const cSel = document.getElementById('chap-class-select');
    const sSel = document.getElementById('chap-subject-select');
    if (sub) {
      bSel.value = sub.board_id;
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: false });
      cSel.value = sub.class_id;
      syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, isFilter: false });
      sSel.value = sub.id;
    }

    document.getElementById('chap-number-input').value = ch.chapter_number;
    document.getElementById('chap-title-input').value = ch.title;
    document.getElementById('chap-desc-input').value = ch.description || '';
    document.getElementById('chapter-modal').showModal();
  }

  async function deleteChapter(id) {
    if (confirm('Are you sure you want to delete this chapter? All associated notes and resources will also be removed.')) {
      await DbService.deleteChapter(id);
      UI.showToast('Chapter deleted.', 'info');
      await refreshHierarchyCaches();
      await loadChapters();
      await loadOverview();
    }
  }

  async function editResource(id) {
    const r = await DbService.getResourceById(id);
    if (!r) return;

    document.getElementById('resource-modal-title').textContent = 'Edit Study Resource';
    document.getElementById('res-edit-id').value = r.id;

    const bSel = document.getElementById('res-board-select');
    const cSel = document.getElementById('res-class-select');
    const sSel = document.getElementById('res-subject-select');
    const chSel = document.getElementById('res-chapter-select');
    bSel.value = r.board_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false, chapterOptionalLabel: '-- General / No Chapter --' });
    cSel.value = r.class_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false, chapterOptionalLabel: '-- General / No Chapter --' });
    sSel.value = r.subject_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false, chapterOptionalLabel: '-- General / No Chapter --' });
    chSel.value = r.chapter_id || '';

    const typeSel = document.getElementById('res-type-select');
    if (typeSel && r.type) {
      if (!Array.from(typeSel.options).some(o => o.value === r.type)) {
        const extraOpt = document.createElement('option');
        extraOpt.value = r.type;
        extraOpt.textContent = r.type.replace(/_/g, ' ');
        typeSel.appendChild(extraOpt);
      }
      typeSel.value = r.type;
    }
    document.getElementById('res-year-input').value = r.year || '';
    document.getElementById('res-marks-input').value = r.marks || '';
    document.getElementById('res-title-input').value = r.title;
    document.getElementById('res-desc-input').value = r.description || '';
    document.getElementById('res-file-url-input').value = r.file_url || '';
    document.getElementById('res-content-input').value = r.content_text || '';
    document.getElementById('res-publish-checkbox').checked = !!r.is_published;
    document.getElementById('res-download-checkbox').checked = r.allow_download !== false;

    const statusEl = document.getElementById('res-file-upload-status');
    if (statusEl) {
      if (window.StorageService?.isSupabaseStorageUrl(r)) {
        const parsed = window.StorageService.parseStoragePath(r);
        const bucketLabel = parsed?.bucket || 'study-materials';
        const modeLabel = window.StorageService.isPublicBucket?.(bucketLabel) ? 'Public' : 'Private';
        statusEl.innerHTML = `<span style="color: var(--success-600); font-weight: 600;">✓ Uses Supabase ${modeLabel} Storage (${UI.escapeHtml(bucketLabel)}). Fully compatible with custom PDF.js viewer.</span>`;
      } else if (window.StorageService?.isExternalUrl(r.file_url)) {
        statusEl.innerHTML = `<span style="color: var(--warning-700); font-weight: 600;">⚠️ External URL. External hosts (e.g. eBalbharati) block cross-origin requests. Use the "Upload PDF" button below to upload directly to Supabase Storage.</span>`;
      } else {
        statusEl.innerHTML = 'External URLs (e.g. eBalbharati) may be blocked by browser CORS policy. TextBooks upload to public <code>public-materials</code>; Notes & PYQs upload to private <code>study-materials</code>.';
      }
    }

    document.getElementById('resource-modal').showModal();
  }

  async function uploadPdfForResource(resourceId) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/pdf';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) {
        if (input.parentNode) document.body.removeChild(input);
        return;
      }

      try {
        StorageService.validateFile(file);
        const existingRes = await DbService.getResourceById(resourceId).catch(() => null);
        const targetBucket = StorageService.getBucketForResourceType(existingRes?.type || 'textbook');
        const folder = getStorageFolderForType(existingRes?.type || 'textbook');
        UI.showToast(`Uploading ${file.name} to Supabase storage (${targetBucket})...`, 'info');
        await StorageService.uploadAndSaveResource(file, resourceId, targetBucket, folder);
        UI.showToast(`Successfully uploaded "${file.name}" and saved to resource!`, 'success');
        await loadContent();
        await loadOverview();
        if (currentTab === 'checklist') await loadContentChecklist();
      } catch (err) {
        UI.showToast('Upload failed: ' + err.message, 'error');
      } finally {
        if (input.parentNode) document.body.removeChild(input);
      }
    };
    input.click();
  }

  async function deleteResource(id) {
    if (confirm('Are you sure you want to delete this resource? This destructive action cannot be undone.')) {
      await DbService.deleteResource(id);
      UI.showToast('Resource deleted.', 'info');
      await loadContent();
      await loadOverview();
    }
  }

  async function togglePublish(id, isPublished) {
    await DbService.togglePublishResource(id, isPublished);
    UI.showToast(`Resource is now ${isPublished ? 'published' : 'saved as draft'}.`, 'success');
    await loadContent();
    await loadOverview();
  }

  async function editQuizQuestion(id) {
    const q = cachedQuizQuestions.find(item => item.id === id);
    if (!q) return;

    document.getElementById('quiz-modal-title').textContent = 'Edit Quiz Question';
    document.getElementById('qq-edit-id').value = q.id;
    document.getElementById('qq-math-preview-box').classList.add('hidden');

    const bSel = document.getElementById('qq-board-select');
    const cSel = document.getElementById('qq-class-select');
    const sSel = document.getElementById('qq-subject-select');
    const chSel = document.getElementById('qq-chapter-select');
    bSel.value = q.board_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
    cSel.value = q.class_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
    sSel.value = q.subject_id;
    syncCascadeSelects({ boardSel: bSel, classSel: cSel, subjectSel: sSel, chapterSel: chSel, isFilter: false });
    chSel.value = q.chapter_id;

    document.getElementById('qq-question-input').value = q.question_text;
    document.getElementById('qq-option-a').value = q.option_a;
    document.getElementById('qq-option-b').value = q.option_b;
    document.getElementById('qq-option-c').value = q.option_c;
    document.getElementById('qq-option-d').value = q.option_d;
    document.getElementById('qq-correct-select').value = q.correct_option;
    document.getElementById('qq-difficulty-select').value = q.difficulty || 'medium';
    document.getElementById('qq-status-select').value = q.status || 'draft';
    document.getElementById('qq-explanation-input').value = q.explanation || '';

    document.getElementById('quiz-question-modal').showModal();
  }

  async function toggleQuizStatus(id, nextStatus) {
    try {
      await DbService.toggleQuizQuestionStatus(id, nextStatus);
      UI.showToast(`Question is now ${nextStatus}.`, 'success');
      await loadQuizQuestions();
    } catch (err) {
      UI.showToast('Error updating question status: ' + err.message, 'error');
    }
  }

  async function deleteQuizQuestion(id) {
    if (confirm('Delete this quiz question permanently?')) {
      try {
        await DbService.deleteQuizQuestion(id);
        UI.showToast('Quiz question deleted.', 'info');
        await loadQuizQuestions();
      } catch (err) {
        UI.showToast('Error deleting question: ' + err.message, 'error');
      }
    }
  }

  async function migrateLegacyTextbooks() {
    const bridge = window.BoardsBuddyClient;
    if (!bridge || !bridge.isLive()) {
      UI.showToast('Textbook storage migration requires a live Supabase connection.', 'warning');
      return;
    }

    const isAdmin = await AuthService.checkIsAdmin();
    if (!isAdmin) {
      UI.showToast('Administrator privileges required.', 'error');
      return;
    }

    const btn = document.getElementById('migrate-textbooks-btn');
    if (btn) btn.disabled = true;

    try {
      const allResources = await DbService.getResources({ onlyPublished: false });
      const candidates = (allResources || []).filter(r => {
        if ((r.type || '').toLowerCase() !== 'textbook') return false;
        const parsed = StorageService.parseStoragePath(r);
        return parsed && parsed.bucket === 'study-materials' && parsed.path;
      });

      if (!candidates.length) {
        UI.showToast('All Supabase-hosted textbooks are already in public-materials.', 'info');
        return;
      }

      const ok = confirm(
        `Found ${candidates.length} textbook(s) in legacy study-materials.\n\n` +
        `This will copy each PDF to public-materials, verify HTTP 200 public access, and update the database record.\n` +
        `Original files will NOT be deleted.`
      );
      if (!ok) return;

      let migrated = 0;
      let failed = 0;

      for (const r of candidates) {
        try {
          const parsed = StorageService.parseStoragePath(r);
          const { data: blob, error: dlErr } = await bridge.client.storage
            .from(parsed.bucket)
            .download(parsed.path);
          if (dlErr || !blob) throw dlErr || new Error('Download returned empty blob');

          const baseName = parsed.path.split('/').pop() || `${r.id}.pdf`;
          const pdfFile = new File([blob], baseName, { type: 'application/pdf' });

          const uploaded = await StorageService.uploadFile(pdfFile, 'public-materials', 'textbooks');
          if (!uploaded?.publicUrl) throw new Error('Failed to generate public URL for copied file');

          const verifyResp = await fetch(uploaded.publicUrl, { method: 'HEAD' });
          if (!verifyResp.ok) {
            throw new Error(`Verification HEAD check returned HTTP ${verifyResp.status}`);
          }

          await DbService.saveResource({
            id: r.id,
            file_url: uploaded.publicUrl,
            storage_bucket: uploaded.bucket,
            storage_path: uploaded.path
          });
          migrated++;
        } catch (itemErr) {
          console.error(`Textbook migration failed for ${r.id}:`, itemErr);
          failed++;
        }
      }

      await loadContent();
      UI.showToast(
        `Textbook migration finished: ${migrated} migrated, ${failed} failed (originals preserved).`,
        failed > 0 ? 'warning' : 'success',
        6000
      );
    } catch (err) {
      UI.showToast('Textbook migration error: ' + err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    switchTab,
    filterClassesByBoard,
    viewSubjectsForClass,
    editBoard,
    toggleBoardActive,
    deleteBoard,
    editClass,
    toggleClassActive,
    deleteClass,
    editSubject,
    deleteSubject,
    editChapter,
    deleteChapter,
    editResource,
    uploadPdfForResource,
    deleteResource,
    togglePublish,
    editQuizQuestion,
    toggleQuizStatus,
    deleteQuizQuestion,
    openContactMessageModal,
    updateMessageStatus,
    deleteContactMessage,
    editStudyTab,
    toggleStudyTabVisibility,
    deleteStudyTab,
    migrateLegacyTextbooks
  };
})();

window.Admin = Admin;
