// Micro press animation on every click or tap. Input: trusted click events. Output: a 230ms Web Animation.
// Uses the `scale` property so existing CSS transforms stay intact.
(() => {
'use strict';
const PRESS_MS = 230, EASE = 'cubic-bezier(.22,.61,.36,1)';
const TARGETS = 'a[href], button, summary, label, select, input[type="checkbox"], input[type="radio"], input[type="button"], input[type="submit"], [role="button"], [role="tab"], [role="menuitem"], [role="option"], [tabindex="0"]:not(textarea), .node, .tab, .dx-row, .n-card';
const still = window.matchMedia('(prefers-reduced-motion: reduce)');
document.addEventListener('click', e => {
  if (!e.isTrusted || still.matches) return;
  let x = e.target.closest?.(TARGETS);
  if (x?.classList.contains('n-main')) x = x.parentElement; // the whole note card reacts
  if (!x?.animate || x.disabled) return;
  // Inline links cannot be scaled, so they dim instead. Wide rows shrink less than buttons.
  const prop = getComputedStyle(x).display === 'inline' ? 'opacity' : 'scale';
  const low = prop === 'opacity' ? .55 : x.offsetWidth > 240 ? .98 : .93;
  x.animate([{ [prop]: 1 }, { [prop]: low, offset: .4 }, { [prop]: 1 }], { duration: PRESS_MS, easing: EASE });
}, true);
})();
