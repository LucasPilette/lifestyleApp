// Onboarding : intro racontée (écran noir, prénom, la planète et la dernière graine), puis, en peu d'écrans :
// photo et prénom, thème, centre d'intérêt, objectifs proposés (à garder ou retirer), amis et notifications,
// et l'e-mail qui sécurise le compte (sauvegarde en ligne). Le reste se découvre dans l'app.
// Pour une installation existante ou un questionnaire refait, tout est prérempli et l'écran peut être passé.

import { h, icon } from '../core/dom.js';
import { state, updateSettings, markOnboarded, updateMeta } from '../core/store.js';
import { navigate } from '../core/router.js';
import { toast, toggle } from '../core/ui.js';
import { WIDGETS, WIDGET_IDS, INTERESTS, PRESETS, PRESET_IDS, presetWidget, cleanWidgets, focusForWidgets, defaultFlameFor, nutritionMode, sleepMode, objectivesForInterests, MAX_INTERESTS } from '../core/prefs.js';
import { applyTheme } from '../core/theme.js';
import { goalsFromWidgets } from '../core/goals.js';
import { uid } from '../core/util.js';
import { themePicker, habitsEditor, notificationToggle } from '../components/prefs-ui.js';
import { nutritionPicker } from '../components/nutrition-setup.js';
import { sleepPicker } from '../components/objective-settings.js';
import { isConfigured, ensureProfile, setAvatar, ping } from '../core/social.js';
import { linkEmail, confirmEmail, authMessage } from '../core/supabase.js';
import { account, uploadBackup } from '../core/cloud.js';
import { openLoginSheet } from '../components/account.js';
import { avatarEl, pickAvatar } from '../components/avatar.js';
import { logoMark } from '../components/plant.js';
import { haptic } from '../core/feedback.js';

const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

export default function welcomeView(root) {
  const st = state.settings;
  // Installation existante ou questionnaire refait depuis le profil : tout est prérempli.
  const prefill = !!state.meta.legacyUser || !!state.meta.onboarded;
  const customs = st.customWidgets || [];
  const shown = cleanWidgets(st.widgets, customs);
  const known = new Set(INTERESTS.map((x) => x.id));
  const interests0 = (st.focus?.length ? st.focus : prefill ? focusForWidgets(st.widgets) : []).filter((x) => known.has(x)).slice(0, MAX_INTERESTS);
  const d = {
    name: st.name || '',
    theme: st.theme,
    mode: st.mode,
    interests: interests0,
    // Objectifs choisis : intégrés (ids de WIDGETS) et modèles (traitement, eau…)
    widgets: prefill ? shown.filter((w) => WIDGETS[w]) : [],
    presets: prefill ? PRESET_IDS.filter((k) => customs.some((c) => c.preset === k && shown.includes(c.id))) : [],
    habits: [...(st.habits || [])],
    nutrition: nutritionMode(st),
    sleep: sleepMode(st),
    treatments: customs.find((c) => c.preset === 'treatment')?.items || [{ id: uid(), name: 'Mon traitement' }],
    notifications: !!st.notifications?.enabled,
    avatar: st.avatar || null,
    share: prefill ? !!st.shareActivity : true,
  };
  // Objectifs recalculés seulement quand les centres d'intérêt changent.
  const interestKey = () => [...d.interests].sort().join(',');
  let objectivesFor = prefill ? interestKey() : null;
  // Compte : 'email' (saisie), 'code' (code envoyé), 'done' (sécurisé)
  const acct = { phase: account() ? 'done' : 'email', email: '', busy: false };
  const steps = ['identity', 'theme', 'interest', 'objectives', 'friends', ...(isConfigured() && !account() ? ['account'] : [])];
  let step = 0;

  const bar = h('div', { class: 'ob-progress', 'aria-hidden': 'true' });
  const body = h('div', { class: 'ob-body' });
  const backBtn = h('button', { class: 'btn ghost', onClick: () => go(step - 1) }, 'Retour');
  const nextBtn = h('button', { class: 'btn primary ob-next', onClick: next });
  const skip = prefill
    ? h('button', { class: 'link-btn ob-skip', onClick: skipAll }, state.meta.onboarded ? 'Annuler' : 'Plus tard')
    : null;

  function go(n) {
    step = Math.max(0, Math.min(steps.length - 1, n));
    if (steps[step] === 'objectives' && objectivesFor !== interestKey()) {
      const o = objectivesForInterests(d.interests);
      d.widgets = o.widgets;
      d.presets = o.presets;
      objectivesFor = interestKey();
    }
    render();
    window.scrollTo(0, 0);
  }

  async function next() {
    const id = steps[step];
    if (id === 'identity' && !d.name.trim()) return toast('Indique ton prénom');
    if (id === 'interest' && !d.interests.length) return toast('Choisis au moins un centre d’intérêt');
    if (id === 'objectives' && !d.widgets.length && !d.presets.length) return toast('Garde au moins un objectif');
    if (id === 'account' && acct.phase !== 'done') return accountAction();
    if (step === steps.length - 1) return finish();
    go(step + 1);
  }

  function render() {
    const id = steps[step];
    const last = step === steps.length - 1;
    bar.replaceChildren(...steps.map((_, i) => h('i', { class: i <= step ? 'on' : '' })));
    backBtn.style.visibility = step === 0 ? 'hidden' : 'visible';
    let label = last ? (prefill ? 'C’est parti' : 'Planter ma graine') : 'Continuer';
    let ic = last ? (prefill ? 'check' : 'st-sprout') : 'chevron';
    if (id === 'account' && acct.phase === 'email') [label, ic] = ['Recevoir un code', 'mail'];
    if (id === 'account' && acct.phase === 'code') [label, ic] = ['Valider le code', 'check'];
    nextBtn.disabled = acct.busy;
    nextBtn.replaceChildren(acct.busy ? h('span', { class: 'spinner' }) : '', label, acct.busy ? '' : icon(ic, 18));
    body.replaceChildren(...{ identity: stepIdentity, theme: stepTheme, interest: stepInterest, objectives: stepObjectives, friends: stepFriends, account: stepAccount }[id]());
  }

  const title = (t, sub) => [h('h1', { class: 'ob-title' }, t), sub ? h('p', { class: 'ob-sub' }, sub) : null];

  /** Photo de profil (facultative) : touche le rond pour en choisir une. */
  function avatarPicker() {
    const btn = h('button', { class: 'avatar-pick big', 'aria-label': 'Photo de profil' });
    const draw = () => btn.replaceChildren(
      d.avatar ? avatarEl({ name: d.name, url: d.avatar, size: 'big' }) : h('span', { class: 'avatar-empty' }, icon('user', 34)),
      h('span', { class: 'avatar-badge' }, icon(d.avatar ? 'edit' : 'plus', 14)));
    btn.addEventListener('click', () => {
      pickAvatar({ hasPhoto: !!d.avatar }).then((v) => {
        if (v === undefined) return;
        d.avatar = v;
        draw();
      });
    });
    draw();
    return btn;
  }

  // 1. Photo et prénom
  function stepIdentity() {
    const input = h('input', {
      class: 'text-input ob-name', type: 'text', value: d.name, placeholder: 'Ton prénom', autocomplete: 'given-name',
      maxlength: 40, enterkeyhint: 'done', 'aria-label': 'Prénom',
    });
    input.addEventListener('input', () => { d.name = input.value; });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
    return [
      logoMark(60, 'ob-logo'),
      ...title(prefill ? 'Personnalise Grow' : 'Bienvenue sur Grow', 'Ta photo (facultative) et ton prénom : c’est ce que verront tes amis.'),
      h('div', { class: 'ob-identity-col' }, avatarPicker(), input),
    ];
  }

  // 2. Thème
  function stepTheme() {
    return [
      ...title('Les couleurs de ta planète', 'Choisis ton thème, en clair, en sombre ou selon ton téléphone. Tu pourras le changer quand tu veux.'),
      themePicker({ theme: d.theme, mode: d.mode, onChange: (t) => { Object.assign(d, t); applyTheme(t); } }),
    ];
  }

  // 3. Centres d'intérêt (3 au plus)
  function stepInterest() {
    const wrap = h('div', { class: 'check-list', 'aria-label': 'Centres d’intérêt' });
    const count = h('p', { class: 'ob-sub ob-small ob-count' });
    const draw = () => {
      count.textContent = `${d.interests.length} sur ${MAX_INTERESTS}`;
      wrap.replaceChildren(...INTERESTS.map((x) => {
        const on = d.interests.includes(x.id);
        return h('button', {
          class: `check-card ${on ? 'sel' : ''}`, role: 'checkbox', 'aria-checked': String(on),
          onClick: () => {
            if (on) d.interests = d.interests.filter((y) => y !== x.id);
            else if (d.interests.length >= MAX_INTERESTS) return toast(`${MAX_INTERESTS} centres d’intérêt au plus`);
            else d.interests = [...d.interests, x.id];
            haptic();
            draw();
          },
        },
          h('span', { class: 'cc-icon' }, icon(x.icon, 20)),
          h('span', { class: 'cc-txt' }, h('b', null, x.label), h('span', null, x.sub)),
          h('span', { class: 'cc-box', 'aria-hidden': 'true' }, on ? icon('check', 16) : null));
      }));
    };
    draw();
    return [
      ...title(`Qu’est-ce qui t’intéresse${d.name.trim() ? `, ${d.name.trim()}` : ''} ?`, `Choisis jusqu’à ${MAX_INTERESTS} centres d’intérêt : on te propose des objectifs du jour en fonction.`),
      count,
      wrap,
    ];
  }

  // 4. Objectifs proposés : à garder ou retirer (les suggestions d'abord), créer les siens viendra dans l'app
  function stepObjectives() {
    const sugg = objectivesForInterests(d.interests);
    const ids = [
      ...sugg.widgets.map((w) => ({ w })), ...sugg.presets.map((p) => ({ p })),
      ...WIDGET_IDS.filter((w) => !sugg.widgets.includes(w)).map((w) => ({ w })),
      ...PRESET_IDS.filter((p) => !sugg.presets.includes(p)).map((p) => ({ p })),
    ];
    const list = h('div', { class: 'ob-objectives' });
    const row = ({ w, p }) => {
      const def = w ? WIDGETS[w] : PRESETS[p];
      const on = w ? d.widgets.includes(w) : d.presets.includes(p);
      const set = (v) => {
        if (w) d.widgets = WIDGET_IDS.filter((x) => (x === w ? v : d.widgets.includes(x)));
        else d.presets = PRESET_IDS.filter((x) => (x === p ? v : d.presets.includes(x)));
        draw();
      };
      // Routines et traitements : la liste se remplit tout de suite
      const extra = on && w === 'routines'
        ? habitsEditor({ value: d.habits, onChange: (v) => { d.habits = v; } })
        : on && w === 'nutrition'
          ? nutritionPicker({ value: d.nutrition, onChange: (v) => { d.nutrition = v; } })
          : on && w === 'sleep'
            ? sleepPicker({ value: d.sleep, onChange: (v) => { d.sleep = v; } })
        : on && p === 'treatment'
          ? habitsEditor({ value: d.treatments, placeholder: 'Ajouter un traitement', suggestions: false, empty: 'Ajoute au moins un traitement.', onChange: (v) => { d.treatments = v; } })
          : null;
      return h('div', { class: `ob-obj ${on ? 'on' : ''}`, style: { '--c': def.color } },
        h('div', { class: 'ob-obj-row' },
          h('span', { class: 'card-icon' }, w ? icon(def.icon, 17) : h('span', { class: 'rb-emoji' }, def.emoji)),
          h('span', { class: 'ob-obj-txt' }, h('b', null, def.label), h('span', null, def.desc)),
          toggle(on, set, def.label)),
        extra);
    };
    const draw = () => list.replaceChildren(
      h('div', { class: 'ob-obj-group' }, 'Proposés pour toi'),
      ...ids.slice(0, sugg.widgets.length + sugg.presets.length).map(row),
      h('div', { class: 'ob-obj-group' }, 'Autres objectifs'),
      ...ids.slice(sugg.widgets.length + sugg.presets.length).map(row));
    draw();
    return [
      ...title('Tes objectifs du jour', 'Garde ceux qui te parlent, retire les autres. Une journée où tout est fait arrose ta graine 💧. Tu pourras en créer d’autres dans l’app.'),
      list,
    ];
  }

  // 5. Amis et notifications (avec un exemple de notification)
  function stepFriends() {
    const example = h('div', { class: 'ob-notif', 'aria-hidden': 'true' },
      h('div', { class: 'ob-notif-icon' }, logoMark(26)),
      h('div', { class: 'ob-notif-txt' },
        h('div', { class: 'ob-notif-top' }, h('b', null, 'GROW'), h('span', null, 'maintenant')),
        h('b', null, '💧 Camille a arrosé sa pousse'),
        h('span', null, 'Sa pousse a 12 jours. Un petit bravo ? 👏')));
    return [
      ...title('Tes amis et toi', 'On avance mieux à plusieurs : vois vos plantes pousser et encouragez-vous.'),
      example,
      h('div', { class: 'list' },
        h('div', { class: 'row' }, icon('smile', 20),
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Partager avec mes amis'),
            h('div', { class: 'row-sub' }, 'Ta plante, ton humeur et tes séances')),
          toggle(d.share, (v) => { d.share = v; }, 'Partager')),
        notificationToggle(d.notifications, (v) => { d.notifications = v; })),
    ];
  }

  // 6. E-mail : crée le compte qui garde tes données (code reçu par e-mail)
  function stepAccount() {
    if (acct.phase === 'done') {
      return [...title('Compte créé ✓', `Tes données sont sauvegardées en ligne sur ${acct.email || account()?.email || 'ton compte'}. Il ne reste plus qu’à planter ta graine.`)];
    }
    if (acct.phase === 'code') {
      const code = h('input', {
        class: 'text-input tnum acct-code ob-code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 10,
        placeholder: '123456', 'aria-label': 'Code reçu par e-mail', enterkeyhint: 'done',
      });
      code.addEventListener('input', () => { acct.code = code.value; });
      code.addEventListener('keydown', (e) => e.key === 'Enter' && next());
      setTimeout(() => code.focus(), 100);
      return [
        ...title('Vérifie tes e-mails', `Un code vient d’être envoyé à ${acct.email}. Regarde aussi dans les indésirables.`),
        code,
        h('button', { class: 'link-btn', onClick: () => { acct.phase = 'email'; render(); } }, 'Changer d’e-mail ou renvoyer le code'),
      ];
    }
    const email = h('input', {
      class: 'text-input', type: 'email', inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false',
      placeholder: 'ton@email.fr', value: acct.email, 'aria-label': 'Adresse e-mail', enterkeyhint: 'send',
    });
    email.addEventListener('input', () => { acct.email = email.value.trim().toLowerCase(); });
    email.addEventListener('keydown', (e) => e.key === 'Enter' && next());
    return [
      ...title('Garde ta graine en sécurité', 'Ton e-mail crée ton compte : ta plante, tes amis et tes données sont sauvegardés en ligne, et tu les retrouves sur un nouveau téléphone.'),
      email,
      h('p', { class: 'ob-sub ob-small' }, 'Tu recevras un code à 6 chiffres. Pas de mot de passe, pas de pub.'),
      h('button', { class: 'link-btn ob-later', onClick: finish }, 'Plus tard'),
    ];
  }

  /** Bouton principal de l'étape « compte » : envoyer le code, puis le vérifier. */
  async function accountAction() {
    if (acct.busy) return;
    if (acct.phase === 'email' && !validEmail(acct.email)) return toast('Cette adresse e-mail n’est pas valide');
    if (acct.phase === 'code' && String(acct.code || '').replace(/\D/g, '').length < 6) return toast('Le code fait 6 chiffres');
    acct.busy = true;
    render();
    try {
      if (acct.phase === 'email') {
        await ensureProfile();
        const u = await linkEmail(acct.email);
        // Serveur réglé sans confirmation : l'e-mail est déjà rattaché.
        acct.phase = String(u?.email || '').toLowerCase() === acct.email && !u?.new_email ? 'done' : 'code';
      } else {
        await confirmEmail(acct.email, String(acct.code).replace(/\D/g, ''));
        acct.phase = 'done';
      }
      if (acct.phase === 'done') {
        await updateMeta({ account: { email: acct.email, at: Date.now() } });
        haptic();
      }
    } catch (e) {
      toast(authMessage(e), { duration: 4500 });
    } finally {
      acct.busy = false;
      render();
    }
  }

  async function finish() {
    const keptCustom = shown.filter((w) => customs.some((c) => c.id === w && !c.preset));
    // Modèles choisis : on reprend l'objectif existant (questionnaire refait) ou on le crée.
    let customWidgets = [...customs];
    const presetIds = d.presets.map((k) => {
      const existing = customWidgets.find((c) => c.preset === k);
      if (existing) {
        if (k === 'treatment' && d.treatments.length) customWidgets = customWidgets.map((c) => (c === existing ? { ...c, items: d.treatments } : c));
        return existing.id;
      }
      const w = presetWidget(k, { id: `cw_${uid()}`, items: k === 'treatment' ? d.treatments : [] });
      customWidgets.push(w);
      return w.id;
    });
    const widgets = [...d.widgets, ...presetIds, ...keptCustom];
    const flame = [
      ...defaultFlameFor(d.widgets),
      ...presetIds.filter((id) => PRESETS[customWidgets.find((c) => c.id === id)?.preset]?.water),
      ...(st.flame || []).filter((f) => keptCustom.includes(f)),
    ];
    updateSettings({
      name: d.name.trim(),
      theme: d.theme,
      mode: d.mode,
      focus: d.interests,
      customWidgets,
      widgets,
      flame,
      habits: d.habits,
      nutrition: d.nutrition,
      sleep: d.sleep,
      notifications: { enabled: d.notifications },
      shareActivity: d.share,
      // Nouveau compte : des cibles simples par défaut (modifiables dans les paramètres)
      ...(prefill ? {} : { goals: { ...st.goals, kcal: null, prot: null, steps: 8000 } }),
    });
    // Nouveau compte : ses cibles à long terme sont celles de ses objectifs (sommeil visé, pas, séances…).
    if (!prefill) updateSettings({ goalList: goalsFromWidgets(state.settings).goalList, objectives: goalsFromWidgets(state.settings).objectives });
    if ((d.avatar || null) !== (st.avatar || null)) setAvatar(d.avatar);
    await markOnboarded();
    // Nouveau compte : 2 engrais offerts pour bien démarrer (visibles en haut à droite de l'accueil),
    // et les courbes, cibles et groupes qui se débloquent au fil des jours arrosés.
    if (!prefill) {
      await updateMeta({ starterFertilizer: 2, progressive: true, unlocked: [] });
      ping('onboarded');
    }
    if (isConfigured()) ensureProfile({ force: true }).catch(() => {});
    if (account()) uploadBackup().catch(() => {});
    toast(prefill ? `Bienvenue ${d.name.trim()} !` : `Ta graine est plantée, ${d.name.trim()} 🌱 Cadeau : 2 engrais pour bien démarrer.`, { duration: 4500 });
    navigate('/', { replace: true });
  }

  async function skipAll() {
    applyTheme(state.settings);
    if (!state.meta.onboarded) await markOnboarded();
    navigate('/', { replace: true });
  }

  render();
  if (!prefill) intro();
  root.append(h('div', { class: 'view ob' },
    h('header', { class: 'ob-top' }, bar, skip),
    h('main', { class: 'page ob-page' }, body),
    h('footer', { class: 'ob-foot' }, backBtn, nextBtn)));

  /**
   * Intro : écran noir, « Bonjour. », le prénom, puis l'histoire de la planète et de la dernière graine.
   * Toucher l'écran accélère le texte. Mouvements réduits : texte affiché d'un coup.
   */
  function intro() {
    const box = h('div', { class: 'ob-intro', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Bienvenue sur Grow' });
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let fast = false;
    box.addEventListener('click', (e) => { if (!e.target.closest('input, button')) fast = true; });
    const wait = (ms) => new Promise((res) => {
      const t0 = Date.now();
      const tick = () => (fast || calm || Date.now() - t0 >= ms ? res() : setTimeout(tick, 40));
      tick();
    });
    const type = async (el, text, speed = 42) => {
      el.classList.add('typing');
      for (let i = 1; i <= text.length; i++) {
        if (fast || calm) { el.textContent = text; break; }
        el.textContent = text.slice(0, i);
        await new Promise((r) => setTimeout(r, text[i - 1] === '.' || text[i - 1] === ',' ? speed * 5 : speed));
      }
      el.classList.remove('typing');
      fast = false;
    };

    async function hello() {
      const title = h('h1', { class: 'oi-hello' });
      const ask = h('p', { class: 'oi-ask' });
      const input = h('input', {
        class: 'oi-input', type: 'text', value: d.name, placeholder: 'Ton prénom', maxlength: 40,
        autocomplete: 'given-name', autocapitalize: 'words', enterkeyhint: 'next', 'aria-label': 'Ton prénom',
      });
      const go = h('button', { class: 'oi-go', type: 'submit', 'aria-label': 'Continuer', disabled: !d.name.trim() }, icon('chevron', 24));
      const form = h('form', { class: 'oi-form', hidden: true }, input, go);
      // Nouveau téléphone, compte déjà sécurisé : retrouver sa plante, ses amis et ses données.
      const login = isConfigured()
        ? h('button', { class: 'oi-login', type: 'button', hidden: true, onClick: () => openLoginSheet({ onboarding: true }) }, 'J’ai déjà un compte')
        : '';
      input.addEventListener('input', () => { go.disabled = !input.value.trim(); });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!input.value.trim()) return;
        d.name = input.value.trim().slice(0, 40);
        input.blur();
        story();
      });
      box.replaceChildren(h('div', { class: 'oi-center' }, title, ask, form), login);
      await wait(700);
      await type(title, 'Bonjour.', 110);
      await wait(900);
      await type(ask, 'Quel est ton nom ?');
      form.hidden = false;
      if (login) login.hidden = false;
    }

    async function story() {
      const lines = [
        `Enchanté, ${d.name}.`,
        'Loin d’ici, une planète dort depuis des millénaires. Plus rien n’y pousse.',
        'Un jour, l’espace y a déposé une graine. La toute dernière.',
        'Elle seule peut y faire renaître la vie. Mais elle ne poussera pas sans toi.',
        'Chaque journée que tu réussis l’arrose. Aide-nous à la faire pousser.',
      ];
      const scene = h('div', { class: 'oi-scene', 'aria-hidden': 'true' }, introScene());
      const text = h('div', { class: 'oi-story', 'aria-live': 'polite' });
      const plant = h('button', { class: 'btn primary oi-plant', hidden: true, onClick: done }, icon('st-sprout', 18), 'Planter la graine');
      box.replaceChildren(scene, text, plant);
      await wait(400);
      for (const [i, line] of lines.entries()) {
        const p = h('p', { class: `oi-line ${i === 0 ? 'first' : ''}` });
        text.append(p);
        if (i === 2) scene.classList.add('seed-lands');
        await type(p, line, 34);
        await wait(i === 0 ? 700 : 1100);
      }
      plant.hidden = false;
    }

    function done() {
      haptic();
      box.classList.add('leaving');
      setTimeout(() => { box.remove(); render(); }, calm ? 0 : 700);
    }

    root.append(box);
    ping('intro');
    hello();
  }
}

/** Décor de l'intro : étoiles, la graine qui tombe et l'horizon de la planète endormie. */
function introScene() {
  const t = document.createElement('template');
  const stars = [[30, 40, 1.6], [80, 18, 1.1], [130, 60, 1.4], [200, 26, 1.2], [262, 70, 1.6], [240, 132, 1], [52, 120, 1.2], [180, 104, 0.9], [110, 140, 1]]
    .map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" class="oi-star" style="animation-delay:${i * 0.37}s"/>`).join('');
  t.innerHTML = `<svg viewBox="0 0 300 260" class="oi-svg" preserveAspectRatio="xMidYMax slice">
    <defs>
      <linearGradient id="oiSeed" x1="0.1" y1="0" x2="0.9" y2="1"><stop offset="0" stop-color="#ffd98a"/><stop offset="0.5" stop-color="#ff8a52"/><stop offset="1" stop-color="#e3436b"/></linearGradient>
      <radialGradient id="oiGlow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ff8a52" stop-opacity="0.55"/><stop offset="1" stop-color="#ff8a52" stop-opacity="0"/></radialGradient>
      <linearGradient id="oiPlanet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1838"/><stop offset="1" stop-color="#07060f"/></linearGradient>
      <linearGradient id="oiFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000"/></linearGradient>
    </defs>
    ${stars}
    <g class="oi-seed">
      <circle cx="150" cy="176" r="44" fill="url(#oiGlow)" class="oi-glow"/>
      <g transform="translate(150 178) scale(0.17) rotate(30)">
        <path d="M0 -104C66 -60 68 46 0 100C-68 46 -66 -60 0 -104Z" fill="url(#oiSeed)"/>
        <path d="M0 -80C14 -30 14 30 0 78" fill="none" stroke="#fff3d9" stroke-opacity="0.55" stroke-width="12" stroke-linecap="round"/>
      </g>
    </g>
    <ellipse cx="150" cy="420" rx="290" ry="220" fill="url(#oiPlanet)"/>
    <ellipse cx="150" cy="420" rx="290" ry="220" fill="none" stroke="#ff8a52" stroke-opacity="0.45" stroke-width="1.5" class="oi-rim"/>
    <rect x="-200" y="212" width="700" height="50" fill="url(#oiFade)"/>
  </svg>`;
  return t.content.firstElementChild;
}
