// Déblocage progressif : fonctions verrouillées pour les nouveaux comptes (voir core/unlocks.js),
// feuille explicative au toucher d'un cadenas, annonce quand une fonction se débloque.

import { h, icon } from '../core/dom.js';
import { sheet, toastQueue } from '../core/ui.js';
import { state, updateMeta } from '../core/store.js';
import { UNLOCKS, unlockDef, isUnlockedIn, newUnlocks, nextUnlock } from '../core/unlocks.js';
import { daysLabel } from '../core/growth.js';
import { myGrowth } from '../core/plant-state.js';
import { haptic } from '../core/feedback.js';

export const isUnlocked = (id) => isUnlockedIn(state.meta, id);

/** Prochaine fonction à débloquer, avec les jours arrosés qui manquent (null si tout est débloqué). */
export function upcomingUnlock(watered = myGrowth().watered.size) {
  const u = nextUnlock(state.meta);
  return u ? { ...u, left: Math.max(0, u.at - watered) } : null;
}

/** Feuille « Bientôt » d'une fonction verrouillée. */
export function openLocked(id) {
  const u = unlockDef(id);
  if (!u) return;
  const watered = myGrowth().watered.size;
  const left = Math.max(0, u.at - watered);
  haptic();
  sheet((close) => [
    h('div', { class: 'unlock-hero' },
      h('span', { class: 'unlock-emoji' }, u.emoji, h('span', { class: 'unlock-lock' }, '🔒')),
      h('h3', null, `${u.name} arrivent bientôt`),
      h('p', null, `Elles se débloquent après ${daysLabel(u.at)} arrosé${u.at > 1 ? 's' : ''}. Encore ${daysLabel(left)} : continue d’arroser ta graine 💧`),
      h('p', { class: 'faint' }, u.text)),
    h('div', { class: 'unlock-list' }, UNLOCKS.map((x) => h('div', { class: `unlock-row ${isUnlocked(x.id) ? 'on' : ''}` },
      h('span', null, x.emoji), h('b', null, x.name),
      h('span', { class: 'faint' }, isUnlocked(x.id) ? 'débloqué ✓' : `${daysLabel(x.at)} arrosés`)))),
    h('button', { class: 'btn primary block', onClick: () => close() }, 'Compris'),
    h('button', { class: 'link-btn unlock-all', onClick: async () => {
      await updateMeta({ progressive: false });
      close();
      toastQueue('Tout est débloqué 🔓', { duration: 2500 });
      setTimeout(() => location.reload(), 600);
    } }, 'Tout débloquer maintenant'),
  ], { title: 'Bientôt débloqué', cls: 'unlock-sheet' });
}

/** Nouvelles fonctions débloquées (jours arrosés atteints) : enregistrées et annoncées. Renvoie leurs ids. */
export function checkUnlocks(g) {
  const fresh = newUnlocks(state.meta, g.watered.size);
  if (!fresh.length) return [];
  updateMeta({ unlocked: [...new Set([...(state.meta.unlocked || []), ...fresh.map((u) => u.id)])] });
  for (const u of fresh) toastQueue(`🔓 Nouveau : ${u.name.toLowerCase()} ${u.emoji} ${u.hint}`, { duration: 4500 });
  return fresh.map((u) => u.id);
}

/** Petit cadenas posé sur un bouton verrouillé. */
export const lockBadge = () => h('span', { class: 'lock-badge', 'aria-hidden': 'true' }, icon('lock', 11));
