// Profil : prénom et photo, puis en sous-menus dépliables : code ami, ce que voient mes amis, thème, objectifs de
// l'accueil, ce qui arrose la graine, routines, partage et notifications.

import { h, icon } from '../core/dom.js';
import { state, updateSettings, setDayFields, updateMeta, subscribe, doneSessions } from '../core/store.js';
import { back, navigate } from '../core/router.js';
import { pageHeader, stepper, toggle, toast, segmented } from '../core/ui.js';
import { allWidgets, cleanWidgets, formatFriendCode, reconcileHabits } from '../core/prefs.js';
import { applyTheme } from '../core/theme.js';
import { todayKey } from '../core/date.js';
import { themePicker, widgetPicker, flameToggle, habitsEditor, notificationToggle } from '../components/prefs-ui.js';
import { isConfigured, ensureProfile, syncName, schedulePushStatus, setAvatar } from '../core/social.js';
import { avatarEl, pickAvatar } from '../components/avatar.js';
import { foldGroup } from '../components/fold.js';
import { helpOnce } from '../components/tour.js';
import { openMyProfilePreview } from '../components/friend-profile.js';
import { evaluateGoal } from '../core/goals.js';
import { goalList } from '../components/goal-editor.js';
import { THEMES, MODES, WIDGETS } from '../core/prefs.js';

/** Carte « code ami » (réutilisée par l'écran Amis). */
export function friendCodeCard() {
  const code = h('div', { class: 'fc-code tnum' }, state.settings.friendCode ? formatFriendCode(state.settings.friendCode) : '··· ···');
  const sub = h('div', { class: 'fc-sub' });
  const shareBtn = h('button', { class: 'btn small', onClick: share }, icon('share', 16), 'Partager');
  async function share() {
    const c = state.settings.friendCode;
    if (!c) return;
    const text = `Viens faire pousser ta graine avec moi sur Grow 🌱 Mon code ami : ${formatFriendCode(c)}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(c);
        toast('Code copié');
      }
    } catch {
      /* partage annulé */
    }
  }
  function load() {
    if (!isConfigured()) {
      sub.textContent = 'Serveur non configuré.';
      shareBtn.disabled = true;
      return;
    }
    sub.textContent = state.settings.friendCode ? 'Donne-le à tes amis pour qu’ils t’ajoutent.' : 'Création de ton code…';
    shareBtn.disabled = !state.settings.friendCode;
    ensureProfile().then((p) => {
      code.textContent = formatFriendCode(p.code);
      sub.textContent = 'Donne-le à tes amis pour qu’ils t’ajoutent.';
      shareBtn.disabled = false;
    }).catch((e) => {
      sub.replaceChildren(e.message || 'Serveur injoignable.', ' ', h('button', { class: 'link-btn', onClick: load }, 'Réessayer'));
    });
  }
  load();
  return h('section', { class: 'card fc-card' },
    h('div', { class: 'fc-label' }, icon('users', 16), 'Ton code ami'),
    h('div', { class: 'fc-row' }, code, shareBtn),
    sub);
}

export default function profileView(root) {
  const st = state.settings;
  const section = (t, ...children) => [h('div', { class: 'section-title' }, t), ...children];

  // Identité
  // Photo de profil : toucher pour en choisir une, la changer ou la retirer.
  const initial = h('button', { class: 'avatar-pick', 'aria-label': 'Photo de profil' });
  const renderAvatar = () => initial.replaceChildren(
    state.settings.avatar ? avatarEl({ name: state.settings.name, url: state.settings.avatar, size: 'big' }) : avatarEl({ name: state.settings.name, size: 'big' }),
    h('span', { class: 'avatar-badge' }, icon(state.settings.avatar ? 'edit' : 'plus', 13)));
  initial.addEventListener('click', () => {
    pickAvatar({ hasPhoto: !!state.settings.avatar }).then((v) => {
      if (v === undefined) return;
      setAvatar(v);
      renderAvatar();
      toast(v ? 'Photo de profil enregistrée' : 'Photo retirée');
    });
  });
  renderAvatar();
  const nameInput = h('input', { class: 'text-input pf-name', type: 'text', value: st.name || '', placeholder: 'Ton prénom', maxlength: 40, autocomplete: 'given-name', 'aria-label': 'Prénom' });
  nameInput.addEventListener('input', () => {
    const v = nameInput.value.trim();
    updateSettings({ name: v });
    if (!state.settings.avatar) renderAvatar();
    syncName();
  });

  // Arrosage : un interrupteur par widget affiché
  const flameBox = h('div', { class: 'list flame-list' });
  const renderFlame = () => {
    const customs = state.settings.customWidgets || [];
    const defs = allWidgets(customs);
    const widgets = cleanWidgets(state.settings.widgets, customs);
    flameBox.replaceChildren(...widgets.map((id) => {
      const w = defs[id];
      return h('div', { class: 'row', style: { '--c': w.color } },
        h('span', { class: 'card-icon' }, w.emoji ? h('span', { class: 'rb-emoji' }, w.emoji) : icon(w.icon, 17)),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, w.label),
          id === 'training'
            ? h('div', { class: 'fl-sessions' }, h('span', { class: 'row-sub' }, 'Séances / semaine'),
                stepper({ value: state.settings.goals.minSessions || 3, step: 1, min: 1, max: 7, format: String, onChange: (v) => updateSettings({ goals: { minSessions: v } }) }))
            : null),
        flameToggle(state.settings.flame.includes(id), (on) => {
          const cur = state.settings.flame.filter((x) => x !== id);
          updateSettings({ flame: on ? [...cur, id] : cur });
        }, { compact: true }));
    }));
  };
  renderFlame();

  // Routines : les journées déjà cochées gardent leur total ; aujourd'hui suit la nouvelle liste.
  const onHabits = (habits) => {
    updateSettings({ habits });
    const fix = reconcileHabits(state.days.get(todayKey()), habits);
    if (fix) setDayFields(todayKey(), fix);
  };

  // Résumés des sous-menus
  const shortList = (names) => (names.length > 3 ? `${names.slice(0, 3).join(', ')}…` : names.join(', ')) || 'Rien pour l’instant';
  const widgetNames = () => {
    const defs = allWidgets(state.settings.customWidgets || []);
    return cleanWidgets(state.settings.widgets, state.settings.customWidgets).map((id) => defs[id]?.label).filter(Boolean);
  };
  const waterSub = () => {
    const defs = allWidgets(state.settings.customWidgets || []);
    const shown = cleanWidgets(state.settings.widgets, state.settings.customWidgets);
    return shortList(state.settings.flame.filter((id) => shown.includes(id)).map((id) => (id === 'training' ? `${state.settings.goals.minSessions || 3} séances / sem.` : defs[id]?.label)).filter(Boolean));
  };
  const themeSub = () => `${THEMES[state.settings.theme]?.label || ''} · ${(MODES.find(([m]) => m === state.settings.mode)?.[1] || '').toLowerCase()}`;
  const friendsSub = () => {
    const s = state.settings;
    const parts = [s.shareActivity ? 'Partage activé' : 'Partage désactivé'];
    parts.push(s.notifications?.enabled ? (s.notifications.reminderHour != null ? `rappel à ${s.notifications.reminderHour} h` : 'notifications') : 'sans notifications');
    return parts.join(' · ');
  };
  const fold = foldGroup('profile');
  let widgetsFold, waterFold, themeFold, habitsFold, friendsFold, showcaseFold;

  // Ce que voient mes amis en touchant mon profil : rien par défaut, au choix plante, objectifs, cibles
  const showcase = () => ({ plant: false, widgets: [], goals: [], ...(state.settings.showcase || {}) });
  const setShowcase = (patch) => { updateSettings({ showcase: { ...showcase(), ...patch } }); schedulePushStatus(); };
  const showcaseSub = () => {
    const s = showcase();
    const parts = [s.plant && 'ta plante', s.widgets.length && `${s.widgets.length} objectif${s.widgets.length > 1 ? 's' : ''}`, s.goals.length && `${s.goals.length} cible${s.goals.length > 1 ? 's' : ''}`].filter(Boolean);
    return parts.length ? `Visible : ${parts.join(', ')}` : 'Rien pour l’instant';
  };
  function showcaseBody() {
    const defs = allWidgets(state.settings.customWidgets || []);
    const shownIds = cleanWidgets(state.settings.widgets, state.settings.customWidgets);
    const ctx = { days: state.days, sessions: doneSessions(), exercises: state.exercises, today: todayKey(), custom: state.settings.customWidgets || [] };
    const goals = goalList().map((k) => evaluateGoal(k, state.settings.objectives?.[k], ctx)).filter((r) => r.def.kind !== 'unknown' && r.status !== 'unset');
    const pick = (key, id, on) => setShowcase({ [key]: on ? [...new Set([...showcase()[key], id])] : showcase()[key].filter((x) => x !== id) });
    return [
      h('p', { class: 'pf-hint' }, 'Quand un ami touche ton nom dans une discussion, il voit ce que tu choisis ici. Rien n’est montré par défaut.'),
      h('div', { class: 'list' },
        h('div', { class: 'row' }, h('span', { class: 'fp-ic' }, '🌱'),
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Ma plante'), h('div', { class: 'row-sub' }, 'Son stade et ses jours de croissance')),
          toggle(!!showcase().plant, (v) => setShowcase({ plant: v }), 'Ma plante'))),
      h('div', { class: 'field-label' }, 'Mes objectifs du jour (ce que tu as noté aujourd’hui ; pour l’entraînement, ta dernière séance)'),
      h('div', { class: 'list' }, shownIds.map((id) => h('div', { class: 'row' },
        h('span', { class: 'fp-ic' }, defs[id].emoji || icon(defs[id].icon, 18)),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, defs[id].label)),
        toggle(showcase().widgets.includes(id), (v) => pick('widgets', id, v), defs[id].label)))),
      goals.length ? h('div', { class: 'field-label' }, 'Mes cibles (progression)') : '',
      goals.length ? h('div', { class: 'list' }, goals.map((r) => h('div', { class: 'row' },
        h('span', { class: 'fp-ic' }, '🎯'),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, r.def.label)),
        toggle(showcase().goals.includes(r.key), (v) => pick('goals', r.key, v), r.def.label)))) : '',
      h('button', { class: 'btn block', onClick: openMyProfilePreview }, icon('user', 18), 'Aperçu de mon profil'),
    ];
  }
  const refreshSubs = () => {
    widgetsFold.setSub(shortList(widgetNames()));
    waterFold.setSub(waterSub());
    themeFold.setSub(themeSub());
    habitsFold.setSub(state.settings.habits?.length ? `${state.settings.habits.length} routine${state.settings.habits.length > 1 ? 's' : ''}` : 'Aucune routine');
    friendsFold.setSub(friendsSub());
    showcaseFold.setSub(showcaseSub());
  };
  const unsubscribe = subscribe((type) => type === 'settings' && refreshSubs());

  const page = h('div', { class: 'page fold-page' },
    h('section', { class: 'card pf-head' }, initial, h('div', { class: 'pf-id' }, h('label', { class: 'ob-field-label' }, 'Prénom'), nameInput)),
    fold({
      id: 'code', icon: 'users', color: 'var(--c-mood)', title: 'Mon code ami',
      sub: state.settings.friendCode ? formatFriendCode(state.settings.friendCode) : 'À partager à tes amis',
      body: () => friendCodeCard(),
    }),
    showcaseFold = fold({
      id: 'showcase', icon: 'user', color: 'var(--water)', title: 'Ce que voient mes amis', sub: showcaseSub(),
      body: showcaseBody,
    }),
    themeFold = fold({
      id: 'theme', icon: 'sun', color: 'var(--accent-2)', title: 'Apparence', sub: themeSub(),
      body: () => themePicker({ theme: st.theme, mode: st.mode, onChange: (t) => { updateSettings(t); applyTheme(t); } }),
    }),
    widgetsFold = fold({
      id: 'widgets', icon: 'list', color: 'var(--c-sleep)', title: 'Objectifs de l’accueil', sub: shortList(widgetNames()),
      body: () => [
        widgetPicker({
          value: cleanWidgets(st.widgets, st.customWidgets), reorder: true, defs: allWidgets(st.customWidgets),
          onChange: (v) => { updateSettings({ widgets: v }); renderFlame(); },
          onEdit: (id) => navigate(`/widgets/${id}`),
        }),
        h('button', { class: 'btn dashed block', onClick: () => navigate('/widgets/new') }, icon('plus', 18), 'Ajouter ou créer un objectif'),
      ],
    }),
    waterFold = fold({
      id: 'water', icon: 'drop', color: 'var(--water)', title: 'Ce qui arrose ta graine', sub: waterSub(),
      body: () => [h('p', { class: 'pf-hint' }, 'Active 💧 ce que tu dois faire chaque jour : une journée où tout est fait arrose ta graine et la fait pousser.'), flameBox],
    }),
    habitsFold = fold({
      id: 'habits', icon: 'check', color: 'var(--c-routine)', title: 'Mes routines',
      sub: st.habits?.length ? `${st.habits.length} routine${st.habits.length > 1 ? 's' : ''}` : 'Aucune routine',
      body: () => h('div', { class: 'card' }, habitsEditor({ value: st.habits || [], onChange: onHabits })),
    }),
    friendsFold = fold({
      id: 'friends', icon: 'bell', color: '#60a5fa', title: 'Amis et notifications', sub: friendsSub(),
      body: () => h('div', { class: 'list' },
        h('div', { class: 'row' }, icon('smile', 20),
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Partager avec mes amis'), h('div', { class: 'row-sub' }, 'Humeur du jour, séances, journées réussies')),
          toggle(!!st.shareActivity, (v) => { updateSettings({ shareActivity: v }); schedulePushStatus(); }, 'Partager')),
        notificationToggle(!!st.notifications?.enabled, (v) => updateSettings({ notifications: { enabled: v } })),
        h('div', { class: 'row pf-reminder' }, icon('timer', 20),
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Rappel du soir'),
            h('div', { class: 'row-sub' }, 'Si ta graine n’est pas encore arrosée le soir (« ta pousse a soif »). Avec les notifications activées.'),
            segmented([['off', 'Aucun'], ['19', '19 h'], ['20', '20 h'], ['21', '21 h'], ['22', '22 h']],
              st.notifications?.reminderHour == null ? 'off' : String(st.notifications.reminderHour),
              (v) => { updateSettings({ notifications: { reminderHour: v === 'off' ? null : Number(v) } }); schedulePushStatus(); })))),
    }),
    h('div', { class: 'pf-foot' },
      h('button', { class: 'btn ghost block', onClick: async () => { await updateMeta({ tourDone: false, help: {} }); navigate('/'); } }, icon('info', 18), 'Revoir le tutoriel'),
      h('button', { class: 'btn ghost block', onClick: () => navigate('/welcome') }, icon('refresh', 18), 'Refaire le questionnaire d’accueil')));

  root.append(h('div', { class: 'view' }, pageHeader({ title: 'Profil', onBack: () => back('/') }), page));
  helpOnce('profile', { title: 'Ton profil', iconName: 'user', text: ['Ton code ami, ton thème, tes objectifs de l’accueil et ce qui arrose ta graine 💧, tes routines, et tes notifications.', '« Ce que voient mes amis » : choisis ce qui s’affiche quand un ami touche ton nom (ta plante, des objectifs, des cibles). Rien n’est montré par défaut.'] });
  return unsubscribe;
}
