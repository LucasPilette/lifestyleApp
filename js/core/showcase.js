// Vitrine du profil : ce que l'utilisateur choisit de montrer à ses amis (sa plante, certains objectifs du jour,
// certaines cibles). Rien par défaut. Calculée sur le téléphone puis envoyée au serveur (colonne profiles.showcase).
// Pur : testable sous Node.

import { allWidgets, cleanWidgets, customSummary, nutritionMode, sleepMode, SLEEP_EMOJIS } from './prefs.js';
import { MOODS } from './metrics.js';
import { dateKey, agoLabel } from './date.js';
import { evaluateGoal } from './goals.js';
import { fmtNum, fmtSleep } from './format.js';

/**
 * Ce qui a été noté aujourd'hui pour un objectif (null si rien) ; l'entraînement montre la dernière séance.
 * `d` : journée du jour ; `def` : définition (objectif personnalisé).
 */
export function todayValue(id, d = {}, { settings = {}, sessions = [], today, def = null } = {}) {
  if (id === 'training') {
    const last = [...sessions].sort((a, b) => b.startedAt - a.startedAt)[0];
    return last ? `${last.name || 'Séance'} · ${agoLabel(dateKey(new Date(last.startedAt)), today).replace("'", '’')}` : null;
  }
  if (id === 'sleep') {
    const s = sleepMode(settings);
    const parts = [
      s.duration && d.sleepMin != null ? fmtSleep(d.sleepMin) : '',
      s.quality !== 'none' && d.sleepQ ? (s.quality === 'emoji' ? SLEEP_EMOJIS[d.sleepQ] : `${d.sleepQ}/5`) : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : null;
  }
  if (id === 'mood') return d.mood ? `${MOODS[d.mood].emoji} ${MOODS[d.mood].label}` : null;
  if (id === 'weight') return d.weight != null ? `${fmtNum(d.weight, 1)} kg` : null;
  if (id === 'steps') return d.steps != null ? `${fmtNum(d.steps)} pas` : null;
  if (id === 'routines') return d.habits?.length ? `${d.habits.length}/${d.habitsTotal || d.habits.length} faites` : null;
  if (id === 'nutrition') {
    const n = nutritionMode(settings);
    if (n.mode === 'quality') return d.foodQ ? `${d.foodQ}/5` : null;
    if (n.mode === 'check') return d.ateWell ? 'Bien mangé ✓' : null;
    const parts = ['kcal', ...n.macros].filter((f) => d[f] != null).map((f) => (f === 'kcal' ? `${fmtNum(d.kcal)} kcal` : `${fmtNum(d[f])} g`));
    return parts.length ? parts.join(' · ') : null;
  }
  return def ? customSummary(def, d.custom?.[id]) : null;
}

const clip = (s, n) => String(s ?? '').slice(0, n);

/**
 * @param {object} settings réglages (settings.showcase = { plant: bool, widgets: [ids], goals: [clés] })
 * @param {{ days: Map, sessions?: object[], exercises?: Map, today: string, g?: object }} ctx g = growth() du jour
 * @returns {object|null} { plant?: { stage, days }, objectives?: [{ label, emoji, icon, value }], targets?: [...] }
 */
export function showcaseOf(settings = {}, { days = new Map(), sessions = [], exercises = new Map(), today, g = null } = {}) {
  const sc = settings.showcase || {};
  const customs = settings.customWidgets || [];
  const shown = cleanWidgets(settings.widgets, customs);
  const defs = allWidgets(customs);
  const custom = Object.fromEntries(customs.map((c) => [c.id, c]));
  const out = {};
  if (sc.plant && g) out.plant = { stage: g.stage.id, days: g.streak };

  // Objectifs du jour : ce qui a été noté aujourd'hui (l'entraînement : la dernière séance)
  const ids = (sc.widgets || []).filter((id) => shown.includes(id)).slice(0, 8);
  if (ids.length) {
    const d0 = days.get(today) || {};
    out.date = today;
    out.objectives = ids.map((id) => {
      const d = defs[id];
      const value = todayValue(id, d0, { settings, sessions, today, def: custom[id] || null });
      return { label: clip(d.label, 30), emoji: d.emoji || null, icon: d.custom ? null : d.icon, value: clip(value || 'Pas encore noté', 60), empty: !value };
    });
  }

  // Cibles (progression) : valeur actuelle, cible, avancement
  const keys = (sc.goals || []).filter((k) => (settings.goalList || []).includes(k)).slice(0, 8);
  if (keys.length) {
    const ctx = { days, sessions, exercises, today, custom: customs };
    const targets = keys.map((k) => evaluateGoal(k, settings.objectives?.[k], ctx))
      .filter((r) => r.def.kind !== 'unknown' && r.status !== 'unset')
      .map((r) => ({
        label: clip(r.def.label, 40),
        value: clip(r.value != null ? r.def.fmt(r.value) : '–', 24),
        target: clip(`${r.dir === 'max' ? '≤ ' : ''}${r.def.fmt(r.cfg.target)}`, 24),
        pct: Math.round(Math.max(0, Math.min(1, r.progress || 0)) * 100),
        met: r.status === 'met',
      }));
    if (targets.length) out.targets = targets;
  }
  return Object.keys(out).length ? out : null;
}
