// Accueil : salutation + série de jours parfaits, puis rubriques repliables
// (titre coloré + résumé ; un appui déroule la saisie, la flèche la replie).

import { h, icon, iconButton, numInput } from '../core/dom.js';
import { state, getDay, setDayField, setDayFields, setDayCustom, activeSession, doneSessions, sessionColor, updateSettings, updateMeta } from '../core/store.js';
import { todayKey, addDays, formatLong, formatCompact, formatShort, weekStart, dateKey, agoLabel, formatWeekday } from '../core/date.js';
import { METRICS, MOODS, meetsGoal, dayChecklist, weekTraining, weightRequired, lastValueBefore } from '../core/metrics.js';
import { growth, STAGES, daysLabel } from '../core/growth.js';
import { openPlantSheet, celebrateStage, introduceGrow, planetScene, openRescue } from '../components/plant.js';
import { growthOptions, myRescueOffer, decideRescue } from '../core/plant-state.js';
import { openRecap } from '../components/recap-sheet.js';
import { recapWeek } from '../core/recap.js';
import { isUnlocked, checkUnlocks, upcomingUnlock } from '../components/unlock.js';
import { plantCard } from '../core/share.js';
import { openSendToSheet } from '../components/share-sheet.js';
import { navigate, refresh as rerenderView } from '../core/router.js';
import { openWatering } from '../components/water.js';
import { account } from '../core/cloud.js';
import { fmtNum, fmtClock, fmtSleep, parseNum } from '../core/format.js';
import { debounce } from '../core/util.js';
import { toast, sheet, sheetOpen } from '../core/ui.js';
import { openNutritionSetup } from '../components/nutrition-setup.js';
import { allWidgets, cleanWidgets, flameRules, toggleHabit, habitsComplete, reconcileHabits, CUSTOM_KINDS, customDone, customSummary, toggleCustomItem, nutritionMode, nutritionFields, FOOD_QUALITY_HINT, sleepMode, sleepFields, SLEEP_EMOJIS } from '../core/prefs.js';
import { openObjectiveSettings, hasObjectiveSettings } from '../components/objective-settings.js';
import { startTour } from '../components/tour.js';
import { inboxCount, feedUnseenCount, takeDrops } from '../core/social.js';
import { openDropReceived } from '../components/friend-profile.js';
import { habitsEditor } from '../components/prefs-ui.js';
import { haptic } from '../core/feedback.js';
import { dayRings } from '../components/ring.js';
import { greetingMessage, todoText } from '../core/greeting.js';
import { openCalendar } from '../components/calendar.js';
import { openSideMenu } from '../components/side-menu.js';

export const QUALITY_LABELS = ['', 'Très mauvaise', 'Mauvaise', 'Moyenne', 'Bonne', 'Excellente'];

const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/** Une date par séance terminée (pour compter les séances par semaine). */
export function sessionDateList() {
  return doneSessions().map((s) => dateKey(new Date(s.startedAt)));
}

/** Jours où une séance a été terminée. */
export function sessionDaySet() {
  return new Set(doneSessions().map((s) => dateKey(new Date(s.startedAt))));
}

export default function home(root, dateParam) {
  const today = todayKey();
  const date = dateParam && dateParam < today ? dateParam : today;
  const isToday = date === today;
  const goals = state.settings.goals;
  const customs = state.settings.customWidgets || [];
  const widgets = cleanWidgets(state.settings.widgets, customs);
  const rules = flameRules(state.settings); // { items, weekly, custom }
  const defs = allWidgets(customs);
  const hasTraining = widgets.includes('training');
  const day = () => getDay(date) || {};
  const sessionDays = sessionDaySet();
  const refreshers = [];
  const refresh = () => refreshers.forEach((fn) => fn());

  // Un debounce par champ : saisir les calories puis les protéines ne doit rien perdre.
  const savers = new Map();
  const saverFor = (field) => {
    if (!savers.has(field)) {
      savers.set(field, debounce((value) => {
        setDayField(date, field, value);
        // Le dernier poids sert aussi au calcul des exercices au poids du corps.
        if (field === 'weight' && value != null && isToday) updateSettings({ bodyweight: value });
        refresh();
      }, 350));
    }
    return savers.get(field);
  };
  const save = (field, value) => saverFor(field)(value);
  const saveNow = (field, value) => saverFor(field).flush(value);
  const flushAll = () => savers.forEach((d) => d.pending());
  const onHide = () => document.visibilityState === 'hidden' && flushAll();
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flushAll);

  // --- En-tête : date centrée ---
  const goDay = (k) => navigate(k >= today ? '/' : `/day/${k}`, { replace: true });
  // Réserve d'engrais (en haut à droite) : toucher ouvre la plante
  const fertPill = h('button', { class: 'fert-pill glass-btn', onClick: () => showPlant() });
  const showCalendar = () => {
    const sessionDays = new Map();
    for (const s of doneSessions()) {
      const k = dateKey(new Date(s.startedAt));
      const cur = sessionDays.get(k) || { count: 0, color: null };
      cur.count++;
      cur.color ||= sessionColor(s);
      sessionDays.set(k, cur);
    }
    const g = growth(state.days, today, streakOpts());
    openCalendar({ selected: date, today, widgets, customs, isWatered: (k) => g.watered.has(k), isSaved: (k) => g.saved.has(k), sessionDays, onPick: goDay });
  };
  const header = h('header', { class: 'topbar home-top' },
    h('div', { class: 'top-left' }, iconButton('menu', 'Menu', openSideMenu, 'glass-btn')),
    h('div', { class: 'daynav' },
      h('button', { class: 'icon-btn', 'aria-label': 'Jour précédent', onClick: () => goDay(addDays(date, -1)) }, icon('back', 18)),
      h('button', { class: 'day-label', 'aria-label': `${isToday ? 'Aujourd’hui' : formatLong(date)} : ouvrir le calendrier`, onClick: showCalendar },
        h('span', null, isToday ? 'Aujourd’hui' : date === addDays(today, -1) ? 'Hier' : formatCompact(date)), icon('down', 14, 'day-caret')),
      h('button', { class: 'icon-btn', 'aria-label': 'Jour suivant', disabled: isToday, onClick: () => goDay(addDays(date, 1)) }, icon('chevron', 18))),
    h('div', { class: 'top-right' }, fertPill));

  // --- Salutation, message et anneau du jour (la plante au centre) ---
  const message = h('p', { class: 'greet-msg' });
  const minSessions = goals.minSessions || 3;
  const streakOpts = growthOptions; // critères, séances, engrais offerts et décisions d'engrais
  /** Ce qui arrose la graine, en clair (fiche de la plante). */
  const waterRuleText = () => {
    const daily = rules.items.map((id) => defs[id]?.short || id);
    const parts = [];
    if (daily.length) parts.push(`Ce qui l’arrose chaque jour : ${daily.join(', ')}.`);
    if (rules.weekly) parts.push(`Et au moins ${minSessions} séances par semaine.`);
    return parts.join(' ') || 'Rien ne l’arrose pour l’instant : choisis ce qui compte dans ton profil.';
  };
  const showPlant = () => {
    const c = dayChecklist(state.days, today, rules.items, rules.custom);
    const g = growth(state.days, today, streakOpts());
    const offer = myRescueOffer(today);
    openPlantSheet(g, {
      rules: waterRuleText(), todo: todoText(c), onRecap: () => openRecap(), unlock: upcomingUnlock(g.watered.size),
      rescue: offer?.worth ? { used: offer.used, open: () => askRescue(offer) } : null,
    });
  };
  /**
   * Oubli qu'un engrais peut rattraper : la plante a perdu un stade, on propose d'utiliser l'engrais.
   * Refuser garde l'engrais en réserve ; fermer sans choisir reposera la question à la prochaine ouverture.
   */
  const askRescue = (offer) => openRescue(offer, {
    onUse: async () => {
      await decideRescue(offer.decisions);
      const g = growth(state.days, today, streakOpts());
      markPlantSeen(g);
      haptic();
      refresh();
      toast(`🌾 Sauvée ! ${g.stage.ta.charAt(0).toUpperCase()}${g.stage.ta.slice(1)} retrouve ${daysLabel(g.streak)} de croissance.`, { duration: 4500 });
    },
    onSkip: async () => {
      await decideRescue(offer.skip);
      markPlantSeen(growth(state.days, today, streakOpts())); // déjà expliqué dans la fenêtre : pas de message en plus
      refresh();
    },
  });
  // La planète de l'histoire, sous les widgets : elle reprend vie au fil des stades.
  const planet = h('div', { class: 'home-planet', 'aria-hidden': 'true' });
  let planetStage = null;
  const water = () => openWatering(growth(state.days, today, streakOpts()), { onDone: () => refresh() });
  const ringBox = h('button', { class: 'ring-box', onClick: () => (ringBox.classList.contains('to-water') ? water() : showPlant()) });
  let wasWatered = null;
  /** Ce que l'accueil a déjà annoncé de la plante (stade, engrais, dernière chute…). */
  const plantSnapshot = (g) => ({
    stage: g.index, fert: g.fertilizer, saved: [...g.saved, ...g.savedWeeks].sort().pop() || null, wilted: g.wilted, comeback: g.comebackAt,
  });
  const markPlantSeen = (g) => updateMeta({ plant: plantSnapshot(g) });
  /** Nouvelles de la plante (une fois chacune) : nouveau stade, engrais gagné ou utilisé, plante fanée. */
  const plantNews = (g) => {
    // Chute qu'un engrais peut rattraper : la fenêtre de l'engrais l'annonce, on attend la décision.
    if (g.pending.length) return;
    const now = plantSnapshot(g);
    const lastSaved = now.saved;
    // Seuls les événements récents méritent un message (l'historique est rejoué avec les règles actuelles).
    const recent = (k) => !!k && k >= addDays(today, -3);
    const seen = state.meta.plant;
    if (seen && JSON.stringify(seen) === JSON.stringify(now)) return;
    updateMeta({ plant: now });
    if (!seen || !state.meta.help?.grow) return; // première fois : la présentation de Grow s'en charge
    if (g.index > seen.stage) {
      celebrateStage(g, { onShare: () => openSendToSheet(plantCard(g), { title: 'Partager ma plante' }) });
    } else if (g.comebackAt && g.comebackAt !== seen.comeback && recent(g.comebackAt)) {
      toast('💪 Retour en force : 3 jours arrosés d’affilée après ta chute, un engrais offert !', { duration: 5000 });
    } else if (lastSaved && lastSaved !== seen.saved && recent(lastSaved)) {
      toast(`🌾 Un engrais a rattrapé ton oubli : ${g.stage.ta} continue de pousser.`, { duration: 5000 });
    } else if (g.fertilizer > seen.fert) {
      toast('🌾 +1 engrais ! Si tu oublies un jour, il pourra le rattraper.', { duration: 4500 });
    } else if (g.fall && g.wilted !== seen.wilted && recent(g.wilted)) {
      const from = STAGES.find((s) => s.id === g.fall.from);
      const to = STAGES.find((s) => s.id === g.fall.to);
      toast(from === to
        ? 'Un jour sans arrosage : ta graine repart de zéro 🌰 Chaque journée réussie la fait pousser.'
        : `🍂 Un jour sans arrosage ni engrais : ${from.ta} est ${from.ta.startsWith('ta ') ? 'redevenue' : 'redevenu'} ${to.une}. Chaque journée réussie la fait repousser.`,
      { duration: 6000 });
    }
  };
  const hour = new Date().getHours();
  const hello = `${hour >= 18 || hour < 4 ? 'Bonsoir' : 'Bonjour'}${state.settings.name ? ` ${state.settings.name}` : ''}`;
  const greet = h('section', { class: 'greet' }, h('div', { class: 'greet-text' }, h('h1', null, hello), message), ringBox);
  refreshers.push(() => {
    const c = dayChecklist(state.days, date, rules.items, rules.custom);
    const g = growth(state.days, today, streakOpts());
    const n = g.streak;
    // Journée réussie, pas encore arrosée à la main : l'arrosoir attend (la croissance, elle, est déjà comptée)
    const pending = isToday && g.todayDone && !!state.meta.onboarded && state.meta.wateredDay !== today;
    // semaine du jour affiché (pour un jour passé : sa semaine, comptée jusqu'à dimanche)
    const wk = weekTraining(sessionDateList(), date, minSessions);
    ringBox.replaceChildren(
      dayRings({ data: c.items.length ? c.done / c.items.length : 0, activity: hasTraining ? Math.min(1, wk.count / minSessions) : null }),
      pending
        ? h('span', { class: 'ring-center water-me' }, icon('can', 22), h('b', null, 'Arroser'))
        : h('span', { class: `ring-center ${n > 0 ? 'lit' : ''} ${g.todayDone ? 'watered' : ''}` }, icon(`st-${g.stage.id}`, 17), h('b', null, n)));
    ringBox.classList.toggle('to-water', pending);
    fertPill.replaceChildren(icon('fertilizer', 17), h('b', null, g.fertilizer));
    fertPill.classList.toggle('empty', !g.fertilizer);
    fertPill.setAttribute('aria-label', `${g.fertilizer} engrais en réserve : ouvrir ta plante`);
    ringBox.classList.toggle('perfect', c.perfect);
    ringBox.setAttribute('aria-label', `${g.stage.name}, ${n} jour${n > 1 ? 's' : ''} de croissance${g.fertilizer ? `, ${g.fertilizer} engrais` : ''}. Saisies ${c.done} sur ${c.items.length}${hasTraining ? `, ${wk.count} séances sur ${minSessions} cette semaine` : ''}. Ouvrir ta plante`);
    // Arrosée à l'instant : petite éclaboussure
    if (wasWatered === false && g.todayDone) {
      ringBox.classList.remove('splash');
      void ringBox.offsetWidth;
      ringBox.classList.add('splash');
      haptic();
    }
    wasWatered = g.todayDone;
    if (planetStage !== g.index) {
      planetStage = g.index;
      planet.replaceChildren(planetScene(g.index));
    }
    // Semaine de démarrage : elle ne fait jamais perdre de stade, inutile d'alerter.
    const grace = streakOpts().graceUntil;
    const graceWeek = grace && weekStart(date) <= weekStart(grace);
    message.textContent = pending
      ? `Journée réussie 🎉 Touche ${g.stage.ta} pour l’arroser 💧`
      : greetingMessage(c, isToday, rules.weekly && !graceWeek ? wk : null,
        { hour: new Date().getHours(), streak: n, stage: g.stage, next: g.next, toNext: g.toNext });
    if (isToday && state.meta.onboarded) {
      // Nouveau stade : fêté après l'arrosage, pas avant
      if (!pending) plantNews(g);
      checkUnlocks(g);
    }
  });

  const page = h('main', { class: 'page home-page' }, greet);

  // --- Bannières (installation, sauvegarde) ---
  if (isIOS() && !isStandalone() && !sessionStorage.getItem('installDismissed')) {
    const b = h('div', { class: 'banner glass' }, icon('share', 20),
      h('div', null, h('b', null, 'Installe l’app : '), 'Partager → « Sur l’écran d’accueil ». Fais-le avant de saisir tes données : celles de Safari ne sont pas reprises dans l’app.'),
      iconButton('x', 'Masquer', () => { sessionStorage.setItem('installDismissed', '1'); b.remove(); }));
    page.append(b);
  }
  const last = state.settings.lastBackupAt;
  if (isToday && !account() && state.days.size + state.sessions.length >= 10 && (!last || Date.now() - last > 14 * 864e5) && !sessionStorage.getItem('backupDismissed')) {
    const b = h('div', { class: 'banner glass' }, icon('download', 20),
      h('div', null, h('b', null, 'Pense à sauvegarder. '), h('button', { class: 'link-btn', onClick: () => navigate('/settings') }, 'Exporter')),
      iconButton('x', 'Masquer', () => { sessionStorage.setItem('backupDismissed', '1'); b.remove(); }));
    page.append(b);
  }

  // --- Mode édition : retirer, réordonner, choisir ce qui arrose la graine ---
  let editing = sessionStorage.getItem('homeEdit') === '1';
  const editBtn = h('button', { class: 'home-edit-btn', onClick: () => setEditing(!editing) });
  function setEditing(v) {
    editing = v;
    sessionStorage.setItem('homeEdit', v ? '1' : '0');
    page.classList.toggle('editing', v);
    editBtn.classList.toggle('on', v);
    editBtn.replaceChildren(icon(v ? 'check' : 'edit', 18), v ? 'Terminé' : 'Modifier');
  }
  /** Redessine l'accueil en gardant la position (après un changement d'objectifs). */
  const reflow = () => {
    const y = window.scrollY;
    rerenderView();
    setTimeout(() => window.scrollTo(0, y), 40);
  };
  const shownIds = () => cleanWidgets(state.settings.widgets, state.settings.customWidgets);
  function editTools(id, title, waters) {
    const move = (dir) => (e) => {
      e.stopPropagation();
      const list = shownIds();
      const i = list.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      updateSettings({ widgets: list });
      haptic();
      reflow();
    };
    return h('div', { class: 'rb-tools' },
      hasObjectiveSettings(id)
        ? h('button', { class: 'rb-tool', 'aria-label': `Régler ${title}`, onClick: (e) => { e.stopPropagation(); openObjectiveSettings(id, { onDone: reflow }); } }, icon('sliders', 16))
        : '',
      h('button', {
        class: `rb-tool water ${waters ? 'on' : ''}`, 'aria-pressed': String(waters), 'aria-label': `${title} : arrose ta graine`,
        onClick: (e) => {
          e.stopPropagation();
          const flame = state.settings.flame || [];
          updateSettings({ flame: waters ? flame.filter((x) => x !== id) : [...flame, id] });
          haptic();
          toast(waters ? `${title} n’arrose plus ta graine` : `${title} arrose ta graine 💧`);
          reflow();
        },
      }, icon('drop', 16)),
      h('button', { class: 'rb-tool', 'aria-label': `Monter ${title}`, onClick: move(-1) }, icon('up', 16)),
      h('button', { class: 'rb-tool', 'aria-label': `Descendre ${title}`, onClick: move(1) }, icon('down', 16)),
      h('button', {
        class: 'rb-tool remove', 'aria-label': `Retirer ${title}`,
        onClick: (e) => {
          e.stopPropagation();
          const list = shownIds();
          if (list.length <= 1) return toast('Garde au moins un objectif');
          updateSettings({ widgets: list.filter((x) => x !== id) });
          haptic();
          reflow();
          toast(`« ${title} » retiré`, { action: 'Annuler', duration: 5000, onAction: () => { updateSettings({ widgets: list }); reflow(); } });
        },
      }, icon('x', 16)));
  }

  // Déblocages déjà gagnés (jours arrosés atteints) : pris en compte avant de dessiner les widgets et la barre du bas
  if (isToday && state.meta.onboarded) checkUnlocks(growth(state.days, today, streakOpts()));

  // --- Rubrique repliable ---
  function rubric({ id, color, iconName, emoji, title, summary, done, alert, chartTo: chartPath, body, open }) {
    // Courbes : débloquées après quelques jours arrosés pour un nouveau compte
    const chartTo = isUnlocked('charts') ? chartPath : null;
    const waters = rules.items.includes(id) || (id === 'training' && rules.weekly);
    const key = `rubric:${id}`;
    const stored = sessionStorage.getItem(key);
    let isOpen = stored != null ? stored === '1' : !!open;
    const sum = h('span', { class: 'rb-sum' });
    const status = h('span', { class: 'rb-status', 'aria-hidden': 'true' });
    const el = h('section', { class: 'card glass rubric', style: { '--c': color } });
    let head;
    const setOpen = (v) => {
      isOpen = v;
      el.classList.toggle('open', v);
      head.setAttribute('aria-expanded', String(v));
      sessionStorage.setItem(key, v ? '1' : '0');
    };
    head = h('div', {
      class: 'rb-head', role: 'button', tabindex: '0', 'aria-expanded': String(isOpen),
      onClick: () => !editing && setOpen(!isOpen),
      onKeydown: (e) => {
        if (!editing && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          setOpen(!isOpen);
        }
      },
    },
      h('div', { class: 'card-icon' }, emoji ? h('span', { class: 'rb-emoji' }, emoji) : icon(iconName)),
      h('h2', null, title, waters ? h('span', { class: 'rb-water', title: 'Arrose ta graine' }, icon('drop', 12)) : ''),
      sum,
      status,
      chartTo ? h('button', { class: 'chart-btn', 'aria-label': `Courbes : ${title}`, onClick: (e) => { e.stopPropagation(); navigate(chartTo); } }, icon('chart', 17)) : null,
      h('button', { class: 'rb-arrow', 'aria-label': 'Replier ou déplier', onClick: (e) => { e.stopPropagation(); setOpen(!isOpen); } }, icon('down', 18)),
      editTools(id, title, waters));
    el.append(head, h('div', { class: 'rb-body' }, h('div', { class: 'rb-inner' }, body)));
    refreshers.push(() => {
      sum.replaceChildren(summary() ?? '');
      const isDone = done();
      const isAlert = !isDone && !!alert?.();
      status.className = `rb-status ${isDone ? 'ok' : isAlert ? 'alert' : ''}`;
      status.replaceChildren(isDone ? icon('check', 13) : isAlert ? '!' : '');
      el.classList.toggle('needs', isAlert);
    });
    setOpen(isOpen);
    return el;
  }

  /** Champ numérique avec unité, étiquette, pourcentage de l'objectif et barre. */
  function metricField(field, label, unit, placeholder, { decimal = false, goal = goals[field] } = {}) {
    const m = METRICS[field];
    const pct = h('span', { class: 'mf-pct' });
    const bar = h('i');
    const update = (v) => {
      if (!goal) return;
      const ratio = (v || 0) / goal;
      bar.style.width = `${Math.min(100, ratio * 100)}%`;
      const ok = meetsGoal(v, goal, m.goalType);
      pct.textContent = v == null ? '' : ok ? '✓' : `${fmtNum(Math.round(ratio * 100))} %`;
      pct.classList.toggle('ok', ok);
    };
    const v0 = day()[field];
    const input = numInput({
      value: v0 != null ? String(v0).replace('.', ',') : '', placeholder, label, decimal,
      onInput: (e) => {
        const v = parseNum(e.target.value);
        const clean = v == null ? null : decimal ? Math.round(Math.max(0, v) * 10) / 10 : Math.max(0, Math.round(v));
        update(clean);
        save(field, clean);
      },
    });
    update(v0 ?? null);
    return h('div', { class: 'mf', style: { '--c': m.color } },
      h('div', { class: 'mf-label' }, h('span', null, label), pct),
      h('div', { class: 'with-unit' }, input, h('span', { class: 'unit' }, unit)),
      goal ? h('div', { class: 'progress', title: `Objectif : ${m.fmt(goal)}` }, bar) : null);
  }

  const d0 = day();

  // --- Sommeil ---
  const hIn = numInput({ value: d0.sleepMin != null ? Math.floor(d0.sleepMin / 60) : '', placeholder: '7', label: 'Heures de sommeil', maxLength: 2, onInput: () => saveSleep() });
  const mIn = numInput({ value: d0.sleepMin != null ? String(d0.sleepMin % 60).padStart(2, '0') : '', placeholder: '30', label: 'Minutes de sommeil', maxLength: 2, onInput: () => saveSleep() });
  function saveSleep() {
    const hh = parseNum(hIn.value);
    const mm = parseNum(mIn.value);
    if (hh == null && mm == null) return save('sleepMin', null);
    save('sleepMin', Math.min(24 * 60, Math.max(0, (hh || 0) * 60 + Math.min(59, mm || 0))));
  }
  const sl = sleepMode(state.settings);
  const slFields = sleepFields(sl);
  let quality = d0.sleepQ ?? null;
  const qWrap = h('div', { class: sl.quality === 'emoji' ? 'moods sleep-moods' : 'quality', role: 'radiogroup', 'aria-label': 'Qualité du sommeil sur 5' });
  const qLabel = h('div', { class: 'rb-hint' });
  const renderQuality = () => {
    qLabel.textContent = sl.duration
      ? `Durée de la nuit${sl.quality !== 'none' ? `, puis comment tu as dormi${quality ? ` : ${QUALITY_LABELS[quality].toLowerCase()}` : ''}` : ''}`
      : quality ? QUALITY_LABELS[quality] : 'Comment as-tu dormi ?';
    qWrap.replaceChildren(...[1, 2, 3, 4, 5].map((n) =>
      h('button', {
        class: sl.quality === 'emoji' ? `mood ${n === quality ? 'sel' : ''}` : `q-dot ${quality && n <= quality ? 'on' : ''} ${n === quality ? 'sel' : ''}`,
        role: 'radio', 'aria-checked': String(n === quality), 'aria-label': `${n} sur 5 : ${QUALITY_LABELS[n]}`,
        onClick: () => { quality = quality === n ? null : n; renderQuality(); haptic(); saveNow('sleepQ', quality); },
      }, sl.quality === 'emoji' ? SLEEP_EMOJIS[n] : n)));
  };
  renderQuality();
  // Rubriques : construites à la demande, affichées selon les widgets choisis (et dans leur ordre).
  const builders = {};
  builders.sleep = () => rubric({
    id: 'sleep', color: 'var(--c-sleep)', iconName: 'moon', title: 'Sommeil', chartTo: '/metric/sommeil',
    summary: () => {
      const d = day();
      const parts = [
        sl.duration && d.sleepMin != null ? fmtSleep(d.sleepMin) : '',
        sl.quality !== 'none' && d.sleepQ ? (sl.quality === 'emoji' ? SLEEP_EMOJIS[d.sleepQ] : `${d.sleepQ}/5`) : '',
      ].filter(Boolean);
      return parts.length ? parts.join(' · ') : null;
    },
    done: () => slFields.every((f) => day()[f] != null),
    body: [
      sl.duration && sl.quality === 'number'
        ? h('div', { class: 'sleep-row' }, h('div', { class: 'duration' }, hIn, h('span', { class: 'unit' }, 'h'), mIn, h('span', { class: 'unit' }, 'min')), qWrap)
        : [
            sl.duration ? h('div', { class: 'duration sleep-duration' }, hIn, h('span', { class: 'unit' }, 'h'), mIn, h('span', { class: 'unit' }, 'min')) : '',
            sl.quality !== 'none' ? qWrap : '',
          ],
      qLabel,
    ],
  });

  // --- Humeur ---
  let mood = d0.mood ?? null;
  const moodWrap = h('div', { class: 'moods', role: 'radiogroup', 'aria-label': 'Humeur du jour' });
  const moodLabel = h('div', { class: 'rb-hint' });
  const renderMood = () => {
    moodLabel.textContent = mood ? MOODS[mood].label : 'Comment tu te sens aujourd’hui ?';
    moodWrap.replaceChildren(...[1, 2, 3, 4, 5].map((n) =>
      h('button', {
        class: `mood ${n === mood ? 'sel' : ''}`, role: 'radio', 'aria-checked': String(n === mood), 'aria-label': MOODS[n].label,
        onClick: () => { mood = mood === n ? null : n; renderMood(); haptic(); saveNow('mood', mood); },
      }, MOODS[n].emoji)));
  };
  renderMood();
  const note = h('textarea', { class: 'text-input mood-note', rows: 2, maxlength: 280, placeholder: 'Un mot sur ta journée (facultatif)' }, d0.moodNote || '');
  note.addEventListener('input', () => save('moodNote', note.value.trim() || null));
  builders.mood = () => rubric({
    id: 'mood', color: 'var(--c-mood)', iconName: 'smile', title: 'Humeur', chartTo: '/metric/humeur',
    summary: () => (day().mood ? MOODS[day().mood].emoji : null),
    done: () => day().mood != null,
    body: [moodWrap, moodLabel, note],
  });

  // --- Poids (rappel tous les 3 jours) ---
  const lastW = lastValueBefore(state.days, 'weight', date);
  const weightDue = weightRequired(state.days, date);
  builders.weight = () => rubric({
    id: 'weight', color: 'var(--c-weight)', iconName: 'scale', title: 'Poids', chartTo: '/metric/poids',
    summary: () => {
      const w = day().weight;
      if (w != null) return METRICS.weight.fmt(w);
      if (weightDue) return 'À renseigner';
      return lastW ? `${METRICS.weight.fmt(lastW.value)} · ${agoLabel(lastW.key, date)}` : null;
    },
    done: () => day().weight != null,
    alert: () => weightDue,
    body: [
      metricField('weight', isToday ? 'Ce matin' : 'Ce jour-là', 'kg', lastW ? String(lastW.value).replace('.', ',') : '75', { decimal: true, goal: null }),
      h('div', { class: 'rb-hint' },
        lastW ? `Dernière pesée : ${METRICS.weight.fmt(lastW.value)} · ${agoLabel(lastW.key, date)}. ` : 'Idéalement le matin, à jeun. ',
        'Rappel tous les 3 jours.'),
    ],
  });

  // --- Nutrition (personnalisable : calories avec ou sans macros, qualité des repas, oui / non) ---
  const nut = nutritionMode(state.settings);
  const nutFields = nutritionFields(nut);
  const NUT_FIELDS = { kcal: ['Calories', 'kcal', 2500], prot: ['Protéines', 'g', 150], carbs: ['Glucides', 'g', 250], fat: ['Lipides', 'g', 70] };
  let foodQ = d0.foodQ ?? null;
  const foodWrap = h('div', { class: 'quality food-q', role: 'radiogroup', 'aria-label': 'Qualité des repas sur 5' });
  const foodLabel = h('div', { class: 'rb-hint' }, FOOD_QUALITY_HINT);
  const renderFood = () => {
    foodWrap.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', {
      class: `q-dot ${foodQ && n <= foodQ ? 'on' : ''} ${n === foodQ ? 'sel' : ''}`, role: 'radio', 'aria-checked': String(n === foodQ), 'aria-label': `${n} sur 5`,
      onClick: () => { foodQ = foodQ === n ? null : n; renderFood(); haptic(); saveNow('foodQ', foodQ); },
    }, n)));
  };
  renderFood();
  const ateBtn = h('button', { class: 'nut-check' });
  const renderAte = () => {
    const on = !!day().ateWell;
    ateBtn.classList.toggle('on', on);
    ateBtn.setAttribute('aria-pressed', String(on));
    ateBtn.replaceChildren(h('span', { class: 'nut-check-box' }, on ? icon('check', 18) : ''), 'J’ai bien mangé aujourd’hui');
  };
  ateBtn.addEventListener('click', () => { saveNow('ateWell', day().ateWell ? null : true); renderAte(); haptic(); });
  renderAte();
  builders.nutrition = () => rubric({
    id: 'nutrition', color: 'var(--c-kcal)', iconName: 'flame', title: 'Nutrition', chartTo: nut.mode === 'check' ? null : '/metric/nutrition',
    summary: () => {
      const d = day();
      if (nut.mode === 'quality') return d.foodQ ? `${d.foodQ}/5` : null;
      if (nut.mode === 'check') return d.ateWell ? 'Fait' : null;
      const parts = nutFields.filter((f) => d[f] != null).map((f) => (f === 'kcal' ? `${fmtNum(d.kcal)} kcal` : `${fmtNum(d[f])} g`));
      return parts.length ? parts.join(' · ') : null;
    },
    done: () => nutFields.every((f) => day()[f] != null),
    body: [
      nut.mode === 'quality' ? [foodWrap, foodLabel]
        : nut.mode === 'check' ? ateBtn
          : h('div', { class: 'mf-grid' }, nutFields.map((f) => metricField(f, NUT_FIELDS[f][0], NUT_FIELDS[f][1], String(goals[f] || NUT_FIELDS[f][2])))),
      h('button', { class: 'link-btn rb-edit', onClick: () => openNutritionSetup({ onDone: reflow }) }, 'Personnaliser'),
    ],
  });

  // --- Pas ---
  builders.steps = () => rubric({
    id: 'steps', color: 'var(--c-steps)', iconName: 'steps', title: 'Pas', chartTo: '/metric/pas',
    summary: () => (day().steps != null ? fmtNum(day().steps) : null),
    done: () => day().steps != null,
    body: metricField('steps', isToday ? 'Aujourd’hui' : 'Ce jour-là', 'pas', String(goals.steps || 8000)),
  });

  // --- Entraînement de la semaine ---
  builders.training = () => trainingRubric(rubric, date, today, sessionDays);

  // --- Routines (habitudes à cocher) ---
  builders.routines = () => {
    const list = h('div', { class: 'habit-checks' });
    const manage = () => sheet((close) => [
      habitsEditor({
        value: state.settings.habits || [],
        onChange: (habits) => {
          updateSettings({ habits });
          const fix = reconcileHabits(getDay(today), habits);
          if (fix) setDayFields(today, fix);
          renderHabits();
          refresh();
        },
      }),
      h('button', { class: 'btn primary block', onClick: () => close() }, 'Terminé'),
    ], { title: 'Mes routines' });
    const renderHabits = () => {
      const habits = state.settings.habits || [];
      const done = new Set(day().habits || []);
      list.replaceChildren(
        ...habits.map((x) => h('button', {
          class: `habit-check ${done.has(x.id) ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(done.has(x.id)),
          onClick: () => {
            setDayFields(date, toggleHabit(day(), x.id, state.settings.habits || []));
            haptic();
            renderHabits();
            refresh();
          },
        }, h('span', { class: 'cc-box', 'aria-hidden': 'true' }, done.has(x.id) ? icon('check', 15) : null), h('span', null, x.name))),
        habits.length ? '' : h('div', { class: 'rb-hint', style: { marginTop: 0 } }, 'Aucune routine pour l’instant : ajoute tes habitudes du quotidien.'),
        h('button', { class: 'link-btn', onClick: manage }, habits.length ? 'Gérer mes routines' : '+ Ajouter des routines'));
    };
    renderHabits();
    return rubric({
      id: 'routines', color: 'var(--c-routine)', iconName: 'check', title: 'Routines',
      summary: () => {
        const n = (state.settings.habits || []).length;
        return n ? `${(day().habits || []).length}/${n}` : null;
      },
      done: () => habitsComplete(day()),
      body: list,
    });
  };

  // --- Widgets personnalisés ---
  const customSavers = new Map();
  const saveCustom = (id, value) => {
    if (!customSavers.has(id)) {
      customSavers.set(id, debounce((v) => {
        setDayCustom(date, id, v);
        refresh();
      }, 400));
    }
    customSavers.get(id)(value);
  };
  const flushCustom = () => customSavers.forEach((d) => d.pending());
  for (const def of customs) builders[def.id] = () => customRubric(def);

  function customRubric(def) {
    const val = () => day().custom?.[def.id];
    const setNow = (v) => {
      setDayCustom(date, def.id, v);
      haptic();
      refresh();
    };
    let body;
    if (def.kind === 'checklist') {
      body = h('div', { class: 'habit-checks', style: { '--c-routine': def.color } });
      const render = () => {
        const done = new Set(val()?.done || []);
        body.replaceChildren(...(def.items || []).map((x) => h('button', {
          class: `habit-check ${done.has(x.id) ? 'on' : ''}`, role: 'checkbox', 'aria-checked': String(done.has(x.id)),
          onClick: () => { setNow(toggleCustomItem(val(), x.id, def.items)); render(); },
        }, h('span', { class: 'cc-box', 'aria-hidden': 'true' }, done.has(x.id) ? icon('check', 15) : null), h('span', null, x.name))));
      };
      render();
    } else if (def.kind === 'check') {
      body = h('button', { class: 'cw-check', role: 'switch' });
      const render = () => {
        const on = val() === true;
        body.className = `cw-check ${on ? 'on' : ''}`;
        body.setAttribute('aria-checked', String(on));
        body.replaceChildren(icon('check', 20), on ? 'Fait aujourd’hui' : 'Marquer comme fait');
      };
      body.addEventListener('click', () => { setNow(val() === true ? null : true); render(); });
      render();
    } else if (def.kind === 'emoji') {
      body = h('div', { class: 'moods', role: 'radiogroup', 'aria-label': def.name, style: { '--c-mood': def.color } });
      const render = () => body.replaceChildren(...(def.emojis || []).map((e, i) => h('button', {
        class: `mood ${val() === i + 1 ? 'sel' : ''}`, role: 'radio', 'aria-checked': String(val() === i + 1), 'aria-label': `${i + 1} sur 5`,
        onClick: () => { setNow(val() === i + 1 ? null : i + 1); render(); },
      }, e)));
      render();
    } else if (def.kind === 'number') {
      const pct = h('span', { class: 'mf-pct' });
      const bar = h('i');
      const update = (v) => {
        if (def.target == null) return;
        const ok = v != null && (def.dir === 'max' ? v <= def.target : v >= def.target);
        bar.style.width = `${Math.min(100, ((v || 0) / def.target) * 100)}%`;
        pct.textContent = v == null ? '' : ok ? '✓' : `${fmtNum(Math.round(((v || 0) / def.target) * 100))} %`;
        pct.classList.toggle('ok', ok);
      };
      const v0 = val();
      const input = numInput({
        value: v0 != null ? String(v0).replace('.', ',') : '', placeholder: def.target != null ? String(def.target).replace('.', ',') : '0', label: def.name, decimal: !!def.decimals,
        onInput: (e) => {
          const v = parseNum(e.target.value);
          const clean = v == null ? null : def.decimals ? Math.round(v * 10) / 10 : Math.round(v);
          update(clean);
          saveCustom(def.id, clean);
        },
      });
      update(v0 ?? null);
      // Boutons − / + : un toucher = un pas (1 par défaut, réglable dans le widget), sans retaper le chiffre.
      const step = def.step > 0 ? def.step : 1;
      const bump = (dir) => {
        const cur = parseNum(input.value);
        if (cur == null && dir < 0) return;
        const raw = Math.max(0, (cur ?? 0) + dir * step);
        const v = def.decimals || !Number.isInteger(step) ? Math.round(raw * 100) / 100 : Math.round(raw);
        input.value = String(v).replace('.', ',');
        update(v);
        saveCustom(def.id, v);
        haptic();
      };
      const stepLabel = String(step).replace('.', ',');
      const target = def.target != null ? `Objectif : ${def.dir === 'max' ? 'au plus' : 'au moins'} ${String(def.target).replace('.', ',')} ${def.unit || ''}` : isToday ? 'Aujourd’hui' : 'Ce jour-là';
      body = h('div', { class: 'mf', style: { '--c': def.color } },
        h('div', { class: 'mf-label' }, h('span', null, target), pct),
        h('div', { class: 'cw-num' },
          h('button', { class: 'cw-step', 'aria-label': `Retirer ${stepLabel}`, onClick: () => bump(-1) }, icon('minus', 22)),
          h('div', { class: 'with-unit' }, input, h('span', { class: 'unit' }, def.unit || '')),
          h('button', { class: 'cw-step plus', 'aria-label': `Ajouter ${stepLabel}`, onClick: () => bump(1) }, icon('plus', 22))),
        def.target != null ? h('div', { class: 'progress' }, bar) : null);
    } else {
      body = h('textarea', { class: 'text-input mood-note', rows: 3, maxlength: 500, placeholder: 'Écris quelques mots…' }, val() || '');
      body.addEventListener('input', () => saveCustom(def.id, body.value.trim() || null));
    }
    return rubric({
      id: def.id, color: def.color, iconName: CUSTOM_KINDS[def.kind]?.icon || 'flag', emoji: def.emoji, title: def.name,
      summary: () => customSummary(def, val()),
      done: () => customDone(def, val()),
      body: [body, h('button', { class: 'link-btn rb-edit', onClick: () => navigate(`/widgets/${def.id}`) }, 'Modifier ce widget')],
    });
  }

  for (const id of widgets) if (builders[id]) page.append(builders[id]());
  // « + » sous le dernier widget : créer un widget ou en ajouter un prêt à l'emploi
  page.append(h('div', { class: 'home-edit-row' }, editBtn,
    h('button', { class: 'add-widget', onClick: () => navigate('/widgets/new') }, icon('plus', 20), 'Ajouter')));
  setEditing(editing);


  // --- Barre du bas : amis, s'entraîner (si l'entraînement est suivi), objectifs ---
  const active = activeSession();
  const showTrain = hasTraining || !!active;
  const trainSub = h('span', { class: 'dock-sub tnum' });
  const inbox = h('span', { class: 'badge dock-badge hidden' });
  const feedBadge = h('span', { class: 'badge dock-badge hidden' });
  const dock = h('nav', { class: `dock ${showTrain ? 'with-main' : ''}`, 'aria-label': 'Raccourcis' },
    h('button', { class: 'dock-btn chat', onClick: () => navigate('/friends') },
      h('span', { class: 'dock-ic' }, icon('message', 22), inbox), h('span', { class: 'dock-label' }, 'Amis')),
    showTrain
      ? h('button', {
          class: `dock-main ${active ? 'resume' : ''}`, style: active && sessionColor(active) ? { '--tc': sessionColor(active) } : null,
          onClick: () => navigate(active ? '/workout' : '/train'),
        }, icon(active ? 'play' : 'dumbbell', 22), h('span', { class: 'dock-main-txt' }, h('b', null, active ? 'Reprendre' : 'S’entraîner'), active ? trainSub : null))
      : null,
    h('button', { class: 'dock-btn feed', onClick: () => navigate('/feed') },
      h('span', { class: 'dock-ic' }, icon('feed', 22), feedBadge), h('span', { class: 'dock-label' }, 'Feed')));
  let timer;
  if (active) {
    const tick = () => { trainSub.textContent = fmtClock((Date.now() - active.startedAt) / 1000); };
    tick();
    timer = setInterval(tick, 1000);
  }
  const fillBadge = (el) => (n) => {
    if (!n) return;
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.remove('hidden');
  };
  inboxCount().then(fillBadge(inbox)).catch(() => {});
  feedUnseenCount().then(fillBadge(feedBadge)).catch(() => {});

  // Engrais : une chute qu'il ne changerait pas (trop de jours oubliés d'affilée) n'est pas proposée,
  // l'engrais reste en réserve et la chute s'annonce comme d'habitude.
  const rescue = isToday && state.meta.onboarded ? myRescueOffer(today) : null;
  if (rescue && !rescue.worth) decideRescue(rescue.skip);

  refresh();
  root.append(h('div', { class: 'home-bg', 'aria-hidden': 'true' }), planet, h('div', { class: 'view has-cta home-view' }, header, page), dock);

  // Gouttes reçues de tes amis depuis la dernière ouverture
  if (isToday && state.meta.onboarded) {
    takeDrops().then((list) => {
      if (!list.length || !document.body.contains(dock)) return;
      const names = [...new Set(list.map((x) => x.name || 'Un ami'))];
      haptic();
      const show = () => openDropReceived({ names, friendId: names.length === 1 ? list[0].id : null });
      // Pas par-dessus une autre fenêtre (tutoriel, bilan…) : on attend qu'elle se ferme
      const tryShow = (n = 0) => {
        if (!document.body.contains(dock)) return;
        if (sheetOpen() || document.querySelector('.tour, .water-screen')) return n < 20 && setTimeout(() => tryShow(n + 1), 1500);
        show();
      };
      setTimeout(tryShow, 900);
    }).catch(() => {});
  }

  // Retour après un oubli : la plante a perdu un stade, un engrais peut la sauver. Avant le reste (bilan, gouttes),
  // une fois par ouverture de l'app tant que l'utilisateur n'a pas choisi.
  if (rescue?.worth && state.meta.tourDone && state.meta.help?.grow) {
    const askKey = rescue.pending.map((p) => p.key).join(',');
    const tryAsk = (n = 0) => {
      if (!document.body.contains(dock)) return;
      if (sheetOpen() || document.querySelector('.tour, .water-screen')) return n < 20 && setTimeout(() => tryAsk(n + 1), 1500);
      const offer = myRescueOffer(today); // à jour : une décision a pu être prise entre-temps (fiche de la plante)
      if (!offer?.worth) return;
      sessionStorage.setItem('rescueAsked', askKey);
      askRescue(offer);
    };
    if (sessionStorage.getItem('rescueAsked') !== askKey) setTimeout(tryAsk, 700);
  }

  // Retour dans l'app un autre jour (restée ouverte en arrière-plan) : l'accueil repart du nouveau jour
  // (engrais à proposer, nouvelles de la plante, bilan…).
  const onShow = () => {
    if (document.visibilityState === 'visible' && isToday && todayKey() !== today && document.body.contains(dock)) rerenderView();
  };
  document.addEventListener('visibilitychange', onShow);

  // Bilan de la semaine : le dimanche soir, ou au retour lundi et mardi (une fois par semaine)
  const hourNow = new Date().getHours();
  const recapWs = recapWeek(today, hourNow);
  const dow = new Date().getDay(); // 0 dimanche, 1 lundi, 2 mardi
  const created = state.meta.createdAt ? dateKey(new Date(state.meta.createdAt)) : today;
  if (isToday && state.meta.onboarded && state.meta.tourDone && state.meta.help?.grow && state.meta.recapSeen !== recapWs
    && ((dow === 0 && hourNow >= 18) || dow === 1 || dow === 2) && created <= addDays(recapWs, 5)) {
    setTimeout(() => {
      if (!document.body.contains(dock) || sheetOpen()) return;
      updateMeta({ recapSeen: recapWs });
      openRecap(recapWs);
    }, 1600);
  }

  // Tutoriel à la première ouverture (après l'onboarding)
  if (isToday && state.meta.onboarded && state.meta.tourDone && !state.meta.help?.grow) {
    // Déjà venu avant Grow : présentation de la graine, des étapes et de l'engrais.
    setTimeout(() => {
      if (document.body.contains(dock)) introduceGrow(growth(state.days, today, streakOpts()), { onDone: () => updateMeta({ help: { ...(state.meta.help || {}), grow: true } }) });
    }, 600);
  }
  if (isToday && state.meta.onboarded && !state.meta.tourDone) {
    setTimeout(() => {
      if (!document.body.contains(dock)) return;
      startTour(homeTour(), { onDone: () => updateMeta({ tourDone: true, help: { ...(state.meta.help || {}), grow: true } }) });
    }, 700);
  }

  return () => {
    clearInterval(timer);
    flushAll();
    flushCustom();
    document.removeEventListener('visibilitychange', onHide);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('pagehide', flushAll);
  };
}

/** Étapes du tutoriel de l'accueil. */
function homeTour() {
  return [
    { sel: '.ring-box', title: 'Ta graine 🌰', text: 'Quand tous tes objectifs marqués 💧 sont faits, tu l’arroses et elle grandit : pousse à 7 jours, arbuste à 1 mois… jusqu’à l’arbre-monde. Touche-la pour voir ta plante.' },
    { sel: '.home-page .rubric', title: 'Tes objectifs du jour', text: 'Touche un objectif pour noter ta journée. La pastille cochée indique que c’est fait.' },
    { sel: '.home-edit-row', title: 'Fais-les à ta main', text: '« Modifier » pour retirer un objectif, changer l’ordre ou choisir ce qui arrose ta graine 💧. « Ajouter » pour en prendre un tout prêt (traitement, eau, méditation…) ou créer le tien.' },
  ];
}

function trainingRubric(rubric, date, today, sessionDays) {
  const ws = weekStart(date);
  const keys = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const byDay = new Map();
  const colorOf = new Map();
  for (const s of doneSessions()) {
    const k = dateKey(new Date(s.startedAt));
    if (k < ws || k > keys[6]) continue;
    byDay.set(k, (byDay.get(k) || 0) + 1);
    if (!colorOf.has(k) && sessionColor(s)) colorOf.set(k, sessionColor(s));
  }
  const count = [...byDay.values()].reduce((a, b) => a + b, 0);
  const target = state.settings.goals.minSessions || 3;
  const lastS = doneSessions()[0];
  return rubric({
    id: 'training', color: 'var(--accent)', iconName: 'dumbbell', title: 'Entraînement', chartTo: '/history',
    summary: () => `${count}/${target} séances`,
    done: () => sessionDays.has(date),
    body: [
      h('div', { class: 'week-dots' },
        keys.map((k) => h('div', { class: `week-dot ${byDay.get(k) ? 'done' : ''} ${k === today ? 'today' : ''}`, style: colorOf.has(k) ? { '--tc': colorOf.get(k) } : null },
          h('span', null, formatWeekday(k).slice(0, 1).toUpperCase()),
          h('i', null, byDay.get(k) ? icon('check', 14) : null)))),
      h('div', { class: 'rb-hint' }, lastS ? `Dernière : ${lastS.name} · ${agoLabel(dateKey(new Date(lastS.startedAt)), today)}` : 'Aucune séance pour l’instant.'),
    ],
  });
}
