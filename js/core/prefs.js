// Préférences utilisateur : thèmes, objectifs de vie, widgets de l'accueil, flamme, habitudes.
// Pur (aucun DOM) : testable sous Node.

/** Thèmes (couleurs d'aperçu : fond sombre, fond clair, accent, accent 2). */
export const THEMES = {
  spring: { label: 'Spring', sub: 'Vert citron, énergie santé', dark: '#0e130f', light: '#f3f8ec', accent: '#b8f02a', accent2: '#3fcf6e' },
  summer: { label: 'Summer', sub: 'Rose sakura', dark: '#150f15', light: '#fdf2f6', accent: '#ff5f9e', accent2: '#ffa3c7' },
  fall: { label: 'Fall', sub: 'Rouge couchant', dark: '#0f1119', light: '#fbf3f0', accent: '#ff3b4a', accent2: '#ff7a45' },
  winter: { label: 'Winter', sub: 'Sobre : noir, blanc et bleu', dark: '#08090c', light: '#f3f5f9', accent: '#3d8bff', accent2: '#8cc0ff' },
};
export const THEME_IDS = Object.keys(THEMES);
export const MODES = [['dark', 'Sombre'], ['light', 'Clair'], ['auto', 'Auto']];

/** Widgets de l'accueil (rubriques), dans l'ordre par défaut. */
export const WIDGETS = {
  sleep: { label: 'Sommeil', icon: 'moon', color: 'var(--c-sleep)', short: 'sommeil', desc: 'Durée et qualité de la nuit' },
  mood: { label: 'Humeur', icon: 'smile', color: 'var(--c-mood)', short: 'humeur', desc: 'Comment tu te sens' },
  weight: { label: 'Poids', icon: 'scale', color: 'var(--c-weight)', short: 'poids', desc: 'Pesée, rappel tous les 3 jours' },
  nutrition: { label: 'Nutrition', icon: 'flame', color: 'var(--c-kcal)', short: 'nutrition', desc: 'Calories, macros ou qualité des repas' },
  steps: { label: 'Pas', icon: 'steps', color: 'var(--c-steps)', short: 'pas', desc: 'Pas de la journée' },
  training: { label: 'Entraînement', icon: 'dumbbell', color: 'var(--accent)', short: 'séances', desc: 'Séances de la semaine', weekly: true },
  routines: { label: 'Routines', icon: 'check', color: 'var(--c-routine)', short: 'routines', desc: 'Tes habitudes à cocher' },
};
export const WIDGET_IDS = Object.keys(WIDGETS);

/**
 * Nutrition personnalisable (settings.nutrition = { mode, macros }) :
 * 'kcal' = calories de la journée, avec ou sans macronutriments au choix ; 'quality' = note des repas de 1 à 5 ;
 * 'check' = oui / non. Sans réglage : calories + protéines (comportement historique).
 */
export const NUTRITION_MODES = {
  kcal: { label: 'Calories', sub: 'Le total de la journée, avec ou sans macronutriments' },
  quality: { label: 'Qualité des repas', sub: 'Une note de 1 à 5, sans jugement' },
  check: { label: 'Oui / non', sub: 'Juste : ai-je bien mangé aujourd’hui ?' },
};
export const MACROS = { prot: 'Protéines', carbs: 'Glucides', fat: 'Lipides' };
/** Qualité des repas : une note en chiffres (pas d'émoji, pour ne pas culpabiliser). */
export const FOOD_QUALITY_HINT = 'De 1 (peu équilibré) à 5 (très équilibré)';

/**
 * Sommeil personnalisable (settings.sleep = { duration, quality }) : durée de la nuit (oui / non) et qualité
 * ('emoji' comme l'humeur, 'number' de 1 à 5, ou 'none'). Au moins l'une des deux. Défaut : durée + émojis.
 */
export const SLEEP_QUALITY_MODES = [['emoji', 'Émojis'], ['number', 'Chiffres'], ['none', 'Aucune']];
export const SLEEP_EMOJIS = [null, '😫', '🥱', '😐', '🙂', '😌'];

export function sleepMode(settings = {}) {
  const s = settings.sleep || {};
  const quality = ['emoji', 'number', 'none'].includes(s.quality) ? s.quality : 'emoji';
  const duration = s.duration !== false || quality === 'none';
  return { duration, quality };
}

/** Champs du journal à remplir pour que le sommeil soit « fait ». */
export function sleepFields(s = { duration: true, quality: 'emoji' }) {
  return [...(s.duration ? ['sleepMin'] : []), ...(s.quality !== 'none' ? ['sleepQ'] : [])];
}

/** Réglage nutrition effectif : { mode, macros }. */
export function nutritionMode(settings = {}) {
  const n = settings.nutrition || {};
  const mode = NUTRITION_MODES[n.mode] ? n.mode : 'kcal';
  const macros = mode !== 'kcal' ? [] : Array.isArray(n.macros) ? Object.keys(MACROS).filter((m) => n.macros.includes(m)) : ['prot'];
  return { mode, macros };
}

/** Champs du journal à remplir pour que la nutrition soit « faite ». */
export function nutritionFields(n = { mode: 'kcal', macros: ['prot'] }) {
  if (n.mode === 'quality') return ['foodQ'];
  if (n.mode === 'check') return ['ateWell'];
  return ['kcal', ...(n.macros || [])];
}

/** Objectifs de vie proposés à l'accueil : chacun active des widgets. */
export const FOCUS = [
  { id: 'sport', label: 'Sport', sub: 'Séances, charges, records', icon: 'dumbbell', widgets: ['training'] },
  { id: 'diet', label: 'Diète', sub: 'Calories, protéines, poids', icon: 'flame', widgets: ['nutrition', 'weight'] },
  { id: 'sleep', label: 'Sommeil', sub: 'Mieux dormir, plus régulièrement', icon: 'moon', widgets: ['sleep'] },
  { id: 'wellbeing', label: 'Bien-être', sub: 'Suivre son humeur', icon: 'smile', widgets: ['mood'] },
  { id: 'activity', label: 'Activité', sub: 'Bouger plus au quotidien', icon: 'steps', widgets: ['steps'] },
  { id: 'routines', label: 'Routines', sub: 'Créer de bonnes habitudes', icon: 'check', widgets: ['routines'] },
];

/**
 * Objectifs personnalisés prêts à l'emploi : créés comme widgets personnalisés (modifiables ensuite), avec `preset`.
 * water : arrose la graine par défaut.
 */
export const PRESETS = {
  treatment: { label: 'Traitement', emoji: '💊', desc: 'Ta prise de médicaments : un ou plusieurs traitements', kind: 'checklist', color: '#60a5fa', water: true, items: ['Mon traitement'] },
  water: { label: 'Eau', emoji: '💧', desc: 'Les verres d’eau de la journée', kind: 'number', color: '#22c3d6', water: false, unit: 'verres', target: 8, dir: 'min', step: 1 },
  meditation: { label: 'Méditation', emoji: '🧘', desc: 'Quelques minutes au calme', kind: 'check', color: '#a78bfa', water: true },
  reading: { label: 'Lecture', emoji: '📖', desc: 'Lire un peu chaque jour', kind: 'check', color: '#fbbf24', water: true },
};
export const PRESET_IDS = Object.keys(PRESETS);

/** Widget personnalisé créé depuis un modèle (`items` : [{ id, name }] pour une liste, ex. plusieurs traitements). */
export function presetWidget(key, { id, items = [] } = {}) {
  const p = PRESETS[key];
  if (!p) return null;
  const w = { id, preset: key, kind: p.kind, name: p.label, emoji: p.emoji, color: p.color };
  if (p.kind === 'checklist') w.items = items.length ? items : p.items.map((name, i) => ({ id: `${id}_${i}`, name }));
  if (p.kind === 'number') Object.assign(w, { unit: p.unit, target: p.target, dir: p.dir, decimals: false, step: p.step });
  return w;
}

/**
 * Centres d'intérêt de l'onboarding : chacun propose des objectifs (ids de WIDGETS, ou « p:<modèle> » pour PRESETS).
 * Le premier choix devient settings.focus (compatibilité avec FOCUS).
 */
export const INTERESTS = [
  { id: 'sport', label: 'Sport', sub: 'Séances, charges, records', icon: 'dumbbell', objectives: ['training', 'sleep', 'nutrition'] },
  { id: 'diet', label: 'Alimentation', sub: 'Calories, protéines, poids', icon: 'flame', objectives: ['nutrition', 'weight', 'p:water'] },
  { id: 'sleep', label: 'Sommeil', sub: 'Mieux dormir, plus régulièrement', icon: 'moon', objectives: ['sleep', 'mood', 'p:meditation'] },
  { id: 'wellbeing', label: 'Bien-être', sub: 'Humeur, calme, moments pour soi', icon: 'smile', objectives: ['mood', 'sleep', 'p:meditation'] },
  { id: 'activity', label: 'Activité', sub: 'Bouger plus au quotidien', icon: 'steps', objectives: ['steps', 'sleep', 'p:water'] },
  { id: 'health', label: 'Santé', sub: 'Traitement, sommeil, humeur', icon: 'heart', objectives: ['p:treatment', 'sleep', 'mood'] },
  { id: 'routines', label: 'Routines', sub: 'Créer de bonnes habitudes', icon: 'check', objectives: ['routines', 'mood', 'p:reading'] },
];

/** Centres d'intérêt choisis à l'onboarding : 3 au plus. */
export const MAX_INTERESTS = 3;

/**
 * Objectifs proposés pour un ou plusieurs centres d'intérêt (réunis, sans doublon) :
 * { widgets: ids intégrés (ordre canonique), presets: clés de modèles }.
 */
export function objectivesForInterests(ids = []) {
  const list = new Set([].concat(ids).flatMap((id) => INTERESTS.find((x) => x.id === id)?.objectives || []));
  return {
    widgets: WIDGET_IDS.filter((w) => list.has(w)),
    presets: PRESET_IDS.filter((p) => list.has(`p:${p}`)),
  };
}
export const objectivesForInterest = (id) => objectivesForInterests([id]);

// Réglages historiques (avant l'onboarding) : tout l'accueil, flamme = sommeil + nutrition + humeur + séances.
export const DEFAULT_WIDGETS = ['sleep', 'mood', 'weight', 'nutrition', 'steps', 'training'];
export const DEFAULT_FLAME = ['sleep', 'nutrition', 'mood', 'training'];

/** Widgets proposés pour des objectifs cochés (ordre canonique, sans doublon). */
export function widgetsForFocus(focus = []) {
  const set = new Set(FOCUS.filter((f) => focus.includes(f.id)).flatMap((f) => f.widgets));
  return WIDGET_IDS.filter((w) => set.has(w));
}

/** Objectifs de vie correspondant à des widgets déjà affichés (préremplissage pour un utilisateur existant). */
export function focusForWidgets(widgets = []) {
  return FOCUS.filter((f) => f.widgets.some((w) => widgets.includes(w))).map((f) => f.id);
}

/** Liste de widgets nettoyée (ids connus, widgets personnalisés compris, sans doublon, ordre conservé). */
export function cleanWidgets(list, customWidgets = []) {
  const custom = new Set((customWidgets || []).map((c) => c.id));
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((w) => (WIDGETS[w] || custom.has(w)) && !seen.has(w) && seen.add(w));
}

// --- Widgets personnalisés ----------------------------------------------------------
// { id: 'cw_…', kind, name, emoji, color, items?: [{ id, name }], emojis?: string[5], unit?, target?, dir?, decimals? }
// Valeur du jour dans day.custom[id] : checklist { done: [ids], total }, check true, emoji 1..5, number, text.

export const CUSTOM_KINDS = {
  checklist: { label: 'Liste à cocher', sub: 'Plusieurs choses à faire dans la journée', icon: 'list', example: 'Routine du matin' },
  check: { label: 'Oui / non', sub: 'Une seule chose, faite ou pas', icon: 'check', example: 'Méditer 10 min' },
  emoji: { label: 'Émoji', sub: 'Une note du jour en émoji (énergie, stress…)', icon: 'smile', example: 'Énergie' },
  number: { label: 'Chiffre', sub: 'Une valeur avec son unité et un objectif', icon: 'chart', example: 'Verres d’eau' },
  text: { label: 'Texte', sub: 'Quelques mots chaque jour (journal, gratitude…)', icon: 'note', example: 'Gratitude' },
};
export const CUSTOM_COLORS = ['#22c3d6', '#a78bfa', '#f472b6', '#fbbf24', '#4ade80', '#fb923c', '#60a5fa', '#f87171'];
export const EMOJI_PRESETS = [
  { label: 'Énergie', emojis: ['🪫', '😴', '😐', '💪', '⚡'] },
  { label: 'Stress', emojis: ['😫', '😟', '😐', '🙂', '😌'] },
  { label: 'Motivation', emojis: ['🥱', '😕', '😐', '🙂', '🔥'] },
  { label: 'Douleurs', emojis: ['🤕', '😣', '😐', '🙂', '✅'] },
  { label: 'Concentration', emojis: ['🌫️', '😵‍💫', '😐', '🧠', '🎯'] },
];
export const ICON_SUGGESTIONS = ['💧', '📖', '🧘', '🚭', '💊', '🥗', '☕', '🍷', '🦷', '🐶', '🎸', '🧹', '💤', '🙏', '✍️', '🚿', '🌳', '📵', '🧠', '⚡', '🏃', '🎯'];

/** Widgets disponibles (intégrés + personnalisés) : id -> { label, icon | emoji, color, short, desc, custom? }. */
export function allWidgets(customWidgets = []) {
  const out = { ...WIDGETS };
  for (const c of customWidgets || []) {
    out[c.id] = { label: c.name, icon: CUSTOM_KINDS[c.kind]?.icon || 'flag', emoji: c.emoji || null, color: c.color || CUSTOM_COLORS[0], short: c.name.toLowerCase(), desc: CUSTOM_KINDS[c.kind]?.label || '', custom: true };
  }
  return out;
}

/** Le widget personnalisé est-il « fait » ce jour-là ? (compte pour la flamme) */
export function customDone(def, v) {
  if (!def || v == null) return false;
  if (def.kind === 'checklist') return (v.total || 0) > 0 && (v.done?.length || 0) >= v.total;
  if (def.kind === 'check') return v === true;
  if (def.kind === 'emoji') return Number.isInteger(v) && v >= 1;
  if (def.kind === 'number') return typeof v === 'number' && Number.isFinite(v);
  if (def.kind === 'text') return typeof v === 'string' && v.trim().length > 0;
  return false;
}

/** Coche / décoche un élément d'une liste personnalisée (total mémorisé pour la journée). null = rien de coché. */
export function toggleCustomItem(value, itemId, items) {
  const ids = new Set(items.map((x) => x.id));
  const done = new Set((value?.done || []).filter((id) => ids.has(id)));
  if (done.has(itemId)) done.delete(itemId);
  else done.add(itemId);
  const list = items.map((x) => x.id).filter((id) => done.has(id));
  return list.length ? { done: list, total: items.length } : null;
}

/** Résumé court d'une valeur (en-tête de la rubrique). */
export function customSummary(def, v) {
  if (v == null) return null;
  if (def.kind === 'checklist') return `${v.done?.length || 0}/${def.items?.length || v.total || 0}`;
  if (def.kind === 'check') return v === true ? 'Fait' : null;
  if (def.kind === 'emoji') return def.emojis?.[v - 1] || null;
  if (def.kind === 'number') return `${String(v).replace('.', ',')}${def.unit ? ` ${def.unit}` : ''}`;
  if (def.kind === 'text') return v.length > 24 ? `${v.slice(0, 24)}…` : v;
  return null;
}

/** Flamme proposée par défaut pour des widgets : tout ce qui se renseigne chaque jour, sauf le poids et les pas. */
export function defaultFlameFor(widgets) {
  return widgets.filter((w) => !['weight', 'steps'].includes(w));
}

/**
 * Critères de flamme effectifs (seuls les widgets affichés comptent).
 * @returns {{ items: string[], weekly: boolean, custom: object }} items = widgets quotidiens exigés ; weekly = minimum de séances
 *   par semaine ; custom = définitions des widgets personnalisés (id -> widget)
 */
export function flameRules(settings = {}) {
  const customWidgets = settings.customWidgets || [];
  const widgets = cleanWidgets(settings.widgets ?? DEFAULT_WIDGETS, customWidgets);
  const flame = (settings.flame ?? DEFAULT_FLAME).filter((w) => widgets.includes(w));
  return {
    items: flame.filter((w) => !WIDGETS[w]?.weekly),
    weekly: flame.includes('training'),
    // + les champs qui rendent la nutrition « faite » (selon sa personnalisation)
    custom: {
      ...Object.fromEntries(customWidgets.map((c) => [c.id, c])),
      __nutrition: nutritionFields(nutritionMode(settings)),
      __sleep: sleepFields(sleepMode(settings)),
    },
  };
}

// --- Habitudes (routines) ---------------------------------------------------

export const HABIT_SUGGESTIONS = [
  '💧 Boire 2 L d’eau', '📖 Lire 10 min', '🧘 Méditer', '🤸 S’étirer', '🚶 Marcher 20 min', '🌙 Pas d’écran avant de dormir',
  '🥗 Manger des légumes', '☀️ Sortir le matin', '📝 Écrire sa journée', '💊 Vitamines',
];

/**
 * Coche / décoche une habitude dans une journée. Le nombre d'habitudes du moment est mémorisé dans la journée
 * (habitsTotal) : ajouter une habitude plus tard n'éteint pas les flammes passées.
 * @returns {{ habits: string[]|null, habitsTotal: number|null }} champs à enregistrer
 */
export function toggleHabit(day = {}, habitId, allHabits) {
  const ids = new Set(allHabits.map((x) => x.id));
  const done = new Set((day.habits || []).filter((id) => ids.has(id)));
  if (done.has(habitId)) done.delete(habitId);
  else done.add(habitId);
  const list = allHabits.map((x) => x.id).filter((id) => done.has(id));
  return list.length ? { habits: list, habitsTotal: allHabits.length } : { habits: null, habitsTotal: null };
}

/**
 * Liste d'habitudes modifiée : la journée (aujourd'hui) suit la nouvelle liste.
 * @returns champs à enregistrer, ou null si rien n'était coché ce jour-là
 */
export function reconcileHabits(day, allHabits) {
  if (!day?.habits) return null;
  const ids = new Set(allHabits.map((x) => x.id));
  const kept = day.habits.filter((id) => ids.has(id));
  return kept.length ? { habits: kept, habitsTotal: allHabits.length } : { habits: null, habitsTotal: null };
}

/** Habitudes du jour toutes faites ? (selon le nombre d'habitudes de ce jour-là) */
export function habitsComplete(day) {
  const total = day?.habitsTotal || 0;
  return total > 0 && (day.habits?.length || 0) >= total;
}

// --- Profil ----------------------------------------------------------------

/** Code ami lisible : « 123 456 ». */
export const formatFriendCode = (code) => (code ? `${String(code).slice(0, 3)} ${String(code).slice(3)}` : '');

/** Code saisi par l'utilisateur -> 6 chiffres, ou null. */
export function parseFriendCode(input) {
  const digits = String(input || '').replace(/\D/g, '');
  return digits.length === 6 ? digits : null;
}
