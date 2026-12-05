// Feed : ce que tes amis et toi avez partagé (plante, bilan, séance, record, graphique, ou un simple message),
// avec réactions et commentaires. On y publie depuis le bouton « Publier » ou depuis « Partager avec… » → Mon feed.
// Notifications (cloche en haut, #/feed/notifs) : réactions et commentaires reçus, réponses, publications des amis.

import { h, icon } from '../core/dom.js';
import { state } from '../core/store.js';
import { back } from '../core/router.js';
import { pageHeader, toast, sheet, actionSheet, confirmSheet, promptSheet } from '../core/ui.js';
import { dateKey, todayKey, formatShort, formatTime } from '../core/date.js';
import { renderCard, openShareSheet } from '../components/share-sheet.js';
import { cardFallback, cleanCard } from '../core/share.js';
import { avatarEl } from '../components/avatar.js';
import { openFriendProfile, openMyProfilePreview } from '../components/friend-profile.js';
import { navigate } from '../core/router.js';
import { helpOnce } from '../components/tour.js';
import { haptic } from '../core/feedback.js';
import * as social from '../core/social.js';

const LIKE = '❤️'; // le feed n'a qu'un « J'aime » (réaction ❤️ côté serveur)

/** « à l'instant », « il y a 12 min », « 14:32 », « 3 déc. ». */
function when(iso) {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  return dateKey(d) === todayKey() ? formatTime(d.getTime()) : formatShort(dateKey(d));
}

function errorBox(e, retry) {
  const msg = e?.code === 'not_configured' ? 'Le serveur n’est pas encore configuré.'
    : e?.code === 'offline' ? 'Pas de connexion internet.' : e?.message || 'Serveur injoignable.';
  return h('div', { class: 'empty' }, icon('feed'), h('p', null, msg), retry ? h('button', { class: 'btn small', onClick: retry }, icon('refresh', 16), 'Réessayer') : null);
}

/** Feuille de publication : un message, une carte (plante, bilan, séance…), ou les deux. */
export function openComposer({ onPosted } = {}) {
  let card = null;
  sheet((close) => {
    const text = h('textarea', { class: 'text-input feed-compose', rows: 3, maxlength: 1000, placeholder: 'Quoi de neuf ? (facultatif avec une carte)', 'aria-label': 'Message' });
    const cardBox = h('div', { class: 'feed-compose-card' });
    const renderCardBox = () => cardBox.replaceChildren(card
      ? h('div', { class: 'feed-picked' }, renderCard(card.payload, { mini: true }), h('button', { class: 'icon-btn', 'aria-label': 'Retirer la carte', onClick: () => { card = null; renderCardBox(); } }, icon('x', 18)))
      : h('button', { class: 'btn ghost block', onClick: () => openShareSheet((c) => { card = c; renderCardBox(); }, { title: 'Joindre une carte', intro: 'Ta plante, ton bilan, une séance, un record… Tes amis la verront dans leur feed.' }) }, icon('plus', 18), 'Joindre une carte'));
    renderCardBox();
    const publish = h('button', { class: 'btn primary block', onClick: async () => {
      const msg = text.value.trim();
      if (!msg && !card) return toast('Écris un message ou joins une carte');
      publish.disabled = true;
      try {
        await social.createPost(msg || card.body, card?.payload || null);
        haptic();
        close();
        toast('Publié dans ton feed ✓');
        onPosted?.();
      } catch (e) {
        publish.disabled = false;
        toast(e.message || 'Publication impossible', { duration: 3500 });
      }
    } }, icon('send', 18), 'Publier');
    setTimeout(() => text.focus(), 300);
    return [text, cardBox, publish, h('p', { class: 'faint feed-note' }, 'Visible par tous tes amis.')];
  }, { title: 'Publier' });
}

/** Commentaires d'une publication (lecture + écriture). onCount(n) : nombre à jour. */
function openComments(post, { onCount } = {}) {
  sheet(() => {
    const list = h('div', { class: 'feed-comments' }, h('div', { class: 'empty faint' }, 'Chargement…'));
    const me = social.myId();
    let comments = [];
    const render = () => list.replaceChildren(...(comments.length
      ? comments.map((c) => h('div', { class: 'feed-comment' },
        avatarEl({ name: c.name, url: c.avatar_url }),
        h('div', { class: 'feed-comment-main' },
          h('div', { class: 'feed-comment-head' }, h('b', null, c.author === me ? 'Toi' : c.name || 'Ami'), h('span', { class: 'faint' }, when(c.created_at))),
          h('div', { class: 'feed-comment-body' }, c.body)),
        c.author === me || post.author === me
          ? h('button', { class: 'icon-btn', 'aria-label': 'Supprimer le commentaire', onClick: async () => {
            if (!(await confirmSheet({ title: 'Supprimer ce commentaire ?', confirmLabel: 'Supprimer', danger: true }))) return;
            try {
              await social.deleteComment(c.id);
              comments = comments.filter((x) => x.id !== c.id);
              render();
              onCount?.(comments.length);
            } catch (e) {
              toast(e.message);
            }
          } }, icon('trash', 16))
          : ''))
      : [h('div', { class: 'empty faint' }, 'Pas encore de commentaire. Sois le premier 💬')]));
    const load = () => social.postComments(post.id).then((l) => { comments = l; render(); onCount?.(l.length); })
      .catch((e) => list.replaceChildren(errorBox(e, load)));
    load();
    const input = h('input', { class: 'text-input', type: 'text', maxlength: 500, placeholder: 'Ton commentaire', 'aria-label': 'Commentaire', enterkeyhint: 'send' });
    const send = h('button', { class: 'chat-send', 'aria-label': 'Envoyer', onClick: async () => {
      const body = input.value.trim();
      if (!body || send.disabled) return;
      send.disabled = true;
      try {
        await social.commentPost(post.id, body);
        input.value = '';
        haptic();
        await load();
      } catch (e) {
        toast(e.message || 'Commentaire non envoyé');
      } finally {
        send.disabled = false;
      }
    } }, icon('send', 20));
    input.addEventListener('keydown', (e) => e.key === 'Enter' && send.click());
    return [list, h('div', { class: 'feed-comment-bar' }, input, send)];
  }, { title: 'Commentaires', cls: 'feed-comments-sheet' });
}

// Publication à montrer en arrivant sur le fil (touchée depuis les notifications).
let focusPost = null;

/** #/feed (fil) ou #/feed/notifs (notifications). */
export default function feedView(root, mode = 'posts') {
  const notifs = mode === 'notifs';
  const content = h('div', { class: notifs ? 'feed-notifs' : 'feed-list' }, h('div', { class: 'empty faint' }, 'Chargement…'));
  let posts = [];
  let me = social.myId();
  let activity = null; // null : pas encore chargée
  const seenBefore = social.feedSeenAt(); // déjà vu en arrivant (le reste est surligné)

  /** J'aime et commentaires (les réactions d'anciennes versions, quel que soit l'émoji, comptent comme des « J'aime »). */
  function actionBar(p) {
    const likes = Object.keys(p.reactions || {}).length;
    const liked = !!p.reactions?.[me];
    const like = h('button', {
      class: `feed-action feed-like ${liked ? 'on' : ''}`, 'aria-pressed': String(liked), 'aria-label': liked ? 'Je n’aime plus' : 'J’aime',
      onClick: () => toggleLike(p),
    }, icon('heart', 19), h('span', null, likes ? String(likes) : ''));
    const label = h('span', null, p.comments ? String(p.comments) : '');
    const comments = h('button', { class: 'feed-action', 'aria-label': 'Commentaires', onClick: () => openComments(p, { onCount: (n) => { p.comments = n; label.textContent = n ? String(n) : ''; } }) },
      icon('message', 18), label);
    return h('div', { class: 'feed-actions' }, like, comments);
  }

  async function toggleLike(p) {
    const prev = p.reactions || {};
    const had = !!prev[me];
    const next = { ...prev };
    if (had) delete next[me];
    else next[me] = LIKE;
    p.reactions = next;
    haptic();
    render();
    try {
      // null retire la réaction, quel que soit son émoji
      p.reactions = (await social.reactPost(p.id, had ? null : LIKE)) || next;
    } catch (err) {
      p.reactions = prev;
      toast(err.message || 'Impossible pour l’instant');
    }
    render();
  }

  /** Texte d'une publication (vide pour une carte publiée sans texte). */
  const captionOf = (p, card) => (card && p.body === cardFallback(card) ? '' : p.body);

  async function editPost(p) {
    const card = p.payload ? cleanCard(p.payload) : null;
    const current = captionOf(p, card);
    const text = await promptSheet({
      title: 'Modifier la publication', value: current, multiline: true, confirmLabel: 'Enregistrer', maxLength: 1000,
      placeholder: card ? 'Ajoute un message (facultatif)' : 'Quoi de neuf ?',
    });
    if (text == null || text === current) return;
    if (!text && !card) return toast('Écris un message');
    const body = text || cardFallback(card);
    try {
      const r = await social.editPost(p.id, body);
      p.body = r?.body ?? body;
      p.edited_at = r?.edited_at || new Date().toISOString();
      haptic();
      render();
    } catch (e) {
      toast(e.message || 'Modification impossible', { duration: 3500 });
    }
  }

  async function postMenu(p) {
    const c = await actionSheet('Ma publication', [
      { id: 'edit', label: 'Modifier', icon: 'edit' },
      { id: 'delete', label: 'Supprimer', icon: 'trash', danger: true },
    ]);
    if (c === 'edit') return editPost(p);
    if (c !== 'delete') return;
    try {
      await social.deletePost(p.id);
      posts = posts.filter((x) => x.id !== p.id);
      render();
    } catch (e) {
      toast(e.message);
    }
  }

  function postEl(p) {
    const mine = p.author === me;
    const card = p.payload ? cleanCard(p.payload) : null;
    const caption = captionOf(p, card);
    return h('article', { class: 'card feed-post', 'data-post': p.id },
      h('div', { class: 'feed-head' },
        h('button', { class: 'feed-author', 'aria-label': mine ? 'Aperçu de ton profil' : `Profil de ${p.name || 'ton ami'}`, onClick: () => openAuthor(p) },
          avatarEl({ name: p.name, url: p.avatar_url }),
          h('div', { class: 'feed-who' }, h('b', null, mine ? 'Toi' : p.name || 'Ami'), h('span', null, when(p.created_at), p.edited_at ? ' · modifié' : ''))),
        mine ? h('button', { class: 'icon-btn', 'aria-label': 'Options', onClick: () => postMenu(p) }, icon('more', 18)) : ''),
      caption ? h('p', { class: 'feed-text' }, caption) : '',
      p.payload ? renderCard(p.payload, { from: mine ? '' : p.name }) : '',
      actionBar(p));
  }

  /** Profil de l'auteur d'une publication (le sien : aperçu tel que le voient les amis). */
  async function openAuthor(p) {
    if (p.author === me) return openMyProfilePreview();
    let f = null;
    try {
      f = (await social.listFriends()).find((x) => x.id === p.author && x.status === 'accepted') || null;
    } catch {
      f = null;
    }
    openFriendProfile(f || { id: p.author, name: p.name, avatar_url: p.avatar_url }, {
      onMessage: f ? () => navigate(`/friends/${p.author}`) : null,
    });
  }

  // --- Notifications -------------------------------------------------------------------
  const quote = (t) => (t ? ` : « ${t.length > 60 ? `${t.slice(0, 60).trimEnd()}…` : t} »` : '');

  function notifText(n) {
    const who = h('b', null, n.name || 'Un ami');
    if (n.kind === 'react') return [who, n.emoji && n.emoji !== LIKE ? ` a réagi ${n.emoji} à ta publication` : ' aime ta publication', h('span', { class: 'faint' }, quote(n.post_body))];
    if (n.kind === 'comment') return [who, ' a commenté ta publication : ', h('span', { class: 'feed-notif-quote' }, n.body || '')];
    if (n.kind === 'reply') return [who, ' a aussi commenté : ', h('span', { class: 'feed-notif-quote' }, n.body || '')];
    return [who, ' a publié', h('span', { class: 'faint' }, quote(n.post_body))];
  }

  function notifRow(n) {
    const unseen = new Date(n.at).getTime() > seenBefore;
    return h('div', { class: `feed-notif ${unseen ? 'unseen' : ''}` },
      h('button', { class: 'feed-notif-av', 'aria-label': `Profil de ${n.name || 'ton ami'}`, onClick: () => openAuthor({ author: n.actor, name: n.name, avatar_url: n.avatar_url }) },
        avatarEl({ name: n.name, url: n.avatar_url })),
      h('button', { class: 'feed-notif-main', onClick: () => openNotif(n) },
        h('span', { class: 'feed-notif-txt' }, notifText(n)),
        h('span', { class: 'feed-notif-when' }, when(n.at))),
      h('span', { class: 'feed-notif-kind', 'aria-hidden': 'true' },
        n.kind === 'react' ? n.emoji || '❤️' : n.kind === 'post' ? icon('feed', 18) : icon('message', 18)));
  }

  function renderNotifs() {
    if (!activity.length) {
      content.replaceChildren(h('div', { class: 'empty feed-empty' }, icon('bell'),
        h('p', null, 'Rien pour l’instant. Les réactions et commentaires sur tes publications, et ce que publient tes amis, apparaîtront ici.')));
      return;
    }
    const fresh = activity.filter((n) => new Date(n.at).getTime() > seenBefore);
    const older = activity.filter((n) => new Date(n.at).getTime() <= seenBefore);
    content.replaceChildren(
      fresh.length ? h('h3', { class: 'feed-notif-section' }, 'Nouveau') : '',
      fresh.length ? h('div', { class: 'card feed-notif-list' }, fresh.map(notifRow)) : '',
      older.length ? h('h3', { class: 'feed-notif-section' }, fresh.length ? 'Plus tôt' : 'Récemment') : '',
      older.length ? h('div', { class: 'card feed-notif-list' }, older.map(notifRow)) : '');
  }

  /** Toucher une notification : les commentaires de la publication, ou la publication dans le fil. */
  function openNotif(n) {
    if (n.kind === 'comment' || n.kind === 'reply') return openComments({ id: n.post_id, author: n.post_author });
    focusPost = n.post_id;
    back('/feed');
  }

  async function loadNotifs() {
    try {
      activity = await social.feedActivity({ fresh: true });
    } catch (e) {
      if (!activity) content.replaceChildren(errorBox(e, loadNotifs));
      return;
    }
    me = social.myId();
    renderNotifs();
    social.markFeedSeen();
  }

  // Cloche du fil : pastille des nouveautés
  const bellBadge = h('span', { class: 'badge icon-badge hidden' });
  const bell = h('button', { class: 'icon-btn feed-bell', 'aria-label': 'Notifications', onClick: () => navigate('/feed/notifs') }, icon('bell', 21), bellBadge);
  function updateBell() {
    social.feedUnseenCount().then((n) => {
      bellBadge.textContent = n > 99 ? '99+' : String(n);
      bellBadge.classList.toggle('hidden', !n);
      bell.setAttribute('aria-label', n ? `Notifications (${n} nouvelle${n > 1 ? 's' : ''})` : 'Notifications');
    });
  }

  /** Arrivée depuis une notification : la publication visée, mise en évidence. */
  function showFocusPost() {
    if (focusPost == null) return;
    const el = content.querySelector(`[data-post="${focusPost}"]`);
    focusPost = null;
    if (!el) return toast('Cette publication n’est plus dans le fil (supprimée ?)');
    requestAnimationFrame(() => {
      const topbar = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
      window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - topbar - 12), behavior: 'smooth' });
      el.classList.add('flash-post');
    });
  }

  function render() {
    if (!posts.length) {
      content.replaceChildren(h('div', { class: 'empty feed-empty' }, icon('feed'),
        h('p', null, 'Rien pour l’instant. Partage ta plante, ton bilan de la semaine ou une séance : tes amis les verront ici, et toi les leurs.'),
        h('button', { class: 'btn primary', onClick: () => openComposer({ onPosted: load }) }, icon('plus', 18), 'Publier')));
      return;
    }
    content.replaceChildren(...posts.map(postEl));
  }

  async function load() {
    if (!social.isConfigured()) {
      content.replaceChildren(errorBox({ code: 'not_configured' }));
      return;
    }
    try {
      posts = await social.listFeed();
      me = social.myId();
      render();
      showFocusPost();
    } catch (e) {
      content.replaceChildren(errorBox(e, load));
    }
  }

  const reload = notifs ? loadNotifs : () => { load(); updateBell(); };
  const onVis = () => document.visibilityState === 'visible' && reload();
  document.addEventListener('visibilitychange', onVis);

  if (notifs) {
    if (social.isConfigured()) loadNotifs();
    else content.replaceChildren(errorBox({ code: 'not_configured' }));
    root.append(h('div', { class: 'view' },
      pageHeader({ title: 'Notifications', onBack: () => back('/feed') }),
      h('div', { class: 'page feed-page' }, content)));
    return () => document.removeEventListener('visibilitychange', onVis);
  }

  reload();
  const actions = [h('button', { class: 'icon-btn', 'aria-label': 'Publier', onClick: () => openComposer({ onPosted: load }) }, icon('plus', 22))];
  if (social.isConfigured()) actions.unshift(bell);
  root.append(h('div', { class: 'view feed-view' },
    pageHeader({ title: 'Feed', onBack: () => back('/'), actions }),
    h('div', { class: 'page feed-page' }, content)));
  if (state.settings.friendCode) {
    helpOnce('feed', { title: 'Le feed', iconName: 'feed', text: ['Ici, ce que tes amis partagent : leur plante, leur bilan de la semaine, une séance, un record…', 'Aime ❤️ ou commente. Pour publier : le bouton +, ou « Mon feed » quand tu partages une carte (avec un message si tu veux). La cloche : les « J’aime » et commentaires reçus.'] });
  }
  return () => document.removeEventListener('visibilitychange', onVis);
}
