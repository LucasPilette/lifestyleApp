// Bilan de la semaine : les 7 jours (arrosés ou non), la croissance de la plante, les séances et les moyennes.
// Ouvert le dimanche soir (ou au retour en début de semaine), depuis la fiche de la plante et la notification.

import { h, icon } from '../core/dom.js';
import { sheet } from '../core/ui.js';
import { state, doneSessions } from '../core/store.js';
import { todayKey, addDays, weekStart, formatShort, formatWeekday, dateKey } from '../core/date.js';
import { growthOptions, myGrowth } from '../core/plant-state.js';
import { weekRecap, recapWeek } from '../core/recap.js';
import { recapCard } from '../core/share.js';
import { sessionRecords } from '../core/training.js';
import { cleanWidgets } from '../core/prefs.js';
import { fmtNum, fmtSleep } from '../core/format.js';
import { daysLabel } from '../core/growth.js';
import { plantArt } from './plant.js';
import { openSendToSheet } from './share-sheet.js';

/** Bilan de la semaine qui commence le lundi `ws`. */
export function buildRecap(ws, g = myGrowth()) {
  const today = todayKey();
  const opts = growthOptions();
  const end = addDays(ws, 6);
  const bw = state.settings.bodyweight;
  const recordDates = [];
  // Records battus pendant la semaine (une date par record)
  for (const s of doneSessions()) {
    const k = dateKey(new Date(s.startedAt));
    if (k < ws || k > end) continue;
    for (let n = sessionRecords(s, state.sessions, state.exercises, bw).length; n > 0; n--) recordDates.push(s.startedAt);
  }
  return weekRecap(g, ws, {
    days: state.days, today, sessionDates: opts.sessionDates, minSessions: opts.minSessions, weekly: opts.weekly,
    widgets: cleanWidgets(state.settings.widgets, state.settings.customWidgets), recordDates,
  });
}

const DAY_TITLES = { w: 'arrosé', s: 'rattrapé par un engrais', m: 'oublié', f: 'à venir', n: 'avant tes débuts' };

/** Les 7 jours de la semaine en pastilles (lettre du jour dessous). */
export function weekDots(week, ws) {
  return h('div', { class: 'recap-days' }, week.map((d, i) => {
    const k = addDays(ws, i);
    return h('div', { class: `recap-day d-${d}`, title: DAY_TITLES[d] },
      h('span', { class: 'recap-dot' }, d === 'w' ? icon('drop', 15) : d === 's' ? icon('fertilizer', 15) : ''),
      h('span', { class: 'recap-letter' }, formatWeekday(k).slice(0, 1).toUpperCase()));
  }));
}

const tile = (emoji, value, label) => h('div', { class: 'recap-tile' }, h('span', { class: 'recap-tile-emoji' }, emoji), h('b', null, value), h('span', null, label));

/** Ouvre le bilan (par défaut : la semaine qui vient de se terminer, ou celle en cours le dimanche soir). */
export function openRecap(ws = recapWeek(todayKey(), new Date().getHours())) {
  const today = todayKey();
  const g = myGrowth(today);
  let first = today;
  for (const k of g.trail.keys()) if (k < first) first = k;
  const minWs = weekStart(first);
  const curWs = weekStart(today);
  let cur = ws < minWs ? minWs : ws > curWs ? curWs : ws;

  sheet(() => {
    const box = h('div', { class: 'recap' });
    const render = () => {
      const r = buildRecap(cur, g);
      const label = cur === curWs ? 'Cette semaine' : cur === addDays(curWs, -7) ? 'La semaine dernière' : `Du ${formatShort(cur)} au ${formatShort(r.end)}`;
      const nav = h('div', { class: 'recap-nav' },
        h('button', { class: 'icon-btn', 'aria-label': 'Semaine précédente', disabled: cur <= minWs, onClick: () => { cur = addDays(cur, -7); render(); } }, icon('back', 18)),
        h('span', null, label),
        h('button', { class: 'icon-btn', 'aria-label': 'Semaine suivante', disabled: cur >= curWs, onClick: () => { cur = addDays(cur, 7); render(); } }, icon('chevron', 18)));
      const tiles = [
        tile('💧', `${r.watered}/${r.complete ? 7 : Math.max(r.counted, r.watered)}`, 'jours arrosés'),
        tile(r.grew >= 0 ? '🌱' : '🍂', r.grew >= 0 ? `+${r.grew}` : String(r.grew), 'jours de croissance'),
      ];
      if (r.weekly || r.sessions) tiles.push(tile('💪', r.weekly ? `${r.sessions}/${r.minSessions}` : String(r.sessions), `séance${r.sessions > 1 ? 's' : ''}`));
      if (r.records) tiles.push(tile('👑', String(r.records), `record${r.records > 1 ? 's' : ''}`));
      if (r.sleep != null) tiles.push(tile('🌙', fmtSleep(Math.round(r.sleep)), 'de sommeil en moyenne'));
      if (r.steps != null) tiles.push(tile('👟', fmtNum(Math.round(r.steps)), 'pas par jour'));
      if (r.mood != null) tiles.push(tile('🙂', `${fmtNum(r.mood, 1)}/5`, 'humeur moyenne'));
      if (r.weightDelta != null) tiles.push(tile('⚖️', `${r.weightDelta > 0 ? '+' : ''}${fmtNum(r.weightDelta, 1)} kg`, 'sur la semaine'));
      if (r.saved) tiles.push(tile('🌾', String(r.saved), `engrais utilisé${r.saved > 1 ? 's' : ''}`));
      box.replaceChildren(
        nav,
        h('div', { class: 'recap-hero' },
          plantArt(r.to.id, { size: 118 }),
          h('div', { class: 'recap-hero-txt' }, h('h3', null, r.title), h('p', null, r.text),
            h('span', { class: 'faint' }, `${r.to.name} · ${daysLabel(r.after)} de croissance`))),
        weekDots(r.week, cur),
        h('div', { class: 'recap-tiles' }, tiles),
        h('button', { class: 'btn primary block', onClick: () => openSendToSheet(recapCard(r), { title: 'Partager mon bilan' }) }, icon('share', 18), 'Partager mon bilan'));
    };
    render();
    return box;
  }, { title: 'Bilan de la semaine', cls: 'recap-sheet' });
}
