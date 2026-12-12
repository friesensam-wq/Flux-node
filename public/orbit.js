// Orbit Studio theme helper. Purely cosmetic: browsers cannot fill the left part of a range
// slider from CSS alone, so this keeps a --p variable (0-100%) on every slider for the stylesheet.
// It never reads or changes the project, and the app works the same without it.
(() => {
  const sync = (el) => {
    const min = parseFloat(el.min || '0');
    const max = parseFloat(el.max || '100');
    const v = parseFloat(el.value);
    if (!isFinite(min) || !isFinite(max) || !isFinite(v) || max === min) return;
    const p = Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100)).toFixed(1) + '%';
    if (el.style.getPropertyValue('--p') !== p) el.style.setProperty('--p', p);
  };
  const all = () => document.querySelectorAll('input[type=range]').forEach(sync);
  document.addEventListener('input', (e) => {
    if (e.target && e.target.type === 'range') sync(e.target);
  }, true);
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; all(); });
  }).observe(document.body, { childList: true, subtree: true });
  // sliders that signals move on their own
  setInterval(all, 160);
  all();
})();
