// Tests de la logique pure. Lancer : node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { addDays, weekStart, diffDays, keysBetween, monthEnd, dateKey } from '../js/core/date.js';
import { parseNum, fmtSleep, fmtClock, fmtRest } from '../js/core/format.js';
import {
  e1rm, planGroup, warmupPlan, createSession, nextPending, restAfter, lastPerformance,
  propagateWeight, pruneSession, normalizeWarmups, sessionStats, sessionRecords, suggestTemplate, exerciseRecords,
} from '../js/core/training.js';
import { periodData, summary, streak, meetsGoal, rollingAvg, weightRequired, dayChecklist, perfectStreak, lastValueBefore, weekTraining, flameChecker, dayEntries } from '../js/core/metrics.js';
import { SEED_EXERCISES, seedTemplates } from '../js/data/seed.js';

const exercises = new Map(SEED_EXERCISES.map((e) => [e.id, e]));
const templates = seedTemplates();
const upperA = templates.find((t) => t.id === 'upper-a');

/** Fabrique une séance terminée : sets = { exerciseId: [[w, r, tag], ...] } */
function done(templateId, startedAt, sets) {
  return {
    id: `s${startedAt}`, templateId, name: templateId, startedAt, endedAt: startedAt + 3600e3, status: 'done',
    blocks: Object.entries(sets).map(([exerciseId, list]) => ({
      id: 'b', rest: 120,
      items: [{ id: 'i', exerciseId, sets: list.map(([w, r, tag = '']) => ({ kind: 'work', tag, w, r, done: true })) }],
    })),
  };
}

// --- Dates & formats ---
test('dates locales', () => {
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(addDays('2026-03-29', 1), '2026-03-30'); // changement d'heure
  assert.equal(weekStart('2026-11-27'), '2026-11-23'); // vendredi -> lundi
  assert.equal(weekStart('2026-11-23'), '2026-11-23');
  assert.equal(diffDays('2026-11-27', '2026-10-25'), 33);
  assert.equal(keysBetween('2026-01-30', '2026-02-02').length, 4);
  assert.equal(monthEnd('2026-02-10'), '2026-02-28');
  assert.equal(dateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('formats', () => {
  assert.equal(parseNum('102,5'), 102.5);
  assert.equal(parseNum(' 8 500 '), 8500);
  assert.equal(parseNum(''), null);
  assert.equal(parseNum('abc'), null);
  assert.equal(fmtSleep(450), '7 h 30');
  assert.equal(fmtSleep(45), '45 min');
  assert.equal(fmtClock(65), '1:05');
  assert.equal(fmtClock(3723), '1:02:03');
  assert.equal(fmtRest(90), '1:30');
  assert.equal(fmtRest(180), '3 min');
});

// --- Progression ---
test('e1rm Epley', () => {
  assert.equal(e1rm(100, 1), 100);
  assert.ok(Math.abs(e1rm(100, 5) - 116.67) < 0.01);
  assert.equal(e1rm(0, 5), 0);
});

test('double progression : haut de fourchette atteint partout => +incrément', () => {
  const g = { n: 3, min: 3, max: 5, tag: 'Lourd' };
  const r = planGroup(g, [{ w: 100, r: 5 }, { w: 100, r: 5 }, { w: 100, r: 5 }], exercises.get('bench'));
  assert.equal(r.progressed, true);
  assert.deepEqual(r.plan.map((p) => p.pw), [102.5, 102.5, 102.5]);
  assert.deepEqual(r.plan.map((p) => p.pr), [3, 3, 3]);
  assert.match(r.hint, /102,5/);
});

test('double progression : pas encore => même charge, +1 rep', () => {
  const g = { n: 3, min: 3, max: 5, tag: '' };
  const r = planGroup(g, [{ w: 100, r: 5 }, { w: 100, r: 4 }, { w: 100, r: 3 }], exercises.get('bench'));
  assert.equal(r.progressed, false);
  assert.deepEqual(r.plan.map((p) => p.pw), [100, 100, 100]);
  assert.deepEqual(r.plan.map((p) => p.pr), [5, 5, 4]);
});

test('sans historique : pas de charge proposée', () => {
  const r = planGroup({ n: 2, min: 8, max: 12 }, [], exercises.get('bench'));
  assert.deepEqual(r.plan.map((p) => p.pw), [null, null]);
  assert.equal(r.hint, null);
});

test('une seule série d’échauffement (~60 %)', () => {
  assert.deepEqual(warmupPlan(100, exercises.get('bench')), [{ pw: 60, pr: 6 }]);
  assert.deepEqual(warmupPlan(25, exercises.get('bench')), [{ pw: 20, pr: 6 }]); // jamais sous la barre vide
  assert.deepEqual(warmupPlan(140, exercises.get('leg_press')), [{ pw: 85, pr: 6 }]);
  assert.deepEqual(warmupPlan(25, exercises.get('dips_weighted')), [{ pw: 0, pr: 8 }]); // au poids du corps
  assert.deepEqual(warmupPlan(null, exercises.get('bench')), [{ pw: null, pr: 8 }]);
});

test('migration : échauffement uniquement sur le 1er exercice', () => {
  const t = seedTemplates().find((x) => x.id === 'upper-b');
  t.blocks[2].items[0].warmup = true;
  normalizeWarmups(t);
  const flags = t.blocks.flatMap((b) => b.items.map((it) => it.warmup));
  assert.equal(flags[0], true);
  assert.ok(flags.slice(1).every((f) => f === false));
  assert.ok(seedTemplates().every((x) => x.blocks[0].items[0].warmup));
});

test('dernière performance : priorité au même modèle', () => {
  const sessions = [
    done('upper-b', 3000, { lateral_raise: [[10, 15]] }),
    done('upper-a', 2000, { lateral_raise: [[8, 20]] }),
  ];
  assert.equal(lastPerformance('lateral_raise', 'upper-a', sessions).sets[0].w, 8);
  assert.equal(lastPerformance('lateral_raise', 'lower-a', sessions).sets[0].w, 10); // repli
  assert.equal(lastPerformance('bench', 'upper-a', sessions), null);
});

// --- Déroulé de séance ---
test('création de séance : échauffement + groupes + propositions', () => {
  const hist = [done('upper-a', 1000, { bench: [[100, 5, 'Lourd'], [100, 5, 'Lourd'], [100, 5, 'Lourd'], [85, 8, 'Léger'], [85, 7, 'Léger']] })];
  const s = createSession(upperA, { sessions: hist, exercises, now: 5000 });
  const bench = s.blocks[0].items[0];
  const warm = bench.sets.filter((x) => x.kind === 'warmup');
  const heavy = bench.sets.filter((x) => x.tag === 'Lourd');
  const light = bench.sets.filter((x) => x.tag === 'Léger');
  assert.deepEqual(warm.map((x) => x.pw), [62.5]); // 60 % de 102,5 kg
  assert.deepEqual(heavy.map((x) => x.pw), [102.5, 102.5, 102.5]);
  assert.equal(light.length, 2);
  assert.deepEqual(light.map((x) => x.pw), [85, 85]); // 8 puis 7 : pas encore de montée
  assert.deepEqual(light.map((x) => x.pr), [8, 8]);
  assert.equal(s.status, 'active');
  assert.equal(s.blocks.length, 5);
});

test('superset : alternance A1, B1, A2… et repos seulement après B', () => {
  const s = createSession(upperA, { sessions: [], exercises });
  // on valide tout sauf le superset final
  s.blocks.slice(0, 4).forEach((b) => b.items.forEach((it) => it.sets.forEach((x) => { x.done = true; })));
  const bi = 4;
  let n = nextPending(s);
  assert.deepEqual([n.bi, n.ii, n.si], [bi, 0, 0]);
  s.blocks[bi].items[0].sets[0].done = true;
  assert.equal(restAfter(s, bi, 0, 0, {}), 0); // enchaîner vers B
  n = nextPending(s);
  assert.deepEqual([n.ii, n.si], [1, 0]);
  s.blocks[bi].items[1].sets[0].done = true;
  assert.equal(restAfter(s, bi, 1, 0, {}), 90); // repos du bloc après B1
  n = nextPending(s);
  assert.deepEqual([n.ii, n.si], [0, 1]); // A2
});

test('repos : échauffement court, aucun repos après la dernière série', () => {
  const s = createSession(upperA, { sessions: [], exercises });
  const bench = s.blocks[0].items[0];
  bench.sets[0].done = true; // échauffement
  assert.equal(restAfter(s, 0, 0, 0, { warmupRest: 45 }), 45);
  s.blocks.forEach((b) => b.items.forEach((it) => it.sets.forEach((x) => { x.done = true; })));
  assert.equal(nextPending(s), null);
  assert.equal(restAfter(s, 4, 1, 2, {}), 0);
});

test('propagation de la charge et des reps aux séries suivantes du même groupe', () => {
  const s = createSession(upperA, { sessions: [], exercises });
  const it = s.blocks[1].items[0]; // tractions lestées 4×4-6
  it.sets[0].w = 15;
  it.sets[0].r = 5;
  it.sets[0].done = true;
  it.sets[2].r = 4; // déjà saisi : on ne l'écrase pas
  propagateWeight(it, 0);
  assert.deepEqual(it.sets.map((x) => x.pw), [null, 15, 15, 15]);
  assert.deepEqual(it.sets.slice(1).map((x) => x.pr), [5, 4, 5]);
});

test('fin de séance : purge, stats et records', () => {
  const prev = done('upper-a', 1000, { bench: [[100, 5, 'Lourd']] });
  const s = createSession(upperA, { sessions: [prev], exercises, now: 2000 });
  const bench = s.blocks[0].items[0];
  const heavy = bench.sets.find((x) => x.tag === 'Lourd');
  Object.assign(heavy, { w: 105, r: 3, done: true });
  pruneSession(s);
  s.status = 'done';
  s.endedAt = 2000 + 45 * 60e3;
  assert.equal(s.blocks.length, 1);
  assert.equal(s.blocks[0].items[0].sets.length, 1);
  const st = sessionStats(s, exercises, 80);
  assert.equal(st.sets, 1);
  assert.equal(st.volume, 315);
  const recs = sessionRecords(s, [s, prev], exercises, 80);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].type, 'weight');
  assert.equal(recs[0].w, 105);
});

test('records lestés : 1RM inclut le poids de corps', () => {
  const sessions = [done('upper-a', 1000, { pullup_weighted: [[20, 5]] })];
  const rec = exerciseRecords('pullup_weighted', sessions, exercises.get('pullup_weighted'), 80);
  assert.ok(Math.abs(rec.e1rm.value - 100 * (1 + 5 / 30)) < 0.01);
});

test('séance suggérée : rotation dans l’ordre du programme', () => {
  assert.equal(suggestTemplate(templates, []).id, 'upper-a');
  assert.equal(suggestTemplate(templates, [done('upper-a', 1, {})]).id, 'lower-a');
  assert.equal(suggestTemplate(templates, [done('lower-b', 1, {})]).id, 'upper-a');
});

// --- Indicateurs quotidiens ---
test('objectifs', () => {
  assert.equal(meetsGoal(10000, 10000, 'min'), true);
  assert.equal(meetsGoal(9999, 10000, 'min'), false);
  assert.equal(meetsGoal(2400, 2600, 'target'), true);
  assert.equal(meetsGoal(2000, 2600, 'target'), false);
});

test('moyennes, série et périodes', () => {
  const today = '2026-11-27';
  const days = new Map();
  for (let i = 0; i < 20; i++) {
    const k = addDays(today, -i);
    days.set(k, { date: k, steps: i < 5 ? 12000 : 6000 });
  }
  days.delete(addDays(today, -10)); // un trou
  assert.equal(streak(days, 'steps', 10000, 'min', today), 5);
  const sm = summary(days, 'steps', 10000, today);
  assert.equal(sm.count7, 7);
  assert.equal(Math.round(sm.avg7), Math.round((5 * 12000 + 2 * 6000) / 7));
  assert.equal(sm.hits, 5);
  const p = periodData(days, 'steps', 'jours', today);
  assert.equal(p.points.length, 30);
  assert.equal(p.points[29].value, 12000);
  assert.equal(p.overlay.length, 30);
  const w = periodData(days, 'steps', 'semaines', today);
  assert.equal(w.points.length, 12);
  assert.equal(w.points[11].key, '2026-11-23');
  assert.equal(w.current, 12000); // lun.-ven. de cette semaine
  const m = periodData(days, 'steps', 'mois', today);
  assert.equal(m.points.length, 12);
  assert.equal(m.points[11].key, '2026-11-01');
  const r = rollingAvg(days, 'steps', [today], 3);
  assert.equal(r[0], 12000);
});

test('streak tolère que la journée ne soit pas encore saisie', () => {
  const today = '2026-11-27';
  const days = new Map([[addDays(today, -1), { steps: 11000 }], [addDays(today, -2), { steps: 11000 }]]);
  assert.equal(streak(days, 'steps', 10000, 'min', today), 2);
});

test('échauffement : la charge validée ne se propage pas aux séries suivantes', () => {
  const hist = [done('upper-a', 1000, { bench: [[100, 4, 'Lourd'], [100, 4, 'Lourd'], [95, 4, 'Lourd']] })];
  const s = createSession(upperA, { sessions: hist, exercises, now: 5000 });
  const bench = s.blocks[0].items[0];
  const before = bench.sets.filter((x) => x.kind === 'warmup').map((x) => x.pw);
  Object.assign(bench.sets[0], { w: 20, r: 10, done: true });
  propagateWeight(bench, 0);
  assert.deepEqual(bench.sets.filter((x) => x.kind === 'warmup').map((x) => x.pw), before);
  // pas de progression : charge de travail du groupe (100) pour toutes les séries
  assert.deepEqual(bench.sets.filter((x) => x.tag === 'Lourd').map((x) => x.pw), [100, 100, 100]);
});

test('première fois : la charge de travail est déduite de l’échauffement', () => {
  const lowerA = templates.find((t) => t.id === 'lower-a');
  const s = createSession(lowerA, { sessions: [], exercises, now: 1 });
  const rdl = s.blocks[0].items[0];
  Object.assign(rdl.sets[0], { w: 40, r: 8, done: true });
  propagateWeight(rdl, 0);
  assert.deepEqual(rdl.sets.filter((x) => x.kind === 'work').map((x) => x.pw), [67.5, 67.5, 67.5]);
  // avec un historique, les propositions existantes ne sont pas remplacées
  const hist = [done('lower-a', 0, { rdl: [[100, 7], [100, 7], [100, 6]] })];
  const s2 = createSession(lowerA, { sessions: hist, exercises, now: 1 });
  const r2 = s2.blocks[0].items[0];
  Object.assign(r2.sets[0], { w: 40, r: 8, done: true });
  propagateWeight(r2, 0);
  assert.deepEqual(r2.sets.filter((x) => x.kind === 'work').map((x) => x.pw), [100, 100, 100]);
});

// --- Poids, jour parfait, flamme ---
const full = (extra = {}) => ({ sleepMin: 450, sleepQ: 4, mood: 4, kcal: 2500, prot: 150, steps: 6000, ...extra });

test('rappel du poids tous les 3 jours', () => {
  const days = new Map([['2026-11-20', { weight: 78.4 }]]);
  assert.equal(lastValueBefore(days, 'weight', '2026-11-22').value, 78.4);
  assert.equal(weightRequired(days, '2026-11-21'), false);
  assert.equal(weightRequired(days, '2026-11-22'), false);
  assert.equal(weightRequired(days, '2026-11-23'), true); // 3 jours après
  assert.equal(weightRequired(new Map(), '2026-11-23'), true); // jamais pesé
});

test('jour parfait : sommeil + nutrition + humeur (pas et poids facultatifs)', () => {
  const d = '2026-11-27';
  const days = new Map([[d, full({ steps: undefined })]]);
  let c = dayChecklist(days, d);
  assert.equal(c.perfect, true); // pas de pas, pas de poids : parfait quand même
  assert.equal(c.done, 3);
  days.set(d, full({ mood: undefined }));
  c = dayChecklist(days, d);
  assert.equal(c.perfect, false);
  assert.deepEqual(c.missing, ['humeur']);
  days.set(d, { sleepMin: 450 }); // qualité manquante
  assert.deepEqual(dayChecklist(days, d).missing, ['sommeil', 'nutrition', 'humeur']);
});

test('flamme : jours parfaits, éteinte par une semaine terminée à moins de 3 séances', () => {
  // vendredi 27/11/2026 ; semaine courante = lundi 23/11 ; semaine précédente = 16-22/11
  const today = '2026-11-27';
  const days = new Map();
  for (let i = 0; i < 12; i++) days.set(addDays(today, -i), full()); // du 16/11 au 27/11
  const prevWeek3 = ['2026-11-16', '2026-11-18', '2026-11-20'];
  // semaine précédente avec 3 séances, semaine en cours avec 0 (non pénalisée) -> 12 jours
  assert.equal(perfectStreak(days, today, { sessionDates: prevWeek3, minSessions: 3 }), 12);
  // semaine précédente avec seulement 2 séances -> la flamme repart de lundi 23/11 : 5 jours
  assert.equal(perfectStreak(days, today, { sessionDates: prevWeek3.slice(0, 2), minSessions: 3 }), 5);
  // semaine de démarrage de l'app épargnée
  assert.equal(perfectStreak(days, today, { sessionDates: [], minSessions: 3, graceUntil: '2026-11-17' }), 12);
  // aujourd'hui pas encore renseigné : la série court jusqu'à hier
  days.set(today, { sleepMin: 400 });
  assert.equal(perfectStreak(days, today, { sessionDates: prevWeek3, minSessions: 3 }), 11);
  // un jour incomplet casse la série
  days.set('2026-11-25', { mood: 3 });
  assert.equal(perfectStreak(days, today, { sessionDates: prevWeek3, minSessions: 3 }), 1);
});

test('calendrier : jours avec flamme et données saisies', () => {
  const today = '2026-11-27';
  const days = new Map();
  for (let i = 0; i < 12; i++) days.set(addDays(today, -i), full());
  days.set('2026-11-25', { mood: 3 });
  const lit = flameChecker(days, today, { sessionDates: ['2026-11-16', '2026-11-18'], minSessions: 3 });
  assert.equal(lit('2026-11-26'), true);
  assert.equal(lit('2026-11-25'), false); // incomplet
  assert.equal(lit('2026-11-18'), false); // semaine à 2 séances : flamme éteinte
  assert.equal(lit('2026-11-28'), false); // futur
  assert.deepEqual(dayEntries({ mood: 3, kcal: 2000 }), { sleep: false, mood: true, weight: false, nutrition: true, steps: false, routines: false });
  assert.deepEqual(dayEntries(undefined), { sleep: false, mood: false, weight: false, nutrition: false, steps: false, routines: false });
});

test('semaine d’entraînement : séances restantes et jours restants', () => {
  const wk = weekTraining(['2026-11-23', '2026-11-25', '2026-11-18'], '2026-11-27', 3);
  assert.deepEqual(wk, { count: 2, min: 3, needed: 1, daysLeft: 3 }); // ven., sam., dim.
  assert.equal(weekTraining([], '2026-11-29', 3).daysLeft, 1); // dimanche
});

test('couronne : record de charge ou de charge totale de la série', async () => {
  const { setRecordType } = await import('../js/core/training.js');
  const bench = exercises.get('bench');
  const hist = [done('upper-a', 1000, { bench: [[100, 5], [100, 5], [95, 8]] })];
  const rec = exerciseRecords('bench', hist, bench, 80);
  assert.equal(rec.setVolume.value, 760); // 95 × 8
  const mk = (w, r) => ({ kind: 'work', done: true, w, r });
  assert.equal(setRecordType(mk(102.5, 3), bench, rec, 80), 'weight');
  assert.equal(setRecordType(mk(100, 8), bench, rec, 80), 'volume'); // 800 > 760
  assert.equal(setRecordType(mk(100, 7), bench, rec, 80), null); // 700
  assert.equal(setRecordType({ ...mk(110, 5), kind: 'warmup' }, bench, rec, 80), null);
  // première fois : jamais de couronne
  assert.equal(setRecordType(mk(60, 10), bench, exerciseRecords('bench', [], bench, 80), 80), null);
});

// --- Objectifs ---
test('objectifs : valeurs calculées depuis les données', async () => {
  const g = await import('../js/core/goals.js');
  const today = '2026-11-27';
  const days = new Map([
    ['2026-11-20', { weight: 79.2, sleepMin: 420, kcal: 2400 }],
    ['2026-11-26', { weight: 78.6, sleepMin: 480, kcal: 2800 }],
  ]);
  const sessions = [done('upper-a', 1000, { bench: [[120, 5], [125, 3]] })]; // barre max 125 ; e1RM 140
  const ctx = { days, sessions, exercises, today };
  assert.equal(g.currentValue('weight', {}, ctx).value, 78.6); // dernière pesée
  assert.equal(g.currentValue('sleep', {}, ctx).value, 450); // moyenne 30 j
  assert.equal(g.currentValue('kcal', {}, ctx).value, 2600);
  // bench : 1RM réel = max entre le 1RM enregistré et la barre la plus lourde passée ; estimation à part
  assert.equal(g.currentValue('bench', { current: 147 }, ctx).value, 147);
  assert.equal(g.currentValue('bench', { current: 110 }, ctx).value, 125);
  assert.equal(Math.round(g.currentValue('bench', { current: 147 }, ctx).est), 140);
  // l'estimation seule ne fait pas atteindre l'objectif
  assert.equal(g.evaluateGoal('bench', { target: 140, current: 130, dir: 'min' }, ctx).status, 'progress');
});

test('objectifs : statut atteint / à reconquérir et progression', async () => {
  const g = await import('../js/core/goals.js');
  const ctx = { days: new Map([['2026-11-26', { weight: 78 }]]), sessions: [], exercises, today: '2026-11-27' };
  // perte de poids : au plus 76 kg, départ 80 -> 50 %
  let r = g.evaluateGoal('weight', { target: 76, dir: 'max', start: 80 }, ctx);
  assert.equal(r.status, 'progress');
  assert.equal(r.progress, 0.5);
  r = g.evaluateGoal('weight', { target: 79, dir: 'max', start: 80 }, ctx);
  assert.equal(r.status, 'met');
  // atteint puis repassé au-dessus -> à reconquérir
  r = g.evaluateGoal('weight', { target: 77, dir: 'max', start: 80, achievedAt: '2026-11-20' }, ctx);
  assert.equal(r.status, 'lost');
  assert.equal(g.evaluateGoal('weight', { target: null }, ctx).status, 'unset');
  assert.equal(g.suggestDir('weight', 75, 78), 'max');
  assert.equal(g.suggestDir('weight', 82, 78), 'min');
});

test('objectifs : 1RM bench d’une séance', async () => {
  const g = await import('../js/core/goals.js');
  const s = done('upper-a', 1, { bench: [[130, 5], [140, 2]] });
  assert.ok(Math.abs(g.sessionBenchE1rm(s) - 151.67) < 0.01); // 130 × (1 + 5/30)
  assert.equal(g.sessionBenchLift(s), 140); // barre réellement passée
});

test('objectifs : moyennes, 1RM réel sur un exercice, séances par semaine', async () => {
  const g = await import('../js/core/goals.js');
  const today = '2026-11-27';
  const days = new Map([['2026-11-25', { prot: 140, steps: 9000 }], ['2026-11-26', { prot: 160, steps: 11000 }]]);
  const sessions = [
    done('lower-a', new Date(2026, 10, 25, 18).getTime(), { squat: [[120, 5], [130, 2]] }),
    done('upper-b', new Date(2026, 10, 10, 18).getTime(), { dips_weighted: [[30, 5]] }),
    done('upper-a', new Date(2026, 9, 1, 18).getTime(), {}), // hors des 4 semaines
  ];
  const ctx = { days, sessions, exercises, today };
  assert.equal(g.currentValue('avg:prot', {}, ctx).value, 150);
  assert.equal(g.currentValue('avg:steps', {}, ctx).value, 10000);
  assert.equal(g.currentValue('lift:squat', {}, ctx).value, 130); // barre la plus lourde passée
  assert.equal(g.goalDef('lift:squat', exercises).label, 'Squat');
  assert.equal(g.goalDef('lift:dips_weighted', exercises).lest, true);
  assert.equal(g.currentValue('lift:dips_weighted', {}, ctx).value, 30);
  assert.equal(g.currentValue('sessions', {}, ctx).value, 0.5); // 2 séances / 4 semaines
  assert.equal(g.evaluateGoal('lift:squat', { target: 130, dir: 'min' }, ctx).status, 'met');
  assert.equal(g.goalDef('sleep').label, 'Sommeil moyen'); // clé historique
});

// --- Préférences, onboarding, flamme configurable ---
test('préférences : widgets selon les objectifs, flamme effective', async () => {
  const p = await import('../js/core/prefs.js');
  assert.deepEqual(p.widgetsForFocus(['diet', 'sport']), ['weight', 'nutrition', 'training']);
  assert.deepEqual(p.widgetsForFocus([]), []);
  assert.deepEqual(p.focusForWidgets(['sleep', 'mood', 'weight', 'nutrition', 'steps', 'training']), ['sport', 'diet', 'sleep', 'wellbeing', 'activity']);
  assert.deepEqual(p.cleanWidgets(['mood', 'nope', 'mood', 'sleep']), ['mood', 'sleep']);
  assert.deepEqual(p.defaultFlameFor(['sleep', 'weight', 'steps', 'training', 'routines']), ['sleep', 'training', 'routines']);
  // Réglages historiques : sommeil + nutrition + humeur, et le minimum de séances
  assert.deepEqual(p.flameRules({}), { items: ['sleep', 'nutrition', 'mood'], weekly: true, custom: { __nutrition: ['kcal', 'prot'], __sleep: ['sleepMin', 'sleepQ'] } });
  // Un widget retiré de l'accueil ne compte plus pour la flamme
  assert.deepEqual(p.flameRules({ widgets: ['sleep', 'routines'], flame: ['sleep', 'training', 'routines'] }), { items: ['sleep', 'routines'], weekly: false, custom: { __nutrition: ['kcal', 'prot'], __sleep: ['sleepMin', 'sleepQ'] } });
});

test('routines : cocher, total mémorisé par jour, liste modifiée', async () => {
  const p = await import('../js/core/prefs.js');
  const habits = [{ id: 'a', name: 'Lire' }, { id: 'b', name: 'Méditer' }];
  let day = { date: '2026-11-27' };
  day = { ...day, ...p.toggleHabit(day, 'a', habits) };
  assert.deepEqual([day.habits, day.habitsTotal], [['a'], 2]);
  assert.equal(p.habitsComplete(day), false);
  day = { ...day, ...p.toggleHabit(day, 'b', habits) };
  assert.equal(p.habitsComplete(day), true);
  // décocher tout efface les champs
  assert.deepEqual(p.toggleHabit({ habits: ['a'], habitsTotal: 2 }, 'a', habits), { habits: null, habitsTotal: null });
  // une habitude ajoutée plus tard ne change pas une journée passée
  assert.equal(p.habitsComplete({ habits: ['a', 'b'], habitsTotal: 2 }), true);
  // liste modifiée : la journée suit (habitude supprimée retirée, nouveau total)
  assert.deepEqual(p.reconcileHabits({ habits: ['a', 'b'] }, [{ id: 'b' }, { id: 'c' }, { id: 'd' }]), { habits: ['b'], habitsTotal: 3 });
  assert.equal(p.reconcileHabits({}, habits), null);
  assert.equal(p.habitsComplete({}), false);
});

test('flamme configurable : rubriques au choix, poids sur 3 jours, séances seules', () => {
  const today = '2026-11-27';
  const days = new Map([
    ['2026-11-25', { weight: 80, mood: 4 }],
    ['2026-11-26', { mood: 4, habits: ['a'], habitsTotal: 1 }],
    ['2026-11-27', { mood: 3 }],
  ]);
  // humeur seule
  assert.equal(dayChecklist(days, '2026-11-27', ['mood']).perfect, true);
  // poids : pesée récente suffisante (2 jours), pas au-delà de 3 jours
  assert.equal(dayChecklist(days, '2026-11-27', ['weight']).perfect, true);
  assert.equal(dayChecklist(days, '2026-11-29', ['weight']).perfect, false);
  // routines : toutes cochées ce jour-là
  assert.deepEqual(dayChecklist(days, '2026-11-27', ['mood', 'routines']).missing, ['routines']);
  assert.equal(dayChecklist(days, '2026-11-26', ['routines']).perfect, true);
  // aucun critère : pas de jour parfait
  assert.equal(dayChecklist(days, today, []).perfect, false);
  // flamme sur l'humeur seule, sans règle de séances : 3 jours
  assert.equal(perfectStreak(days, today, { items: ['mood'], weekly: false }), 3);
  // séances seules : chaque jour depuis le début d'utilisation, tant que les semaines passées ont leur minimum
  const opts = { items: [], weekly: true, minSessions: 1, graceUntil: '2026-11-20', sessionDates: [] };
  assert.equal(perfectStreak(days, today, opts), 8); // du 20 au 27 (semaine du 16/11 épargnée)
  assert.equal(flameChecker(days, today, { ...opts, graceUntil: '2026-11-24' })('2026-11-23'), false);
});

test('code ami : saisie et affichage', async () => {
  const p = await import('../js/core/prefs.js');
  assert.equal(p.parseFriendCode('123 456'), '123456');
  assert.equal(p.parseFriendCode('12345'), null);
  assert.equal(p.parseFriendCode(' 012-345 '), '012345');
  assert.equal(p.formatFriendCode('012345'), '012 345');
});

// --- Coach IA : conversion du programme généré ---
test('programme IA : validation, nouveaux exercices, bornes, échauffement unique', async () => {
  const { programToTemplates, exampleProgram } = await import('../js/core/program.js');
  const raw = {
    name: 'Full body 3 jours', summary: 'Progression en double fourchette.',
    new_exercises: [
      { id: 'new_1', name: 'Pompes', muscle: 'Pectoraux', load: 'pdc' },
      { id: 'new_2', name: 'squat', muscle: 'Quadriceps', load: 'kg' }, // existe déjà (Squat) : rapproché
      { id: 'new_3', name: 'Jamais utilisé', muscle: 'Bras', load: 'kg' },
    ],
    sessions: [
      {
        name: 'Full body A', subtitle: 'Bases',
        blocks: [
          { rest_seconds: 9999, items: [{ exercise_id: 'new_2', warmup: true, note: '', sets: [{ count: 20, reps_min: 5, reps_max: 3, label: 'Lourd' }] }] },
          { rest_seconds: 90, items: [
            { exercise_id: 'bench', warmup: true, note: 'RIR 2', sets: [{ count: 3, reps_min: 8, reps_max: 12, label: '' }] },
            { exercise_id: 'new_1', warmup: false, note: '', sets: [] },
          ] },
          { rest_seconds: 60, items: [{ exercise_id: 'inconnu', warmup: false, note: '', sets: [] }] },
        ],
      },
      { name: '', subtitle: '', blocks: [{ rest_seconds: 60, items: [{ exercise_id: 'nope', warmup: false, note: '', sets: [] }] }] },
    ],
  };
  const r = programToTemplates(raw, exercises, { startOrder: 2 });
  assert.equal(r.templates.length, 1); // la 2e séance n'a aucun exercice valide
  const t = r.templates[0];
  assert.equal(t.order, 2);
  assert.equal(t.blocks.length, 2);
  assert.equal(t.blocks[0].rest, 600); // borné
  assert.equal(t.blocks[0].items[0].exerciseId, 'squat'); // rapproché de l'existant
  assert.deepEqual(t.blocks[0].items[0].sets[0], { n: 8, min: 5, max: 5, tag: 'Lourd' });
  assert.equal(t.blocks[1].items[0].warmup, false); // un seul échauffement par séance
  assert.equal(t.blocks[1].items.length, 2); // superset
  assert.deepEqual(t.blocks[1].items[1].sets, [{ n: 3, min: 8, max: 12, tag: '' }]); // séries par défaut
  assert.deepEqual(r.newExercises.map((e) => [e.id, e.load]), [['pompes', 'pdc']]); // créé seulement s'il sert
  assert.deepEqual(r.skipped, ['inconnu', 'nope']);
  // programme exemple : 4 séances aux noms génériques, nouveaux identifiants
  const ex = exampleProgram({ startOrder: 0 });
  assert.deepEqual(ex.map((x) => x.name), ['Haut du corps A', 'Bas du corps A', 'Haut du corps B', 'Bas du corps B']);
  assert.ok(ex.every((x) => !['upper-a', 'lower-a', 'upper-b', 'lower-b'].includes(x.id)));
});

test('widgets personnalisés : fait ou pas, flamme, liste à cocher, résumé', async () => {
  const p = await import('../js/core/prefs.js');
  const water = { id: 'cw_eau', kind: 'number', name: 'Eau', unit: 'verres' };
  const morning = { id: 'cw_matin', kind: 'checklist', name: 'Matin', items: [{ id: 'a', name: 'Lit' }, { id: 'b', name: 'Eau' }] };
  const energy = { id: 'cw_energie', kind: 'emoji', name: 'Énergie', emojis: ['🪫', '😴', '😐', '💪', '⚡'] };
  const med = { id: 'cw_med', kind: 'check', name: 'Méditer' };
  const journal = { id: 'cw_txt', kind: 'text', name: 'Journal' };
  assert.equal(p.customDone(water, 0), true); // 0 verre renseigné = renseigné
  assert.equal(p.customDone(water, null), false);
  assert.equal(p.customDone(energy, 4), true);
  assert.equal(p.customDone(med, true), true);
  assert.equal(p.customDone(journal, '  '), false);
  let v = p.toggleCustomItem(null, 'a', morning.items);
  assert.deepEqual(v, { done: ['a'], total: 2 });
  assert.equal(p.customDone(morning, v), false);
  v = p.toggleCustomItem(v, 'b', morning.items);
  assert.equal(p.customDone(morning, v), true);
  assert.equal(p.toggleCustomItem({ done: ['a'], total: 2 }, 'a', morning.items), null);
  assert.equal(p.customSummary(water, 6.5), '6,5 verres');
  assert.equal(p.customSummary(energy, 5), '⚡');
  assert.equal(p.customSummary(morning, { done: ['a'], total: 2 }), '1/2');
  // Widgets connus, flamme effective, journée parfaite
  const settings = { widgets: ['mood', 'cw_eau', 'cw_inconnu'], flame: ['mood', 'cw_eau'], customWidgets: [water] };
  assert.deepEqual(p.cleanWidgets(settings.widgets, settings.customWidgets), ['mood', 'cw_eau']);
  const rules = p.flameRules(settings);
  assert.deepEqual(rules.items, ['mood', 'cw_eau']);
  const days = new Map([['2026-11-27', { mood: 4, custom: { cw_eau: 8 } }], ['2026-11-26', { mood: 4 }]]);
  assert.equal(dayChecklist(days, '2026-11-27', rules.items, rules.custom).perfect, true);
  assert.deepEqual(dayChecklist(days, '2026-11-26', rules.items, rules.custom).missing, ['eau']);
  assert.equal(p.allWidgets([water]).cw_eau.label, 'Eau');
});

test('objectifs sur widgets : moyenne, dernière valeur, régularité, propositions', async () => {
  const g = await import('../js/core/goals.js');
  const water = { id: 'cw_eau', kind: 'number', name: 'Eau', unit: 'verres' };
  const energy = { id: 'cw_nrj', kind: 'emoji', name: 'Énergie', emojis: ['🪫', '😴', '😐', '💪', '⚡'] };
  const med = { id: 'cw_med', kind: 'check', name: 'Méditer' };
  const custom = [water, energy, med];
  const today = '2026-11-27';
  const days = new Map([
    ['2026-11-27', { mood: 4, custom: { cw_eau: 8, cw_nrj: 4, cw_med: true } }],
    ['2026-11-26', { mood: 3, custom: { cw_eau: 6, cw_nrj: 5 } }],
    ['2026-10-01', { custom: { cw_eau: 1 } }], // hors 30 j
  ]);
  const ctx = { days, sessions: [], today, custom };
  assert.equal(g.currentValue('cavg:cw_eau', {}, ctx).value, 7);
  assert.equal(g.currentValue('clast:cw_eau', {}, ctx).value, 8);
  assert.equal(g.currentValue('cavg:cw_nrj', {}, ctx).value, 4.5);
  assert.equal(g.currentValue('rate:cw_med', {}, ctx).value, 1);
  assert.equal(g.currentValue('rate:mood', {}, ctx).value, 2);
  assert.equal(g.goalDef('cavg:cw_eau', new Map(), custom).fmt(7.25), '7,3 verres');
  assert.equal(g.goalDef('rate:cw_med', new Map(), custom).label, 'Régularité · Méditer');
  assert.equal(g.goalDef('cavg:supprime', new Map(), custom).kind, 'unknown');
  assert.equal(g.evaluateGoal('cavg:cw_eau', { target: 8, dir: 'min' }, ctx).status, 'progress');
  assert.equal(g.evaluateGoal('rate:mood', { target: 2, dir: 'min' }, ctx).status, 'met');
  // propositions limitées aux widgets affichés
  const keys = g.addableGoals(['mood', 'cw_eau', 'cw_med'], custom).map((x) => x.key);
  assert.deepEqual(keys, ['avg:mood', 'rate:mood', 'cavg:cw_eau', 'clast:cw_eau', 'rate:cw_eau', 'rate:cw_med']);
  assert.ok(!g.addableGoals(['mood'], custom).some((x) => x.key.includes('cw_')));
});

test('cartes partagées : flamme, record, valeurs du jour, nettoyage', async () => {
  const sh = await import('../js/core/share.js');
  assert.equal(sh.plantCard(12).payload.value, '12 jours de croissance');
  assert.equal(sh.plantCard(12).payload.title, 'Ma pousse');
  assert.equal(sh.plantCard(45).payload.title, 'Mon arbuste');
  assert.equal(sh.plantCard(1).body, '🌰 Ma graine : 1 jour de croissance (pousse dans 6 jours)');
  assert.equal(sh.plantCard(0).payload.value, 'à arroser aujourd’hui');
  assert.equal(sh.plantCard(400).payload.sub, 'la vie est revenue 🌍');
  // Record : séance après une première séance de référence
  const s1 = done('upper-a', new Date(2026, 10, 20, 18).getTime(), { bench: [[100, 5]] });
  const s2 = done('upper-a', new Date(2026, 10, 24, 18).getTime(), { bench: [[105, 5]] });
  const recs = sh.recentRecords([s2, s1], exercises, 80);
  assert.equal(recs.length, 1);
  const rc = sh.recordCard(recs[0], exercises.get('bench'), 'mardi');
  assert.equal(rc.payload.value, 'Développé couché : 105 kg × 5');
  assert.equal(rc.payload.sub, 'charge la plus lourde · mardi');
  // Valeurs du jour, widgets intégrés et personnalisés
  const water = { id: 'cw_eau', kind: 'number', name: 'Eau', unit: 'verres', emoji: '💧', color: '#22c3d6' };
  const cards = sh.dayCards({ steps: 12340, mood: 5, custom: { cw_eau: 8 } }, ['sleep', 'mood', 'steps', 'cw_eau'], [water]);
  const sp = (x) => x.replace(/\s/g, ' '); // espaces fines insécables du format français
  assert.deepEqual(cards.map((c) => sp(c.payload.value)), ['Très bien', '12 340 pas', '8 verres']);
  assert.equal(sp(cards[1].body), '👟 Mes pas : 12 340 pas');
  // Carte reçue d'un autre téléphone : bornée et sans couleur douteuse
  const dirty = sh.cleanCard({ type: 'hack', emoji: '😈', title: 'x'.repeat(100), value: 'v', color: 'red;background:url(x)' });
  assert.equal(dirty.type, 'stat');
  assert.equal(dirty.title.length, 40);
  assert.equal(dirty.color, '');
  assert.equal(sh.cleanCard(null), null);
});

test('carte de séance : durée, records et détail des exercices', async () => {
  const sh = await import('../js/core/share.js');
  const s1 = done('upper-a', new Date(2026, 10, 20, 18).getTime(), { bench: [[100, 5]] });
  const s2 = done('upper-a', new Date(2026, 10, 24, 18).getTime(), { bench: [[105, 5], [105, 4]], pullup: [[0, 8]] });
  s2.name = 'Haut du corps A';
  const c = sh.sessionCard(s2, exercises, 80, '#8b93ff', [s2, s1]);
  assert.equal(c.payload.emoji, '🏆');
  assert.equal(c.payload.value, 'Haut du corps A');
  assert.ok(c.payload.sub.includes('3 séries') && c.payload.sub.includes('1 record 👑'), c.payload.sub);
  assert.deepEqual(c.payload.lines, ['👑 Développé couché · 105×5 · 105×4', 'Tractions · PDC×8']);
  // Sans historique : pas de records, mais le détail reste
  const c2 = sh.sessionCard(s1, exercises, 80);
  assert.equal(c2.payload.emoji, '🏋️');
  assert.equal(c2.payload.lines.length, 1);
  // Les lignes reçues sont bornées
  assert.equal(sh.cleanCard({ type: 'session', lines: Array(20).fill('x'.repeat(200)) }).lines.length, 8);
});

test('partage de séances et programmes : aller-retour jusqu’à l’import', async () => {
  const sh = await import('../js/core/share.js');
  const { programToTemplates } = await import('../js/core/program.js');
  const zeus = upperA;
  const tc = sh.templateCard(zeus, exercises);
  assert.equal(tc.payload.type, 'template');
  assert.equal(tc.payload.template.blocks.length, zeus.blocks.length);
  assert.ok(tc.body.startsWith('📋 Séance à essayer : Zeus'));
  // Import chez un ami qui a la même bibliothèque : exercices réutilisés, plan et repos conservés
  const imported = programToTemplates(sh.sharedToProgram([sh.cleanCard(tc.payload).template]), exercises, { startOrder: 3 });
  const t = imported.templates[0];
  assert.equal(t.name, 'Zeus');
  assert.equal(t.order, 3);
  assert.equal(t.color, zeus.color);
  assert.equal(imported.newExercises.length, 0);
  assert.equal(t.blocks[0].items[0].exerciseId, 'bench');
  assert.deepEqual(t.blocks[0].items[0].sets.map((g) => [g.n, g.min, g.max, g.tag]), [[3, 3, 5, 'Lourd'], [2, 8, 8, 'Léger']]);
  assert.equal(t.blocks[0].rest, zeus.blocks[0].rest);
  // Chez un ami sans cet exercice : il est créé
  const lib = new Map([...exercises].filter(([id]) => id !== 'reverse_pec_deck'));
  const imp2 = programToTemplates(sh.sharedToProgram([sh.cleanCard(tc.payload).template]), lib);
  assert.deepEqual(imp2.newExercises.map((e) => e.name), ['Pec deck inversé']);
  // Programme complet
  const pc = sh.programCard(templates, exercises, 'Lucas');
  assert.equal(pc.payload.program.name, 'Programme de Lucas');
  assert.equal(sh.cleanCard(pc.payload).program.templates.length, 4);
  assert.ok(JSON.stringify(pc.payload).length < 12000, `taille ${JSON.stringify(pc.payload).length}`);
  // Données reçues bornées
  const evil = sh.cleanCard({ type: 'template', template: { name: 'x', blocks: Array(40).fill({ rest: 99999, items: [{ name: 'A', load: 'nope', plan: [[99, -5, 1000, 'tag'.repeat(10)]] }] }) } });
  assert.equal(evil.template.blocks.length, 15);
  assert.deepEqual(evil.template.blocks[0].items[0].plan[0], [8, 1, 60, 'tagtagtagtagta']);
  assert.equal(evil.template.blocks[0].rest, 600);
  assert.equal(evil.template.blocks[0].items[0].load, 'kg');
});

test('carte de séance réalisée : performances et plan importables', async () => {
  const sh = await import('../js/core/share.js');
  const s = done('upper-a', new Date(2026, 10, 24, 18).getTime(), { bench: [[105, 5], [105, 4]] });
  s.blocks[0].items[0].plan = { sets: [{ n: 3, min: 3, max: 5, tag: 'Lourd' }], warmup: true };
  const c = sh.sessionCard(s, exercises, 80);
  const it = c.payload.session.blocks[0].items[0];
  assert.deepEqual([it.name, it.plan, it.done, it.warmup], ['Développé couché', [[3, 3, 5, 'Lourd']], [[105, 5], [105, 4]], true]);
  assert.equal(c.payload.session.sets, 2);
});

test('graphique partagé : 7 jours de sommeil', async () => {
  const sh = await import('../js/core/share.js');
  const today = '2026-11-27';
  const days = new Map([['2026-11-27', { sleepMin: 420 }], ['2026-11-25', { sleepMin: 480 }], ['2026-11-10', { sleepMin: 300 }]]);
  const c = sh.chartCard(days, 'sleepMin', today, { range: 7, goal: 480 });
  assert.equal(c.payload.chart.values.length, 7);
  assert.deepEqual(c.payload.chart.values.filter((v) => v != null), [480, 420]);
  assert.equal(c.payload.chart.goal, 480);
  assert.equal(c.payload.value, '7 h 30 en moyenne');
  assert.equal(c.payload.sub, '7 derniers jours · 2 j renseignés');
  assert.equal(sh.chartCard(new Map(), 'steps', today), null);
  const water = { id: 'cw_eau', kind: 'number', name: 'Eau', unit: 'verres', emoji: '💧', color: '#22c3d6', target: 8 };
  const cw = sh.chartCard(new Map([['2026-11-27', { custom: { cw_eau: 6 } }]]), 'custom', today, { custom: water });
  assert.equal(cw.payload.chart.goal, 8);
  assert.equal(cw.payload.title, 'Eau');
  assert.equal(sh.cleanCard({ type: 'chart', chart: { field: 'x', values: ['a', null] } }).chart, undefined);
});

test('phrase d’accueil : naturelle selon l’heure, le reste à faire, la plante et les séances', async () => {
  const { greetingMessage, frenchList, todoText } = await import('../js/core/greeting.js');
  const { STAGES } = await import('../js/core/growth.js');
  const [seed, sprout, shrub] = STAGES;
  const today = '2026-11-27';
  const items = ['sleep', 'nutrition', 'mood'];
  const c = (day) => dayChecklist(new Map([[today, day]]), today, items);
  assert.equal(frenchList(['a', 'b', 'c']), 'a, b et c');
  assert.equal(todoText(c({ mood: 3 })), 'ta nuit et tes repas');
  assert.equal(greetingMessage(c({}), true, null, { hour: 8 }), 'Bien dormi ? Commence par noter ta nuit.');
  assert.equal(greetingMessage(c({}), true, null, { hour: 14 }), 'Quand tu as une minute, note ta nuit, tes repas et ton humeur.');
  assert.equal(greetingMessage(c({}), true, null, { hour: 21, stage: sprout }), 'Ta pousse a soif 💧 Note ta nuit, tes repas et ton humeur pour l’arroser.');
  assert.equal(greetingMessage(c({ sleepMin: 420, sleepQ: 4 }), true, null, { hour: 14, stage: shrub }), 'Encore tes repas et ton humeur pour arroser ton arbuste.');
  assert.equal(greetingMessage(c({ sleepMin: 420, sleepQ: 4, mood: 4 }), true, null, { hour: 14 }), 'Plus que tes repas pour arroser ta graine.');
  assert.equal(greetingMessage(c({ sleepMin: 420, sleepQ: 4, mood: 4 }), true, null, { hour: 21, stage: sprout }), 'Plus que tes repas pour arroser ta pousse 🌙');
  const full = { sleepMin: 420, sleepQ: 4, mood: 4, kcal: 2400, prot: 150 };
  assert.equal(greetingMessage(c(full), true, null, { streak: 12, stage: sprout, next: shrub, toNext: 18 }), 'Ta pousse a 12 jours et grandit 💧');
  assert.equal(greetingMessage(c(full), true, null, { streak: 1, stage: seed, next: sprout, toNext: 6 }), 'Journée réussie, ta graine est arrosée 💧');
  assert.equal(greetingMessage(c(full), true, null, { streak: 28, stage: sprout, next: shrub, toNext: 2 }), 'Ta pousse devient un arbuste dans 2 jours 🌱');
  // Séances de la semaine
  assert.equal(greetingMessage(c(full), true, { needed: 1, daysLeft: 4 }, { streak: 3, stage: seed, next: sprout, toNext: 4 }),
    'Ta graine a 3 jours et grandit 💧 Encore une séance cette semaine et ta graine sera à l’abri.');
  assert.equal(greetingMessage(c(full), true, { needed: 2, daysLeft: 2 }, { streak: 40, stage: shrub, next: STAGES[3], toNext: 50 }),
    'Ton arbuste a 40 jours et grandit 💧 Il te faut encore 2 séances d’ici dimanche pour ton arbuste.');
  // Jour passé, sans critère quotidien
  assert.equal(greetingMessage(c({ mood: 3 }), false, null), 'Ce jour-là, il manquait ta nuit et tes repas.');
  assert.equal(greetingMessage(dayChecklist(new Map(), today, []), true, null), 'Belle journée à toi ✨');
});

test('objectifs tirés des widgets : défauts d’un nouveau compte et suivi des changements', async () => {
  const g = await import('../js/core/goals.js');
  assert.deepEqual(g.DEFAULT_GOAL_LIST, []);
  assert.deepEqual(g.DEFAULT_OBJECTIVES, {});
  const water = { id: 'cw_eau', kind: 'number', name: 'Eau', unit: 'verres', target: 8, dir: 'min' };
  const settings = {
    widgets: ['sleep', 'mood', 'nutrition', 'steps', 'training', 'cw_eau'],
    customWidgets: [water],
    goals: { sleepMin: 480, kcal: 2200, prot: null, steps: 8000, minSessions: 3 },
    objectives: { weight: { target: 72, dir: 'max', start: 78 } },
  };
  const d = g.goalsFromWidgets(settings);
  // Humeur (sans objectif) et poids (widget non affiché) absents ; calories « au plus » car le poids visé baisse
  assert.deepEqual(d.goalList, ['sleep', 'kcal', 'avg:steps', 'sessions', 'cavg:cw_eau']);
  assert.deepEqual([d.objectives.sleep.target, d.objectives.kcal.dir, d.objectives['avg:steps'].target, d.objectives.sessions.target, d.objectives['cavg:cw_eau'].target], [480, 'max', 8000, 3, 8]);
  assert.ok(!d.goalList.includes('bench'));
  assert.deepEqual(g.goalsFromWidgets({ ...settings, widgets: ['weight', 'mood'] }).goalList, ['weight']);
  // Suivi : objectif resté sur la valeur du widget -> il suit ; réglé à la main -> intact
  const next = { ...settings, goalList: d.goalList, objectives: { ...d.objectives, 'avg:steps': { target: 12000, dir: 'min' } } };
  const follow = g.followWidgetTargets(next, { ...next, goals: { ...next.goals, sleepMin: 450, steps: 9000 } });
  assert.deepEqual(Object.keys(follow.objectives), ['sleep']);
  assert.equal(follow.objectives.sleep.target, 450);
  assert.equal(follow.goalList, undefined);
  // Widget qui reçoit un objectif : il apparaît dans la liste
  const add = g.followWidgetTargets(next, { ...next, goals: { ...next.goals, prot: 140 } });
  assert.deepEqual(add.goalList, [...d.goalList, 'avg:prot']);
  assert.equal(add.objectives['avg:prot'].target, 140);
  // Rien ne change -> null
  assert.equal(g.followWidgetTargets(next, { ...next, theme: 'winter' }), null);
});

test('Grow : la graine pousse, gagne des engrais et fane sans eux', async () => {
  const gr = await import('../js/core/growth.js');
  const { addDays } = await import('../js/core/date.js');
  const today = '2026-11-27';
  // Humeur seule comme critère ; `pattern` : du plus ancien à aujourd'hui, 1 = renseignée
  const run = (pattern, extra = {}) => {
    const days = new Map();
    [...pattern].forEach((c, i) => { if (c === '1') days.set(addDays(today, -(pattern.length - 1 - i)), { mood: 4 }); });
    return gr.growth(days, today, { items: ['mood'], weekly: false, ...extra });
  };
  assert.deepEqual([0, 6, 7, 29, 30, 89, 90, 180, 364, 365].map((n) => gr.stageOf(n).id), ['seed', 'seed', 'sprout', 'sprout', 'shrub', 'shrub', 'tree', 'oak', 'oak', 'world']);
  let g = run('1111111111');
  assert.deepEqual([g.streak, g.stage.name, g.fertilizer, g.next.name, g.toNext, g.todayDone], [10, 'Pousse', 1, 'Arbuste', 20, true]);
  // Aujourd'hui pas encore renseigné : jamais pénalisé
  g = run('11111111110');
  assert.deepEqual([g.streak, g.fertilizer, g.todayDone], [10, 1, false]);
  // Un jour oublié après une semaine parfaite : l'engrais le rattrape
  g = run('1111111' + '0' + '111');
  assert.deepEqual([g.streak, g.fertilizer, g.saved.size], [10, 0, 1]);
  // Sans engrais : la plante fane, nouvelle graine
  g = run('111111' + '0' + '11');
  assert.deepEqual([g.streak, g.stage.id, g.best, g.wilted], [2, 'seed', 6, addDays(today, -2)]);
  // Deux oublis d'affilée avec un seul engrais : le second fait faner
  g = run('1111111' + '00' + '1');
  assert.deepEqual([g.streak, g.saved.size], [1, 1]);
  // Réserve plafonnée à 3
  g = run('1'.repeat(35));
  assert.deepEqual([g.fertilizer, g.nextFertilizer, g.stage.name], [3, null, 'Arbuste']);
  // Séances : semaine terminée sous le minimum rattrapée par un engrais
  const days = new Map();
  for (let i = 0; i < 20; i++) days.set(addDays(today, -i), { mood: 4 });
  const sessionDates = [];
  for (let w = 1; w <= 3; w++) for (let s = 0; s < 3; s++) sessionDates.push(addDays('2026-11-23', -7 * w + s)); // 3 semaines passées complètes
  sessionDates.splice(0, 2); // semaine du 16 : une seule séance
  g = gr.growth(days, today, { items: ['mood'], weekly: true, minSessions: 3, sessionDates });
  assert.deepEqual([g.streak, g.savedWeeks.has('2026-11-16')], [20, true]);
});

test('Grow : engrais offerts à la création du compte', async () => {
  const gr = await import('../js/core/growth.js');
  const { addDays } = await import('../js/core/date.js');
  const today = '2026-11-27';
  const days = new Map();
  // 3 jours arrosés, un oubli, 2 jours arrosés : les engrais de départ rattrapent l'oubli
  ['1', '1', '1', '0', '1', '1'].forEach((c, i) => { if (c === '1') days.set(addDays(today, -(5 - i)), { mood: 4 }); });
  const g = gr.growth(days, today, { items: ['mood'], weekly: false, fertilizer: 2 });
  assert.deepEqual([g.streak, g.fertilizer, g.saved.size], [5, 1, 1]);
  assert.equal(gr.growth(new Map(), today, { items: ['mood'], weekly: false, fertilizer: 2 }).fertilizer, 2);
  assert.equal(gr.growth(new Map(), today, { items: ['mood'], weekly: false, fertilizer: 9 }).fertilizer, 3);
  // Sans engrais de départ : la plante fane
  assert.equal(gr.growth(days, today, { items: ['mood'], weekly: false }).streak, 2);
});

test('Grow : sans engrais, la plante perd un stade au lieu de repartir de zéro', async () => {
  const gr = await import('../js/core/growth.js');
  const { addDays } = await import('../js/core/date.js');
  const today = '2026-11-27';
  const run = (pattern) => {
    const days = new Map();
    [...pattern].forEach((c, i) => { if (c === '1') days.set(addDays(today, -(pattern.length - 1 - i)), { mood: 4 }); });
    return gr.growth(days, today, { items: ['mood'], weekly: false });
  };
  // 35 jours (arbuste, 3 engrais), 4 oublis : 3 rattrapés, le 4e fait redescendre à « pousse » (7 jours), puis 2 jours arrosés
  let g = run('1'.repeat(35) + '0000' + '11');
  assert.deepEqual([g.streak, g.stage.id, g.fall.from, g.fall.to, g.saved.size, g.best], [9, 'sprout', 'shrub', 'sprout', 3, 35]);
  // Arbre-monde (400 jours) sans engrais : redevient un chêne de 180 jours
  g = run('1'.repeat(400) + '0000' + '1');
  assert.deepEqual([g.streak, g.stage.id, g.fall.from], [181, 'oak', 'world']);
  // Une graine qui oublie repart de zéro
  g = run('11101');
  assert.deepEqual([g.streak, g.fall.from, g.fall.to], [1, 'seed', 'seed']);
});


test('Grow : retour en force après une perte de stade', async () => {
  const gr = await import('../js/core/growth.js');
  const { addDays } = await import('../js/core/date.js');
  const today = '2026-11-27';
  const run = (pattern) => {
    const days = new Map();
    [...pattern].forEach((c, i) => { if (c === '1') days.set(addDays(today, -(pattern.length - 1 - i)), { mood: 4 }); });
    return gr.growth(days, today, { items: ['mood'], weekly: false });
  };
  // 6 jours sans engrais, un oubli (perte), puis 3 jours arrosés d'affilée : un engrais offert
  let g = run('111111' + '0' + '111');
  assert.deepEqual([g.streak, g.fertilizer, g.comebackAt, g.comebackIn], [3, 1, today, null]);
  // Encore un jour à arroser pour l'engrais
  g = run('111111' + '0' + '11');
  assert.deepEqual([g.fertilizer, g.comebackAt, g.comebackIn], [0, null, 1]);
  // Jours de croissance à la fin de chaque jour (bilan de la semaine)
  assert.deepEqual([-3, -2, -1, 0].map((n) => g.trail.get(addDays(today, n))), [6, 0, 1, 2]);
});

test('Grow : l’engrais se propose au lieu de s’utiliser tout seul', async () => {
  const gr = await import('../js/core/growth.js');
  const { addDays } = await import('../js/core/date.js');
  const today = '2026-11-27';
  const daysOf = (pattern) => {
    const days = new Map();
    [...pattern].forEach((c, i) => { if (c === '1') days.set(addDays(today, -(pattern.length - 1 - i)), { mood: 4 }); });
    return days;
  };
  const opts = { items: ['mood'], weekly: false, manualFrom: addDays(today, -60) };
  // Arbuste de 35 jours (3 engrais), oubli hier, arrosée aujourd'hui : la chute attend la décision, l'engrais est encore là
  let days = daysOf('1'.repeat(35) + '0' + '1');
  let g = gr.growth(days, today, opts);
  assert.deepEqual([g.streak, g.stage.id, g.fertilizer, g.pending.length, g.pending[0].key, g.pending[0].from], [8, 'sprout', 3, 1, addDays(today, -1), 35]);
  const offer = gr.rescueOffer(days, today, opts);
  assert.deepEqual([offer.worth, offer.used, offer.after.streak, offer.after.fertilizer], [true, 1, 36, 2]);
  // Accepté : l'engrais rattrape l'oubli
  g = gr.growth(days, today, { ...opts, rescues: offer.decisions });
  assert.deepEqual([g.streak, g.fertilizer, g.pending.length, g.saved.has(addDays(today, -1))], [36, 2, 0, true]);
  assert.equal(gr.rescueOffer(days, today, { ...opts, rescues: offer.decisions }), null);
  // Refusé : la chute reste, l'engrais aussi
  g = gr.growth(days, today, { ...opts, rescues: offer.skip });
  assert.deepEqual([g.streak, g.fertilizer, g.pending.length], [8, 3, 0]);
  // Oubli d'avant la mise à jour (manualFrom) : l'engrais s'utilise tout seul, comme avant
  g = gr.growth(days, today, { ...opts, manualFrom: today });
  assert.deepEqual([g.streak, g.fertilizer, g.pending.length], [36, 2, 0]);
  // Trop de jours oubliés d'affilée : l'engrais ne changerait rien, mieux vaut le garder
  days = daysOf('1'.repeat(10) + '000000' + '0');
  const useless = gr.rescueOffer(days, today, opts);
  assert.deepEqual([useless.worth, useless.pending.length, useless.before.fertilizer], [false, 1, 1]);
  // Semaine sous le minimum de séances : clé « w » + lundi de la semaine
  days = new Map();
  for (let i = 0; i < 20; i++) days.set(addDays(today, -i), { mood: 4 });
  const sessionDates = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-17'];
  const wo = { items: ['mood'], weekly: true, minSessions: 3, sessionDates, manualFrom: '2026-11-01' };
  const weekOffer = gr.rescueOffer(days, today, wo);
  assert.deepEqual([weekOffer.pending[0].key, weekOffer.before.streak, weekOffer.after.streak, weekOffer.after.savedWeeks.has('2026-11-16')], ['w2026-11-16', 5, 20, true]);
});

test('bilan de la semaine : jours arrosés, croissance, séances, carte partagée', async () => {
  const gr = await import('../js/core/growth.js');
  const { addDays, keysBetween } = await import('../js/core/date.js');
  const { weekRecap, recapWeek } = await import('../js/core/recap.js');
  const { recapCard, cleanCard } = await import('../js/core/share.js');
  assert.equal(recapWeek('2026-11-30', 9), '2026-11-23'); // lundi : la semaine passée
  assert.equal(recapWeek('2026-11-29', 19), '2026-11-23'); // dimanche soir : la semaine qui se termine
  assert.equal(recapWeek('2026-11-29', 10), '2026-11-16'); // dimanche matin : encore la précédente
  const today = '2026-11-30';
  const days = new Map();
  for (const k of keysBetween('2026-11-10', '2026-11-29')) if (k !== '2026-11-25') days.set(k, { mood: 4 });
  const g = gr.growth(days, today, { items: ['mood'], weekly: false });
  const r = weekRecap(g, '2026-11-23', { days, today, sessionDates: ['2026-11-24', '2026-11-26', '2026-11-20'], widgets: ['mood'], recordDates: [new Date('2026-11-26T18:00:00').getTime()] });
  assert.deepEqual(r.week, ['w', 'w', 's', 'w', 'w', 'w', 'w']);
  assert.deepEqual([r.watered, r.saved, r.complete, r.before, r.after, r.grew, r.from.id, r.to.id, r.stageUp, r.fell], [6, 1, true, 13, 19, 6, 'sprout', 'sprout', false, false]);
  assert.deepEqual([r.sessions, r.mood, r.records, r.sleep], [2, 4, 1, null]);
  assert.equal(r.title, 'Belle semaine 💧');
  assert.equal(r.text, 'Ta pousse a pris 6 jours : 19 jours de croissance.');
  // Semaine en cours : jours à venir, rien d'oublié
  const cur = weekRecap(g, '2026-11-30', { days, today });
  assert.deepEqual([cur.week.join(''), cur.complete, cur.counted], ['fffffff', false, 0]);
  // Carte partagée : les 7 jours passent le nettoyage
  const c = recapCard(r);
  const p = cleanCard(JSON.parse(JSON.stringify(c.payload)));
  assert.deepEqual([p.type, p.value, p.sub, p.week.join('')], ['recap', '6/7 jours arrosés', 'Pousse · 19 jours de croissance', 'wwswwww']);
  assert.ok(p.lines.some((l) => l.includes('2 séances')) && p.lines.some((l) => l.includes('1 engrais')));
  assert.deepEqual(cleanCard({ type: 'recap', week: ['w', 'zz', 3, 'm'] }).week, ['w', 'n', 'n', 'm']);
});

test('déblocage progressif : nouveaux comptes seulement, jamais reverrouillé', async () => {
  const u = await import('../js/core/unlocks.js');
  assert.equal(u.isUnlockedIn({}, 'charts'), true); // installation existante : tout est là
  const meta = { progressive: true, unlocked: [] };
  assert.equal(u.isUnlockedIn(meta, 'charts'), false);
  assert.deepEqual(u.newUnlocks(meta, 2), []);
  assert.deepEqual(u.newUnlocks(meta, 3).map((x) => x.id), ['charts']);
  assert.deepEqual(u.newUnlocks(meta, 9).map((x) => x.id), ['charts', 'goals', 'groups']);
  const later = { progressive: true, unlocked: ['charts'] };
  assert.equal(u.isUnlockedIn(later, 'charts'), true);
  assert.equal(u.nextUnlock(later).id, 'goals');
  assert.equal(u.nextUnlock({ progressive: true, unlocked: ['charts', 'goals', 'groups'] }), null);
  assert.equal(u.nextUnlock({}), null);
});


test('onboarding : objectifs proposés par centre d’intérêt, modèle « Traitement » en liste', async () => {
  const p = await import('../js/core/prefs.js');
  assert.deepEqual(p.objectivesForInterest('health'), { widgets: ['sleep', 'mood'], presets: ['treatment'] });
  assert.deepEqual(p.objectivesForInterest('sport'), { widgets: ['sleep', 'nutrition', 'training'], presets: [] });
  assert.deepEqual(p.objectivesForInterest('inconnu'), { widgets: [], presets: [] });
  for (const x of p.INTERESTS) for (const o of x.objectives) assert.ok(p.WIDGETS[o] || p.PRESETS[o.slice(2)], o);
  // Plusieurs traitements : une liste à cocher, faite quand tout est pris
  const w = p.presetWidget('treatment', { id: 'cw_t', items: [{ id: 'a', name: 'Matin' }, { id: 'b', name: 'Soir' }] });
  assert.deepEqual([w.kind, w.preset, w.name, w.items.length], ['checklist', 'treatment', 'Traitement', 2]);
  const half = p.toggleCustomItem(null, 'a', w.items);
  assert.equal(p.customDone(w, half), false);
  assert.equal(p.customDone(w, p.toggleCustomItem(half, 'b', w.items)), true);
  assert.equal(p.presetWidget('treatment', { id: 'cw_u' }).items[0].name, 'Mon traitement');
  const water = p.presetWidget('water', { id: 'cw_w' });
  assert.deepEqual([water.kind, water.unit, water.target, water.step], ['number', 'verres', 8, 1]);
  // Arrosage : les modèles « à faire chaque jour » arrosent la graine
  assert.deepEqual(p.PRESET_IDS.filter((k) => p.PRESETS[k].water), ['treatment', 'meditation', 'reading']);
});

test('feed : texte de repli d’une carte (pour ne pas l’afficher en double)', async () => {
  const s = await import('../js/core/share.js');
  const c = s.plantCard(12);
  assert.equal(s.cardFallback(c.payload), c.body);
  assert.equal(s.cardFallback(s.cleanCard(JSON.parse(JSON.stringify(c.payload)))), c.body);
});

test('discussion : un message avec la carte (légende), modifiable ou retiré', async () => {
  const s = await import('../js/core/share.js');
  const c = s.plantCard(12);
  // Avec un texte : il devient la légende de la carte et le texte de l'aperçu / de la notification
  const m = s.cardMessage(c, '  Regarde ma pousse !  ');
  assert.deepEqual([m.body, m.payload.note, s.cleanCard(m.payload).note], ['Regarde ma pousse !', 'Regarde ma pousse !', 'Regarde ma pousse !']);
  assert.equal(c.payload.note, undefined); // la carte d'origine n'est pas touchée
  // Sans texte (ou légende retirée) : la carte seule, avec son texte de repli
  const bare = s.cardMessage({ payload: m.payload }, '');
  assert.deepEqual([bare.body, bare.payload.note, s.cleanCard(bare.payload).note], [c.body, undefined, undefined]);
  assert.equal(s.cleanCard({ ...c.payload, note: '   ' }).note, undefined);
  assert.equal(s.cleanCard({ ...c.payload, note: 'x'.repeat(2000) }).note.length, 1000);
});

test('historique des exercices : séries saisies sans ✓, séances à compléter, anciennes séries sans type', async () => {
  const t = await import('../js/core/training.js');
  // Séance ajoutée après coup : propositions pré-remplies, rien de validé -> absente de l'historique, signalée à compléter
  const past = createSession(upperA, { sessions: [], exercises, now: Date.parse('2026-11-25T18:00:00') });
  past.status = 'done';
  assert.equal(t.exerciseHistory('bench', [past], exercises.get('bench'), 80).length, 0);
  assert.deepEqual(t.unfilledSessions('bench', [past]).map((x) => x.id), [past.id]);
  // Charge tapée sur une série de bench, sans ✓ : comptée à la fin de la correction (reps proposées reprises)
  const bench = past.blocks[0].items[0];
  const work = bench.sets.find((x) => x.kind === 'work');
  work.w = 100;
  work.pr = 5;
  assert.equal(t.validateTyped(past, exercises), 1);
  assert.deepEqual([work.done, work.w, work.r], [true, 100, 5]);
  assert.equal(t.exerciseHistory('bench', [past], exercises.get('bench'), 80).length, 1);
  assert.equal(t.unfilledSessions('bench', [past]).length, 0);
  // « Enregistrer les séries proposées » : seules celles qui ont une charge et des reps sont validées
  const other = createSession(upperA, { sessions: [], exercises, now: Date.parse('2026-11-26T18:00:00') });
  for (const it of other.blocks.flatMap((b) => b.items)) for (const x of it.sets) { x.pw = x.pw ?? 50; x.pr = x.pr ?? 8; }
  const total = other.blocks.flatMap((b) => b.items).reduce((n, it) => n + it.sets.length, 0);
  assert.equal(t.validateTyped(other, exercises, { all: true }), total);
  // Série validée d'une ancienne sauvegarde, sans type : comptée comme série de travail
  const old = done('upper-a', Date.parse('2026-11-20T18:00:00'), { bench: [[100, 5]] });
  delete old.blocks[0].items[0].sets[0].kind;
  assert.equal(t.exerciseHistory('bench', [old], exercises.get('bench'), 80)[0].topW, 100);
});


test('vitrine du profil : rien par défaut, seulement ce qui est choisi', async () => {
  const { showcaseOf } = await import('../js/core/showcase.js');
  const gr = await import('../js/core/growth.js');
  const { addDays, keysBetween } = await import('../js/core/date.js');
  const today = '2026-11-29';
  const days = new Map();
  for (const k of keysBetween(addDays(today, -9), today)) if (k !== addDays(today, -2)) days.set(k, { mood: 4, sleepMin: 470, sleepQ: 4 });
  const g = gr.growth(days, today, { items: ['mood'], weekly: false });
  const base = { widgets: ['sleep', 'mood', 'training'], customWidgets: [], goals: { minSessions: 3 } };
  assert.equal(showcaseOf(base, { days, today, g }), null);
  assert.equal(showcaseOf({ ...base, showcase: { plant: false, widgets: [], goals: [] } }, { days, today, g }), null);
  const sc = showcaseOf({ ...base, showcase: { plant: true, widgets: ['mood', 'training', 'weight'], goals: [] } },
    { days, today, g, sessions: [{ startedAt: new Date(today + 'T18:00:00').getTime() }] });
  assert.deepEqual(sc.plant, { stage: g.stage.id, days: g.streak });
  // Ce qui a été noté aujourd'hui (le poids n'est pas un objectif affiché : ignoré) ; l'entraînement : la dernière séance
  const { MOODS } = await import('../js/core/metrics.js');
  assert.deepEqual(sc.objectives.map((o) => [o.label, o.value]), [['Humeur', `${MOODS[4].emoji} ${MOODS[4].label}`], ['Entraînement', 'Séance · aujourd’hui']]);
  assert.equal(sc.date, today);
  const empty = showcaseOf({ ...base, showcase: { plant: false, widgets: ['sleep'], goals: [] } }, { days: new Map(), today, g });
  assert.deepEqual([empty.objectives[0].value, empty.objectives[0].empty], ['Pas encore noté', true]);
  assert.equal(sc.targets, undefined);
});


test('onboarding : plusieurs centres d’intérêt (3 au plus), objectifs réunis', async () => {
  const p = await import('../js/core/prefs.js');
  assert.equal(p.MAX_INTERESTS, 3);
  assert.deepEqual(p.objectivesForInterests(['sport', 'health']), { widgets: ['sleep', 'mood', 'nutrition', 'training'], presets: ['treatment'] });
  assert.deepEqual(p.objectivesForInterests(['diet', 'activity', 'sleep']), { widgets: ['sleep', 'mood', 'weight', 'nutrition', 'steps'], presets: ['water', 'meditation'] });
  assert.deepEqual(p.objectivesForInterests([]), { widgets: [], presets: [] });
});

test('nutrition personnalisable : calories ± macros, qualité des repas, oui / non', async () => {
  const p = await import('../js/core/prefs.js');
  const m = await import('../js/core/metrics.js');
  assert.deepEqual(p.nutritionMode({}), { mode: 'kcal', macros: ['prot'] }); // historique : calories + protéines
  assert.deepEqual(p.nutritionMode({ nutrition: { mode: 'kcal', macros: ['fat', 'prot', 'x'] } }), { mode: 'kcal', macros: ['prot', 'fat'] });
  assert.deepEqual(p.nutritionMode({ nutrition: { mode: 'kcal', macros: [] } }), { mode: 'kcal', macros: [] });
  assert.deepEqual(p.nutritionFields(p.nutritionMode({ nutrition: { mode: 'quality' } })), ['foodQ']);
  assert.deepEqual(p.nutritionFields(p.nutritionMode({ nutrition: { mode: 'check' } })), ['ateWell']);
  const days = new Map([['2026-11-29', { kcal: 2100 }], ['2026-11-28', { foodQ: 4 }], ['2026-11-27', { ateWell: true }]]);
  const done = (settings, k) => m.dayChecklist(days, k, ['nutrition'], p.flameRules({ ...settings, widgets: ['nutrition'], flame: ['nutrition'] }).custom).perfect;
  assert.equal(done({}, '2026-11-29'), false); // il manque les protéines
  assert.equal(done({ nutrition: { mode: 'kcal', macros: [] } }, '2026-11-29'), true);
  assert.equal(done({ nutrition: { mode: 'quality' } }, '2026-11-28'), true);
  assert.equal(done({ nutrition: { mode: 'check' } }, '2026-11-27'), true);
  assert.equal(done({ nutrition: { mode: 'check' } }, '2026-11-28'), false);
  // Cibles proposées selon le mode
  const g = await import('../js/core/goals.js');
  const keys = (n) => [...g.widgetTargets({ widgets: ['nutrition'], goals: { kcal: 2200, prot: 140, carbs: 250, fat: 70 }, nutrition: n }).keys()];
  assert.deepEqual(keys(undefined), ['kcal', 'avg:prot']);
  assert.deepEqual(keys({ mode: 'kcal', macros: ['carbs', 'fat'] }), ['kcal', 'avg:carbs', 'avg:fat']);
  assert.deepEqual(keys({ mode: 'quality' }), []);
});


test('sommeil personnalisable : durée et / ou qualité (émojis ou chiffres)', async () => {
  const p = await import('../js/core/prefs.js');
  const m = await import('../js/core/metrics.js');
  assert.deepEqual(p.sleepMode({}), { duration: true, quality: 'emoji' });
  assert.deepEqual(p.sleepMode({ sleep: { duration: false, quality: 'none' } }), { duration: true, quality: 'none' }); // jamais rien à noter
  assert.deepEqual(p.sleepFields(p.sleepMode({ sleep: { duration: false, quality: 'emoji' } })), ['sleepQ']);
  assert.deepEqual(p.sleepFields(p.sleepMode({ sleep: { quality: 'none' } })), ['sleepMin']);
  const days = new Map([['2026-11-29', { sleepMin: 450 }], ['2026-11-28', { sleepQ: 4 }]]);
  const done = (settings, k) => m.dayChecklist(days, k, ['sleep'], p.flameRules({ ...settings, widgets: ['sleep'], flame: ['sleep'] }).custom).perfect;
  assert.equal(done({}, '2026-11-29'), false); // durée + qualité : il manque la qualité
  assert.equal(done({ sleep: { duration: true, quality: 'none' } }, '2026-11-29'), true);
  assert.equal(done({ sleep: { duration: false, quality: 'emoji' } }, '2026-11-28'), true);
  const g = await import('../js/core/goals.js');
  assert.deepEqual([...g.widgetTargets({ widgets: ['sleep'], goals: { sleepMin: 480 }, sleep: { duration: false, quality: 'emoji' } }).keys()], []);
  assert.deepEqual(g.addableGoals(['sleep'], [], undefined, { duration: false, quality: 'number' }).map((x) => x.key), ['avg:sleepQ', 'rate:sleep']);
});
