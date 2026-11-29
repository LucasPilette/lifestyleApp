// Vitrine du profil : ce que l'utilisateur choisit de montrer à ses amis (sa plante, certains objectifs du jour,
// certaines cibles). Rien par défaut. Calculée sur le téléphone puis envoyée au serveur (colonne profiles.showcase).
// Pur : testable sous Node.

import { allWidgets, cleanWidgets } from './prefs.js';
import { dayChecklist, weekTraining } from './metrics.js';
import { addDays, dateKey } from './date.js';
import { evaluateGoal } from './goals.js';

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

  // Objectifs du jour : régularité sur les 7 derniers jours (séances : celles de la semaine)
  const ids = (sc.widgets || []).filter((id) => shown.includes(id)).slice(0, 8);
  if (ids.length) {
    out.objectives = ids.map((id) => {
      const d = defs[id];
      let value;
      if (id === 'training') {
        const wk = weekTraining(sessions.map((s) => dateKey(new Date(s.startedAt))), today, settings.goals?.minSessions || 3);
        value = `${wk.count} séance${wk.count > 1 ? 's' : ''} cette semaine`;
      } else {
        let n = 0;
        for (let i = 0; i < 7; i++) if (dayChecklist(days, addDays(today, -i), [id], custom).perfect) n++;
        value = `${n}/7 jours`;
      }
      return { label: clip(d.label, 30), emoji: d.emoji || null, icon: d.custom ? null : d.icon, value };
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
