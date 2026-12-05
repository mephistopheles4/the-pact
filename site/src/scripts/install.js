for (const b of document.querySelectorAll('.copy')) {
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.previousElementSibling.textContent);
      b.textContent = 'Copied';
      // Loaded on use, so a blocker that stops the counter doesn't stop the copy buttons.
      if (b.dataset.count) import('./analytics.js').then(m => m.count(b.dataset.count)).catch(() => {});
    } catch {
      b.textContent = 'Select it';
    }
    setTimeout(() => { b.textContent = 'Copy'; }, 1600);
  });
}
// On a phone the menu closes once a link in it is followed.
document.querySelector('.mmenu').addEventListener('click', e => {
  if (e.target.closest('a')) e.currentTarget.open = false;
});
