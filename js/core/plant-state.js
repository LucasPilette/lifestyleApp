// Plante de l'utilisateur : croissance calculée avec ses critères (widgets qui arrosent) et ses séances.

import { state, doneSessions, updateMeta } from './store.js';
import { dateKey, todayKey } from './date.js';
import { flameRules } from './prefs.js';
import { growth, rescueOffer } from './growth.js';

/** Options de growth() d'après les réglages (settings.flame = ce qui arrose la graine). */
export function growthOptions() {
  const rules = flameRules(state.settings);
  return {
    sessionDates: doneSessions().map((s) => dateKey(new Date(s.startedAt))),
    minSessions: state.settings.goals.minSessions || 3,
    graceUntil: state.meta.createdAt ? dateKey(new Date(state.meta.createdAt)) : null,
    items: rules.items,
    weekly: rules.weekly,
    custom: rules.custom,
    fertilizer: state.meta.starterFertilizer || 0, // engrais offerts à la création du compte
    rescues: state.meta.rescues || {}, // engrais utilisés (ou refusés) pour rattraper un oubli
    manualFrom: state.meta.rescueFrom || null, // depuis quand l'engrais se propose au lieu de s'utiliser tout seul
  };
}

export const myGrowth = (today = todayKey()) => growth(state.days, today, growthOptions());

/** Oubli que l'engrais peut rattraper (voir growth.rescueOffer), ou null. */
export const myRescueOffer = (today = todayKey()) => rescueOffer(state.days, today, growthOptions());

/** Enregistre la décision : { clé de l'oubli: 'use' | 'skip' }. */
export function decideRescue(decisions) {
  return updateMeta({ rescues: { ...(state.meta.rescues || {}), ...decisions } });
}
