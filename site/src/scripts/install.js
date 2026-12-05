import { count } from './analytics.js';

for (const b of document.querySelectorAll('.copy')) {
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.previousElementSibling.textContent);
      b.textContent = 'Copied';
      if (b.dataset.count) count(b.dataset.count);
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
