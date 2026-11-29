// Profil d'un ami (toucher son nom dans une discussion ou sa photo dans le feed) : la streak à deux avec toi,
// et ce qu'il a choisi de montrer (sa plante, des objectifs, des cibles). Aperçu de son propre profil, tel que
// le voient les amis. Et l'aperçu d'une goutte reçue.

import { h, icon } from '../core/dom.js';
import { state, doneSessions } from '../core/store.js';
import { sheet, toast, confirmSheet } from '../core/ui.js';
import { todayKey, addDays, formatShort } from '../core/date.js';
import { stageOf, daysLabel, STAGES } from '../core/growth.js';
import { showcaseOf } from '../core/showcase.js';
import { myGrowth } from '../core/plant-state.js';
import { haptic } from '../core/feedback.js';
import { avatarEl } from './avatar.js';
import { plantArt, logoMark } from './plant.js';
import * as social from '../core/social.js';

/** Ce qu'un ami a choisi de montrer : sa plante, ses objectifs, ses cibles (ou une phrase s'il n'y a rien). */
function showcaseParts(sc, name, { mine = false } = {}) {
  const parts = [];
  const stage = sc?.plant ? STAGES.find((s) => s.id === sc.plant.stage) || stageOf(sc.plant.days) : null;
  if (stage) {
    parts.push(h('div', { class: 'fp-plant' }, plantArt(stage.id, { size: 72 }),
      h('div', { class: 'fp-duo-txt' }, h('b', null, `${mine ? 'Ta' : 'Sa'} plante · ${stage.name}`), h('span', null, `${daysLabel(sc.plant.days)} de croissance`))));
  }
  if (sc?.objectives?.length) {
    // Noté aujourd'hui, ou un jour passé (statut pas encore mis à jour depuis)
    const today = todayKey();
    const when = !sc.date || sc.date === today ? 'aujourd’hui' : sc.date === addDays(today, -1) ? 'hier' : `le ${formatShort(sc.date)}`;
    parts.push(h('div', { class: 'section-title' }, `${mine ? 'Ta journée' : 'Sa journée'} · ${when}`),
      h('div', { class: 'list' }, sc.objectives.map((o) => h('div', { class: 'row' },
        h('span', { class: 'fp-ic' }, o.emoji || (o.icon ? icon(o.icon, 18) : '•')),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, o.label)),
        h('span', { class: `row-end fp-value ${o.empty ? 'faint' : ''}` }, o.value)))));
  }
  if (sc?.targets?.length) {
    parts.push(h('div', { class: 'section-title' }, mine ? 'Tes cibles' : 'Ses cibles'),
      h('div', { class: 'list' }, sc.targets.map((t) => h('div', { class: 'row fp-target' },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, t.met ? `🏆 ${t.label}` : t.label),
          h('div', { class: 'row-sub' }, `${t.value} · cible ${t.target}`),
          h('div', { class: 'plant-bar' }, h('i', { style: { width: `${t.pct}%` } }))),
        h('span', { class: 'row-end' }, `${t.pct} %`)))));
  }
  if (!parts.length) {
    parts.push(h('p', { class: 'faint fp-empty' }, mine
      ? 'Tu ne montres rien pour l’instant : tes amis ne voient que ton prénom et ta photo.'
      : `${name} n’a encore rien choisi de montrer sur son profil.`));
  }
  return parts;
}

/**
 * Profil d'un ami.
 * @param {object} f ami (my_friends : id, name, avatar_url, duo, showcase)
 * @param {{ onChange?: Function, onMessage?: Function }} opts onChange : streak à deux créée ou arrêtée ;
 *   onMessage : bouton « Envoyer un message privé » (depuis le feed)
 */
export function openFriendProfile(f, { onChange, onMessage } = {}) {
  const name = f.name || 'Ton ami';
  sheet((close) => {
    const duo = f.duo;
    const duoBlock = duo
      ? h('div', { class: 'fp-duo' },
        plantArt(stageOf(duo.days).id, { size: 92 }),
        h('div', { class: 'fp-duo-txt' },
          h('b', null, `Streak à deux · ${stageOf(duo.days).name}`),
          h('span', null, duo.days ? `${daysLabel(duo.days)} arrosés ensemble` : 'Elle attend votre premier jour arrosé ensemble'),
          h('span', { class: 'faint' }, duo.me_today && duo.them_today ? 'Vous avez tous les deux arrosé aujourd’hui 💧'
            : duo.me_today ? `${name} n’a pas encore arrosé aujourd’hui` : duo.them_today ? `${name} a arrosé : à toi !` : 'Personne n’a encore arrosé aujourd’hui'),
          h('button', { class: 'link-btn fp-stop', onClick: async () => {
            if (!(await confirmSheet({ title: 'Arrêter la streak à deux ?', message: `Votre graine commune avec ${name} disparaît.`, confirmLabel: 'Arrêter', danger: true }))) return;
            try {
              await social.stopDuo(f.id);
              close();
              toast('Streak à deux arrêtée');
              onChange?.();
            } catch (e) {
              toast(e.message);
            }
          } }, 'Arrêter')))
      : f.duo === undefined && !f.status
        ? '' // pas encore ami (ou inconnu) : pas de streak à deux possible
        : h('div', { class: 'fp-duo empty' },
          h('div', { class: 'fp-duo-txt' },
            h('b', null, 'Streak à deux 🌱'),
            h('span', null, `Une graine commune avec ${name} : elle pousse chaque jour où vous arrosez tous les deux.`)),
          h('button', { class: 'btn primary small', onClick: async (e) => {
            e.currentTarget.disabled = true;
            try {
              await social.startDuo(f.id);
              haptic();
              close();
              toast(`🌱 Graine à deux plantée avec ${name}`);
              onChange?.();
            } catch (err) {
              e.currentTarget.disabled = false;
              toast(err.message || 'Impossible pour l’instant');
            }
          } }, 'Planter'));
    return [
      h('div', { class: 'fp-head' }, avatarEl({ name: f.name, url: f.avatar_url, size: 'big' }), h('b', null, name)),
      onMessage ? h('button', { class: 'btn primary block', onClick: () => { close(); onMessage(); } }, icon('message', 18), 'Envoyer un message privé') : '',
      duoBlock,
      ...showcaseParts(f.showcase, name),
      h('button', { class: 'btn block', onClick: async () => {
        if (social.droppedToday(f.id)) return toast('Goutte déjà envoyée aujourd’hui 💧');
        try {
          await social.sendDrop(f.id);
          haptic();
          toast(`💧 Goutte envoyée à ${name}`);
        } catch (e) {
          toast(e.message || 'Envoi impossible');
        }
      } }, icon('drop', 18), 'Envoyer une goutte'),
      h('button', { class: 'link-btn fp-preview', onClick: () => openDropReceived({ from: state.settings.name || 'Toi', preview: true, to: name }) }, 'Aperçu : ce que reçoit ton ami'),
    ];
  }, { title: 'Profil', cls: 'fp-sheet' });
}

/** Aperçu de son propre profil, tel que le voient ses amis (d'après « Ce que voient mes amis »). */
export function openMyProfilePreview() {
  const today = todayKey();
  const sc = showcaseOf(state.settings, { days: state.days, sessions: doneSessions(), exercises: state.exercises, today, g: myGrowth(today) });
  sheet(() => [
    h('p', { class: 'fp-note' }, 'Voici ce que voient tes amis quand ils touchent ton nom.'),
    h('div', { class: 'fp-head' }, avatarEl({ name: state.settings.name, url: state.settings.avatar, size: 'big' }), h('b', null, state.settings.name || 'Toi')),
    ...showcaseParts(sc, state.settings.name, { mine: true }),
  ], { title: 'Aperçu de ton profil', cls: 'fp-sheet' });
}

/**
 * Goutte reçue (ou son aperçu) : une goutte tombe sur ta plante, avec le prénom de qui l'envoie.
 * @param {{ from?: string, names?: string[], friendId?: string, preview?: boolean, to?: string }} o
 *   preview : aperçu de ce que reçoit un ami (notification + écran), `to` = son prénom
 */
export function openDropReceived({ from = '', names = [], friendId = null, preview = false, to = '' } = {}) {
  const list = names.length ? names : [from || 'Un ami'];
  const who = list.length > 2 ? `${list.slice(0, 2).join(', ')} et ${list.length - 2} autre${list.length > 3 ? 's' : ''}` : list.join(' et ');
  const plural = list.length > 1;
  const stage = preview ? STAGES[1] : myGrowth().stage;
  sheet((close) => [
    preview ? h('p', { class: 'fp-note' }, `Voici ce que reçoit ${to || 'ton ami'} : une notification, puis cet écran en ouvrant Grow.`) : '',
    preview ? h('div', { class: 'ob-notif', 'aria-hidden': 'true' },
      h('div', { class: 'ob-notif-icon' }, logoMark(26)),
      h('div', { class: 'ob-notif-txt' },
        h('div', { class: 'ob-notif-top' }, h('b', null, 'GROW'), h('span', null, 'maintenant')),
        h('b', null, `💧 ${who} t’envoie une goutte`),
        h('span', null, `Pour t’aider à arroser ${stage.ta} aujourd’hui. Courage 🌱`))) : '',
    h('div', { class: 'drop-recv' },
      h('div', { class: 'drop-recv-stage', 'aria-hidden': 'true' }, h('i', { class: 'drop-recv-drop' }), plantArt(stage.id, { size: 150 })),
      h('h3', null, `💧 ${who} ${plural ? 't’envoient des gouttes' : 't’envoie une goutte'}`),
      h('p', null, `${plural ? 'Ils comptent' : `${list[0]} compte`} sur toi : arrose ${stage.ta} aujourd’hui 🌱`)),
    !preview && friendId && !plural
      ? h('button', { class: 'btn primary block', onClick: () => { close(); location.hash = `#/friends/${friendId}`; } }, icon('message', 18), `Dire merci à ${list[0]}`)
      : '',
    h('button', { class: `btn block ${preview || plural || !friendId ? 'primary' : ''}`, onClick: () => close() }, preview ? 'Fermer l’aperçu' : 'C’est parti'),
  ], { title: preview ? 'Aperçu d’une goutte' : 'Une goutte pour toi', cls: 'drop-sheet' });
}
