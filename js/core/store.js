// État applicatif en mémoire, persisté dans IndexedDB à chaque écriture.
// Les volumes sont petits (quelques Mo sur des années) : tout est chargé au démarrage.

import * as db from './db.js';
import { SEED_EXERCISES, SEED_VERSION, TEMPLATE_COLORS, TEMPLATE_RENAMES, seedTemplates } from '../data/seed.js';
import { clone, mergeDeep, uid } from './util.js';
import { normalizeWarmups, createSession } from './training.js';
import { dateKey, parseKey, todayKey } from './date.js';
import { DEFAULT_OBJECTIVES, DEFAULT_GOAL_LIST, LEGACY_GOAL_LIST, LEGACY_OBJECTIVES, bestBenchLift, goalsFromWidgets, followWidgetTargets } from './goals.js';
import { DEFAULT_WIDGETS, DEFAULT_FLAME, nutritionMode, nutritionFields, sleepMode, sleepFields } from './prefs.js';
import { NUTRITION_DEFAULT, SLEEP_DEFAULT } from './metrics.js';

export const DAY_FIELDS = ['sleepMin', 'sleepQ', 'kcal', 'prot', 'carbs', 'fat', 'foodQ', 'ateWell', 'steps', 'weight', 'mood', 'moodNote', 'habits', 'habitsTotal', 'custom'];

export const DEFAULT_SETTINGS = {
  name: '', // prénom affiché dans le message d'accueil
  theme: 'fall', // spring | summer | fall | winter (voir core/prefs.js)
  mode: 'dark', // dark | light | auto
  focus: [], // objectifs de vie cochés à l'accueil (sport, diet…)
  widgets: DEFAULT_WIDGETS, // rubriques de l'accueil, dans l'ordre
  flame: DEFAULT_FLAME, // ce qui arrose la graine (ancien nom : flamme ; 'training' = minimum de séances par semaine)
  habits: [], // routines : [{ id, name }]
  customWidgets: [], // widgets créés par l'utilisateur (voir core/prefs.js)
  notifications: { enabled: false, reminderHour: 21, rest: true }, // accepte d'en recevoir ; rappel du soir (null = aucun) ; fin du repos
  shareActivity: false, // partager humeur du jour et dernière séance avec ses amis
  showcase: { plant: false, widgets: [], goals: [] }, // ce que les amis voient sur son profil (rien par défaut)
  analytics: true, // statistiques anonymes d'utilisation (jours d'ouverture, onboarding), sans rien de ce qui est noté
  friendCode: null, // code ami (6 chiffres), attribué par le serveur
  avatar: null, // photo de profil (JPEG carré 256 px, en données) ; avatarVersion change à chaque photo
  avatarVersion: 0,
  avatarSyncedVersion: 0,
  avatarUrl: null, // adresse publique de la photo sur le serveur
  objectives: DEFAULT_OBJECTIVES, // objectifs à long terme (voir core/goals.js)
  goalList: DEFAULT_GOAL_LIST, // objectifs affichés, dans l'ordre
  goals: { sleepMin: 480, kcal: 2600, prot: 150, carbs: null, fat: null, steps: 10000, minSessions: 3 }, // minSessions : minimum hebdo pour arroser la graine
  nutrition: null, // { mode: 'kcal' | 'quality' | 'check', macros: ['prot', 'carbs', 'fat'] } ; null = calories + protéines
  sleep: null, // { duration: bool, quality: 'emoji' | 'number' | 'none' } ; null = durée + qualité en émojis
  bodyweight: null, // kg, utilisé pour les exercices au poids du corps / lestés
  sound: true,
  countdown: true, // bips à 3-2-1 secondes
  haptics: true,
  keepAwake: true,
  warmupRest: 60,
  lastBackupAt: null,
};

export const state = {
  settings: clone(DEFAULT_SETTINGS),
  days: new Map(),
  exercises: new Map(),
  templates: [],
  sessions: [], // triées par date de début décroissante
  meta: {},
};

// --- Événements ------------------------------------------------------------
const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const emit = (type) => listeners.forEach((fn) => fn(type));

function persist(promise) {
  return promise.catch((err) => {
    console.error(err);
    window.dispatchEvent(new CustomEvent('store-error', { detail: err }));
  });
}

// --- Initialisation ------------------------------------------------------
export async function initStore() {
  const [settings, meta, days, exercises, templates, sessions] = await Promise.all([
    db.kvGet('settings'),
    db.kvGet('meta'),
    db.getAll('days'),
    db.getAll('exercises'),
    db.getAll('templates'),
    db.getAll('sessions'),
  ]);
  // Avant l'onboarding, le prénom par défaut était « Lucas » : on le garde pour les installations existantes.
  if (settings && settings.name === undefined) settings.name = 'Lucas';
  // Installation d'origine jamais réglée : elle garde ses objectifs d'alors (les défauts sont désormais vides).
  if (settings && (days.length || sessions.length)) {
    if (settings.goalList === undefined) settings.goalList = LEGACY_GOAL_LIST;
    if (settings.objectives === undefined) settings.objectives = clone(LEGACY_OBJECTIVES);
  }
  state.settings = mergeDeep(DEFAULT_SETTINGS, settings || {});
  syncNutrition();
  state.meta = meta || {};
  // Installation existante sans onboarding : on le proposera une fois, prérempli (rien n'est effacé).
  if (state.meta.onboarded == null && (days.length || sessions.length)) state.meta.legacyUser = true;
  state.days = new Map(days.map((d) => [d.date, d]));
  state.exercises = new Map(exercises.map((e) => [e.id, e]));
  state.templates = templates.sort((a, b) => a.order - b.order);
  state.sessions = sessions;
  sortSessions();

  await applySeed();
  await goalsFromWidgetsOnce();
  await backfillWeek48();
  await fixBenchRealOnce();
  await rescueFromOnce();
  requestPersistentStorage();
}

/**
 * Engrais : il ne s'utilise plus tout seul, l'app propose de l'utiliser (voir growth.js, rescueOffer).
 * Les oublis d'avant cette version gardent leur engrais déjà utilisé : la plante ne change pas à la mise à jour.
 */
async function rescueFromOnce() {
  if (state.meta.rescueFrom) return;
  state.meta = { ...state.meta, rescueFrom: todayKey() };
  await db.kvSet('meta', state.meta);
}

async function applySeed() {
  const v = state.meta.seedVersion || 0;
  if (v >= SEED_VERSION) return;
  // Ajoute les exercices manquants sans jamais écraser ceux de l'utilisateur.
  const missing = SEED_EXERCISES.filter((e) => !state.exercises.has(e.id));
  missing.forEach((e) => state.exercises.set(e.id, { ...e }));
  if (missing.length) await db.putMany('exercises', missing);
  // Nouvelle installation : plus de séances préremplies (programme créé avec le coach IA, à la main ou depuis
  // le programme exemple, voir core/program.js). Les séances d'origine restent pour l'installation existante.
  // v2 : une seule série d'échauffement, sur le premier exercice de chaque séance.
  if (v >= 1 && v < 2 && state.templates.length) {
    state.templates.forEach(normalizeWarmups);
    await db.putMany('templates', state.templates);
  }
  // v3 : séances renommées (Zeus, Gojo, Toji, Atlas) si elles portent encore le nom d'origine.
  if (v >= 1 && v < 3) {
    const OLD_SUBTITLES = { 'upper-a': 'Force au bench et aux tractions', 'lower-a': 'Chaîne arrière', 'upper-b': 'Force aux dips, volume au bench', 'lower-b': 'Quadriceps et fessiers' };
    const fresh = new Map(seedTemplates().map((t) => [t.id, t]));
    const changedT = [];
    for (const t of state.templates) {
      const r = TEMPLATE_RENAMES[t.id];
      if (!r || t.name !== r[0]) continue;
      t.name = r[1];
      if (t.subtitle === OLD_SUBTITLES[t.id]) t.subtitle = fresh.get(t.id).subtitle;
      changedT.push(t);
    }
    if (changedT.length) await db.putMany('templates', changedT);
    const changedS = state.sessions.filter((s) => TEMPLATE_RENAMES[s.templateId]?.[0] === s.name);
    changedS.forEach((s) => { s.name = TEMPLATE_RENAMES[s.templateId][1]; });
    if (changedS.length) await db.putMany('sessions', changedS);
  }
  state.meta = { ...state.meta, seedVersion: SEED_VERSION, createdAt: state.meta.createdAt || Date.now() };
  await db.kvSet('meta', state.meta);
}

/**
 * Comptes créés avant que les objectifs viennent des widgets : l'onboarding proposait une liste fixe sans cible
 * (bench, sommeil…). Si aucun objectif n'a été réglé, la liste devient celle des objectifs de ses widgets.
 */
async function goalsFromWidgetsOnce() {
  if (state.meta.goalsFromWidgets) return;
  const st = state.settings;
  const list = st.goalList || [];
  if (state.meta.onboarded && !list.some((k) => st.objectives?.[k]?.target != null)) {
    const g = goalsFromWidgets(st);
    // Objectifs non réglés retirés (dont l'ancien 1RM au bench), ceux des widgets ajoutés.
    const objectives = Object.fromEntries(Object.entries(st.objectives || {}).filter(([, o]) => o?.target != null));
    state.settings = { ...st, goalList: g.goalList, objectives: { ...objectives, ...g.objectives } };
    await db.kvSet('settings', state.settings);
  }
  state.meta = { ...state.meta, goalsFromWidgets: true };
  await db.kvSet('meta', state.meta);
}

async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* non supporté */
  }
}

export async function isStoragePersisted() {
  try {
    return (await navigator.storage?.persisted?.()) ?? null;
  } catch {
    return null;
  }
}

// --- Réglages ------------------------------------------------------------
/** Ce qui rend la nutrition et le sommeil « faits », pour tous les calculs qui ne le précisent pas. */
function syncNutrition() {
  NUTRITION_DEFAULT.fields = nutritionFields(nutritionMode(state.settings));
  SLEEP_DEFAULT.fields = sleepFields(sleepMode(state.settings));
}

export function updateSettings(patch) {
  const prev = state.settings;
  state.settings = mergeDeep(state.settings, patch);
  // Objectifs des widgets modifiés (sommeil visé, pas, widget chiffré…) : les objectifs à long terme suivent.
  if (patch.goals || patch.customWidgets || patch.widgets) {
    const follow = followWidgetTargets(prev, state.settings);
    if (follow) state.settings = mergeDeep(state.settings, follow);
  }
  if (patch.nutrition !== undefined || patch.sleep !== undefined) syncNutrition();
  persist(db.kvSet('settings', state.settings));
  emit('settings');
}

/** Onboarding terminé (ou passé). */
export async function markOnboarded() {
  await updateMeta({ onboarded: Date.now(), legacyUser: false });
}

/** Indicateurs internes (tutoriel vu, aides affichées…). */
export async function updateMeta(patch) {
  state.meta = { ...state.meta, ...patch };
  await persist(db.kvSet('meta', state.meta));
}

export const needsOnboarding = () => !state.meta.onboarded;

// --- Journal quotidien ---------------------------------------------------
export const getDay = (date) => state.days.get(date) || null;

export function setDayField(date, field, value) {
  setDayFields(date, { [field]: value });
}

/** Valeur du jour d'un widget personnalisé (null = effacer). */
export function setDayCustom(date, widgetId, value) {
  const cur = { ...(state.days.get(date)?.custom || {}) };
  if (value == null || value === '' || (typeof value === 'number' && Number.isNaN(value))) delete cur[widgetId];
  else cur[widgetId] = value;
  setDayFields(date, { custom: Object.keys(cur).length ? cur : null });
}

/** Modifie plusieurs champs d'une journée en une écriture (null = effacer). */
export function setDayFields(date, fields) {
  const day = { ...(state.days.get(date) || { date }) };
  for (const [field, value] of Object.entries(fields)) {
    if (value == null || value === '' || Number.isNaN(value)) delete day[field];
    else day[field] = value;
  }
  day.updatedAt = Date.now();
  if (!DAY_FIELDS.some((f) => day[f] != null)) {
    state.days.delete(date);
    persist(db.del('days', date));
  } else {
    state.days.set(date, day);
    persist(db.put('days', day));
  }
  emit('days');
}

// --- Exercices -----------------------------------------------------------
export const getExercise = (id) => state.exercises.get(id);

export function exerciseName(id) {
  return state.exercises.get(id)?.name || 'Exercice supprimé';
}

export function saveExercise(exercise) {
  const e = { ...exercise, id: exercise.id || uid() };
  state.exercises.set(e.id, e);
  persist(db.put('exercises', e));
  emit('exercises');
  return e;
}

export function sortedExercises() {
  return [...state.exercises.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

// --- Séances types -------------------------------------------------------
export const getTemplate = (id) => state.templates.find((t) => t.id === id);

const DEFAULT_COLORS = { 'upper-a': '#8b93ff', 'lower-a': '#2dd4bf', 'upper-b': '#f472b6', 'lower-b': '#fbbf24' };

/** Couleur d'une séance type (choisie, sinon par défaut selon sa place dans le programme). */
export function templateColor(t) {
  if (!t) return null;
  return t.color || DEFAULT_COLORS[t.id] || TEMPLATE_COLORS[Math.max(0, state.templates.indexOf(t)) % TEMPLATE_COLORS.length];
}

/** Couleur d'une séance réalisée (copiée au démarrage, sinon celle de son modèle). */
/**
 * Ajoute une séance réalisée un jour passé (à 18 h). Les séries ne sont pas inventées :
 * elles restent à valider via « Modifier » (propositions pré-remplies) ou peuvent rester vides.
 */
export async function addPastSession(templateId, date) {
  const t = templateId ? getTemplate(templateId) : null;
  const startedAt = parseKey(date).getTime() + 18 * 3600e3;
  const s = createSession(t, { sessions: doneSessions(), exercises: state.exercises, now: startedAt });
  s.status = 'done';
  s.endedAt = startedAt + 60 * 60e3;
  s.manual = true;
  s.color = templateColor(t);
  await saveSession(s);
  return s;
}

/** Ajout ponctuel demandé par Lucas : Atlas mardi 24/11 et Zeus mercredi 25/11/2026 (une seule fois). */
async function backfillWeek48() {
  // Uniquement l'installation d'origine (données antérieures à l'onboarding), jamais un nouveau compte.
  if (state.meta.backfillW48 || todayKey() > '2026-12-06' || !state.meta.legacyUser) return;
  for (const [id, date] of [['lower-b', '2026-11-24'], ['upper-a', '2026-11-25']]) {
    if (!getTemplate(id)) continue;
    const exists = state.sessions.some((s) => s.status === 'done' && s.templateId === id && dateKey(new Date(s.startedAt)) === date);
    if (!exists) await addPastSession(id, date);
  }
  state.meta = { ...state.meta, backfillW48: true };
  await db.kvSet('meta', state.meta);
}

/**
 * Correctif ponctuel : l'objectif bench se juge désormais sur le 1RM réel.
 * Une version précédente a pu y écrire un 1RM estimé : on repart de 147 kg (valeur donnée par Lucas)
 * ou de la barre la plus lourde réellement passée si elle est supérieure.
 */
async function fixBenchRealOnce() {
  if (state.meta.benchReal || !state.meta.legacyUser) return; // installation d'origine seulement
  const lift = bestBenchLift(state.sessions);
  const bench = state.settings.objectives?.bench;
  if (bench) {
    state.settings = mergeDeep(state.settings, { objectives: { bench: { current: Math.max(147, lift), achievedAt: null } } });
    await db.kvSet('settings', state.settings);
  }
  state.meta = { ...state.meta, benchReal: true };
  await db.kvSet('meta', state.meta);
}

export function sessionColor(s) {
  return s?.color || templateColor(getTemplate(s?.templateId)) || null;
}

export function saveTemplate(t) {
  t.updatedAt = Date.now();
  if (!state.templates.includes(t)) {
    const i = state.templates.findIndex((x) => x.id === t.id);
    if (i >= 0) state.templates[i] = t;
    else state.templates.push(t);
  }
  state.templates.sort((a, b) => a.order - b.order);
  persist(db.put('templates', t));
  emit('templates');
}

export function deleteTemplate(id) {
  state.templates = state.templates.filter((t) => t.id !== id);
  persist(db.del('templates', id));
  emit('templates');
}

export function reorderTemplates(ids) {
  ids.forEach((id, i) => {
    const t = getTemplate(id);
    if (t) t.order = i;
  });
  state.templates.sort((a, b) => a.order - b.order);
  persist(db.putMany('templates', state.templates));
  emit('templates');
}

// --- Séances réalisées ---------------------------------------------------
function sortSessions() {
  state.sessions.sort((a, b) => b.startedAt - a.startedAt);
}

export const getSession = (id) => state.sessions.find((s) => s.id === id);
export const activeSession = () => state.sessions.find((s) => s.status === 'active') || null;
export const doneSessions = () => state.sessions.filter((s) => s.status === 'done');

export function saveSession(s) {
  s.updatedAt = Date.now();
  if (!state.sessions.includes(s)) {
    state.sessions = state.sessions.filter((x) => x.id !== s.id);
    state.sessions.push(s);
    sortSessions();
  }
  return persist(db.put('sessions', s)).then(() => emit('sessions'));
}

export function deleteSession(id) {
  state.sessions = state.sessions.filter((s) => s.id !== id);
  persist(db.del('sessions', id));
  emit('sessions');
}

// --- Sauvegarde / restauration -------------------------------------------
export async function exportData({ account = true } = {}) {
  // Compte ami (anonyme) : de quoi le retrouver après une réinstallation (amis, discussions, code ami).
  // Le fichier donne accès à ce compte : il reste personnel. La sauvegarde en ligne ne l'inclut pas.
  const auth = account ? await db.kvGet('auth') : null;
  return {
    app: 'lifestyleApp',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    meta: state.meta,
    days: [...state.days.values()],
    exercises: [...state.exercises.values()],
    templates: state.templates,
    sessions: state.sessions,
    account: auth?.refresh_token ? { refresh_token: auth.refresh_token, user: { id: auth.user?.id || null } } : null,
  };
}

export async function importData(data) {
  if (!data || data.app !== 'lifestyleApp' || !Array.isArray(data.sessions)) {
    throw new Error("Ce fichier n'est pas une sauvegarde Grow (ou Eclipse) valide.");
  }
  const arrays = ['days', 'exercises', 'templates', 'sessions'];
  for (const k of arrays) {
    if (!Array.isArray(data[k])) throw new Error(`Sauvegarde incomplète (${k}).`);
  }
  // Compte ami : celui de la sauvegarde s'il y est (réinstallation), sinon celui de ce téléphone.
  const current = await db.kvGet('auth');
  const saved = typeof data.account?.refresh_token === 'string'
    ? { access_token: null, refresh_token: data.account.refresh_token, expires_at: 0, user: { id: data.account.user?.id || null } }
    : null;
  const auth = saved || current || null;
  await db.replaceAll({
    kv: {
      settings: data.settings || {},
      meta: { ...(data.meta || {}), seedVersion: data.meta?.seedVersion || SEED_VERSION, onboarded: data.meta?.onboarded || state.meta.onboarded || null },
      ...(auth ? { auth } : {}),
    },
    days: data.days.filter((d) => d && d.date),
    exercises: data.exercises.filter((e) => e && e.id),
    templates: data.templates.filter((t) => t && t.id),
    sessions: data.sessions.filter((s) => s && s.id),
  });
}
