/**
 * BoardsBuddy - Curriculum Selection Page Controller (pages/select.html)
 */
document.addEventListener('DOMContentLoaded', async () => {
  const boardSelect = document.getElementById('board-select');
  const classSelect = document.getElementById('class-select');
  const form = document.getElementById('selection-form');
  const feedback = document.getElementById('selection-feedback');
  const continueBtn = document.getElementById('continue-selection-btn');

  const keys = BOARDSBUDDY_CONFIG.STORAGE_KEYS;
  const savedBoardId = localStorage.getItem(keys.SELECTED_BOARD_ID);
  const savedClassId = localStorage.getItem(keys.SELECTED_CLASS_ID);
  const savedBoardName = localStorage.getItem(keys.SELECTED_BOARD);
  const savedClassName = localStorage.getItem(keys.SELECTED_CLASS);

  let activeBoards = [];
  let activeClasses = [];

  function showFeedback(message, variant = 'warning') {
    feedback.className = 'selection-feedback-box selection-feedback-' + variant;
    feedback.innerHTML = message;
    feedback.classList.remove('hidden');
  }

  function hideFeedback() {
    feedback.className = 'hidden';
    feedback.innerHTML = '';
  }

  async function loadBoards() {
    try {
      activeBoards = await DbService.getBoards({ activeOnly: true });
      if (!activeBoards.length) {
        boardSelect.innerHTML = '<option value="">No active education boards available</option>';
        boardSelect.disabled = true;
        classSelect.innerHTML = '<option value="">-- Select a Board First --</option>';
        classSelect.disabled = true;
        continueBtn.disabled = true;
        showFeedback('No active education boards are configured yet. Please check back soon.', 'warning');
        return;
      }

      boardSelect.innerHTML = '<option value="" disabled selected>-- Select Education Board --</option>';
      activeBoards.forEach(b => {
        const opt = document.createElement('option');
        opt.value = b.id;
        opt.textContent = b.code ? `${b.name} (${b.code})` : b.name;
        opt.dataset.name = b.name;
        boardSelect.appendChild(opt);
      });
      boardSelect.disabled = false;

      const isConfirmed = localStorage.getItem(keys.CURRICULUM_CONFIRMED || 'boardsbuddy_curriculum_confirmed') === '1';
      const preselectedBoard = isConfirmed
        ? (activeBoards.find(b => b.id === savedBoardId) || activeBoards.find(b => b.name === savedBoardName))
        : null;

      if (preselectedBoard) {
        boardSelect.value = preselectedBoard.id;
        await loadClassesForBoard(preselectedBoard.id, true);
      } else {
        classSelect.innerHTML = '<option value="" disabled selected>-- Select a Board First --</option>';
        classSelect.disabled = true;
        continueBtn.disabled = true;
      }
    } catch (err) {
      console.error('Failed to load boards:', err);
      showFeedback('Unable to load education boards: ' + UI.escapeHtml(err.message), 'error');
    }
  }

  async function loadClassesForBoard(boardId, tryRestoreSaved = false) {
    hideFeedback();
    continueBtn.disabled = true;

    if (!boardId) {
      classSelect.innerHTML = '<option value="" disabled selected>-- Select a Board First --</option>';
      classSelect.disabled = true;
      return;
    }

    classSelect.innerHTML = '<option value="">Loading classes...</option>';
    classSelect.disabled = true;

    try {
      activeClasses = await DbService.getClasses(boardId, { activeOnly: true });
      if (!activeClasses.length) {
        classSelect.innerHTML = '<option value="" disabled selected>No active classes available</option>';
        classSelect.disabled = true;
        showFeedback('Study materials for this board and class are coming soon.', 'warning');
        return;
      }

      classSelect.innerHTML = '<option value="" disabled selected>-- Select Class --</option>';
      activeClasses.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = c.name;
        opt.dataset.name = c.name;
        classSelect.appendChild(opt);
      });
      classSelect.disabled = false;

      if (tryRestoreSaved) {
        const preselectedClass =
          activeClasses.find(c => c.id === savedClassId) ||
          activeClasses.find(c => c.name === savedClassName);
        if (preselectedClass) {
          classSelect.value = preselectedClass.id;
          await checkContentAvailability();
        }
      }
    } catch (err) {
      console.error('Failed to load classes:', err);
      showFeedback('Unable to load classes for selected board: ' + UI.escapeHtml(err.message), 'error');
    }
  }

  async function checkContentAvailability() {
    const boardId = boardSelect.value;
    const classId = classSelect.value;

    if (!boardId || !classId) {
      continueBtn.disabled = true;
      hideFeedback();
      return;
    }

    continueBtn.disabled = false;

    try {
      const subjects = await DbService.getSubjects(boardId, classId, { activeOnly: true });
      if (!subjects || subjects.length === 0) {
        showFeedback('<strong>Coming Soon:</strong> Study materials for this board and class are coming soon.', 'warning');
      } else {
        hideFeedback();
      }
    } catch (err) {
      console.warn('Availability check failed:', err);
      hideFeedback();
    }
  }

  boardSelect.addEventListener('change', () => loadClassesForBoard(boardSelect.value, false));
  classSelect.addEventListener('change', checkContentAvailability);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boardId = boardSelect.value;
    const classId = classSelect.value;
    if (!boardId || !classId) {
      UI.showToast('Please select both an Education Board and a Class.', 'warning');
      return;
    }

    const boardObj = activeBoards.find(b => b.id === boardId);
    const classObj = activeClasses.find(c => c.id === classId);
    const selectedBoardName = boardObj?.name || boardSelect.options[boardSelect.selectedIndex]?.dataset?.name || boardSelect.options[boardSelect.selectedIndex]?.text;
    const selectedClassName = classObj?.name || classSelect.options[classSelect.selectedIndex]?.dataset?.name || classSelect.options[classSelect.selectedIndex]?.text;

    localStorage.setItem(keys.SELECTED_BOARD_ID, boardId);
    localStorage.setItem(keys.SELECTED_CLASS_ID, classId);
    localStorage.setItem(keys.SELECTED_BOARD, selectedBoardName);
    localStorage.setItem(keys.SELECTED_CLASS, selectedClassName);
    localStorage.setItem(keys.CURRICULUM_CONFIRMED || 'boardsbuddy_curriculum_confirmed', '1');

    try {
      const user = window.AuthService ? await AuthService.getCurrentUser() : null;
      if (user) {
        await DbService.saveUserBoardPreference(user.id, {
          boardId,
          classId,
          boardName: selectedBoardName,
          className: selectedClassName
        });
      }
    } catch (_) {}

    UI.showToast(`Saved preference: ${selectedBoardName} • ${selectedClassName}`, 'success');

    setTimeout(() => {
      window.location.href = 'textbooks.html';
    }, 300);
  });

  await loadBoards();
});
