// Tableau de bord des statistiques anonymes (administrateur seulement, voir grow_stats dans supabase/schema.sql).

import { h } from '../core/dom.js';
import { sheet } from '../core/ui.js';
import { fmtNum } from '../core/format.js';
import { STAGES } from '../core/growth.js';

const pct = (back, n) => (n ? `${Math.round((back / n) * 100)} %` : '–');

export function openStats(s) {
  const tile = (value, label) => h('div', { class: 'recap-tile' }, h('b', null, value), h('span', null, label));
  const ret = s.retention || {};
  const retRow = (label, r) => h('div', { class: 'row' },
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, label), h('div', { class: 'row-sub' }, r?.n ? `${fmtNum(r.back)} sur ${fmtNum(r.n)} comptes` : 'Pas encore assez de recul')),
    h('span', { class: 'row-end tnum' }, pct(r?.back || 0, r?.n || 0)));
  const stages = s.stages || {};
  sheet(() => [
    h('div', { class: 'recap-tiles' },
      tile(fmtNum(s.active_1 || 0), 'actifs aujourd’hui'),
      tile(fmtNum(s.active_7 || 0), 'actifs sur 7 jours'),
      tile(fmtNum(s.active_30 || 0), 'actifs sur 30 jours'),
      tile(fmtNum(s.accounts || 0), 'comptes'),
      tile(fmtNum(s.secured || 0), 'comptes sécurisés'),
      tile(fmtNum(s.groups || 0), 'groupes')),
    h('div', { class: 'section-title' }, 'Onboarding (30 jours)'),
    h('div', { class: 'list' }, h('div', { class: 'row' },
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `${fmtNum(s.onboarded_30 || 0)} terminés sur ${fmtNum(s.intro_30 || 0)} commencés`)),
      h('span', { class: 'row-end tnum' }, pct(s.onboarded_30 || 0, s.intro_30 || 0)))),
    h('div', { class: 'section-title' }, 'Rétention (revenus au moins une fois après…)'),
    h('div', { class: 'list' }, retRow('1 jour', ret.d1), retRow('7 jours', ret.d7), retRow('30 jours', ret.d30)),
    h('div', { class: 'section-title' }, '7 derniers jours'),
    h('div', { class: 'list' },
      h('div', { class: 'row' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Jours arrosés'), h('div', { class: 'row-sub' }, `par ${fmtNum(s.waterers_7 || 0)} personnes`)), h('span', { class: 'row-end tnum' }, fmtNum(s.watered_7 || 0))),
      h('div', { class: 'row' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Gouttes envoyées')), h('span', { class: 'row-end tnum' }, fmtNum(s.drops_7 || 0)))),
    h('div', { class: 'section-title' }, 'Plantes actives'),
    h('div', { class: 'list' }, STAGES.map((st) => h('div', { class: 'row' },
      h('span', null, st.emoji), h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, st.name)), h('span', { class: 'row-end tnum' }, fmtNum(stages[st.id] || 0))))),
    h('p', { class: 'faint', style: { fontSize: '12.5px', margin: '4px' } }, 'Anonyme : jours d’ouverture et d’arrosage, rien de ce que les utilisateurs notent.'),
  ], { title: 'Statistiques de Grow' });
}
