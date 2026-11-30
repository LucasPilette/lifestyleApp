// Menu latéral (ouvert depuis le bouton en haut à gauche de l'accueil).

import { h, icon } from '../core/dom.js';
import { state } from '../core/store.js';
import { cleanWidgets } from '../core/prefs.js';
import { navigate } from '../core/router.js';
import { drawer } from '../core/ui.js';
import { formatFriendCode } from '../core/prefs.js';
import { inboxCount, feedUnseenCount } from '../core/social.js';
import { avatarEl } from './avatar.js';
import { logoMark } from './plant.js';
import { VERSION } from '../version.js';
import { isUnlocked, openLocked, lockBadge } from './unlock.js';

const ITEMS = [
  { path: '/profile', icon: 'user', label: 'Profil', sub: 'Code ami, thème, objectifs, arrosage', c: 'var(--accent)' },
  { path: '/friends', icon: 'users', label: 'Amis', sub: 'Ajouter, discuter', c: 'var(--c-mood)', badge: 'inbox' },
  { path: '/feed', icon: 'feed', label: 'Feed', sub: 'Ce que tes amis partagent', c: 'var(--water)', badge: 'feed' },
  // Historique des séances : seulement si l'entraînement fait partie des objectifs
  { path: '/history', icon: 'history', label: 'Historique', sub: 'Séances passées et progression', c: 'var(--c-prot)', training: true },
  { path: '/goals', icon: 'trophy', label: 'Progression', sub: 'Tes cibles : poids, sommeil, charges…', c: 'var(--c-weight)', unlock: 'goals' },
  { path: '/settings', icon: 'sliders', label: 'Paramètres', sub: 'Compte, séance, sauvegarde', c: 'var(--c-sleep)' },
];

export function openSideMenu() {
  // Pastilles (sans bloquer l'ouverture du menu) : demandes reçues + messages non lus ; nouveautés du feed
  const badges = { inbox: h('span', { class: 'badge hidden' }), feed: h('span', { class: 'badge hidden' }) };
  const fill = (el) => (n) => {
    if (!n) return;
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.remove('hidden');
  };
  inboxCount().then(fill(badges.inbox)).catch(() => {});
  feedUnseenCount().then(fill(badges.feed)).catch(() => {});
  const name = state.settings.name || 'Mon profil';
  drawer((close) => [
    h('div', { class: 'drawer-head' },
      h('button', { class: 'drawer-profile', onClick: () => { close(); navigate('/profile'); } },
        avatarEl({ name, url: state.settings.avatar, size: 'big' }),
        h('span', { class: 'drawer-id' },
          h('span', { class: 'drawer-app' }, name),
          h('span', { class: 'drawer-user' }, state.settings.friendCode ? `Code ami · ${formatFriendCode(state.settings.friendCode)}` : 'Grow'))),
      h('button', { class: 'icon-btn', 'aria-label': 'Fermer le menu', onClick: () => close() }, icon('x'))),
    h('div', { class: 'drawer-list' },
      ITEMS.filter((it) => !it.training || cleanWidgets(state.settings.widgets, state.settings.customWidgets).includes('training') || state.sessions.some((s) => s.status === 'active')).map((it) => {
        const locked = it.unlock && !isUnlocked(it.unlock);
        return h('button', { class: `drawer-item ${locked ? 'locked' : ''}`, style: { '--c': it.c }, onClick: () => { close(); if (locked) openLocked(it.unlock); else navigate(it.path); } },
          h('span', { class: 'card-icon' }, icon(it.icon, 18), locked ? lockBadge() : null),
          h('span', { class: 'drawer-txt' }, h('b', null, it.label), h('span', null, locked ? 'Se débloque bientôt' : it.sub)),
          it.badge ? badges[it.badge] : null,
          icon('chevron', 18, 'chev'));
      })),
    h('div', { class: 'drawer-foot' }, logoMark(18), `Grow · ${VERSION}`),
  ], { label: 'Menu principal' });
}
