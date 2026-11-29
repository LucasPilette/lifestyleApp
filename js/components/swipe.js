// Glisser une ligne vers la gauche pour faire apparaître une action (ex. « Supprimer » une discussion).
// Une seule ligne ouverte à la fois ; toucher une ligne ouverte la referme sans l'ouvrir.

import { h, icon } from '../core/dom.js';
import { haptic } from '../core/feedback.js';

const WIDTH = 96;
let openRow = null;

/**
 * @param {HTMLElement} row la ligne (bouton ou bloc) à faire glisser
 * @param {{ label?: string, iconName?: string, onAction: Function }} opts
 * @returns {HTMLElement} l'enveloppe à insérer à la place de la ligne
 */
export function swipeReveal(row, { label = 'Supprimer', iconName = 'trash', onAction }) {
  let x0 = null;
  let y0 = 0;
  let base = 0;
  let dx = 0;
  let mode = null; // null | 'h' | 'v'
  let open = false;
  let dragged = false;

  const action = h('button', { class: 'swipe-act', tabindex: '-1', onClick: (e) => { e.stopPropagation(); close(); onAction(); } }, icon(iconName, 19), label);
  const wrap = h('div', { class: 'swipe-wrap' }, action, row);

  const set = (x, animate) => {
    row.style.transition = animate ? 'transform 0.22s ease' : 'none';
    row.style.transform = x ? `translateX(${x}px)` : '';
    wrap.classList.toggle('moving', x < 0);
  };
  function close() {
    open = false;
    set(0, true);
    if (openRow === wrap) openRow = null;
  }
  wrap.close = close;

  const start = (x, y) => {
    if (openRow && openRow !== wrap) openRow.close();
    x0 = x;
    y0 = y;
    base = open ? -WIDTH : 0;
    dx = base;
    mode = null;
    dragged = false;
  };
  const move = (x, y, e) => {
    if (x0 == null) return;
    const mx = x - x0;
    const my = y - y0;
    if (!mode) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      mode = Math.abs(mx) > Math.abs(my) * 1.2 ? 'h' : 'v';
    }
    if (mode !== 'h') return;
    if (e.cancelable) e.preventDefault();
    dragged = true;
    dx = Math.max(-WIDTH * 1.4, Math.min(0, base + mx));
    set(dx, false);
  };
  const end = () => {
    if (mode === 'h') {
      const was = open;
      open = dx < -WIDTH / 2;
      set(open ? -WIDTH : 0, true);
      if (open) {
        openRow = wrap;
        if (!was) haptic(8);
      } else if (openRow === wrap) openRow = null;
    }
    x0 = null;
    mode = null;
  };

  row.addEventListener('touchstart', (e) => e.touches.length === 1 && start(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  row.addEventListener('touchmove', (e) => move(e.touches[0].clientX, e.touches[0].clientY, e), { passive: false });
  row.addEventListener('touchend', end);
  row.addEventListener('touchcancel', end);
  // Souris (ordinateur)
  row.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    start(e.clientX, e.clientY);
    const mm = (ev) => move(ev.clientX, ev.clientY, ev);
    const mu = () => {
      end();
      removeEventListener('mousemove', mm);
      removeEventListener('mouseup', mu);
    };
    addEventListener('mousemove', mm);
    addEventListener('mouseup', mu);
  });
  // Après un glissement, ou sur une ligne ouverte : pas d'ouverture de la discussion
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('.swipe-act')) return;
    if (dragged || open) {
      e.stopPropagation();
      e.preventDefault();
      if (open && !dragged) close();
    }
    dragged = false;
  }, true);
  return wrap;
}
