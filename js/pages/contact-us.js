/**
 * BoardsBuddy - Contact Us Controller (pages/contact-us.html)
 */
document.addEventListener('DOMContentLoaded', async () => {
  UI.renderStudyNav('');

  const form = document.getElementById('contact-form');
  const feedback = document.getElementById('contact-feedback');
  const submitBtn = document.getElementById('contact-submit-btn');
  const boardInput = document.getElementById('contact-board-class');

  if (window.AuthService) {
    try {
      const user = await AuthService.getCurrentUser();
      if (user) {
        const nameInput = document.getElementById('contact-name');
        const emailInput = document.getElementById('contact-email');
        const fullName = user.user_metadata?.full_name || user.user_metadata?.name || '';
        if (nameInput && !nameInput.value && fullName) nameInput.value = fullName;
        if (emailInput && !emailInput.value && user.email) emailInput.value = user.email;
      }
    } catch (_) {}
  }

  if (boardInput && window.DbService) {
    try {
      const ctx = await DbService.getActiveSelectionContext();
      if (ctx?.boardName && ctx?.className && !boardInput.value) {
        boardInput.value = `${ctx.boardName} • ${ctx.className}`;
      }
    } catch (_) {}
  }

  function showFeedback(isSuccess, htmlContent) {
    feedback.className = `contact-feedback-box ${isSuccess ? 'is-success' : 'is-error'}`;
    feedback.innerHTML = htmlContent;
    feedback.classList.remove('hidden');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.classList.add('hidden');

    const name = document.getElementById('contact-name').value.trim();
    const email = document.getElementById('contact-email').value.trim();
    const topic = document.getElementById('contact-subject-topic').value;
    const boardClassContext = boardInput ? boardInput.value.trim() : '';
    const message = document.getElementById('contact-message').value.trim();
    const honeypot = document.getElementById('contact-company-website')?.value || '';

    if (!name || !email || !message) {
      showFeedback(false, 'Please enter your name, a valid email address, and your message.');
      return;
    }

    if (message.length < 5) {
      showFeedback(false, 'Please provide at least a brief description (5+ characters) so we can understand your request.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.querySelector('span').textContent = 'Sending...';

    try {
      const res = await DbService.submitContactMessage({
        name,
        email,
        topic,
        boardClassContext,
        message,
        website: honeypot
      });

      const safeName = UI.escapeHtml(name);
      const safeTopic = UI.escapeHtml(topic);
      const storageNote = res?.mode === 'local'
        ? ' (saved in local browser demo storage — switch to connected Supabase backend for live delivery).'
        : '.';

      showFeedback(
        true,
        `<strong>Message submitted, ${safeName}.</strong> Your inquiry under <em>${safeTopic}</em> has been recorded${storageNote}`
      );
      UI.showToast('Your message has been submitted.', 'success');
      form.reset();
    } catch (err) {
      console.error('Contact form submission failed:', err);
      const safeErr = UI.escapeHtml(err?.message || 'Unable to reach the server right now.');
      showFeedback(
        false,
        `<strong>Submission failed:</strong> ${safeErr} Please try again or post directly on <a href="https://github.com/shubham88447/BoardsBuddy/issues" target="_blank" rel="noopener noreferrer" class="info-inline-link">GitHub Issues</a>.`
      );
      UI.showToast('Failed to send message. Please check the error notice.', 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.querySelector('span').textContent = 'Send Message';
    }
  });
});
