// Grow : la graine qui pousse. Chaque journée réussie (les critères choisis par l'utilisateur) l'arrose et la fait
// grandir d'un jour, de la graine à l'arbre-monde. Pur : testable sous Node.

import { addDays, weekStart } from './date.js';
import { dayChecklist, weekSessionCounts, DEFAULT_DAILY } from './metrics.js';

/** Stades de la plante : `min` = jours de croissance pour l'atteindre. */
export const STAGES = [
  { id: 'seed', name: 'Graine', min: 0, emoji: '🌰', ta: 'ta graine', sa: 'sa graine', une: 'une graine' },
  { id: 'sprout', name: 'Pousse', min: 7, emoji: '🌱', ta: 'ta pousse', sa: 'sa pousse', une: 'une pousse' },
  { id: 'shrub', name: 'Arbuste', min: 30, emoji: '🌿', ta: 'ton arbuste', sa: 'son arbuste', une: 'un arbuste' },
  { id: 'tree', name: 'Arbre', min: 90, emoji: '🌲', ta: 'ton arbre', sa: 'son arbre', une: 'un arbre' },
  { id: 'oak', name: 'Chêne', min: 180, emoji: '🌳', ta: 'ton chêne', sa: 'son chêne', une: 'un chêne' },
  { id: 'world', name: 'Arbre-monde', min: 365, emoji: '🌍', ta: 'ton arbre-monde', sa: 'son arbre-monde', une: 'un arbre-monde' },
];

/** Un engrais tous les 7 jours arrosés d'une même série, 3 en réserve au plus. */
export const FERTILIZER_EVERY = 7;
export const FERTILIZER_MAX = 3;
/** Retour en force : après une perte de stade, 3 jours arrosés d'affilée redonnent un engrais. */
export const COMEBACK_DAYS = 3;

/** Indice du stade atteint avec `streak` jours de croissance. */
export function stageIndex(streak = 0) {
  let i = 0;
  while (i + 1 < STAGES.length && streak >= STAGES[i + 1].min) i++;
  return i;
}
export const stageOf = (streak) => STAGES[stageIndex(streak)];

/** « 12 jours », « 1 jour ». */
export const daysLabel = (n) => `${n} jour${n > 1 ? 's' : ''}`;

/**
 * Croissance de la plante, rejouée jour après jour depuis le premier jour renseigné (3 ans au plus).
 * - Jour arrosé (parfait selon les critères) : +1 jour. Tous les 7 jours arrosés de la série : +1 engrais (3 au plus).
 * - Jour oublié : un engrais peut le rattraper (la série continue, sans compter ce jour) ;
 *   sans engrais, la plante perd un stade et repart du début de celui-ci (un arbre-monde redevient un chêne
 *   de 180 jours, une pousse redevient une graine).
 * - Semaine terminée sous le minimum de séances (si les séances comptent) : pareil, un engrais peut la rattraper.
 * - L'engrais : utilisé tout seul pour les oublis d'avant `manualFrom` (anciennes versions de l'app) ; ensuite,
 *   c'est l'utilisateur qui décide (`rescues` : { jour | 'w' + lundi de la semaine : 'use' | 'skip' }).
 *   Tant qu'il n'a rien décidé, l'oubli compte comme une perte de stade et figure dans `pending` (voir rescueOffer).
 * - Aujourd'hui (pas encore fini), la semaine en cours et la semaine de démarrage (graceUntil) ne sont jamais pénalisés.
 * - Sans critère quotidien, chaque jour depuis le démarrage est arrosé : seule la règle des séances compte.
 * - Retour en force : après une perte de stade, 3 jours arrosés d'affilée offrent un engrais (réserve permettant).
 * - `fertilizer` : engrais offerts au départ (2 à la création d'un compte), dans la limite de la réserve.
 */
export function growth(days, today, { sessionDates = [], minSessions = 3, graceUntil = null, items = DEFAULT_DAILY, weekly = true, custom = {}, fertilizer: gift = 0, rescues = {}, manualFrom = null } = {}) {
  const counts = weekSessionCounts(sessionDates);
  const graceWeek = graceUntil ? weekStart(graceUntil) : null;
  const curWeek = weekStart(today);
  const isWatered = (k) => (items.length ? dayChecklist(days, k, items, custom).perfect : weekly && !!graceUntil && k >= graceUntil);
  const weekFailed = (ws) => weekly && ws < curWeek && !(graceWeek && ws <= graceWeek) && (counts.get(ws) || 0) < minSessions;

  // Premier jour à rejouer : premier jour renseigné, première séance ou démarrage de l'app.
  let start = today;
  for (const k of days.keys()) if (k < start) start = k;
  for (const k of sessionDates) if (k < start) start = k;
  if (graceUntil && graceUntil < start) start = graceUntil;
  const limit = addDays(today, -1100);
  if (start < limit) start = limit;

  let streak = 0;
  let run = 0; // jours arrosés de la série en cours (les jours rattrapés ne comptent pas)
  let fertilizer = Math.max(0, Math.min(FERTILIZER_MAX, Math.round(gift) || 0));
  let best = 0;
  let wilted = null; // dernier jour où la plante a perdu un stade
  let fall = null; // { day, from, to } : stades avant / après la dernière perte
  let earnedAt = null; // dernier engrais gagné
  let comeback = false; // une perte de stade attend son retour en force
  let comebackAt = null; // dernier retour en force (engrais offert)
  const watered = new Set();
  const saved = new Set(); // jours rattrapés par un engrais
  const savedWeeks = new Set(); // semaines (lundi) rattrapées par un engrais
  const pending = []; // oublis qu'un engrais pourrait rattraper, en attente de la décision de l'utilisateur
  const trail = new Map(); // jours de croissance à la fin de chaque jour rejoué (bilan de la semaine)

  const water = (k) => {
    watered.add(k);
    streak++;
    run++;
    if (run % FERTILIZER_EVERY === 0 && fertilizer < FERTILIZER_MAX) {
      fertilizer++;
      earnedAt = k;
    }
    if (comeback && run === COMEBACK_DAYS) {
      comeback = false;
      if (fertilizer < FERTILIZER_MAX) {
        fertilizer++;
        comebackAt = k;
      }
    }
    if (streak > best) best = streak;
  };
  const miss = (k, week = false) => {
    if (streak === 0) return; // rien à protéger
    const key = week ? `w${k}` : k;
    // Oubli constaté à partir de manualFrom (une semaine : le lundi qui suit) : l'utilisateur choisit.
    const manual = !!manualFrom && (week ? addDays(k, 7) : k) >= manualFrom;
    const choice = rescues[key];
    if (fertilizer > 0 && (!manual || choice === 'use')) {
      fertilizer--;
      (week ? savedWeeks : saved).add(k);
      return;
    }
    if (manual && fertilizer > 0 && choice !== 'skip') pending.push({ key, day: k, week, from: streak });
    // Pas d'engrais (ou pas utilisé) : un stade en moins (pas de retour à zéro, sauf pour une graine).
    const i = stageIndex(streak);
    fall = { day: k, from: STAGES[i].id, to: STAGES[Math.max(0, i - 1)].id };
    streak = i > 0 ? STAGES[i - 1].min : 0;
    run = 0;
    wilted = k;
    comeback = true;
  };
  // Le lundi, bilan de la semaine qui vient de se terminer.
  const weekCheck = (k) => {
    if (k === start || k !== weekStart(k)) return;
    const ws = weekStart(addDays(k, -1));
    if (weekFailed(ws)) miss(ws, true);
  };

  for (let k = start; k < today; k = addDays(k, 1)) {
    weekCheck(k);
    if (isWatered(k)) water(k);
    else miss(k);
    trail.set(k, streak);
  }
  weekCheck(today);
  const todayDone = isWatered(today);
  if (todayDone) water(today);
  trail.set(today, streak);

  const index = stageIndex(streak);
  const stage = STAGES[index];
  const next = STAGES[index + 1] || null;
  return {
    streak, stage, index, next,
    toNext: next ? next.min - streak : 0,
    progress: next ? (streak - stage.min) / (next.min - stage.min) : 1,
    fertilizer, best, bestStage: stageOf(best),
    watered, saved, savedWeeks, wilted, fall, earnedAt, comebackAt, todayDone, trail, pending,
    // Retour en force en cours : jours arrosés d'affilée qu'il reste pour gagner l'engrais (null sinon)
    comebackIn: comeback ? COMEBACK_DAYS - run : null,
    // Prochain engrais : dans combien de jours arrosés (null si la réserve est pleine)
    nextFertilizer: fertilizer >= FERTILIZER_MAX ? null : FERTILIZER_EVERY - (run % FERTILIZER_EVERY),
  };
}

/**
 * Oublis en attente (perte de stade qu'un engrais peut rattraper) : ce que donnerait l'engrais.
 * null s'il n'y a rien à décider. Sinon :
 *   before / after : growth() sans et avec les engrais ; used : engrais réellement utilisés ;
 *   decisions : à enregistrer si l'utilisateur accepte ({ clé: 'use' | 'skip' }) ; skip : s'il refuse ;
 *   worth : l'engrais change quelque chose (sinon inutile de le proposer : mieux vaut le garder).
 */
export function rescueOffer(days, today, opts = {}) {
  const before = growth(days, today, opts);
  if (!before.pending.length) return null;
  const tryAll = { ...(opts.rescues || {}) };
  for (const p of before.pending) tryAll[p.key] = 'use';
  const after = growth(days, today, { ...opts, rescues: tryAll });
  const rescued = (p) => (p.week ? after.savedWeeks : after.saved).has(p.day);
  const decisions = Object.fromEntries(before.pending.map((p) => [p.key, rescued(p) ? 'use' : 'skip']));
  const skip = Object.fromEntries(before.pending.map((p) => [p.key, 'skip']));
  return {
    before, after, pending: before.pending, used: before.pending.filter(rescued).length,
    decisions, skip, worth: after.streak > before.streak,
  };
}
