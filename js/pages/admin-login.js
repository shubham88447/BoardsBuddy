/**
 * BoardsBuddy - Admin Login Controller (admin/login.html)
 */
document.addEventListener('DOMContentLoaded', async () => {
  const isAdmin = await AuthService.checkIsAdmin();
  if (isAdmin) {
    window.location.href = 'index.html';
    return;
  }

  const form = document.getElementById('admin-login-form');
  const errorBox = document.getElementById('admin-error-box');
  const submitBtn = document.getElementById('admin-login-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.querySelector('span').textContent = 'Verifying Authorization...';

    const email = document.getElementById('admin-email').value;
    const password = document.getElementById('admin-password').value;

    try {
      await AuthService.signIn(email, password);
      const authorized = await AuthService.checkIsAdmin();

      if (!authorized) {
        await AuthService.signOut();
        throw new Error('Access Denied: This account does not possess verified administrator permissions in the database.');
      }

      UI.showToast('Admin authorized successfully! Entering dashboard...', 'success');
      setTimeout(() => {
        window.location.href = 'index.html';
      }, 400);
    } catch (err) {
      errorBox.textContent = err.message || 'Authentication failed. Please check credentials.';
      errorBox.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.querySelector('span').textContent = 'Authorize & Enter';
    }
  });
});
