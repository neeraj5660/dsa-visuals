(() => {
  'use strict';
  const paidPlans = new Set(['pro', 'creator', 'classroom']);

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-plan]');
    if (!button) return;

    const plan = String(button.dataset.plan || '').trim().toLowerCase();
    if (!paidPlans.has(plan)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    window.location.assign(`buy.html?plan=${encodeURIComponent(plan)}`);
  }, true);
})();
