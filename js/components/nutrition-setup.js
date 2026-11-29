// Personnalisation de l'objectif « Nutrition » : calories (avec ou sans protéines, glucides, lipides, au choix),
// qualité des repas (note de 1 à 5) ou simple oui / non. Utilisé à l'ajout de l'objectif, depuis l'accueil
// (« Personnaliser ») et dans l'onboarding.

import { h, icon, numInput } from '../core/dom.js';
import { sheet } from '../core/ui.js';
import { state, updateSettings } from '../core/store.js';
import { NUTRITION_MODES, MACROS, FOOD_QUALITY, nutritionMode } from '../core/prefs.js';
import { parseNum } from '../core/format.js';
import { haptic } from '../core/feedback.js';

const UNITS = { kcal: 'kcal', prot: 'g', carbs: 'g', fat: 'g' };
const LABELS = { kcal: 'Calories', ...MACROS };

/**
 * Choix du mode et des macros (sans cibles). value = { mode, macros } ; onChange(value) à chaque choix.
 * Réutilisé tel quel dans l'onboarding.
 */
export function nutritionPicker({ value, onChange }) {
  let cur = { mode: value.mode, macros: [...(value.macros || [])] };
  const wrap = h('div', { class: 'nut-picker' });
  const draw = () => {
    wrap.replaceChildren(
      h('div', { class: 'nut-modes', role: 'radiogroup', 'aria-label': 'Comment suivre ta nutrition' }, Object.entries(NUTRITION_MODES).map(([id, m]) =>
        h('button', {
          class: `nut-mode ${cur.mode === id ? 'sel' : ''}`, role: 'radio', 'aria-checked': String(cur.mode === id),
          onClick: () => { cur = { mode: id, macros: id === 'kcal' ? (cur.macros.length || cur.mode === 'kcal' ? cur.macros : ['prot']) : [] }; haptic(); draw(); onChange(cur); },
        },
          h('span', { class: 'nut-mode-ic' }, id === 'kcal' ? '🔥' : id === 'quality' ? FOOD_QUALITY[4].emoji : '✅'),
          h('span', { class: 'nut-mode-txt' }, h('b', null, m.label), h('span', null, m.sub))))),
      cur.mode === 'kcal'
        ? h('div', { class: 'nut-macros' },
          h('span', { class: 'nut-macros-label' }, 'Macronutriments à noter (facultatif)'),
          h('div', { class: 'nut-chips' }, Object.entries(MACROS).map(([m, label]) => h('button', {
            class: `chip ${cur.macros.includes(m) ? 'on' : ''}`, 'aria-pressed': String(cur.macros.includes(m)),
            onClick: () => {
              cur = { ...cur, macros: Object.keys(MACROS).filter((x) => (x === m ? !cur.macros.includes(m) : cur.macros.includes(x))) };
              haptic();
              draw();
              onChange(cur);
            },
          }, cur.macros.includes(m) ? icon('check', 13) : icon('plus', 13), label))))
        : '');
  };
  draw();
  return wrap;
}

/**
 * Feuille de personnalisation (mode, macros, cibles du jour). onDone() après enregistrement.
 * adding : ajout de l'objectif (bouton « Ajouter à l'accueil »).
 */
export function openNutritionSetup({ adding = false, onDone } = {}) {
  let value = nutritionMode(state.settings);
  const goals = { ...state.settings.goals };
  sheet((close) => {
    const targets = h('div', { class: 'nut-targets' });
    const drawTargets = () => {
      if (value.mode !== 'kcal') {
        targets.replaceChildren();
        return;
      }
      targets.replaceChildren(
        h('div', { class: 'field-label' }, 'Objectifs du jour (facultatifs)'),
        h('div', { class: 'mf-grid' }, ['kcal', ...value.macros].map((f) => {
          const input = numInput({
            value: goals[f] != null ? String(goals[f]) : '', placeholder: '–', label: LABELS[f],
            onInput: (e) => { const v = parseNum(e.target.value); goals[f] = v == null ? null : Math.round(v); },
          });
          return h('div', { class: 'ob-field' }, h('span', { class: 'ob-field-label' }, LABELS[f]), h('div', { class: 'with-unit' }, input, h('span', { class: 'unit' }, UNITS[f])));
        })));
    };
    drawTargets();
    return [
      h('p', { class: 'sheet-text' }, 'Comment veux-tu suivre ce que tu manges ? Tu pourras changer d’avis quand tu veux.'),
      nutritionPicker({ value, onChange: (v) => { value = v; drawTargets(); } }),
      targets,
      h('button', { class: 'btn primary block', onClick: () => {
        updateSettings({ nutrition: value, goals: { kcal: goals.kcal ?? null, prot: goals.prot ?? null, carbs: goals.carbs ?? null, fat: goals.fat ?? null } });
        haptic();
        close();
        onDone?.();
      } }, icon('check', 18), adding ? 'Ajouter à l’accueil' : 'Enregistrer'),
    ];
  }, { title: 'Ta nutrition', cls: 'nut-sheet' });
}
