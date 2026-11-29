// Réglages d'un objectif de l'accueil, depuis « Modifier » : sommeil (durée et / ou qualité en émojis ou en chiffres),
// nutrition, pas, séances par semaine, routines ; un objectif personnalisé s'ouvre dans son éditeur.

import { h, icon, numInput } from '../core/dom.js';
import { sheet, toast, stepper, segmented, toggle } from '../core/ui.js';
import { state, updateSettings, setDayFields } from '../core/store.js';
import { SLEEP_QUALITY_MODES, SLEEP_EMOJIS, sleepMode, reconcileHabits } from '../core/prefs.js';
import { fmtSleep, parseNum } from '../core/format.js';
import { todayKey } from '../core/date.js';
import { navigate } from '../core/router.js';
import { haptic } from '../core/feedback.js';
import { openNutritionSetup } from './nutrition-setup.js';
import { habitsEditor } from './prefs-ui.js';

/** Objectifs intégrés qui ont des réglages (les personnalisés en ont toujours). */
const WITH_SETTINGS = ['sleep', 'nutrition', 'steps', 'training', 'routines'];
export const hasObjectiveSettings = (id) => WITH_SETTINGS.includes(id) || String(id).startsWith('cw_');

/** Choix pour le sommeil : durée (oui / non) et qualité (émojis, chiffres, aucune). Réutilisé dans l'onboarding. */
export function sleepPicker({ value, onChange }) {
  let cur = { ...value };
  const wrap = h('div', { class: 'sleep-picker' });
  const draw = () => wrap.replaceChildren(
    h('div', { class: 'ed-line' }, h('span', null, 'Durée de la nuit'), toggle(cur.duration, (v) => {
      if (!v && cur.quality === 'none') {
        toast('Garde au moins la durée ou la qualité');
        draw();
        return;
      }
      cur = { ...cur, duration: v };
      onChange(cur);
    }, 'Durée de la nuit')),
    h('div', { class: 'field-label' }, 'Qualité de la nuit'),
    segmented(SLEEP_QUALITY_MODES, cur.quality, (q) => {
      cur = { ...cur, quality: q, duration: q === 'none' ? true : cur.duration };
      haptic();
      draw();
      onChange(cur);
    }),
    h('div', { class: 'rb-hint sleep-picker-hint' }, cur.quality === 'emoji' ? `${SLEEP_EMOJIS.slice(1).join(' ')}  comme pour l’humeur` : cur.quality === 'number' ? 'Une note de 1 à 5' : 'Juste la durée'));
  draw();
  return wrap;
}

function openSleepSettings(onDone) {
  let value = sleepMode(state.settings);
  let target = state.settings.goals.sleepMin || 480;
  sheet((close) => [
    sleepPicker({ value, onChange: (v) => { value = v; } }),
    h('div', { class: 'ed-line' }, h('span', null, 'Durée visée'),
      stepper({ value: target, step: 15, min: 240, max: 720, format: fmtSleep, onChange: (v) => { target = v; } })),
    h('button', { class: 'btn primary block', onClick: () => {
      updateSettings({ sleep: value, goals: { sleepMin: target } });
      haptic();
      close();
      onDone?.();
    } }, icon('check', 18), 'Enregistrer'),
  ], { title: 'Ton sommeil' });
}

function openNumberSettings({ title, label, key, unit, step, min, max, format = String }, onDone) {
  let value = state.settings.goals[key];
  sheet((close) => {
    const control = step
      ? stepper({ value: value || min, step, min, max, format, onChange: (v) => { value = v; } })
      : numInput({ value: value != null ? String(value) : '', placeholder: '–', label, onInput: (e) => { const v = parseNum(e.target.value); value = v == null ? null : Math.round(v); } });
    return [
      h('div', { class: 'ed-line' }, h('span', null, label), step ? control : h('div', { class: 'with-unit nut-target' }, control, h('span', { class: 'unit' }, unit))),
      h('button', { class: 'btn primary block', onClick: () => {
        updateSettings({ goals: { [key]: value } });
        haptic();
        close();
        onDone?.();
      } }, icon('check', 18), 'Enregistrer'),
    ];
  }, { title });
}

function openRoutinesSettings(onDone) {
  sheet(() => [
    habitsEditor({
      value: state.settings.habits || [],
      onChange: (habits) => {
        updateSettings({ habits });
        const fix = reconcileHabits(state.days.get(todayKey()), habits);
        if (fix) setDayFields(todayKey(), fix);
      },
    }),
  ], { title: 'Mes routines', onClose: () => onDone?.() });
}

/** Ouvre les réglages d'un objectif. onDone : après un changement (l'accueil se redessine). */
export function openObjectiveSettings(id, { onDone } = {}) {
  if (String(id).startsWith('cw_')) return navigate(`/widgets/${id}`);
  if (id === 'sleep') return openSleepSettings(onDone);
  if (id === 'nutrition') return openNutritionSetup({ onDone });
  if (id === 'steps') return openNumberSettings({ title: 'Tes pas', label: 'Pas par jour', key: 'steps', unit: 'pas' }, onDone);
  if (id === 'training') {
    return openNumberSettings({ title: 'Ton entraînement', label: 'Séances minimum par semaine', key: 'minSessions', step: 1, min: 1, max: 7 }, onDone);
  }
  if (id === 'routines') return openRoutinesSettings(onDone);
  return null;
}
