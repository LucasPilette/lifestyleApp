// Séance en cours : chrono, séries, minuteur de repos.

import { h, icon, iconButton } from '../core/dom.js';
import { state, activeSession, saveSession, deleteSession, exerciseName, getExercise, sessionColor, updateSettings, updateMeta } from '../core/store.js';
import { isConfigured } from '../core/supabase.js';
import { nextPending, restAfter, sessionProgress, pruneSession } from '../core/training.js';
import { fmtClock, fmtKg } from '../core/format.js';
import { navigate } from '../core/router.js';
import { actionSheet, confirmSheet, promptSheet, toast } from '../core/ui.js';
import { keepAwake, restDoneSound, countdownBeep, successSound, haptic, unlockAudio, holdScroll } from '../core/feedback.js';
import { debounce } from '../core/util.js';
import { createSessionEditor } from '../components/session-editor.js';
import { helpOnce } from '../components/tour.js';
import { sessionBenchLift } from '../core/goals.js';
import { fmtKg as fmtKg2 } from '../core/format.js';
import { scheduleRestPush, cancelRestPush, restPushReady, pushSupported } from '../core/push.js';
import { enableNotifications } from '../components/prefs-ui.js';

export default function workoutView(root) {
  const s = activeSession();
  if (!s) {
    navigate('/train', { replace: true });
    return;
  }
  let discarded = false; // séance abandonnée : plus aucune écriture
  const save = debounce(() => {
    if (!discarded) saveSession(s);
  }, 400);
  const onChange = () => {
    save();
    updateProgress();
  };

  // --- En-tête ---
  // Nom de la séance en petit, durée en grand ; barre de progression large sous l'en-tête.
  const elapsed = h('div', { class: 'wo-time tnum', 'aria-label': 'Durée de la séance' });
  const finishBtn = h('button', { class: 'finish-btn', onClick: finish }, 'Terminer');
  const progressBar = h('i');
  const progressLabel = h('span', { class: 'wo-prog-label tnum' });
  const header = h('header', { class: 'topbar workout-top' },
    h('button', { class: 'icon-btn back', 'aria-label': 'Accueil (la séance continue)', onClick: () => navigate('/') }, icon('back')),
    h('div', { class: 'topbar-title' }, h('h1', { class: 'wo-name' }, s.name), elapsed),
    h('div', { class: 'topbar-actions', style: { alignItems: 'center' } },
      iconButton('more', 'Options de la séance', sessionMenu),
      finishBtn),
    h('div', { class: 'wo-prog', role: 'progressbar', 'aria-label': 'Progression de la séance' },
      h('div', { class: 'wo-prog-track' }, progressBar),
      progressLabel));
  const progress = null;

  function updateProgress() {
    const { done, total } = sessionProgress(s);
    progressBar.style.width = total ? `${(done / total) * 100}%` : '0%';
    progressLabel.textContent = `${done}/${total} séries`;
    finishBtn.classList.toggle('soft', done < total);
  }

  // --- Liste des exercices ---
  const editor = createSessionEditor({ session: s, mode: 'live', onChange, onSetDone });

  const note = h('textarea', { class: 'text-input', rows: 2, placeholder: 'Notes de séance (forme, sensations…)' }, s.note || '');
  note.addEventListener('input', () => {
    s.note = note.value;
    save();
  });

  const page = h('div', { class: 'page', style: { paddingTop: '12px' } },
    editor.el,
    h('div', { class: 'wo-footer' },
      h('button', { class: 'btn dashed block', onClick: () => editor.addExercise() }, icon('plus', 18), 'Ajouter un exercice'),
      note));

  // Notifications désactivées : proposer d'être prévenu à la fin du repos, téléphone verrouillé (jusqu'à un choix).
  if (pushSupported() && isConfigured() && !restPushReady() && state.settings.notifications?.rest !== false && !state.meta.restHintDone) {
    const hide = () => { hint.remove(); updateMeta({ restHintDone: true }); };
    const hint = h('div', { class: 'banner rest-hint' }, icon('bell', 20),
      h('div', null, h('b', null, 'Fin du repos, téléphone verrouillé : '), 'active les notifications pour être prévenu. ',
        h('button', { class: 'link-btn', onClick: async () => {
          if (!(await enableNotifications())) return;
          hide();
          toast('🔔 Tu seras prévenu à la fin de chaque repos', { duration: 3500 });
          pushedEnd = null;
          syncRestPush(); // repos en cours : programmé tout de suite
        } }, 'Activer')),
      iconButton('x', 'Masquer', hide));
    page.prepend(hint);
  }

  // --- Barre de repos ---
  const restLabel = h('div', { class: 'rest-label' }, 'Repos');
  const restTime = h('div', { class: 'rest-time' }, '0:00');
  const restNext = h('div', { class: 'rest-next' });
  const restFill = h('div', { class: 'rest-fill' });
  const restbar = h('div', { class: 'restbar', role: 'timer', 'aria-live': 'off' },
    restFill,
    h('div', { class: 'rest-inner' },
      h('div', { class: 'rest-info' }, restLabel, restTime),
      h('button', { class: 'rest-btn', 'aria-label': 'Retirer 15 secondes', onClick: () => adjustRest(-15) }, '−15'),
      h('button', { class: 'rest-btn', 'aria-label': 'Ajouter 15 secondes', onClick: () => adjustRest(15) }, '+15'),
      h('button', { class: 'rest-btn', 'aria-label': 'Passer le repos', onClick: skipRest }, icon('x', 20))),
    restNext);

  function nextLabel() {
    const n = nextPending(s);
    if (!n) return 'Dernière série faite : tu peux terminer la séance.';
    const it = s.blocks[n.bi].items[n.ii];
    const set = it.sets[n.si];
    const ex = getExercise(it.exerciseId);
    const w = set.w ?? set.pw;
    const r = set.r ?? set.pr;
    const load = ex?.load === 'pdc' ? '' : w != null ? (ex?.load === 'lest' && !w ? 'PDC × ' : `${fmtKg(w)} kg × `) : '';
    return `Ensuite : ${exerciseName(it.exerciseId)}${r ? ` · ${load}${r}` : ''}${set.kind === 'warmup' ? ' (échauff.)' : ''}`;
  }

  // --- Notification de fin de repos (téléphone verrouillé, autre app) ---
  // Le serveur prévient à la fin du repos. Programmée à chaque repos (reprogrammée après ±15 s, annulée s'il est
  // passé) ; annulée aussi quand l'app est à l'écran juste avant la fin : le son et le flash suffisent alors.
  const PUSH_MARGIN = 6000; // ms : en dessous, l'app à l'écran s'en charge
  let pushedEnd = s.rest?.end ?? null; // fin de repos programmée sur le serveur (repos en cours : déjà programmé)
  function syncRestPush() {
    // L'app passe en arrière-plan (verrouillage) : la requête doit partir quand même.
    const hidden = document.visibilityState === 'hidden';
    const r = s.rest;
    const want = r && !discarded && r.end - Date.now() > (hidden ? 1500 : PUSH_MARGIN) ? r.end : null;
    if (want === pushedEnd) return;
    const had = pushedEnd;
    pushedEnd = want;
    if (want) scheduleRestPush(want, nextLabel(), { keepalive: hidden });
    else if (had) cancelRestPush({ keepalive: hidden });
  }
  const syncRestPushSoon = debounce(() => syncRestPush(), 700); // ±15 s touchés plusieurs fois : un seul envoi

  function startRest(sec) {
    const now = Date.now();
    s.rest = { start: now, end: now + sec * 1000, total: sec, alerted: false };
    lastBeep = null;
    save();
    tick();
    syncRestPushSoon();
  }
  function adjustRest(delta) {
    if (!s.rest) return;
    const now = Date.now();
    if (s.rest.end <= now) {
      // repos déjà fini : on relance un petit repos supplémentaire
      if (delta < 0) return skipRest();
      s.rest = { start: now, end: now + delta * 1000, total: delta, alerted: false };
    } else {
      s.rest.end = Math.max(now + 1000, s.rest.end + delta * 1000);
      s.rest.total = Math.max(1, s.rest.total + delta);
    }
    save();
    tick();
    syncRestPushSoon();
  }
  function skipRest() {
    s.rest = null;
    save();
    tick();
    syncRestPushSoon.flush();
  }

  function onSetDone(bi, ii, si) {
    const sec = restAfter(s, bi, ii, si, state.settings);
    const next = nextPending(s);
    if (sec > 0) startRest(sec);
    else if (s.rest && s.rest.end <= Date.now()) skipRest();
    if (!next) {
      successSound();
      finishBtn.classList.remove('soft');
    }
    // Faire défiler vers la prochaine série, seulement si elle n'est pas déjà bien visible.
    // Défilement de la page uniquement (pas de scrollIntoView : sur iOS, il fait aussi défiler les cartes
    // en overflow:hidden et peut renvoyer la page en haut).
    const y0 = window.scrollY;
    holdScroll(y0);
    requestAnimationFrame(() => {
      // Si quelque chose a fait remonter la page entre-temps (clavier iOS qui se ferme…), on revient d'abord.
      if (window.scrollY < y0 - 40) window.scrollTo(0, y0);
      const row = editor.el.querySelector('.set-row.next');
      if (!row) return;
      const changedBlock = next && next.bi !== bi;
      const target = changedBlock ? row.closest('.ex-card') : row;
      const rect = target.getBoundingClientRect();
      const topLimit = header.getBoundingClientRect().bottom + 12;
      const bottomLimit = window.innerHeight - 170;
      if (!changedBlock && rect.top >= topLimit && rect.bottom <= bottomLimit) return;
      const offset = changedBlock ? topLimit : Math.max(topLimit, (topLimit + bottomLimit - rect.height) / 2);
      // Pas plus haut que nécessaire : la carte suivante en haut de l'écran, la série au milieu de l'espace visible.
      window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - offset), behavior: 'smooth' });
    });
  }

  // --- Boucle d'affichage ---
  let lastBeep = null;
  function tick() {
    const now = Date.now();
    elapsed.textContent = fmtClock((now - s.startedAt) / 1000);
    const r = s.rest;
    if (!r) {
      restbar.classList.remove('show', 'over');
      view.classList.remove('has-restbar');
      return;
    }
    restbar.classList.add('show');
    view.classList.add('has-restbar');
    const left = (r.end - now) / 1000;
    restNext.textContent = nextLabel();
    if (left > 0) {
      restbar.classList.remove('over');
      restLabel.textContent = 'Repos';
      restTime.textContent = fmtClock(Math.ceil(left));
      restFill.style.transform = `scaleX(${Math.min(1, 1 - left / r.total)})`;
      const whole = Math.ceil(left);
      if (whole <= 3 && whole !== lastBeep && state.settings.countdown && document.visibilityState === 'visible') {
        lastBeep = whole;
        countdownBeep();
      }
      // À l'écran à l'approche de la fin : c'est l'app qui sonne, pas de notification en double.
      if (pushedEnd && left * 1000 <= PUSH_MARGIN && document.visibilityState === 'visible') syncRestPush();
    } else {
      if (!r.alerted) {
        r.alerted = true;
        // Pas de son si l'app était en arrière-plan depuis longtemps
        if (-left < 5) {
          restDoneSound();
          haptic([200, 100, 200]);
          flash();
        }
        save();
      }
      restbar.classList.add('over');
      restLabel.textContent = 'C’est reparti !';
      restTime.textContent = `+${fmtClock(-left)}`;
      if (-left > 15 * 60) skipRest();
    }
  }

  function flash() {
    const f = h('div', { class: 'flash' });
    document.body.append(f);
    setTimeout(() => f.remove(), 1300);
  }

  // --- Fin de séance ---
  async function finish() {
    const { done, total } = sessionProgress(s);
    if (done === 0) {
      if (await confirmSheet({ title: 'Aucune série validée', message: 'Veux-tu abandonner cette séance ?', confirmLabel: 'Abandonner', danger: true })) {
        discarded = true;
        syncRestPush();
        deleteSession(s.id);
        navigate('/', { replace: true });
      }
      return;
    }
    if (done < total) {
      const left = total - done;
      const ok = await confirmSheet({
        title: 'Terminer la séance ?',
        message: `${left} série${left > 1 ? 's' : ''} non validée${left > 1 ? 's' : ''} ne ${left > 1 ? 'seront' : 'sera'} pas enregistrée${left > 1 ? 's' : ''}.`,
        confirmLabel: 'Terminer',
      });
      if (!ok) return;
    }
    save.pending();
    pruneSession(s);
    s.status = 'done';
    s.endedAt = Date.now();
    s.rest = null;
    syncRestPush(); // plus de notification de fin de repos
    await saveSession(s);
    successSound();
    // Objectif bench : une barre réellement passée plus lourde que le 1RM enregistré le met à jour.
    const bench = sessionBenchLift(s);
    const benchGoal = state.settings.objectives?.bench;
    if (bench > 0 && bench > (benchGoal?.current || 0)) {
      updateSettings({ objectives: { bench: { current: bench } } });
      setTimeout(() => toast(`🏆 Nouveau 1RM réel au bench : ${fmtKg2(bench)} kg (objectifs mis à jour)`, { duration: 5000 }), 400);
    }
    navigate(`/summary/${s.id}`, { replace: true });
  }

  async function sessionMenu() {
    const choice = await actionSheet(s.name, [
      { id: 'add', label: 'Ajouter un exercice', icon: 'plus' },
      { id: 'rename', label: 'Renommer la séance', icon: 'edit' },
      { id: 'abandon', label: 'Abandonner la séance', icon: 'trash', danger: true },
    ]);
    if (choice === 'add') editor.addExercise();
    else if (choice === 'rename') {
      const name = await promptSheet({ title: 'Nom de la séance', value: s.name });
      if (name) {
        s.name = name;
        header.querySelector('h1').textContent = name;
        save();
      }
    } else if (choice === 'abandon') {
      if (await confirmSheet({ title: 'Abandonner la séance ?', message: 'Rien ne sera enregistré.', confirmLabel: 'Abandonner', danger: true })) {
        discarded = true;
        syncRestPush();
        deleteSession(s.id);
        navigate('/', { replace: true });
      }
    }
  }

  // Couleur de la séance : fond, cartes, progression
  const tc = sessionColor(s);
  const view = h('div', { class: `view ${tc ? 'tinted' : ''}`, style: tc ? { '--tc': tc } : null }, header, progress, page);
  root.append(tc ? h('div', { class: 'session-bg', 'aria-hidden': 'true', style: { '--tc': tc } }) : '', view, restbar);
  updateProgress();
  tick();
  const timer = setInterval(tick, 250);
  keepAwake(true);
  unlockAudio();
  helpOnce('workout', { title: 'Pendant la séance', iconName: 'timer', text: ['Saisis la charge et les répétitions, puis valide la série avec ✓ : le minuteur de repos démarre tout seul.', 'Glisse une série vers la gauche pour la supprimer, touche son numéro pour ses options, et ⋯ pour changer d’exercice ou régler le repos.'] });

  const onVis = () => {
    if (document.visibilityState === 'hidden') {
      save.pending();
      // Verrouillé juste après un ±15 s, ou après l'annulation de l'approche de la fin : la notification repart.
      syncRestPushSoon.pending();
      syncRestPush();
    } else tick();
  };
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', save.pending);

  return () => {
    clearInterval(timer);
    save.pending();
    keepAwake(false);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', save.pending);
    restbar.remove();
  };
}
