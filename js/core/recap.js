// Bilan de la semaine (lundi → dimanche) : jours arrosés, croissance de la plante, séances, moyennes, records.
// Pur : se calcule à partir de growth() (et de son « trail », jours de croissance à la fin de chaque jour).

import { addDays, weekStart, keysBetween } from './date.js';
import { STAGES, stageIndex, daysLabel } from './growth.js';
import { avgBetween } from './metrics.js';

/** Semaine présentée d'office : la semaine en cours le dimanche à partir de 18 h, sinon la précédente. */
export function recapWeek(today, hour = 12) {
  const ws = weekStart(today);
  return today === addDays(ws, 6) && hour >= 18 ? ws : addDays(ws, -7);
}

/**
 * @param {object} g growth() calculé aujourd'hui (watered, saved, savedWeeks, trail)
 * @param {string} ws lundi de la semaine
 * @param {object} o days (Map), today, sessionDates, minSessions, weekly (les séances arrosent),
 *   widgets (affichés, pour les moyennes), recordDates (horodatages des records battus)
 * Jours : 'w' arrosé, 's' rattrapé par un engrais, 'm' oublié, 'f' à venir (ou aujourd'hui pas encore arrosé),
 * 'n' avant le début du suivi.
 */
export function weekRecap(g, ws, { days = new Map(), today, sessionDates = [], minSessions = 3, weekly = false, widgets = [], recordDates = [] } = {}) {
  const end = addDays(ws, 6);
  const keys = keysBetween(ws, end);
  let first = null;
  for (const k of g.trail.keys()) if (!first || k < first) first = k;
  const week = keys.map((k) => {
    if (k > today) return 'f';
    if (g.watered.has(k)) return 'w';
    if (g.saved.has(k)) return 's';
    if (k === today) return 'f';
    if (!first || k < first) return 'n';
    return 'm';
  });
  const complete = end < today;
  const last = complete ? end : today;
  const count = (x) => week.filter((d) => d === x).length;
  const watered = count('w');
  const counted = week.filter((d) => d === 'w' || d === 's' || d === 'm').length;
  const before = g.trail.get(addDays(ws, -1)) ?? 0;
  const after = g.trail.get(last) ?? before;
  const from = STAGES[stageIndex(before)];
  const to = STAGES[stageIndex(after)];
  const sessions = sessionDates.filter((k) => k >= ws && k <= end).length;

  const has = (w) => widgets.includes(w);
  const avg = (field) => avgBetween(days, field, ws, last).avg;
  const weights = keys.filter((k) => k <= last).map((k) => days.get(k)?.weight).filter((v) => v != null);
  const startMs = new Date(`${ws}T00:00:00`).getTime();
  const endMs = new Date(`${addDays(end, 1)}T00:00:00`).getTime();

  const r = {
    ws, end, week, complete,
    watered, saved: count('s') + (g.savedWeeks.has(ws) ? 1 : 0), missed: count('m'), counted,
    before, after, grew: after - before, from, to,
    stageUp: stageIndex(after) > stageIndex(before),
    fell: stageIndex(after) < stageIndex(before) || (after < before && after === 0),
    sessions, minSessions, weekly,
    sleep: has('sleep') ? avg('sleepMin') : null,
    steps: has('steps') ? avg('steps') : null,
    mood: has('mood') ? avg('mood') : null,
    kcal: has('nutrition') ? avg('kcal') : null,
    weightDelta: has('weight') && weights.length >= 2 ? Math.round((weights[weights.length - 1] - weights[0]) * 10) / 10 : null,
    records: recordDates.filter((t) => t >= startMs && t < endMs).length,
  };
  r.title = recapTitle(r);
  r.text = recapText(r);
  return r;
}

function recapTitle(r) {
  if (r.watered === 7) return 'Semaine parfaite 🌟';
  if (r.fell) return 'Une semaine plus difficile';
  if (r.watered >= 5) return 'Belle semaine 💧';
  if (r.watered >= 3) return 'Ça pousse 🌱';
  if (r.watered > 0) return 'Chaque goutte compte';
  return r.complete ? 'Une semaine au repos' : 'La semaine commence';
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

function recapText(r) {
  if (r.stageUp) return `${cap(r.from.ta)} est ${r.from.ta.startsWith('ta ') ? 'devenue' : 'devenu'} ${r.to.une} cette semaine 🎉`;
  if (r.fell && r.from === r.to) return 'Ta graine a perdu ses jours de croissance. Trois jours arrosés d’affilée et un engrais t’attend.';
  if (r.fell) {
    return `${cap(r.from.ta)} est ${r.from.ta.startsWith('ta ') ? 'redevenue' : 'redevenu'} ${r.to.une}. Trois jours arrosés d’affilée et un engrais t’attend.`;
  }
  if (r.grew > 0) return `${cap(r.to.ta)} a pris ${daysLabel(r.grew)} : ${daysLabel(r.after)} de croissance.`;
  if (r.after > 0) return `${cap(r.to.ta)} t’attend, avec ses ${daysLabel(r.after)} de croissance. Une journée réussie suffit pour repartir.`;
  return 'Remplis une journée pour arroser ta graine : elle n’attend que ça.';
}
