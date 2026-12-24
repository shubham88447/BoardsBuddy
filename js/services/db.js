/**
 * BoardsBuddy - Database Service
 * Provides queries and mutations for boards, classes, subjects, chapters, resources,
 * bookmarks, progress, and the chapter-wise quiz system.
 * Works seamlessly with Supabase PostgreSQL or local interactive storage fallback.
 */

const DbService = (function () {
  const bridge = window.BoardsBuddyClient;
  const config = window.BOARDSBUDDY_CONFIG || {};
  const mockSeed = window.BOARDSBUDDY_MOCK_DATA || {};

  function assertDemoModeAllowed() {
    if (bridge && bridge.isLive()) return true;
    if (bridge && typeof bridge.isDemoAllowed === 'function' && bridge.isDemoAllowed()) {
      return true;
    }
    throw new Error('Live database service is unavailable and demo mode is disabled.');
  }

  function getLocalCollection(key, fallback = []) {
    assertDemoModeAllowed();
    try {
      const data = localStorage.getItem(key);
      return data ? JSON.parse(data) : fallback;
    } catch {
      return fallback;
    }
  }

  function setLocalCollection(key, data) {
    assertDemoModeAllowed();
    localStorage.setItem(key, JSON.stringify(data));
  }

  function validateResourceUrlField(rawUrl, fieldName = 'URL') {
    if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (/^(public-materials|study-materials|chapter-thumbnails)\/[a-zA-Z0-9._\/-]+$/i.test(trimmed)) {
      return trimmed;
    }
    try {
      const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'https://boardsbuddy.vercel.app';
      const parsed = new URL(trimmed, origin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return trimmed;
      }
    } catch {
      // fall through to throw
    }
    throw new Error(`Invalid or unsafe ${fieldName}: only HTTP(S) URLs or Supabase Storage paths are permitted.`);
  }

  function generateUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9);
  }

  /* ==========================================================================
     0. Fast Public Catalog SWR Cache (Boards, Classes, Subjects, Chapters, Public Textbooks)
     - Serves cached catalog data instantaneously across page switches (<1ms)
     - Quietly revalidates in background after 15s (expires completely at 2m)
     - Never caches drafts, signed URLs, or private user records
     ========================================================================== */
  const CATALOG_PREFIX = 'bb_cat_v1:';
  const CATALOG_TTL_MS = 120 * 1000;
  const CATALOG_REVALIDATE_MS = 15 * 1000;
  const memCatalog = new Map();
  const inFlightCatalog = new Map();

  function readCatalogCache(key) {
    const now = Date.now();
    const memHit = memCatalog.get(key);
    if (memHit && now - memHit.ts < CATALOG_TTL_MS) {
      return { data: memHit.data, stale: now - memHit.ts > CATALOG_REVALIDATE_MS };
    }
    if (typeof sessionStorage === 'undefined') return null;
    try {
      const raw = sessionStorage.getItem(CATALOG_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.ts !== 'number' || now - parsed.ts >= CATALOG_TTL_MS) {
        sessionStorage.removeItem(CATALOG_PREFIX + key);
        return null;
      }
      memCatalog.set(key, parsed);
      return { data: parsed.data, stale: now - parsed.ts > CATALOG_REVALIDATE_MS };
    } catch {
      return null;
    }
  }

  function writeCatalogCache(key, data) {
    const entry = { ts: Date.now(), data };
    memCatalog.set(key, entry);
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.setItem(CATALOG_PREFIX + key, JSON.stringify(entry));
    } catch {
      // Ignore quota errors
    }
  }

  function clearCatalogCache() {
    memCatalog.clear();
    inFlightCatalog.clear();
    if (typeof sessionStorage === 'undefined') return;
    try {
      const toRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(CATALOG_PREFIX)) toRemove.push(k);
      }
      toRemove.forEach(k => sessionStorage.removeItem(k));
    } catch {}
  }

  async function cachedCatalogFetch(key, fetcher) {
    const hit = readCatalogCache(key);
    const runFetch = () => {
      if (inFlightCatalog.has(key)) return inFlightCatalog.get(key);
      const p = Promise.resolve()
        .then(fetcher)
        .then(data => {
          writeCatalogCache(key, data);
          return data;
        })
        .finally(() => inFlightCatalog.delete(key));
      inFlightCatalog.set(key, p);
      return p;
    };

    if (hit) {
      if (hit.stale) runFetch().catch(() => {});
      return hit.data;
    }
    return runFetch();
  }

  function withCatalogInvalidation(fn) {
    return async function (...args) {
      const res = await fn.apply(this, args);
      clearCatalogCache();
      return res;
    };
  }

  /* ==========================================================================
     Public Read Queries (Boards, Classes, Subjects, Chapters, Resources)
     ========================================================================== */

  async function getBoards({ activeOnly = false } = {}) {
    if (bridge.isLive()) {
      const fetchBoards = async () => {
        let query = bridge.client
          .from('boards')
          .select('*')
          .order('name', { ascending: true });
        if (activeOnly) query = query.eq('is_active', true);
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };
      return activeOnly ? cachedCatalogFetch('boards:active', fetchBoards) : fetchBoards();
    }
    const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
    return boards
      .filter(b => (!activeOnly || b.is_active !== false))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  async function getClasses(boardId = null, { activeOnly = false } = {}) {
    if (bridge.isLive()) {
      const fetchClasses = async () => {
        let query = bridge.client
          .from('classes')
          .select('*, boards(name, code)')
          .order('name', { ascending: true });
        if (boardId) query = query.eq('board_id', boardId);
        if (activeOnly) query = query.eq('is_active', true);
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };
      return activeOnly
        ? cachedCatalogFetch(`classes:active:${boardId || 'all'}`, fetchClasses)
        : fetchClasses();
    }
    const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
    const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
    return classes
      .filter(c => (!boardId || c.board_id === boardId) && (!activeOnly || c.is_active !== false))
      .map(c => {
        const b = boards.find(brd => brd.id === c.board_id);
        return { ...c, boards: b ? { name: b.name, code: b.code } : null };
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }

  async function getSubjects(boardId = null, classId = null, { activeOnly = true } = {}) {
    if (bridge.isLive()) {
      const fetchSubjects = async () => {
        let query = bridge.client
          .from('subjects')
          .select('*, boards(name, code), classes(name, code)')
          .order('display_order', { ascending: true });
        if (activeOnly) query = query.eq('is_active', true);
        if (boardId) query = query.eq('board_id', boardId);
        if (classId) query = query.eq('class_id', classId);
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };
      return activeOnly
        ? cachedCatalogFetch(`subjects:active:${boardId || 'all'}:${classId || 'all'}`, fetchSubjects)
        : fetchSubjects();
    }
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
    const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
    return subjects
      .filter(s => {
        if (activeOnly && s.is_active === false) return false;
        if (boardId && s.board_id !== boardId) return false;
        if (classId && s.class_id !== classId) return false;
        return true;
      })
      .map(s => {
        const b = boards.find(brd => brd.id === s.board_id);
        const c = classes.find(cls => cls.id === s.class_id);
        return {
          ...s,
          boards: b ? { name: b.name, code: b.code } : null,
          classes: c ? { name: c.name, code: c.code } : null
        };
      })
      .sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
  }

  async function getSubjectById(subjectId) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('subjects')
        .select('*, boards(name, code), classes(name, code)')
        .eq('id', subjectId)
        .single();
      if (error) throw error;
      return data;
    }
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    return subjects.find(s => s.id === subjectId) || subjects[0] || null;
  }

  async function getChapters(subjectId = null, { activeOnly = true } = {}) {
    if (bridge.isLive()) {
      const fetchChapters = async () => {
        let query = bridge.client
          .from('chapters')
          .select('*')
          .order('chapter_number', { ascending: true });
        if (activeOnly) query = query.eq('is_active', true);
        if (subjectId) query = query.eq('subject_id', subjectId);
        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };
      return activeOnly
        ? cachedCatalogFetch(`chapters:active:${subjectId || 'all'}`, fetchChapters)
        : fetchChapters();
    }
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
    return chapters
      .filter(c => (!subjectId || c.subject_id === subjectId) && (!activeOnly || c.is_active !== false))
      .sort((a, b) => a.chapter_number - b.chapter_number);
  }

  async function getChapterById(chapterId) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('chapters')
        .select('*, subjects(*)')
        .eq('id', chapterId)
        .single();
      if (error) throw error;
      return data;
    }
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
    return chapters.find(c => c.id === chapterId) || null;
  }

  async function getResources({ type, boardId, classId, subjectId, chapterId, year, onlyPublished = true, limit = null } = {}) {
    if (bridge.isLive()) {
      const fetchResources = async () => {
        let query = bridge.client
          .from('resources')
          .select('*, chapters(title, chapter_number), subjects(name), boards(name, code), classes(name, code)')
          .order('created_at', { ascending: false });

        if (type) query = query.eq('type', type);
        if (boardId) query = query.eq('board_id', boardId);
        if (classId) query = query.eq('class_id', classId);
        if (subjectId) query = query.eq('subject_id', subjectId);
        if (chapterId) query = query.eq('chapter_id', chapterId);
        if (year) query = query.eq('year', year);
        if (onlyPublished) query = query.eq('is_published', true);
        if (limit && Number(limit) > 0) query = query.limit(Number(limit));

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
      };
      if (onlyPublished && type === 'textbook') {
        return cachedCatalogFetch(
          `res:textbook:${boardId || 'all'}:${classId || 'all'}:${subjectId || 'all'}:${chapterId || 'all'}:${year || 'all'}:${limit || 'all'}`,
          fetchResources
        );
      }
      return fetchResources();
    }

    const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
    const isAdmin = window.AuthService ? await window.AuthService.checkIsAdmin() : false;
    const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);

    return resources
      .filter(r => {
        if (type && r.type !== type) return false;
        if (boardId && r.board_id !== boardId) return false;
        if (classId && r.class_id !== classId) return false;
        if (subjectId && r.subject_id !== subjectId) return false;
        if (chapterId && r.chapter_id !== chapterId) return false;
        if (year && r.year !== parseInt(year, 10)) return false;
        if (onlyPublished && r.is_published === false && !isAdmin) return false;

        // Access control: Protected types (notes, short_notes, pyq, chapterwise_pyq, pyq_solution, custom) require authenticated user or admin
        const isProtected = ['notes', 'short_notes', 'pyq', 'chapterwise_pyq', 'pyq_solution'].includes(r.type) || r.type !== 'textbook';
        if (isProtected && !user && !isAdmin) {
          return false;
        }

        return true;
      })
      .map(r => {
        const sub = subjects.find(s => s.id === r.subject_id);
        const ch = chapters.find(c => c.id === r.chapter_id);
        return {
          ...r,
          subjects: sub ? { name: sub.name } : r.subjects,
          chapters: ch ? { title: ch.title, chapter_number: ch.chapter_number } : r.chapters
        };
      });
  }

  async function getResourceById(resourceId) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('resources')
        .select('*, chapters(title, chapter_number), subjects(name), boards(name, code), classes(name, code)')
        .eq('id', resourceId)
        .single();
      if (error) throw error;
      return data;
    }
    const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
    const isAdmin = window.AuthService ? await window.AuthService.checkIsAdmin() : false;
    const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
    const item = resources.find(r => r.id === resourceId) || null;

    if (item) {
      const isProtected = ['notes', 'short_notes', 'pyq', 'chapterwise_pyq', 'pyq_solution'].includes(item.type) || item.type !== 'textbook';
      if (isProtected && !user && !isAdmin) {
        return null; // Deny unauthenticated access to protected resource record
      }
    }

    return item;
  }

  /**
   * Sanitizes user search text before interpolating into PostgREST .or() filters
   * so metacharacters like commas, parentheses, wildcards, or quotes cannot alter query logic.
   */
  function sanitizeSearchTerm(raw) {
    if (!raw || typeof raw !== 'string') return '';
    return raw
      .replace(/[(),.*%\\"'`;]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  async function searchResources(searchTerm, subjectId = null, boardId = null, classId = null) {
    const cleanTerm = sanitizeSearchTerm(searchTerm);
    if (!cleanTerm) return [];
    const term = cleanTerm.toLowerCase();

    if (bridge.isLive()) {
      let query = bridge.client
        .from('resources')
        .select('id, type, title, description, subjects(name), chapters(title, chapter_number)')
        .eq('is_published', true)
        .or(`title.ilike.%${cleanTerm}%,description.ilike.%${cleanTerm}%`);

      if (subjectId) query = query.eq('subject_id', subjectId);
      if (boardId) query = query.eq('board_id', boardId);
      if (classId) query = query.eq('class_id', classId);
      const { data, error } = await query.limit(20);
      if (error) throw error;
      return data || [];
    }

    const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
    const isAdmin = window.AuthService ? await window.AuthService.checkIsAdmin() : false;
    const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);

    return resources.filter(r => {
      if (r.is_published === false && !isAdmin) return false;
      if (subjectId && r.subject_id !== subjectId) return false;
      if (boardId && r.board_id !== boardId) return false;
      if (classId && r.class_id !== classId) return false;

      const isProtected = ['notes', 'short_notes', 'pyq', 'chapterwise_pyq', 'pyq_solution'].includes(r.type);
      if (isProtected && !user && !isAdmin) return false;

      const titleMatch = r.title && r.title.toLowerCase().includes(term);
      const descMatch = r.description && r.description.toLowerCase().includes(term);
      const contentMatch = r.content_text && r.content_text.toLowerCase().includes(term);
      return titleMatch || descMatch || contentMatch;
    });
  }

  /* ==========================================================================
     Curriculum Selection Context & User Preference Sync
     ========================================================================== */

  async function getActiveSelectionContext() {
    const keys = config.STORAGE_KEYS || {};
    const confirmedKey = keys.CURRICULUM_CONFIRMED || 'boardsbuddy_curriculum_confirmed';
    const hasConfirmed = localStorage.getItem(confirmedKey) === '1';
    const savedBoardId = localStorage.getItem(keys.SELECTED_BOARD_ID);
    const savedClassId = localStorage.getItem(keys.SELECTED_CLASS_ID);
    const savedBoardName = localStorage.getItem(keys.SELECTED_BOARD);
    const savedClassName = localStorage.getItem(keys.SELECTED_CLASS);

    const activeBoards = await getBoards({ activeOnly: true });
    if (!activeBoards.length) {
      return {
        boardId: savedBoardId || null,
        classId: savedClassId || null,
        boardName: savedBoardName || config.DEFAULTS?.BOARD_NAME || 'Education Board',
        className: savedClassName || config.DEFAULTS?.CLASS_NAME || 'Class'
      };
    }

    let matchedBoard =
      activeBoards.find(b => b.id === savedBoardId) ||
      activeBoards.find(b => b.name === savedBoardName) ||
      activeBoards.find(b => b.name === config.DEFAULTS?.BOARD_NAME) ||
      activeBoards[0];

    const activeClasses = await getClasses(matchedBoard.id, { activeOnly: true });
    let matchedClass =
      activeClasses.find(c => c.id === savedClassId) ||
      activeClasses.find(c => c.name === savedClassName) ||
      activeClasses.find(c => c.name === config.DEFAULTS?.CLASS_NAME) ||
      activeClasses[0] ||
      null;

    // Only persist resolved IDs when user has explicitly chosen a curriculum;
    // avoid silently writing default board/class into localStorage for the header pill.
    if (hasConfirmed) {
      localStorage.setItem(keys.SELECTED_BOARD_ID, matchedBoard.id);
      localStorage.setItem(keys.SELECTED_BOARD, matchedBoard.name);
      if (matchedClass) {
        localStorage.setItem(keys.SELECTED_CLASS_ID, matchedClass.id);
        localStorage.setItem(keys.SELECTED_CLASS, matchedClass.name);
      }
    }

    return {
      boardId: matchedBoard.id,
      classId: matchedClass ? matchedClass.id : null,
      boardName: matchedBoard.name,
      className: matchedClass ? matchedClass.name : (savedClassName || 'No Active Class')
    };
  }

  async function saveUserBoardPreference(userId, { boardId, classId, boardName, className }) {
    if (!userId || !bridge.isLive()) return;
    try {
      const payload = {
        selected_board: boardName,
        selected_class: className,
        selected_board_id: boardId || null,
        selected_class_id: classId || null,
        updated_at: new Date().toISOString()
      };
      const { error } = await bridge.client
        .from('profiles')
        .update(payload)
        .eq('id', userId);

      if (error && /selected_board_id|selected_class_id/i.test(error.message || '')) {
        await bridge.client
          .from('profiles')
          .update({
            selected_board: boardName,
            selected_class: className,
            updated_at: new Date().toISOString()
          })
          .eq('id', userId);
      }
    } catch (err) {
      console.warn('Could not sync curriculum preference to profile:', err);
    }
  }

  /* ==========================================================================
     Bookmarks & Student Progress
     ========================================================================== */

  async function getBookmarks(userId) {
    if (!userId) return [];
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('bookmarks')
        .select('*, resources(*, subjects(name), chapters(title, chapter_number))')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    }
    const saved = getLocalCollection('boardsbuddy_bookmarks_' + userId, []);
    const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);

    return saved.map(b => {
      const res = resources.find(r => r.id === b.resource_id) || null;
      if (!res) return b;
      const sub = subjects.find(s => s.id === res.subject_id);
      const ch = chapters.find(c => c.id === res.chapter_id);
      return {
        ...b,
        resources: {
          ...res,
          subjects: sub ? { name: sub.name } : res.subjects,
          chapters: ch ? { title: ch.title, chapter_number: ch.chapter_number } : res.chapters
        }
      };
    });
  }

  async function toggleBookmark(userId, resourceId) {
    if (!userId || !resourceId) return false;
    if (bridge.isLive()) {
      const { data: existing, error: selErr } = await bridge.client
        .from('bookmarks')
        .select('id')
        .eq('user_id', userId)
        .eq('resource_id', resourceId)
        .maybeSingle();

      if (selErr) throw selErr;

      if (existing) {
        const { error: delErr } = await bridge.client
          .from('bookmarks')
          .delete()
          .eq('id', existing.id);
        if (delErr) throw delErr;
        return false;
      } else {
        const { error: insErr } = await bridge.client
          .from('bookmarks')
          .insert({ user_id: userId, resource_id: resourceId });
        if (insErr) throw insErr;
        return true;
      }
    } else {
      const key = 'boardsbuddy_bookmarks_' + userId;
      let bookmarks = getLocalCollection(key, []);
      const index = bookmarks.findIndex(b => b.resource_id === resourceId);
      if (index > -1) {
        bookmarks.splice(index, 1);
        setLocalCollection(key, bookmarks);
        return false;
      } else {
        bookmarks.unshift({ id: generateUuid(), user_id: userId, resource_id: resourceId, created_at: new Date().toISOString() });
        setLocalCollection(key, bookmarks);
        return true;
      }
    }
  }

  async function getQuizBookmarks(userId) {
    if (!userId) return [];
    const localKey = 'boardsbuddy_quiz_bookmarks_' + userId;
    if (bridge.isLive()) {
      try {
        const { data, error } = await bridge.client.rpc('get_user_bookmarked_quiz_items');
        if (error) throw error;
        return Array.isArray(data) ? data : [];
      } catch (err) {
        // Fallback if 20261129010000_quiz_bookmarks.sql has not been executed yet
        if (/quiz_bookmarks|get_user_bookmarked_quiz_items|does not exist|42883|42P01/i.test(err.message || '')) {
          return getLocalCollection(localKey, []);
        }
        throw err;
      }
    }
    const localList = getLocalCollection(localKey, []);
    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    const attempts = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, []);
    const answeredQIds = new Set();
    attempts.filter(a => a.user_id === userId && a.submitted_at).forEach(a => {
      (a.results || []).forEach(r => answeredQIds.add(r.question_id));
    });

    return localList.map(item => {
      if (item.bookmark_type !== 'question' || !item.question_id) return item;
      const q = item.question || questions.find(qq => qq.id === item.question_id);
      if (!q) return item;
      const canShowKey = answeredQIds.has(item.question_id);
      return {
        ...item,
        question: {
          id: q.id,
          question_text: q.question_text,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          difficulty: q.difficulty,
          correct_option: canShowKey ? q.correct_option : undefined,
          explanation: canShowKey ? q.explanation : undefined
        }
      };
    });
  }

  async function saveQuizConfigBookmark(userId, { title, boardId, classId, subjectId, chapterIds, difficulty = 'mixed', questionCount = 5 }) {
    if (!userId || !subjectId) throw new Error('Login and select a subject to bookmark this quiz.');
    const localKey = 'boardsbuddy_quiz_bookmarks_' + userId;
    const payload = {
      user_id: userId,
      bookmark_type: 'quiz',
      title: title || 'Chapter-Wise Quiz',
      board_id: boardId || null,
      class_id: classId || null,
      subject_id: subjectId,
      chapter_ids: chapterIds || [],
      difficulty: difficulty || 'mixed',
      question_count: questionCount || 5
    };

    if (bridge.isLive()) {
      try {
        const { data, error } = await bridge.client
          .from('quiz_bookmarks')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        return data;
      } catch (err) {
        if (!/quiz_bookmarks|does not exist|42P01/i.test(err.message || '')) throw err;
      }
    }

    const list = getLocalCollection(localKey, []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const sub = subjects.find(s => s.id === subjectId);
    const localItem = {
      id: generateUuid(),
      ...payload,
      subject_name: sub?.name || title || 'Quiz',
      created_at: new Date().toISOString()
    };
    list.unshift(localItem);
    setLocalCollection(localKey, list);
    return localItem;
  }

  async function toggleQuizQuestionBookmark(userId, questionId, meta = {}) {
    if (!userId || !questionId) return false;
    const localKey = 'boardsbuddy_quiz_bookmarks_' + userId;

    if (bridge.isLive()) {
      try {
        const { data: existing, error: selErr } = await bridge.client
          .from('quiz_bookmarks')
          .select('id')
          .eq('user_id', userId)
          .eq('question_id', questionId)
          .maybeSingle();

        if (selErr) throw selErr;

        if (existing) {
          const { error: delErr } = await bridge.client
            .from('quiz_bookmarks')
            .delete()
            .eq('id', existing.id);
          if (delErr) throw delErr;
          return false;
        } else {
          const { error: insErr } = await bridge.client
            .from('quiz_bookmarks')
            .insert({
              user_id: userId,
              bookmark_type: 'question',
              title: meta.title || 'Bookmarked MCQ',
              board_id: meta.boardId || null,
              class_id: meta.classId || null,
              subject_id: meta.subjectId || null,
              question_id: questionId
            });
          if (insErr) throw insErr;
          return true;
        }
      } catch (err) {
        if (!/quiz_bookmarks|does not exist|42P01/i.test(err.message || '')) throw err;
      }
    }

    const list = getLocalCollection(localKey, []);
    const idx = list.findIndex(item => item.bookmark_type === 'question' && item.question_id === questionId);
    if (idx > -1) {
      list.splice(idx, 1);
      setLocalCollection(localKey, list);
      return false;
    } else {
      list.unshift({
        id: generateUuid(),
        user_id: userId,
        bookmark_type: 'question',
        title: meta.title || 'Bookmarked MCQ',
        board_id: meta.boardId || null,
        class_id: meta.classId || null,
        subject_id: meta.subjectId || null,
        subject_name: meta.subjectName || 'Subject',
        question_id: questionId,
        question: meta.questionSnapshot || null,
        created_at: new Date().toISOString()
      });
      setLocalCollection(localKey, list);
      return true;
    }
  }

  async function removeQuizBookmark(userId, bookmarkId) {
    if (!userId || !bookmarkId) return;
    const localKey = 'boardsbuddy_quiz_bookmarks_' + userId;
    if (bridge.isLive()) {
      try {
        const { error } = await bridge.client
          .from('quiz_bookmarks')
          .delete()
          .eq('id', bookmarkId)
          .eq('user_id', userId);
        if (error) throw error;
      } catch (err) {
        if (!/quiz_bookmarks|does not exist|42P01/i.test(err.message || '')) throw err;
      }
    }
    const list = getLocalCollection(localKey, []).filter(b => b.id !== bookmarkId);
    setLocalCollection(localKey, list);
  }

  /**
   * Submit a contact/support inquiry to the configured backend.
   * Rejects on validation failure or backend error (never fakes success).
   */
  async function submitContactMessage({ name, email, topic, boardClassContext = null, message, website = '' }) {
    if (website && String(website).trim()) {
      throw new Error('Submission rejected by spam protection.');
    }

    const cooldownKey = 'boardsbuddy_contact_last_submit';
    const COOLDOWN_MS = 60 * 1000;
    try {
      const lastTs = parseInt(localStorage.getItem(cooldownKey) || '0', 10);
      if (lastTs && Date.now() - lastTs < COOLDOWN_MS) {
        const waitSec = Math.max(1, Math.ceil((COOLDOWN_MS - (Date.now() - lastTs)) / 1000));
        throw new Error(`Please wait ${waitSec} seconds before sending another message.`);
      }
    } catch (cdErr) {
      if (cdErr?.message?.includes('Please wait')) throw cdErr;
    }

    const cleanName = (name || '').trim();
    const cleanEmail = (email || '').trim();
    const cleanTopic = (topic || '').trim();
    const cleanBoard = (boardClassContext || '').trim() || null;
    const cleanMessage = (message || '').trim();

    if (!cleanName || cleanName.length > 120) {
      throw new Error('Please enter your name (up to 120 characters).');
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
      throw new Error('Please provide a valid email address.');
    }
    if (!cleanTopic || cleanTopic.length > 120) {
      throw new Error('Please choose a valid topic.');
    }
    if (cleanMessage.length < 5 || cleanMessage.length > 5000) {
      throw new Error('Message must be between 5 and 5000 characters.');
    }

    const user = window.AuthService ? await window.AuthService.getCurrentUser().catch(() => null) : null;
    const payload = {
      user_id: user?.id || null,
      name: cleanName,
      email: cleanEmail,
      topic: cleanTopic,
      board_class_context: cleanBoard,
      message: cleanMessage,
      status: 'new'
    };

    if (bridge.isLive()) {
      const { error } = await bridge.client
        .from('contact_messages')
        .insert(payload);
      if (error) {
        if (/rate limit|too many/i.test(error.message || '')) {
          throw new Error('Too many messages sent recently. Please wait a few minutes and try again.');
        }
        throw error;
      }
      try { localStorage.setItem(cooldownKey, String(Date.now())); } catch (_) {}
      return { submitted: true, mode: 'supabase' };
    } else {
      const storageKey = config.STORAGE_KEYS?.MOCK_DB_CONTACT_MESSAGES || 'boardsbuddy_mock_contact_messages_v1';
      const existing = getLocalCollection(storageKey, []);
      const entry = {
        id: generateUuid(),
        ...payload,
        created_at: new Date().toISOString()
      };
      existing.unshift(entry);
      setLocalCollection(storageKey, existing);
      try { localStorage.setItem(cooldownKey, String(Date.now())); } catch (_) {}
      return { submitted: true, mode: 'local', id: entry.id };
    }
  }

  /**
   * Admin: Fetch submitted contact/support messages
   */
  async function getContactMessages({ status = '', search = '' } = {}) {
    if (bridge.isLive()) {
      let query = bridge.client
        .from('contact_messages')
        .select('*')
        .order('created_at', { ascending: false });

      if (status) query = query.eq('status', status);
      const cleanTerm = sanitizeSearchTerm(search);
      if (cleanTerm) {
        query = query.or(`name.ilike.%${cleanTerm}%,email.ilike.%${cleanTerm}%,topic.ilike.%${cleanTerm}%,message.ilike.%${cleanTerm}%`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    }

    const storageKey = config.STORAGE_KEYS?.MOCK_DB_CONTACT_MESSAGES || 'boardsbuddy_mock_contact_messages_v1';
    const list = getLocalCollection(storageKey, []);
    const term = (search || '').toLowerCase().trim();
    return list
      .filter(m => {
        if (status && m.status !== status) return false;
        if (term) {
          const hay = `${m.name || ''} ${m.email || ''} ${m.topic || ''} ${m.board_class_context || ''} ${m.message || ''}`.toLowerCase();
          if (!hay.includes(term)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  /**
   * Admin: Update a contact message status ('new' | 'reviewed' | 'resolved')
   */
  async function updateContactMessageStatus(id, status) {
    const cleanStatus = ['new', 'reviewed', 'resolved'].includes(status) ? status : 'reviewed';
    if (bridge.isLive()) {
      const { error } = await bridge.client
        .from('contact_messages')
        .update({ status: cleanStatus })
        .eq('id', id);
      if (error) throw error;
      return { id, status: cleanStatus };
    }
    const storageKey = config.STORAGE_KEYS?.MOCK_DB_CONTACT_MESSAGES || 'boardsbuddy_mock_contact_messages_v1';
    const list = getLocalCollection(storageKey, []);
    const idx = list.findIndex(m => m.id === id);
    if (idx > -1) {
      list[idx] = { ...list[idx], status: cleanStatus };
      setLocalCollection(storageKey, list);
    }
    return { id, status: cleanStatus };
  }

  /**
   * Admin: Delete a contact message permanently
   */
  async function deleteContactMessage(id) {
    if (bridge.isLive()) {
      const { error } = await bridge.client
        .from('contact_messages')
        .delete()
        .eq('id', id);
      if (error) throw error;
      return;
    }
    const storageKey = config.STORAGE_KEYS?.MOCK_DB_CONTACT_MESSAGES || 'boardsbuddy_mock_contact_messages_v1';
    const list = getLocalCollection(storageKey, []).filter(m => m.id !== id);
    setLocalCollection(storageKey, list);
  }

  async function getStudentProgress(userId) {
    if (!userId) return [];
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('student_progress')
        .select('*')
        .eq('user_id', userId);
      if (error) throw error;
      return data || [];
    }
    const saved = localStorage.getItem('boardsbuddy_progress_' + userId);
    return saved ? JSON.parse(saved) : [];
  }

  async function toggleChapterProgress(userId, chapterId) {
    if (!userId || !chapterId) return;
    if (bridge.isLive()) {
      const { data: existing } = await bridge.client
        .from('student_progress')
        .select('*')
        .eq('user_id', userId)
        .eq('chapter_id', chapterId)
        .maybeSingle();

      if (existing) {
        const newStatus = existing.status === 'completed' ? 'in_progress' : 'completed';
        await bridge.client
          .from('student_progress')
          .update({ status: newStatus, last_accessed_at: new Date().toISOString() })
          .eq('id', existing.id);
        return newStatus;
      } else {
        await bridge.client
          .from('student_progress')
          .insert({ user_id: userId, chapter_id: chapterId, status: 'completed' });
        return 'completed';
      }
    } else {
      const key = 'boardsbuddy_progress_' + userId;
      let list = getLocalCollection(key, []);
      const item = list.find(p => p.chapter_id === chapterId);
      if (item) {
        item.status = item.status === 'completed' ? 'in_progress' : 'completed';
        item.last_accessed_at = new Date().toISOString();
        setLocalCollection(key, list);
        return item.status;
      } else {
        list.push({ id: 'prog-' + Date.now(), user_id: userId, chapter_id: chapterId, status: 'completed', last_accessed_at: new Date().toISOString() });
        setLocalCollection(key, list);
        return 'completed';
      }
    }
  }

  /* ==========================================================================
     Curriculum Parent-Child Relationship Validation
     ========================================================================== */
  async function validateHierarchy({ boardId, classId, subjectId, chapterId = null }) {
    if (!boardId || !classId) {
      throw new Error('Board and Class are required.');
    }

    const classes = await getClasses(boardId, { activeOnly: false });
    const cls = classes.find(c => c.id === classId);
    if (!cls) {
      throw new Error('Selected Class does not belong to the selected Education Board.');
    }

    if (subjectId) {
      const subjects = await getSubjects(boardId, classId, { activeOnly: false });
      const sub = subjects.find(s => s.id === subjectId);
      if (!sub) {
        throw new Error('Selected Subject does not belong to the selected Board and Class.');
      }

      if (chapterId) {
        const chapters = await getChapters(subjectId, { activeOnly: false });
        const ch = chapters.find(c => c.id === chapterId);
        if (!ch) {
          throw new Error('Selected Chapter does not belong to the selected Subject.');
        }
      }
    }
    return true;
  }

  /* ==========================================================================
     Admin CRUD: Education Boards & Classes
     ========================================================================== */

  async function saveBoard(boardData) {
    const cleanName = (boardData.name || '').trim();
    const cleanCode = (boardData.code || '').trim().toUpperCase();
    if (!cleanName || !cleanCode) {
      throw new Error('Board Name and Board Code are required.');
    }

    const existingBoards = await getBoards({ activeOnly: false });
    const dupCode = existingBoards.find(b => b.code.toUpperCase() === cleanCode && b.id !== boardData.id);
    if (dupCode) {
      throw new Error(`Board Code "${cleanCode}" is already in use by "${dupCode.name}".`);
    }
    const dupName = existingBoards.find(b => b.name.toLowerCase() === cleanName.toLowerCase() && b.id !== boardData.id);
    if (dupName) {
      throw new Error(`Board Name "${cleanName}" already exists.`);
    }

    const payload = {
      name: cleanName,
      code: cleanCode,
      description: boardData.description ? boardData.description.trim() : null,
      is_active: boardData.is_active !== false
    };

    if (bridge.isLive()) {
      if (boardData.id) {
        const { data, error } = await bridge.client
          .from('boards')
          .update(payload)
          .eq('id', boardData.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        payload.id = generateUuid();
        const { data, error } = await bridge.client
          .from('boards')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    } else {
      const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
      if (boardData.id) {
        const idx = boards.findIndex(b => b.id === boardData.id);
        if (idx > -1) boards[idx] = { ...boards[idx], ...payload };
      } else {
        payload.id = generateUuid();
        payload.created_at = new Date().toISOString();
        boards.push(payload);
      }
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, boards);
      return payload;
    }
  }

  async function toggleBoardActive(id, isActive) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('boards')
        .update({ is_active: !!isActive })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
    const idx = boards.findIndex(b => b.id === id);
    if (idx > -1) {
      boards[idx].is_active = !!isActive;
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, boards);
      return boards[idx];
    }
    return null;
  }

  async function getBoardDependencyCounts(boardId) {
    if (bridge.isLive()) {
      const [clsRes, subRes, resRes, quizRes] = await Promise.all([
        bridge.client.from('classes').select('id', { count: 'exact', head: true }).eq('board_id', boardId),
        bridge.client.from('subjects').select('id', { count: 'exact', head: true }).eq('board_id', boardId),
        bridge.client.from('resources').select('id', { count: 'exact', head: true }).eq('board_id', boardId),
        bridge.client.from('quiz_questions').select('id', { count: 'exact', head: true }).eq('board_id', boardId)
      ]);
      return {
        classes: clsRes.count || 0,
        subjects: subRes.count || 0,
        resources: resRes.count || 0,
        quizQuestions: quizRes.error ? 0 : (quizRes.count || 0)
      };
    }
    const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
    const quizQuestions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    return {
      classes: classes.filter(c => c.board_id === boardId).length,
      subjects: subjects.filter(s => s.board_id === boardId).length,
      resources: resources.filter(r => r.board_id === boardId).length,
      quizQuestions: quizQuestions.filter(q => q.board_id === boardId).length
    };
  }

  async function deleteBoard(id) {
    const deps = await getBoardDependencyCounts(id);
    if (deps.classes > 0 || deps.subjects > 0 || deps.resources > 0 || deps.quizQuestions > 0) {
      throw new Error(
        `Cannot delete this board safely because it has ${deps.classes} class(es), ${deps.subjects} subject(s), ${deps.resources} resource(s), and ${deps.quizQuestions} quiz question(s). Deactivate it or remove child items first.`
      );
    }

    if (bridge.isLive()) {
      const { error } = await bridge.client.from('boards').delete().eq('id', id);
      if (error) throw error;
    } else {
      let boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
      boards = boards.filter(b => b.id !== id);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, boards);
    }
  }

  async function saveClass(classData) {
    const boardId = classData.board_id;
    const cleanName = (classData.name || '').trim();
    const cleanCode = (classData.code || '').trim().toUpperCase();
    if (!boardId || !cleanName || !cleanCode) {
      throw new Error('Education Board, Class Name, and Class Code are required.');
    }

    const existingClasses = await getClasses(boardId, { activeOnly: false });
    const dupCode = existingClasses.find(c => c.code.toUpperCase() === cleanCode && c.id !== classData.id);
    if (dupCode) {
      throw new Error(`Class Code "${cleanCode}" already exists under this board ("${dupCode.name}").`);
    }

    const payload = {
      board_id: boardId,
      name: cleanName,
      code: cleanCode,
      is_active: classData.is_active !== false
    };

    if (bridge.isLive()) {
      if (classData.id) {
        const { data, error } = await bridge.client
          .from('classes')
          .update(payload)
          .eq('id', classData.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        payload.id = generateUuid();
        const { data, error } = await bridge.client
          .from('classes')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    } else {
      const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
      if (classData.id) {
        const idx = classes.findIndex(c => c.id === classData.id);
        if (idx > -1) classes[idx] = { ...classes[idx], ...payload };
      } else {
        payload.id = generateUuid();
        payload.created_at = new Date().toISOString();
        classes.push(payload);
      }
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, classes);
      return payload;
    }
  }

  async function toggleClassActive(id, isActive) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('classes')
        .update({ is_active: !!isActive })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
    const idx = classes.findIndex(c => c.id === id);
    if (idx > -1) {
      classes[idx].is_active = !!isActive;
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, classes);
      return classes[idx];
    }
    return null;
  }

  async function getClassDependencyCounts(classId) {
    if (bridge.isLive()) {
      const [subRes, resRes, quizRes] = await Promise.all([
        bridge.client.from('subjects').select('id', { count: 'exact', head: true }).eq('class_id', classId),
        bridge.client.from('resources').select('id', { count: 'exact', head: true }).eq('class_id', classId),
        bridge.client.from('quiz_questions').select('id', { count: 'exact', head: true }).eq('class_id', classId)
      ]);
      return {
        subjects: subRes.count || 0,
        resources: resRes.count || 0,
        quizQuestions: quizRes.error ? 0 : (quizRes.count || 0)
      };
    }
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
    const quizQuestions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    return {
      subjects: subjects.filter(s => s.class_id === classId).length,
      resources: resources.filter(r => r.class_id === classId).length,
      quizQuestions: quizQuestions.filter(q => q.class_id === classId).length
    };
  }

  async function deleteClass(id) {
    const deps = await getClassDependencyCounts(id);
    if (deps.subjects > 0 || deps.resources > 0 || deps.quizQuestions > 0) {
      throw new Error(
        `Cannot delete this class safely because it contains ${deps.subjects} subject(s), ${deps.resources} resource(s), and ${deps.quizQuestions} quiz question(s). Deactivate it or remove child items first.`
      );
    }

    if (bridge.isLive()) {
      const { error } = await bridge.client.from('classes').delete().eq('id', id);
      if (error) throw error;
    } else {
      let classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
      classes = classes.filter(c => c.id !== id);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, classes);
    }
  }

  /* ==========================================================================
     Admin CRUD: Subjects, Chapters & Resources
     ========================================================================== */

  async function saveSubject(subjectData) {
    if (subjectData.board_id && subjectData.class_id) {
      await validateHierarchy({ boardId: subjectData.board_id, classId: subjectData.class_id });
    }

    if (bridge.isLive()) {
      if (subjectData.id) {
        const updatePayload = { ...subjectData };
        const { data, error } = await bridge.client
          .from('subjects')
          .update(updatePayload)
          .eq('id', subjectData.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        const insertPayload = { ...subjectData };
        delete insertPayload.id;
        insertPayload.id = generateUuid();
        const { data, error } = await bridge.client
          .from('subjects')
          .insert(insertPayload)
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    } else {
      let subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
      if (subjectData.id) {
        const index = subjects.findIndex(s => s.id === subjectData.id);
        if (index > -1) subjects[index] = { ...subjects[index], ...subjectData };
      } else {
        subjectData.id = generateUuid();
        subjects.push(subjectData);
      }
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, subjects);
      return subjectData;
    }
  }

  async function deleteSubject(id) {
    if (bridge.isLive()) {
      const { error } = await bridge.client.from('subjects').delete().eq('id', id);
      if (error) throw error;
    } else {
      let subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
      subjects = subjects.filter(s => s.id !== id);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, subjects);
    }
  }

  async function saveChapter(chapterData) {
    if (bridge.isLive()) {
      if (chapterData.id) {
        const updatePayload = { ...chapterData };
        const { data, error } = await bridge.client
          .from('chapters')
          .update(updatePayload)
          .eq('id', chapterData.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        const insertPayload = { ...chapterData };
        delete insertPayload.id;
        insertPayload.id = generateUuid();
        const { data, error } = await bridge.client
          .from('chapters')
          .insert(insertPayload)
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    } else {
      let chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
      if (chapterData.id) {
        const index = chapters.findIndex(c => c.id === chapterData.id);
        if (index > -1) chapters[index] = { ...chapters[index], ...chapterData };
      } else {
        chapterData.id = generateUuid();
        chapters.push(chapterData);
      }
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, chapters);
      return chapterData;
    }
  }

  async function bulkInsertChapters(chaptersList) {
    if (!Array.isArray(chaptersList) || !chaptersList.length) {
      throw new Error('No valid chapters to import.');
    }

    const sanitizedRows = [];
    const seenSubjectNums = new Set();
    const allSubjects = await getSubjects(null, null, { activeOnly: false });
    const validSubjectIds = new Set((allSubjects || []).map(s => s.id));
    for (const item of chaptersList) {
      const subjectId = String(item?.subject_id || '').trim();
      const chapterNum = parseInt(item?.chapter_number, 10);
      const title = String(item?.title || '').trim();
      const description = item?.description ? String(item.description).trim() : null;

      if (!subjectId || !validSubjectIds.has(subjectId)) {
        throw new Error('Target Subject is invalid or does not exist.');
      }
      if (isNaN(chapterNum) || chapterNum < 1 || chapterNum > 100) {
        throw new Error(`Invalid chapter number (${item?.chapter_number}) for "${title || 'Untitled'}". Must be 1–100.`);
      }
      if (title.length < 2 || title.length > 180) {
        throw new Error(`Chapter title "${title}" must be between 2 and 180 characters.`);
      }
      const key = `${subjectId}::${chapterNum}`;
      if (seenSubjectNums.has(key)) continue;
      seenSubjectNums.add(key);

      sanitizedRows.push({
        id: generateUuid(),
        subject_id: subjectId,
        chapter_number: chapterNum,
        title,
        description,
        is_active: item?.is_active !== false
      });
    }

    if (!sanitizedRows.length) {
      throw new Error('No unique valid chapters remained to import.');
    }

    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('chapters')
        .insert(sanitizedRows)
        .select();
      if (error) throw error;
      return data || sanitizedRows;
    }

    const existing = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
    const updated = [...existing, ...sanitizedRows];
    setLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, updated);
    return sanitizedRows;
  }

  async function deleteChapter(id) {
    if (bridge.isLive()) {
      const { error } = await bridge.client.from('chapters').delete().eq('id', id);
      if (error) throw error;
    } else {
      let chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
      chapters = chapters.filter(c => c.id !== id);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, chapters);
    }
  }

  const RESOURCE_ALLOWED_FIELDS = [
    'type',
    'board_id',
    'class_id',
    'subject_id',
    'chapter_id',
    'title',
    'description',
    'file_url',
    'storage_bucket',
    'storage_path',
    'external_url',
    'content_text',
    'year',
    'marks',
    'topic',
    'is_published',
    'allow_download',
    'created_by'
  ];

  function pickAllowedResourceFields(raw) {
    const picked = {};
    if (!raw || typeof raw !== 'object') return picked;
    for (const key of RESOURCE_ALLOWED_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(raw, key)) {
        picked[key] = raw[key];
      }
    }
    return picked;
  }

  async function saveResource(resourceData) {
    const cleanData = pickAllowedResourceFields(resourceData);
    if (resourceData && Object.prototype.hasOwnProperty.call(resourceData, 'id') && resourceData.id) {
      cleanData.id = resourceData.id;
    }
    if ('file_url' in cleanData) {
      cleanData.file_url = cleanData.file_url ? validateResourceUrlField(cleanData.file_url, 'file URL') : null;
      if (!cleanData.storage_bucket || !cleanData.storage_path) {
        const parsedStorage = cleanData.file_url && window.StorageService?.parseStoragePath
          ? window.StorageService.parseStoragePath(cleanData.file_url)
          : null;
        if (parsedStorage) {
          cleanData.storage_bucket = parsedStorage.bucket;
          cleanData.storage_path = parsedStorage.path;
        } else {
          cleanData.storage_bucket = null;
          cleanData.storage_path = null;
        }
      }
    }
    if ('external_url' in cleanData) {
      cleanData.external_url = cleanData.external_url ? validateResourceUrlField(cleanData.external_url, 'external URL') : null;
    }

    if (cleanData.board_id && cleanData.class_id && cleanData.subject_id) {
      await validateHierarchy({
        boardId: cleanData.board_id,
        classId: cleanData.class_id,
        subjectId: cleanData.subject_id,
        chapterId: cleanData.chapter_id || null
      });
    }

    const isMissingStorageColError = (err) => {
      const msg = String(err?.message || '').toLowerCase();
      return msg.includes('storage_bucket') || msg.includes('storage_path');
    };

    if (bridge.isLive()) {
      if (cleanData.id) {
        const updatePayload = { ...cleanData, updated_at: new Date().toISOString() };
        if ('chapter_id' in updatePayload && !updatePayload.chapter_id) updatePayload.chapter_id = null;
        if ('file_url' in updatePayload && !updatePayload.file_url) updatePayload.file_url = null;
        if ('description' in updatePayload && !updatePayload.description) updatePayload.description = null;
        if ('content_text' in updatePayload && !updatePayload.content_text) updatePayload.content_text = null;
        if ('year' in updatePayload && (updatePayload.year === '' || isNaN(updatePayload.year))) updatePayload.year = null;
        if ('marks' in updatePayload && (updatePayload.marks === '' || isNaN(updatePayload.marks))) updatePayload.marks = null;

        let { data, error } = await bridge.client
          .from('resources')
          .update(updatePayload)
          .eq('id', cleanData.id)
          .select()
          .single();

        if (error && isMissingStorageColError(error)) {
          delete updatePayload.storage_bucket;
          delete updatePayload.storage_path;
          ({ data, error } = await bridge.client
            .from('resources')
            .update(updatePayload)
            .eq('id', cleanData.id)
            .select()
            .single());
        }

        if (error) throw error;
        return data;
      } else {
        const insertPayload = { ...cleanData };
        delete insertPayload.id;
        insertPayload.id = generateUuid();

        if (!insertPayload.chapter_id) insertPayload.chapter_id = null;
        if (!insertPayload.file_url) insertPayload.file_url = null;
        if (!insertPayload.description) insertPayload.description = null;
        if (!insertPayload.content_text) insertPayload.content_text = null;
        if (insertPayload.year === '' || isNaN(insertPayload.year)) insertPayload.year = null;
        if (insertPayload.marks === '' || isNaN(insertPayload.marks)) insertPayload.marks = null;

        let { data, error } = await bridge.client
          .from('resources')
          .insert(insertPayload)
          .select()
          .single();

        if (error && isMissingStorageColError(error)) {
          delete insertPayload.storage_bucket;
          delete insertPayload.storage_path;
          ({ data, error } = await bridge.client
            .from('resources')
            .insert(insertPayload)
            .select()
            .single());
        }

        if (error) throw error;
        return data;
      }
    } else {
      let resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
      if (cleanData.id) {
        const index = resources.findIndex(r => r.id === cleanData.id);
        if (index > -1) {
          resources[index] = { ...resources[index], ...cleanData, updated_at: new Date().toISOString() };
        }
      } else {
        cleanData.id = generateUuid();
        cleanData.created_at = new Date().toISOString();
        resources.unshift(cleanData);
      }
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, resources);
      return cleanData;
    }
  }

  async function bulkDeleteByIds(tableName, mockStorageKey, mockFallback, ids) {
    const uniqueIds = Array.from(new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id.trim())));
    if (uniqueIds.length === 0) return 0;

    if (bridge.isLive()) {
      const CHUNK_SIZE = 100;
      for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
        const { error } = await bridge.client.from(tableName).delete().in('id', chunk);
        if (error) throw error;
      }
    } else {
      const idSet = new Set(uniqueIds);
      const current = getLocalCollection(mockStorageKey, mockFallback);
      setLocalCollection(mockStorageKey, current.filter(item => !idSet.has(item.id)));
    }
    return uniqueIds.length;
  }

  async function deleteResource(id) {
    if (bridge.isLive()) {
      const { error } = await bridge.client.from('resources').delete().eq('id', id);
      if (error) throw error;
    } else {
      let resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
      resources = resources.filter(r => r.id !== id);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, resources);
    }
  }

  async function deleteResourcesBulk(ids) {
    return bulkDeleteByIds('resources', config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || [], ids);
  }

  async function togglePublishResource(id, isPublished) {
    return saveResource({ id, is_published: isPublished });
  }

  /* ==========================================================================
     Admin CRUD: Quiz Questions Management
     ========================================================================== */

  async function getQuizQuestions({ boardId, classId, subjectId, chapterId, difficulty, status, search } = {}) {
    if (bridge.isLive()) {
      let query = bridge.client
        .from('quiz_questions')
        .select('*, boards(name, code), classes(name, code), subjects(name, code), chapters(title, chapter_number)')
        .order('created_at', { ascending: false });

      if (boardId) query = query.eq('board_id', boardId);
      if (classId) query = query.eq('class_id', classId);
      if (subjectId) query = query.eq('subject_id', subjectId);
      if (chapterId) query = query.eq('chapter_id', chapterId);
      if (difficulty) query = query.eq('difficulty', difficulty);
      if (status) query = query.eq('status', status);
      const cleanTerm = sanitizeSearchTerm(search);
      if (cleanTerm) {
        query = query.or(`question_text.ilike.%${cleanTerm}%,explanation.ilike.%${cleanTerm}%`);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    }

    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
    const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
    const term = (search || '').toLowerCase().trim();

    return questions
      .filter(q => {
        if (boardId && q.board_id !== boardId) return false;
        if (classId && q.class_id !== classId) return false;
        if (subjectId && q.subject_id !== subjectId) return false;
        if (chapterId && q.chapter_id !== chapterId) return false;
        if (difficulty && q.difficulty !== difficulty) return false;
        if (status && q.status !== status) return false;
        if (term) {
          const textMatch = (q.question_text || '').toLowerCase().includes(term);
          const expMatch = (q.explanation || '').toLowerCase().includes(term);
          if (!textMatch && !expMatch) return false;
        }
        return true;
      })
      .map(q => ({
        ...q,
        boards: boards.find(b => b.id === q.board_id) || null,
        classes: classes.find(c => c.id === q.class_id) || null,
        subjects: subjects.find(s => s.id === q.subject_id) || null,
        chapters: chapters.find(ch => ch.id === q.chapter_id) || null
      }))
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  async function saveQuizQuestion(qData) {
    const cleanCorrect = (qData.correct_option || '').trim().toUpperCase();
    const cleanDiff = (qData.difficulty || 'medium').trim().toLowerCase();
    const cleanStatus = (qData.status || 'draft').trim().toLowerCase();

    if (!qData.board_id || !qData.class_id || !qData.subject_id || !qData.chapter_id) {
      throw new Error('Board, Class, Subject, and Chapter are required.');
    }
    if (!qData.question_text?.trim() || !qData.option_a?.trim() || !qData.option_b?.trim() || !qData.option_c?.trim() || !qData.option_d?.trim()) {
      throw new Error('Question text and all four options (A, B, C, D) are required.');
    }
    if (!['A', 'B', 'C', 'D'].includes(cleanCorrect)) {
      throw new Error('Correct option must be A, B, C, or D.');
    }
    if (!['easy', 'medium', 'hard'].includes(cleanDiff)) {
      throw new Error('Difficulty must be easy, medium, or hard.');
    }
    if (!['draft', 'published'].includes(cleanStatus)) {
      throw new Error('Status must be draft or published.');
    }

    await validateHierarchy({
      boardId: qData.board_id,
      classId: qData.class_id,
      subjectId: qData.subject_id,
      chapterId: qData.chapter_id
    });

    const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
    const payload = {
      board_id: qData.board_id,
      class_id: qData.class_id,
      subject_id: qData.subject_id,
      chapter_id: qData.chapter_id,
      question_text: qData.question_text.trim(),
      option_a: qData.option_a.trim(),
      option_b: qData.option_b.trim(),
      option_c: qData.option_c.trim(),
      option_d: qData.option_d.trim(),
      correct_option: cleanCorrect,
      explanation: qData.explanation ? qData.explanation.trim() : null,
      difficulty: cleanDiff,
      status: cleanStatus,
      updated_at: new Date().toISOString()
    };

    if (bridge.isLive()) {
      if (qData.id) {
        const { data, error } = await bridge.client
          .from('quiz_questions')
          .update(payload)
          .eq('id', qData.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      } else {
        payload.id = generateUuid();
        if (user?.id) payload.created_by = user.id;
        const { data, error } = await bridge.client
          .from('quiz_questions')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        return data;
      }
    } else {
      const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
      if (qData.id) {
        const idx = questions.findIndex(q => q.id === qData.id);
        if (idx > -1) questions[idx] = { ...questions[idx], ...payload };
      } else {
        payload.id = generateUuid();
        payload.created_at = new Date().toISOString();
        questions.unshift(payload);
      }
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, questions);
      return payload;
    }
  }

  async function toggleQuizQuestionStatus(id, status) {
    const cleanStatus = status === 'published' ? 'published' : 'draft';
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('quiz_questions')
        .update({ status: cleanStatus, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    const idx = questions.findIndex(q => q.id === id);
    if (idx > -1) {
      questions[idx].status = cleanStatus;
      questions[idx].updated_at = new Date().toISOString();
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, questions);
      return questions[idx];
    }
    return null;
  }

  async function deleteQuizQuestion(id) {
    if (bridge.isLive()) {
      const { error } = await bridge.client.from('quiz_questions').delete().eq('id', id);
      if (error) throw error;
    } else {
      let questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
      questions = questions.filter(q => q.id !== id);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, questions);
    }
  }

  async function deleteQuizQuestionsBulk(ids) {
    return bulkDeleteByIds('quiz_questions', config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || [], ids);
  }

  async function bulkInsertQuizQuestions(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('No valid questions to import.');
    }

    const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
    const now = new Date().toISOString();

    const payloads = rows.map(r => ({
      id: generateUuid(),
      board_id: r.board_id,
      class_id: r.class_id,
      subject_id: r.subject_id,
      chapter_id: r.chapter_id,
      question_text: r.question_text.trim(),
      option_a: r.option_a.trim(),
      option_b: r.option_b.trim(),
      option_c: r.option_c.trim(),
      option_d: r.option_d.trim(),
      correct_option: r.correct_option.trim().toUpperCase(),
      explanation: r.explanation ? r.explanation.trim() : null,
      difficulty: (r.difficulty || 'medium').toLowerCase(),
      status: r.status === 'published' ? 'published' : 'draft',
      created_by: user?.id || null,
      updated_at: now
    }));

    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('quiz_questions')
        .insert(payloads)
        .select();
      if (error) throw error;
      return data || [];
    } else {
      const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
      const withDates = payloads.map(p => ({ ...p, created_at: now }));
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, [...withDates, ...questions]);
      return withDates;
    }
  }

  /* ==========================================================================
     Student Quiz Execution (Trusted Server-Side Grading via Supabase RPCs)
     ========================================================================== */

  async function getChapterQuizCounts(subjectId, difficulty = 'mixed') {
    if (!subjectId) return {};
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('get_chapter_quiz_counts', {
        p_subject_id: subjectId,
        p_difficulty: difficulty || 'mixed'
      });
      if (error) throw error;
      const map = {};
      (data || []).forEach(row => {
        map[row.chapter_id] = Number(row.question_count) || 0;
      });
      return map;
    }
    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    const map = {};
    questions.forEach(q => {
      if (q.subject_id === subjectId && q.status === 'published' && (difficulty === 'mixed' || q.difficulty === difficulty)) {
        map[q.chapter_id] = (map[q.chapter_id] || 0) + 1;
      }
    });
    return map;
  }

  async function getPublishedQuizCount({ boardId, classId, subjectId, chapterIds, difficulty = 'mixed' }) {
    if (!boardId || !classId || !subjectId || !chapterIds || chapterIds.length === 0) return 0;

    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('get_published_quiz_count', {
        p_board_id: boardId,
        p_class_id: classId,
        p_subject_id: subjectId,
        p_chapter_ids: chapterIds,
        p_difficulty: difficulty || 'mixed'
      });
      if (error) throw error;
      return Number(data) || 0;
    }

    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    return questions.filter(q =>
      q.board_id === boardId &&
      q.class_id === classId &&
      q.subject_id === subjectId &&
      chapterIds.includes(q.chapter_id) &&
      q.status === 'published' &&
      (difficulty === 'mixed' || q.difficulty === difficulty)
    ).length;
  }

  async function startQuizAttempt({ boardId, classId, subjectId, chapterIds, questionCount, difficulty = 'mixed', retryQuestionIds = null }) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('start_quiz_attempt', {
        p_board_id: boardId,
        p_class_id: classId,
        p_subject_id: subjectId,
        p_chapter_ids: chapterIds || [],
        p_question_count: questionCount,
        p_difficulty: difficulty || 'mixed',
        p_retry_question_ids: retryQuestionIds && retryQuestionIds.length ? retryQuestionIds : null
      });
      if (error) throw error;
      return data;
    }

    // Local mock mode (strictly strips correct_option & explanation before submission)
    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);

    let pool = questions.filter(q =>
      q.board_id === boardId &&
      q.class_id === classId &&
      q.subject_id === subjectId &&
      q.status === 'published'
    );

    if (retryQuestionIds && retryQuestionIds.length > 0) {
      pool = pool.filter(q => retryQuestionIds.includes(q.id));
    } else {
      pool = pool.filter(q =>
        (chapterIds || []).includes(q.chapter_id) &&
        (difficulty === 'mixed' || q.difficulty === difficulty)
      );
    }

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const selected = (retryQuestionIds && retryQuestionIds.length > 0)
      ? pool
      : pool.slice(0, questionCount);

    if (selected.length === 0) {
      throw new Error('No published questions are available for the selected chapters.');
    }
    if ((!retryQuestionIds || retryQuestionIds.length === 0) && selected.length < questionCount) {
      throw new Error(`Only ${selected.length} published question(s) available.`);
    }

    const user = window.AuthService ? await window.AuthService.getCurrentUser() : null;
    if (!user) {
      throw new Error('Please log in or create an account to start a quiz.');
    }
    const attemptId = generateUuid();
    const guestToken = null;

    const attempts = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, []);
    attempts.unshift({
      id: attemptId,
      user_id: user?.id || null,
      guest_token: guestToken,
      board_id: boardId,
      class_id: classId,
      subject_id: subjectId,
      selected_chapter_ids: chapterIds || [],
      difficulty,
      question_ids: selected.map(q => q.id),
      question_count: selected.length,
      started_at: new Date().toISOString(),
      submitted_at: null
    });
    setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, attempts);

    return {
      attempt_id: attemptId,
      guest_token: guestToken,
      question_count: selected.length,
      questions: selected.map(q => {
        const ch = chapters.find(c => c.id === q.chapter_id);
        return {
          id: q.id,
          chapter_id: q.chapter_id,
          chapter_number: ch?.chapter_number || null,
          chapter_title: ch?.title || null,
          question_text: q.question_text,
          option_a: q.option_a,
          option_b: q.option_b,
          option_c: q.option_c,
          option_d: q.option_d,
          difficulty: q.difficulty
        };
      })
    };
  }

  async function submitQuizAttempt({ attemptId, answers, guestToken = null }) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('submit_quiz_attempt', {
        p_attempt_id: attemptId,
        p_answers: answers || [],
        p_guest_token: guestToken || null
      });
      if (error) throw error;
      return data;
    }

    const attempts = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, []);
    const questions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);

    const attempt = attempts.find(a => a.id === attemptId);
    if (!attempt) throw new Error('Quiz attempt not found.');
    if (attempt.submitted_at) throw new Error('This quiz attempt has already been submitted.');

    const ansMap = {};
    (answers || []).forEach(a => {
      if (a && a.question_id) ansMap[a.question_id] = a.selected_option || null;
    });

    let correctCount = 0;
    let incorrectCount = 0;
    let unansweredCount = 0;
    const results = [];

    attempt.question_ids.forEach(qid => {
      const q = questions.find(item => item.id === qid);
      if (!q) return;
      const ch = chapters.find(c => c.id === q.chapter_id);
      const selected = ansMap[qid] || null;
      const isCorrect = !!selected && selected === q.correct_option;

      if (!selected) unansweredCount++;
      else if (isCorrect) correctCount++;
      else incorrectCount++;

      results.push({
        question_id: q.id,
        chapter_id: q.chapter_id,
        chapter_number: ch?.chapter_number || null,
        chapter_title: ch?.title || null,
        question_text: q.question_text,
        option_a: q.option_a,
        option_b: q.option_b,
        option_c: q.option_c,
        option_d: q.option_d,
        selected_option: selected,
        correct_option: q.correct_option,
        is_correct: isCorrect,
        explanation: q.explanation,
        difficulty: q.difficulty
      });
    });

    const total = results.length;
    const percentage = total > 0 ? Math.round((correctCount / total) * 10000) / 100 : 0;
    const submittedAt = new Date().toISOString();

    if (attempt.user_id) {
      attempt.question_count = total;
      attempt.correct_count = correctCount;
      attempt.incorrect_count = incorrectCount;
      attempt.unanswered_count = unansweredCount;
      attempt.score = correctCount;
      attempt.percentage = percentage;
      attempt.submitted_at = submittedAt;
      attempt.results = results;
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, attempts);
    } else {
      const filtered = attempts.filter(a => a.id !== attemptId);
      setLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, filtered);
    }

    return {
      attempt_id: attemptId,
      stored: !!attempt.user_id,
      total_questions: total,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      unanswered_count: unansweredCount,
      score: correctCount,
      percentage,
      submitted_at: submittedAt,
      results
    };
  }

  async function getUserQuizAttempts(userId) {
    if (!userId) return [];
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('quiz_attempts')
        .select('id, board_id, class_id, subject_id, selected_chapter_ids, difficulty, question_count, correct_count, incorrect_count, unanswered_count, score, percentage, started_at, submitted_at, subjects(name), boards(name), classes(name)')
        .eq('user_id', userId)
        .not('submitted_at', 'is', null)
        .order('submitted_at', { ascending: false })
        .limit(20);
      if (error) throw error;
      return data || [];
    }
    const attempts = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    return attempts
      .filter(a => a.user_id === userId && a.submitted_at)
      .map(a => ({
        ...a,
        subjects: subjects.find(s => s.id === a.subject_id) || null
      }));
  }

  async function getQuizAttemptReview(attemptId) {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('get_quiz_attempt_review', {
        p_attempt_id: attemptId
      });
      if (error) throw error;
      return data;
    }
    const attempts = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_ATTEMPTS, []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const attempt = attempts.find(a => a.id === attemptId);
    if (!attempt || !attempt.submitted_at) throw new Error('Quiz attempt not found.');
    const sub = subjects.find(s => s.id === attempt.subject_id);
    return {
      attempt_id: attempt.id,
      board_id: attempt.board_id,
      class_id: attempt.class_id,
      subject_id: attempt.subject_id,
      subject_name: sub?.name || 'Subject',
      selected_chapter_ids: attempt.selected_chapter_ids,
      difficulty: attempt.difficulty,
      total_questions: attempt.question_count,
      correct_count: attempt.correct_count,
      incorrect_count: attempt.incorrect_count,
      unanswered_count: attempt.unanswered_count,
      score: attempt.score,
      percentage: attempt.percentage,
      started_at: attempt.started_at,
      submitted_at: attempt.submitted_at,
      results: attempt.results || []
    };
  }

  async function getAdminOverviewStats() {
    if (bridge.isLive()) {
      const [
        boardsRes,
        classesRes,
        subjectsRes,
        chaptersRes,
        totalResourcesRes,
        publishedResourcesRes,
        totalQuizRes,
        publishedQuizRes,
        msgRes
      ] = await Promise.all([
        bridge.client.from('boards').select('id', { count: 'exact', head: true }),
        bridge.client.from('classes').select('id', { count: 'exact', head: true }),
        bridge.client.from('subjects').select('id', { count: 'exact', head: true }),
        bridge.client.from('chapters').select('id', { count: 'exact', head: true }),
        bridge.client.from('resources').select('id', { count: 'exact', head: true }),
        bridge.client.from('resources').select('id', { count: 'exact', head: true }).eq('is_published', true),
        bridge.client.from('quiz_questions').select('id', { count: 'exact', head: true }),
        bridge.client.from('quiz_questions').select('id', { count: 'exact', head: true }).eq('status', 'published'),
        bridge.client.from('contact_messages').select('id', { count: 'exact', head: true }).eq('status', 'new')
      ]);

      const totalResources = totalResourcesRes.count || 0;
      const publishedResources = publishedResourcesRes.count || 0;
      const totalQuizQuestions = totalQuizRes.error ? 0 : (totalQuizRes.count || 0);
      const publishedQuizQuestions = publishedQuizRes.error ? 0 : (publishedQuizRes.count || 0);

      return {
        totalBoards: boardsRes.count || 0,
        totalClasses: classesRes.count || 0,
        totalSubjects: subjectsRes.count || 0,
        totalChapters: chaptersRes.count || 0,
        totalResources,
        publishedResources,
        draftResources: Math.max(0, totalResources - publishedResources),
        totalQuizQuestions,
        publishedQuizQuestions,
        newMessagesCount: msgRes.error ? 0 : (msgRes.count || 0)
      };
    } else {
      const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
      const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
      const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
      const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
      const resources = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_RESOURCES, mockSeed.resources || []);
      const quizQuestions = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_QUIZ_QUESTIONS, mockSeed.quizQuestions || []);
      const messages = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CONTACT_MESSAGES || 'boardsbuddy_mock_contact_messages_v1', []);
      const published = resources.filter(r => r.is_published).length;

      return {
        totalBoards: boards.length,
        totalClasses: classes.length,
        totalSubjects: subjects.length,
        totalChapters: chapters.length,
        totalResources: resources.length,
        publishedResources: published,
        draftResources: resources.length - published,
        totalQuizQuestions: quizQuestions.length,
        publishedQuizQuestions: quizQuestions.filter(q => q.status === 'published').length,
        newMessagesCount: messages.filter(m => m.status === 'new').length
      };
    }
  }

  /* ==========================================================================
     Study Tabs Configuration (Dynamic Show/Hide & Custom Tabs)
     ========================================================================== */
  const DEFAULT_STUDY_TABS = [
    { id: 'tab-textbooks', tab_key: 'textbooks', label: 'TextBooks', icon_key: 'book', resource_type: 'textbook', target_url: 'pages/textbooks.html', is_built_in: true, is_visible: true, requires_auth: false, display_order: 10 },
    { id: 'tab-notes', tab_key: 'notes', label: 'Notes', icon_key: 'notes', resource_type: 'notes', target_url: 'pages/notes.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 20 },
    { id: 'tab-short-notes', tab_key: 'short-notes', label: 'Short Notes', icon_key: 'bolt', resource_type: 'short_notes', target_url: 'pages/short-notes.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 30 },
    { id: 'tab-pyqs', tab_key: 'pyqs', label: 'PYQs', icon_key: 'calendar', resource_type: 'pyq', target_url: 'pages/pyqs.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 40 },
    { id: 'tab-chapterwise-pyqs', tab_key: 'chapterwise-pyqs', label: 'Chapterwise PYQs', icon_key: 'list', resource_type: 'chapterwise_pyq', target_url: 'pages/chapterwise-pyqs.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 50 },
    { id: 'tab-pyq-solutions', tab_key: 'pyq-solutions', label: 'PYQ Solutions', icon_key: 'check', resource_type: 'pyq_solution', target_url: 'pages/pyq-solutions.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 60 },
    { id: 'tab-quiz', tab_key: 'quiz', label: 'Quiz', icon_key: 'quiz', resource_type: null, target_url: 'pages/quiz.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 70 },
    { id: 'tab-bookmarks', tab_key: 'bookmarks', label: 'Bookmarks', icon_key: 'bookmark', resource_type: null, target_url: 'pages/bookmarks.html', is_built_in: true, is_visible: true, requires_auth: true, display_order: 80 }
  ];

  function getBuiltInStudyTabs() {
    return DEFAULT_STUDY_TABS.map(t => ({ ...t }));
  }

  function isStudyTabsMissingTableError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '42P01' || code === 'PGRST205' || msg.includes('study_tabs');
  }

  function normalizeStudyTabKey(raw) {
    return String(raw || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  function sanitizeTabTargetUrl(rawUrl, fallbackUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return fallbackUrl;
    const trimmed = rawUrl.trim();
    if (!trimmed) return fallbackUrl;
    if (/^(javascript|data|vbscript|file):/i.test(trimmed.replace(/\s+/g, ''))) {
      throw new Error('Invalid or unsafe tab URL.');
    }
    if (/^https?:\/\//i.test(trimmed) || /^[a-z0-9_./?=&%-]+$/i.test(trimmed)) {
      return trimmed;
    }
    throw new Error('Invalid tab URL format.');
  }

  async function getStudyTabs({ visibleOnly = true } = {}) {
    if (bridge.isLive()) {
      const fetchTabs = async () => {
        let query = bridge.client
          .from('study_tabs')
          .select('*')
          .order('display_order', { ascending: true })
          .order('created_at', { ascending: true });
        if (visibleOnly) query = query.eq('is_visible', true);
        const { data, error } = await query;
        if (error) {
          if (isStudyTabsMissingTableError(error)) {
            const defaults = getBuiltInStudyTabs();
            const list = visibleOnly ? defaults.filter(t => t.is_visible !== false) : defaults;
            list._schemaMissing = true;
            return list;
          }
          throw error;
        }
        return (data && data.length) ? data : (visibleOnly ? getBuiltInStudyTabs().filter(t => t.is_visible !== false) : getBuiltInStudyTabs());
      };
      return visibleOnly ? cachedCatalogFetch('study_tabs:visible', fetchTabs) : fetchTabs();
    }

    const tabsKey = config.STORAGE_KEYS?.MOCK_DB_STUDY_TABS || 'boardsbuddy_mock_study_tabs_v1';
    const stored = getLocalCollection(tabsKey, null);
    const tabs = Array.isArray(stored) && stored.length ? stored : getBuiltInStudyTabs();
    return tabs
      .filter(t => (!visibleOnly || t.is_visible !== false))
      .sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
  }

  async function saveStudyTab(tabData) {
    const label = String(tabData?.label || '').trim();
    if (!label) throw new Error('Tab name is required.');

    const isBuiltIn = Boolean(tabData?.is_built_in);
    const tabKey = isBuiltIn
      ? String(tabData.tab_key || '').trim()
      : normalizeStudyTabKey(tabData?.tab_key || label);
    if (!tabKey || tabKey.length < 2) {
      throw new Error('Tab key must have at least 2 letters or numbers.');
    }

    const mode = tabData?.mode === 'link' ? 'link' : 'resource';
    let resourceType = tabData?.resource_type || null;
    if (!isBuiltIn) {
      if (mode === 'resource') {
        resourceType = tabKey.replace(/-/g, '_').slice(0, 48);
      } else {
        resourceType = null;
      }
    }

    const defaultTarget = isBuiltIn
      ? tabData.target_url
      : (mode === 'resource' ? `pages/custom-tab.html?tab=${encodeURIComponent(tabKey)}` : '');
    const targetUrl = sanitizeTabTargetUrl(tabData?.target_url, defaultTarget);
    if (!targetUrl) {
      throw new Error('Please provide a destination URL for link tabs.');
    }

    const payload = {
      tab_key: tabKey,
      label,
      icon_key: String(tabData?.icon_key || 'file').trim(),
      resource_type: resourceType,
      target_url: targetUrl,
      is_built_in: isBuiltIn,
      is_visible: tabData?.is_visible !== false,
      requires_auth: tabData?.requires_auth !== false,
      display_order: Number.isFinite(Number(tabData?.display_order)) ? parseInt(tabData.display_order, 10) : 90,
      updated_at: new Date().toISOString()
    };

    if (bridge.isLive()) {
      if (tabData?.id && !String(tabData.id).startsWith('tab-')) {
        const updatePayload = { ...payload };
        if (isBuiltIn) {
          delete updatePayload.tab_key;
          delete updatePayload.resource_type;
          delete updatePayload.is_built_in;
        }
        const { data, error } = await bridge.client
          .from('study_tabs')
          .update(updatePayload)
          .eq('id', tabData.id)
          .select()
          .single();
        if (error) {
          if (isStudyTabsMissingTableError(error)) {
            throw new Error('Database setup required: run migration 20261212000000_study_tabs_management.sql in Supabase SQL Editor.');
          }
          throw error;
        }
        return data;
      } else {
        const insertPayload = { ...payload, id: generateUuid() };
        const { data, error } = await bridge.client
          .from('study_tabs')
          .insert(insertPayload)
          .select()
          .single();
        if (error) {
          if (isStudyTabsMissingTableError(error)) {
            throw new Error('Database setup required: run migration 20261212000000_study_tabs_management.sql in Supabase SQL Editor.');
          }
          throw error;
        }
        return data;
      }
    }

    const tabsKey = config.STORAGE_KEYS?.MOCK_DB_STUDY_TABS || 'boardsbuddy_mock_study_tabs_v1';
    const tabs = getLocalCollection(tabsKey, getBuiltInStudyTabs());
    const idx = tabs.findIndex(t => t.id === tabData?.id || t.tab_key === tabKey);
    if (idx !== -1) {
      tabs[idx] = { ...tabs[idx], ...payload };
      setLocalCollection(tabsKey, tabs);
      return tabs[idx];
    }
    const created = { ...payload, id: generateUuid(), created_at: new Date().toISOString() };
    tabs.push(created);
    setLocalCollection(tabsKey, tabs);
    return created;
  }

  async function toggleStudyTabVisibility(idOrKey, isVisible) {
    if (bridge.isLive()) {
      const col = /^[0-9a-f-]{36}$/i.test(String(idOrKey)) ? 'id' : 'tab_key';
      const { data, error } = await bridge.client
        .from('study_tabs')
        .update({ is_visible: !!isVisible, updated_at: new Date().toISOString() })
        .eq(col, idOrKey)
        .select()
        .single();
      if (error) {
        if (isStudyTabsMissingTableError(error)) {
          throw new Error('Database setup required: run migration 20261212000000_study_tabs_management.sql in Supabase SQL Editor.');
        }
        throw error;
      }
      return data;
    }

    const tabsKey = config.STORAGE_KEYS?.MOCK_DB_STUDY_TABS || 'boardsbuddy_mock_study_tabs_v1';
    const tabs = getLocalCollection(tabsKey, getBuiltInStudyTabs());
    const idx = tabs.findIndex(t => t.id === idOrKey || t.tab_key === idOrKey);
    if (idx !== -1) {
      tabs[idx].is_visible = !!isVisible;
      setLocalCollection(tabsKey, tabs);
      return tabs[idx];
    }
    throw new Error('Study tab not found.');
  }

  async function deleteStudyTab(id) {
    if (bridge.isLive()) {
      const { error } = await bridge.client
        .from('study_tabs')
        .delete()
        .eq('id', id)
        .eq('is_built_in', false);
      if (error) {
        if (isStudyTabsMissingTableError(error)) {
          throw new Error('Database setup required: run migration 20261212000000_study_tabs_management.sql in Supabase SQL Editor.');
        }
        throw error;
      }
      return;
    }

    const tabsKey = config.STORAGE_KEYS?.MOCK_DB_STUDY_TABS || 'boardsbuddy_mock_study_tabs_v1';
    let tabs = getLocalCollection(tabsKey, getBuiltInStudyTabs());
    const target = tabs.find(t => t.id === id);
    if (target?.is_built_in) {
      throw new Error('Built-in tabs cannot be deleted; hide them instead.');
    }
    tabs = tabs.filter(t => t.id !== id);
    setLocalCollection(tabsKey, tabs);
  }

  /* ==========================================================================
     AI Study Assistant Admin Settings & Usage Monitoring
     ========================================================================== */
  function isAiSchemaMissingError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '42P01' || code === '42883' || code === 'PGRST205' || code === 'PGRST202' ||
      msg.includes('ai_settings') || msg.includes('get_admin_ai_usage_summary');
  }

  async function getAdminAiUsageSummary() {
    const defaultSummary = {
      settings: {
        is_enabled: true,
        vision_enabled: false,
        daily_user_limit: 3,
        daily_global_limit: 30,
        max_input_words: 300,
        max_output_tokens: 700,
        global_cooldown_until: null,
        last_quota_error_at: null,
        last_quota_error_message: null
      },
      today: {
        usage_date: new Date().toISOString().slice(0, 10),
        global_used: 0,
        active_students: 0,
        approx_tokens_in: 0,
        approx_tokens_out: 0
      },
      recent_days: []
    };

    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('get_admin_ai_usage_summary');
      if (error) {
        if (isAiSchemaMissingError(error)) {
          return { ...defaultSummary, _schemaMissing: true };
        }
        throw error;
      }
      return data || defaultSummary;
    }

    const aiKey = config.STORAGE_KEYS?.MOCK_DB_AI_SETTINGS || 'boardsbuddy_mock_ai_settings_v1';
    const stored = getLocalCollection(aiKey, null);
    return {
      ...defaultSummary,
      settings: stored && typeof stored === 'object' ? { ...defaultSummary.settings, ...stored } : defaultSummary.settings
    };
  }

  async function saveAdminAiSettings(settingsData) {
    const payload = {
      is_enabled: settingsData?.is_enabled !== false,
      vision_enabled: settingsData?.vision_enabled === true,
      daily_user_limit: Math.min(50, Math.max(1, parseInt(settingsData?.daily_user_limit, 10) || 3)),
      daily_global_limit: Math.min(100000, Math.max(1, parseInt(settingsData?.daily_global_limit, 10) || 30)),
      max_input_words: Math.min(1000, Math.max(50, parseInt(settingsData?.max_input_words, 10) || 300)),
      max_output_tokens: Math.min(4096, Math.max(128, parseInt(settingsData?.max_output_tokens, 10) || 700)),
      updated_at: new Date().toISOString()
    };

    if (settingsData?.clearCooldown === true) {
      payload.global_cooldown_until = null;
      payload.last_quota_error_message = null;
    }

    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('ai_settings')
        .update(payload)
        .eq('id', 'default')
        .select()
        .single();
      if (error) {
        if (isAiSchemaMissingError(error)) {
          throw new Error('Database setup required: run migration 20261213000000_ai_assistant_limits.sql in Supabase SQL Editor.');
        }
        throw error;
      }
      return data;
    }

    const aiKey = config.STORAGE_KEYS?.MOCK_DB_AI_SETTINGS || 'boardsbuddy_mock_ai_settings_v1';
    const current = getLocalCollection(aiKey, {});
    const merged = { ...(current || {}), ...payload };
    setLocalCollection(aiKey, merged);
    return merged;
  }

  async function getTextbookIndexStatus() {
    const textbooks = (await getResources({ type: 'textbook', publishedOnly: true })) || [];
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('textbook_chapter_extracts')
        .select('resource_id, total_pages, extracted_chars, updated_at');

      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (error.code === '42P01' || msg.includes('textbook_chapter_extracts')) {
          return { _schemaMissing: true, textbooks, indexedIds: new Set(), totalIndexed: 0, totalTextbooks: textbooks.length };
        }
        throw error;
      }

      const rows = data || [];
      return {
        _schemaMissing: false,
        textbooks,
        indexedRows: rows,
        indexedIds: new Set(rows.map(r => r.resource_id)),
        totalIndexed: rows.length,
        totalTextbooks: textbooks.length
      };
    }

    return {
      _schemaMissing: false,
      textbooks,
      indexedRows: [],
      indexedIds: new Set(),
      totalIndexed: 0,
      totalTextbooks: textbooks.length
    };
  }

  async function saveTextbookExtract(extractData) {
    const pages = Array.isArray(extractData?.pagesJson) ? extractData.pagesJson : [];
    const totalChars = pages.reduce((acc, p) => acc + String(p?.text || '').length, 0);
    const payload = {
      resource_id: extractData.resourceId,
      board_id: extractData.boardId || null,
      class_id: extractData.classId || null,
      subject_id: extractData.subjectId || null,
      chapter_id: extractData.chapterId || null,
      chapter_title: extractData.chapterTitle || null,
      subject_name: extractData.subjectName || null,
      pages_json: pages,
      total_pages: pages.length,
      extracted_chars: totalChars,
      updated_at: new Date().toISOString()
    };

    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('textbook_chapter_extracts')
        .upsert(payload, { onConflict: 'resource_id' })
        .select('id, resource_id, total_pages, extracted_chars')
        .single();
      if (error) throw error;
      return data;
    }
    return payload;
  }

  /* ==========================================================================
     Animated Video Lessons, Subtitles, Transcripts, Resources, Progress & Prep
     ========================================================================== */
  function validateVideoAssetUrl(rawUrl, fieldName = 'video URL') {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    if (/^(video-assets|chapter-thumbnails)\/[a-zA-Z0-9._\/-]+$/i.test(trimmed)) {
      return trimmed;
    }
    try {
      const origin = typeof window !== 'undefined' && window.location ? window.location.origin : 'https://boardsbuddy.vercel.app';
      const parsed = new URL(trimmed, origin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
    } catch {
      // invalid URL
    }
    throw new Error(`Invalid or unsafe ${fieldName}: only HTTP(S) URLs or Supabase Storage paths are permitted.`);
  }

  function isVideoSchemaMissingError(err) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '42P01' || code === '42883' || code === 'PGRST205' || code === 'PGRST202' ||
      msg.includes('video_lessons') || msg.includes('save_student_video_progress');
  }

  const VIDEO_LESSON_ALLOWED_FIELDS = [
    'board_id',
    'class_id',
    'subject_id',
    'chapter_id',
    'title',
    'description',
    'thumbnail_url',
    'video_url',
    'video_storage_bucket',
    'video_storage_path',
    'stream_type',
    'duration_seconds',
    'language',
    'difficulty',
    'learning_objectives',
    'key_formulas_definitions',
    'textbook_page_refs',
    'completion_threshold_pct',
    'is_premium',
    'status'
  ];

  async function getVideoLessons({ boardId, classId, subjectId, chapterId, difficulty, status, search, publishedOnly = true } = {}) {
    if (bridge.isLive()) {
      let query = bridge.client
        .from('video_lessons')
        .select('*, boards(name, code), classes(name, code), subjects(name, code), chapters(title, chapter_number)')
        .order('created_at', { ascending: false });

      if (publishedOnly && !status) query = query.eq('status', 'published');
      if (status) query = query.eq('status', status);
      if (boardId) query = query.eq('board_id', boardId);
      if (classId) query = query.eq('class_id', classId);
      if (subjectId) query = query.eq('subject_id', subjectId);
      if (chapterId) query = query.eq('chapter_id', chapterId);
      if (difficulty) query = query.eq('difficulty', difficulty);
      const cleanTerm = sanitizeSearchTerm(search);
      if (cleanTerm) {
        query = query.or(`title.ilike.%${cleanTerm}%,description.ilike.%${cleanTerm}%,textbook_page_refs.ilike.%${cleanTerm}%`);
      }

      const { data, error } = await query;
      if (error) {
        if (isVideoSchemaMissingError(error)) {
          const list = [];
          list._schemaMissing = true;
          return list;
        }
        throw error;
      }
      return data || [];
    }

    const lessons = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_VIDEO_LESSONS || 'boardsbuddy_mock_video_lessons_v1', mockSeed.videoLessons || []);
    const boards = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_BOARDS, mockSeed.boards || []);
    const classes = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CLASSES, mockSeed.classes || []);
    const subjects = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_SUBJECTS, mockSeed.subjects || []);
    const chapters = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_CHAPTERS, mockSeed.chapters || []);
    const term = (search || '').trim().toLowerCase();

    return lessons
      .filter(l => {
        if (publishedOnly && !status && l.status !== 'published') return false;
        if (status && l.status !== status) return false;
        if (boardId && l.board_id !== boardId) return false;
        if (classId && l.class_id !== classId) return false;
        if (subjectId && l.subject_id !== subjectId) return false;
        if (chapterId && l.chapter_id !== chapterId) return false;
        if (difficulty && l.difficulty !== difficulty) return false;
        if (term) {
          const hay = `${l.title || ''} ${l.description || ''} ${l.textbook_page_refs || ''}`.toLowerCase();
          if (!hay.includes(term)) return false;
        }
        return true;
      })
      .map(l => ({
        ...l,
        boards: boards.find(b => b.id === l.board_id) || null,
        classes: classes.find(c => c.id === l.class_id) || null,
        subjects: subjects.find(s => s.id === l.subject_id) || null,
        chapters: chapters.find(ch => ch.id === l.chapter_id) || null
      }))
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }

  async function getVideoLessonDetail(lessonId) {
    if (!lessonId) return null;
    if (bridge.isLive()) {
      const [lessonRes, subsRes, transRes, resRes] = await Promise.all([
        bridge.client
          .from('video_lessons')
          .select('*, boards(name, code), classes(name, code), subjects(name, code), chapters(title, chapter_number)')
          .eq('id', lessonId)
          .single(),
        bridge.client.from('video_subtitles').select('*').eq('lesson_id', lessonId).order('is_default', { ascending: false }),
        bridge.client.from('video_transcripts').select('*').eq('lesson_id', lessonId).maybeSingle(),
        bridge.client.from('video_resources').select('*, resources(id, title, type, subject_id, chapter_id)').eq('lesson_id', lessonId).order('display_order', { ascending: true })
      ]);
      if (lessonRes.error) throw lessonRes.error;
      return {
        ...lessonRes.data,
        subtitles: subsRes.data || [],
        transcript: transRes.data || null,
        resources: resRes.data || []
      };
    }

    const list = await getVideoLessons({ publishedOnly: false });
    const found = list.find(l => l.id === lessonId);
    if (!found) return null;
    return {
      ...found,
      subtitles: Array.isArray(found.subtitles) ? found.subtitles : [],
      transcript: found.transcript || null,
      resources: Array.isArray(found.resources) ? found.resources : []
    };
  }

  async function saveVideoLessonBundle(bundle) {
    const clean = {};
    for (const k of VIDEO_LESSON_ALLOWED_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(bundle || {}, k)) {
        clean[k] = bundle[k];
      }
    }
    clean.title = String(clean.title || '').trim();
    if (clean.title.length < 2) throw new Error('Lesson title must be at least 2 characters.');
    if (!clean.board_id || !clean.class_id || !clean.subject_id || !clean.chapter_id) {
      throw new Error('Board, Class, Subject, and Chapter are required.');
    }
    await validateHierarchy({
      boardId: clean.board_id,
      classId: clean.class_id,
      subjectId: clean.subject_id,
      chapterId: clean.chapter_id
    });

    clean.thumbnail_url = clean.thumbnail_url ? validateVideoAssetUrl(clean.thumbnail_url, 'thumbnail URL') : null;
    clean.video_url = clean.video_url ? validateVideoAssetUrl(clean.video_url, 'video URL') : null;
    clean.stream_type = ['mp4', 'webm', 'hls'].includes(clean.stream_type) ? clean.stream_type : 'mp4';
    clean.difficulty = ['easy', 'medium', 'hard'].includes(clean.difficulty) ? clean.difficulty : 'medium';
    clean.language = String(clean.language || 'English').trim().slice(0, 40) || 'English';
    clean.duration_seconds = Math.max(0, Math.min(14400, parseInt(clean.duration_seconds, 10) || 0));
    clean.completion_threshold_pct = Math.max(10, Math.min(100, parseInt(clean.completion_threshold_pct, 10) || 90));
    clean.is_premium = Boolean(clean.is_premium);
    clean.status = clean.status === 'published' ? 'published' : 'draft';
    clean.learning_objectives = Array.isArray(clean.learning_objectives) ? clean.learning_objectives.filter(Boolean).slice(0, 20) : [];

    if (clean.video_url && (!clean.video_storage_bucket || !clean.video_storage_path)) {
      const parsed = window.StorageService?.parseStoragePath ? window.StorageService.parseStoragePath(clean.video_url) : null;
      if (parsed && parsed.bucket === (config.STORAGE_BUCKETS?.VIDEOS || 'video-assets')) {
        clean.video_storage_bucket = parsed.bucket;
        clean.video_storage_path = parsed.path;
      } else {
        clean.video_storage_bucket = null;
        clean.video_storage_path = null;
      }
    }

    const subtitlesInput = Array.isArray(bundle?.subtitles) ? bundle.subtitles : [];
    const transcriptInput = bundle?.transcript && typeof bundle.transcript === 'object' ? bundle.transcript : null;
    const resourcesInput = Array.isArray(bundle?.resources) ? bundle.resources : [];

    if (bridge.isLive()) {
      let savedLesson;
      if (bundle?.id) {
        const { data, error } = await bridge.client
          .from('video_lessons')
          .update({ ...clean, updated_at: new Date().toISOString() })
          .eq('id', bundle.id)
          .select()
          .single();
        if (error) throw error;
        savedLesson = data;
      } else {
        const { data, error } = await bridge.client
          .from('video_lessons')
          .insert({ ...clean, id: generateUuid() })
          .select()
          .single();
        if (error) throw error;
        savedLesson = data;
      }

      const lessonId = savedLesson.id;

      // Sync subtitles cleanly
      await bridge.client.from('video_subtitles').delete().eq('lesson_id', lessonId);
      const validSubs = subtitlesInput
        .filter(s => s && (s.vtt_content?.trim() || s.vtt_url?.trim()))
        .map((s, idx) => ({
          lesson_id: lessonId,
          srclang: String(s.srclang || 'en').trim().toLowerCase().replace(/[^a-z-]/g, '').slice(0, 12) || 'en',
          label: String(s.label || 'English').trim().slice(0, 60) || 'English',
          vtt_content: s.vtt_content ? String(s.vtt_content).trim() : null,
          vtt_url: s.vtt_url ? validateVideoAssetUrl(s.vtt_url, 'subtitle URL') : null,
          is_default: idx === 0 || Boolean(s.is_default)
        }));
      if (validSubs.length) {
        const { error: subErr } = await bridge.client.from('video_subtitles').insert(validSubs);
        if (subErr) throw subErr;
      }

      // Sync transcript
      if (transcriptInput && (transcriptInput.transcript_text?.trim() || (Array.isArray(transcriptInput.cues_json) && transcriptInput.cues_json.length))) {
        const { error: trErr } = await bridge.client
          .from('video_transcripts')
          .upsert({
            lesson_id: lessonId,
            language: String(transcriptInput.language || clean.language || 'English').slice(0, 40),
            transcript_text: String(transcriptInput.transcript_text || '').trim(),
            cues_json: Array.isArray(transcriptInput.cues_json) ? transcriptInput.cues_json : [],
            updated_at: new Date().toISOString()
          }, { onConflict: 'lesson_id' });
        if (trErr) throw trErr;
      } else {
        await bridge.client.from('video_transcripts').delete().eq('lesson_id', lessonId);
      }

      // Sync linked resources & quizzes
      await bridge.client.from('video_resources').delete().eq('lesson_id', lessonId);
      const validLinks = resourcesInput
        .filter(r => r && r.title && ['notes', 'short_notes', 'pyq', 'pyq_solution', 'quiz', 'external'].includes(r.link_type))
        .map((r, idx) => ({
          lesson_id: lessonId,
          link_type: r.link_type,
          resource_id: r.resource_id || null,
          quiz_chapter_id: r.quiz_chapter_id || null,
          title: String(r.title).trim().slice(0, 200),
          url: r.url ? validateResourceUrlField(r.url, 'related resource URL') : null,
          display_order: (idx + 1) * 10
        }));
      if (validLinks.length) {
        const { error: vrErr } = await bridge.client.from('video_resources').insert(validLinks);
        if (vrErr) throw vrErr;
      }

      return savedLesson;
    }

    const storageKey = config.STORAGE_KEYS.MOCK_DB_VIDEO_LESSONS || 'boardsbuddy_mock_video_lessons_v1';
    const existing = getLocalCollection(storageKey, mockSeed.videoLessons || []);
    const nowIso = new Date().toISOString();
    const record = {
      ...clean,
      id: bundle?.id || generateUuid(),
      subtitles: subtitlesInput,
      transcript: transcriptInput,
      resources: resourcesInput,
      updated_at: nowIso,
      created_at: bundle?.id ? (existing.find(x => x.id === bundle.id)?.created_at || nowIso) : nowIso
    };
    const idx = existing.findIndex(x => x.id === record.id);
    if (idx >= 0) existing[idx] = { ...existing[idx], ...record };
    else existing.unshift(record);
    setLocalCollection(storageKey, existing);
    return record;
  }

  async function replaceVideoLessonAsset(lessonId, { video_url, video_storage_bucket = null, video_storage_path = null, stream_type = 'mp4', duration_seconds = null }) {
    if (!lessonId) throw new Error('Lesson ID is required.');
    const safeUrl = validateVideoAssetUrl(video_url, 'video URL');
    if (!safeUrl) throw new Error('Please provide a valid video URL or uploaded asset.');
    if (bridge.isLive()) {
      const updateObj = {
        video_url: safeUrl,
        video_storage_bucket,
        video_storage_path,
        stream_type: ['mp4', 'webm', 'hls'].includes(stream_type) ? stream_type : 'mp4',
        updated_at: new Date().toISOString()
      };
      if (Number.isFinite(duration_seconds) && duration_seconds > 0) {
        updateObj.duration_seconds = Math.round(duration_seconds);
      }
      const { data, error } = await bridge.client
        .from('video_lessons')
        .update(updateObj)
        .eq('id', lessonId)
        .select()
        .single();
      if (error) throw error;
      return data;
    }

    const storageKey = config.STORAGE_KEYS.MOCK_DB_VIDEO_LESSONS || 'boardsbuddy_mock_video_lessons_v1';
    const existing = getLocalCollection(storageKey, mockSeed.videoLessons || []);
    const idx = existing.findIndex(x => x.id === lessonId);
    if (idx < 0) throw new Error('Video lesson not found.');
    existing[idx] = { ...existing[idx], video_url: safeUrl, video_storage_bucket, video_storage_path, stream_type, updated_at: new Date().toISOString() };
    setLocalCollection(storageKey, existing);
    return existing[idx];
  }

  async function togglePublishVideoLesson(lessonId, isPublished) {
    const nextStatus = isPublished ? 'published' : 'draft';
    if (bridge.isLive()) {
      const { error } = await bridge.client
        .from('video_lessons')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', lessonId);
      if (error) throw error;
      return nextStatus;
    }
    const storageKey = config.STORAGE_KEYS.MOCK_DB_VIDEO_LESSONS || 'boardsbuddy_mock_video_lessons_v1';
    const existing = getLocalCollection(storageKey, mockSeed.videoLessons || []);
    const item = existing.find(x => x.id === lessonId);
    if (item) {
      item.status = nextStatus;
      setLocalCollection(storageKey, existing);
    }
    return nextStatus;
  }

  async function deleteVideoLesson(lessonId) {
    if (bridge.isLive()) {
      const { error } = await bridge.client.from('video_lessons').delete().eq('id', lessonId);
      if (error) throw error;
      return true;
    }
    const storageKey = config.STORAGE_KEYS.MOCK_DB_VIDEO_LESSONS || 'boardsbuddy_mock_video_lessons_v1';
    const existing = getLocalCollection(storageKey, mockSeed.videoLessons || []);
    setLocalCollection(storageKey, existing.filter(x => x.id !== lessonId));
    return true;
  }

  async function getStudentVideoProgressMap(userId) {
    if (!userId) return {};
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('student_video_progress')
        .select('*')
        .eq('user_id', userId);
      if (error) {
        if (isVideoSchemaMissingError(error)) return {};
        throw error;
      }
      const map = {};
      (data || []).forEach(row => { map[row.lesson_id] = row; });
      return map;
    }
    const key = (config.STORAGE_KEYS.MOCK_DB_VIDEO_PROGRESS || 'boardsbuddy_mock_video_progress_v1') + '_' + userId;
    return getLocalCollection(key, {});
  }

  async function saveStudentVideoProgress({
    lessonId,
    lastPositionSec = 0,
    deltaWatchedSec = 0,
    watchedPct = 0,
    manualCompleted = null,
    quizScore = null,
    isNewView = false,
    userId = null
  }) {
    if (!lessonId) return null;
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.rpc('save_student_video_progress', {
        p_lesson_id: lessonId,
        p_last_position_sec: Math.max(0, Math.round(lastPositionSec || 0)),
        p_delta_watched_sec: Math.max(0, Math.min(300, Math.round(deltaWatchedSec || 0))),
        p_watched_pct: Math.max(0, Math.min(100, Number(watchedPct || 0))),
        p_manual_completed: manualCompleted,
        p_quiz_score: quizScore !== null && quizScore !== undefined ? Number(quizScore) : null,
        p_is_new_view: Boolean(isNewView)
      });
      if (error) throw error;
      return data;
    }

    const uid = userId || 'demo-user';
    const key = (config.STORAGE_KEYS.MOCK_DB_VIDEO_PROGRESS || 'boardsbuddy_mock_video_progress_v1') + '_' + uid;
    const map = getLocalCollection(key, {});
    const prev = map[lessonId] || {};
    const newTotal = (prev.total_watched_sec || 0) + Math.max(0, Math.round(deltaWatchedSec || 0));
    const newPct = Math.max(Number(prev.watched_pct || 0), Math.min(100, Number(watchedPct || 0)));
    const newManual = manualCompleted !== null ? Boolean(manualCompleted) : Boolean(prev.manual_completed);
    const isCompleted = manualCompleted === false
      ? (Number(watchedPct || 0) >= 90)
      : (newManual || Boolean(prev.is_completed) || newPct >= 90);
    const nextRow = {
      user_id: uid,
      lesson_id: lessonId,
      last_position_sec: Math.max(0, Math.round(lastPositionSec || 0)),
      total_watched_sec: newTotal,
      watched_pct: newPct,
      is_completed: isCompleted,
      manual_completed: newManual,
      quiz_score: quizScore !== null && quizScore !== undefined ? Number(quizScore) : (prev.quiz_score ?? null),
      last_activity_at: new Date().toISOString(),
      completed_at: isCompleted ? (prev.completed_at || new Date().toISOString()) : null
    };
    map[lessonId] = nextRow;
    setLocalCollection(key, map);
    return nextRow;
  }

  async function getVideoAnalyticsMap() {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client.from('video_analytics').select('*');
      if (error) return {};
      const map = {};
      (data || []).forEach(r => { map[r.lesson_id] = r; });
      return map;
    }
    const lessons = getLocalCollection(config.STORAGE_KEYS.MOCK_DB_VIDEO_LESSONS || 'boardsbuddy_mock_video_lessons_v1', mockSeed.videoLessons || []);
    const map = {};
    lessons.forEach(l => {
      if (l.analytics) map[l.id] = { lesson_id: l.id, ...l.analytics };
    });
    return map;
  }

  async function getVideoAiPrepList() {
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('video_ai_prep')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(20);
      if (error) {
        if (isVideoSchemaMissingError(error)) return [];
        throw error;
      }
      return data || [];
    }
    return getLocalCollection(config.STORAGE_KEYS.MOCK_DB_VIDEO_AI_PREP || 'boardsbuddy_mock_video_ai_prep_v1', []);
  }

  async function saveVideoAiPrep(prepData) {
    const clean = {
      id: prepData?.id || generateUuid(),
      lesson_id: prepData?.lesson_id || null,
      board_id: prepData?.board_id || null,
      class_id: prepData?.class_id || null,
      subject_id: prepData?.subject_id || null,
      chapter_id: prepData?.chapter_id || null,
      topic: String(prepData?.topic || '').trim().slice(0, 200) || 'Concept Animation Prep',
      language: String(prepData?.language || 'English').trim().slice(0, 40),
      script_text: String(prepData?.script_text || '').trim(),
      storyboard_json: Array.isArray(prepData?.storyboard_json) ? prepData.storyboard_json : [],
      voiceover_cues_json: Array.isArray(prepData?.voiceover_cues_json) ? prepData.voiceover_cues_json : [],
      starter_vtt: String(prepData?.starter_vtt || '').trim(),
      checklist_json: Array.isArray(prepData?.checklist_json) ? prepData.checklist_json : [],
      human_verified: Boolean(prepData?.human_verified),
      updated_at: new Date().toISOString()
    };
    if (bridge.isLive()) {
      const { data, error } = await bridge.client
        .from('video_ai_prep')
        .upsert(clean)
        .select()
        .single();
      if (error) throw error;
      return data;
    }
    const key = config.STORAGE_KEYS.MOCK_DB_VIDEO_AI_PREP || 'boardsbuddy_mock_video_ai_prep_v1';
    const list = getLocalCollection(key, []);
    const idx = list.findIndex(x => x.id === clean.id);
    if (idx >= 0) list[idx] = clean;
    else list.unshift(clean);
    setLocalCollection(key, list);
    return clean;
  }

  async function deleteVideoAiPrep(prepId) {
    if (bridge.isLive()) {
      const { error } = await bridge.client.from('video_ai_prep').delete().eq('id', prepId);
      if (error) throw error;
      return true;
    }
    const key = config.STORAGE_KEYS.MOCK_DB_VIDEO_AI_PREP || 'boardsbuddy_mock_video_ai_prep_v1';
    const list = getLocalCollection(key, []);
    setLocalCollection(key, list.filter(x => x.id !== prepId));
    return true;
  }

  return {
    getBoards,
    getClasses,
    getSubjects,
    getSubjectById,
    getChapters,
    getChapterById,
    getResources,
    getResourceById,
    searchResources,
    getActiveSelectionContext,
    saveUserBoardPreference,
    validateHierarchy,
    getBookmarks,
    toggleBookmark,
    getQuizBookmarks,
    saveQuizConfigBookmark,
    toggleQuizQuestionBookmark,
    removeQuizBookmark,
    submitContactMessage,
    getContactMessages,
    updateContactMessageStatus,
    deleteContactMessage,
    getStudentProgress,
    toggleChapterProgress,
    clearCatalogCache,
    saveBoard: withCatalogInvalidation(saveBoard),
    toggleBoardActive: withCatalogInvalidation(toggleBoardActive),
    getBoardDependencyCounts,
    deleteBoard: withCatalogInvalidation(deleteBoard),
    saveClass: withCatalogInvalidation(saveClass),
    toggleClassActive: withCatalogInvalidation(toggleClassActive),
    getClassDependencyCounts,
    deleteClass: withCatalogInvalidation(deleteClass),
    saveSubject: withCatalogInvalidation(saveSubject),
    deleteSubject: withCatalogInvalidation(deleteSubject),
    saveChapter: withCatalogInvalidation(saveChapter),
    bulkInsertChapters: withCatalogInvalidation(bulkInsertChapters),
    deleteChapter: withCatalogInvalidation(deleteChapter),
    saveResource: withCatalogInvalidation(saveResource),
    deleteResource: withCatalogInvalidation(deleteResource),
    deleteResourcesBulk: withCatalogInvalidation(deleteResourcesBulk),
    togglePublishResource: withCatalogInvalidation(togglePublishResource),
    getQuizQuestions,
    saveQuizQuestion,
    toggleQuizQuestionStatus,
    deleteQuizQuestion,
    deleteQuizQuestionsBulk,
    bulkInsertQuizQuestions,
    getChapterQuizCounts,
    getPublishedQuizCount,
    startQuizAttempt,
    submitQuizAttempt,
    getUserQuizAttempts,
    getQuizAttemptReview,
    getAdminOverviewStats,
    DEFAULT_STUDY_TABS,
    getBuiltInStudyTabs,
    getStudyTabs,
    saveStudyTab: withCatalogInvalidation(saveStudyTab),
    toggleStudyTabVisibility: withCatalogInvalidation(toggleStudyTabVisibility),
    deleteStudyTab: withCatalogInvalidation(deleteStudyTab),
    getAdminAiUsageSummary,
    saveAdminAiSettings,
    getTextbookIndexStatus,
    saveTextbookExtract,
    getVideoLessons,
    getVideoLessonDetail,
    saveVideoLessonBundle,
    replaceVideoLessonAsset,
    togglePublishVideoLesson,
    deleteVideoLesson,
    getStudentVideoProgressMap,
    saveStudentVideoProgress,
    getVideoAnalyticsMap,
    getVideoAiPrepList,
    saveVideoAiPrep,
    deleteVideoAiPrep
  };
})();

window.DbService = DbService;
