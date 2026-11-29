// Arrosage : quand la journée est réussie, on arrose soi-même sa graine (arrosoir qui verse, gouttes, la plante
// qui rebondit, +1 jour). La croissance est déjà comptée : ce geste est la récompense, pas une obligation.
// Au tout premier arrosage, on propose de partager sa plante ou d'inviter des amis.

import { h, icon } from '../core/dom.js';
import { state, updateMeta } from '../core/store.js';
import { todayKey } from '../core/date.js';
import { daysLabel } from '../core/growth.js';
import { formatFriendCode } from '../core/prefs.js';
import { plantCard } from '../core/share.js';
import { trackOverlay, toast } from '../core/ui.js';
import { haptic } from '../core/feedback.js';
import { plantArt } from './plant.js';
import { openSendToSheet } from './share-sheet.js';

/** Arrosoir (couleurs de l'eau du thème). */
function wateringCan() {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 120 90" width="120" height="90" aria-hidden="true">
    <defs><linearGradient id="wsCan" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color: var(--water)"/><stop offset="1" style="stop-color: var(--water-2)"/></linearGradient></defs>
    <path d="M40 30c0-15 30-15 30 0" fill="none" stroke="url(#wsCan)" stroke-width="6" stroke-linecap="round"/>
    <path d="M34 44L10 24" stroke="url(#wsCan)" stroke-width="7" stroke-linecap="round"/>
    <ellipse cx="9" cy="22" rx="7" ry="4.5" transform="rotate(-40 9 22)" fill="url(#wsCan)"/>
    <path d="M32 30h46v38a11 11 0 0 1-11 11H43a11 11 0 0 1-11-11z" fill="url(#wsCan)"/>
    <path d="M40 41h30" stroke="#fff" stroke-opacity="0.4" stroke-width="3" stroke-linecap="round"/>
  </svg>`;
  return t.content.firstElementChild;
}

/** Invitation à installer Grow (feuille de partage du téléphone, sinon lien copié). */
export async function inviteFriends() {
  const code = state.settings.friendCode;
  const url = `${location.origin}${location.pathname}`;
  const text = `Je fais pousser une graine sur Grow 🌱 Viens faire pousser la tienne avec moi${code ? `, mon code ami : ${formatFriendCode(code)}` : ''}.`;
  try {
    if (navigator.share) await navigator.share({ title: 'Grow', text, url });
    else {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast('Lien copié');
    }
  } catch {
    /* partage annulé */
  }
}

/**
 * @param {object} g growth() du jour (journée réussie : g.streak compte déjà aujourd'hui)
 * @param {{ onDone?: Function }} opts appelé à la fermeture
 */
export function openWatering(g, { onDone } = {}) {
  const today = todayKey();
  const first = !state.meta.firstWater;
  const before = Math.max(0, g.streak - 1);
  const count = h('b', { class: 'ws-count tnum' }, String(before));
  const unit = h('span', { class: 'ws-unit' }, `${before > 1 ? 'jours' : 'jour'} de croissance`);
  const plant = h('div', { class: 'ws-plant' }, plantArt(g.stage.id, { size: 200 }));
  const drops = h('div', { class: 'ws-drops', 'aria-hidden': 'true' }, Array.from({ length: 8 }, (_, i) => h('i', { style: { '--i': i } })));
  const title = h('h2', null, 'Journée réussie !');
  const sub = h('p', null, `Arrose ${g.stage.ta} pour la faire pousser.`);
  const pour = h('button', { class: 'btn primary ws-pour', onClick: doPour }, icon('drop', 20), 'Arroser');
  const after = h('div', { class: 'ws-after' });
  const stage = h('button', { class: 'ws-stage', 'aria-label': 'Arroser', onClick: () => !pour.disabled && doPour() },
    h('div', { class: 'ws-can' }, wateringCan()), drops, plant);
  const box = h('div', { class: 'water-screen', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Arroser ta graine' },
    h('button', { class: 'icon-btn ws-close', 'aria-label': 'Fermer', onClick: () => close() }, icon('x')),
    stage,
    h('div', { class: 'ws-text' }, title, sub, h('div', { class: 'ws-days' }, count, unit)),
    pour, after);
  let closed = false;
  const untrack = trackOverlay(() => close());

  function close() {
    if (closed) return;
    closed = true;
    untrack();
    box.classList.remove('open');
    setTimeout(() => box.remove(), 300);
    onDone?.();
  }

  function doPour() {
    if (pour.disabled) return;
    pour.disabled = true;
    box.classList.add('pouring');
    haptic();
    updateMeta({ wateredDay: today, ...(first ? { firstWater: today } : {}) });
    setTimeout(() => {
      plant.classList.add('grow');
      count.textContent = String(g.streak);
      unit.textContent = `${g.streak > 1 ? 'jours' : 'jour'} de croissance`;
      count.classList.add('bump');
      haptic();
    }, 1000);
    setTimeout(() => {
      box.classList.add('done');
      title.textContent = '+1 jour 💧';
      sub.textContent = g.next ? `${g.next.emoji} ${g.next.name} dans ${daysLabel(g.toNext)}. À demain !` : 'Ta planète rayonne de vie 🌍 À demain !';
      pour.remove();
      after.replaceChildren(...(first
        ? [
            h('p', { class: 'ws-first' }, 'Ta toute première goutte 🎉 Partage-la : on tient mieux ses objectifs à plusieurs.'),
            h('button', { class: 'btn primary block', onClick: () => { close(); openSendToSheet(plantCard(g), { title: 'Partager ma plante' }); } }, icon('share', 18), 'Partager à mes amis'),
            h('button', { class: 'btn block', onClick: inviteFriends }, icon('users', 18), 'Inviter des amis sur Grow'),
            h('button', { class: 'link-btn ws-skip', onClick: () => close() }, 'Plus tard'),
          ]
        : [h('button', { class: 'btn primary block', onClick: () => close() }, 'Continuer')]));
    }, 1800);
  }

  document.getElementById('overlays').append(box);
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('open')));
}
