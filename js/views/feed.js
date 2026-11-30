// Feed : ce que tes amis et toi avez partagé (plante, bilan, séance, record, graphique, ou un simple message),
// avec réactions et commentaires. On y publie depuis le bouton « Publier » ou depuis « Partager avec… » → Mon feed.
// Onglet Notifications : réactions et commentaires reçus, réponses, publications des amis (#/feed/notifs).

import { h, icon } from '../core/dom.js';
import { state } from '../core/store.js';
import { back } from '../core/router.js';
import { pageHeader, toast, sheet, actionSheet, confirmSheet, segmented } from '../core/ui.js';
import { dateKey, todayKey, formatShort, formatTime } from '../core/date.js';
import { renderCard, openShareSheet } from '../components/share-sheet.js';
import { cardFallback, cleanCard } from '../core/share.js';
import { avatarEl } from '../components/avatar.js';
import { openFriendProfile, openMyProfilePreview } from '../components/friend-profile.js';
import { navigate } from '../core/router.js';
import { helpOnce } from '../components/tour.js';
import { haptic } from '../core/feedback.js';
import * as social from '../core/social.js';

const REACTIONS = ['❤️', '🔥', '💪', '👏', '😂'];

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

export default function feedView(root, initialTab = 'posts') {
  const content = h('div', { class: 'feed-list' }, h('div', { class: 'empty faint' }, 'Chargement…'));
  const notifsEl = h('div', { class: 'feed-notifs' }, h('div', { class: 'empty faint' }, 'Chargement…'));
  let posts = [];
  let me = null;
  let tab = initialTab === 'notifs' && social.isConfigured() ? 'notifs' : 'posts';
  let activity = null; // null : pas encore chargée
  let seenBefore = social.feedSeenAt(); // déjà vu à l'ouverture de l'onglet (le reste est surligné)

  function reactionBar(p) {
    const counts = new Map();
    for (const e of Object.values(p.reactions || {})) counts.set(e, (counts.get(e) || 0) + 1);
    const mine = p.reactions?.[me] || null;
    const comments = h('button', { class: 'feed-action', onClick: () => openComments(p, { onCount: (n) => { p.comments = n; label.textContent = n ? String(n) : ''; } }) },
      icon('message', 17));
    const label = h('span', null, p.comments ? String(p.comments) : '');
    comments.append(label);
    return h('div', { class: 'feed-actions' },
      ...REACTIONS.map((e) => h('button', {
        class: `feed-react ${mine === e ? 'mine' : ''}`, 'aria-label': `Réagir ${e}`,
        onClick: async () => {
          const prev = p.reactions || {};
          const next = { ...prev };
          if (next[me] === e) delete next[me];
          else next[me] = e;
          p.reactions = next;
          haptic();
          render();
          try {
            p.reactions = (await social.reactPost(p.id, e)) || next;
          } catch (err) {
            p.reactions = prev;
            toast(err.message || 'Réaction impossible');
          }
          render();
        },
      }, e, counts.get(e) ? h('span', null, counts.get(e)) : null)),
      comments);
  }

  function postEl(p) {
    const mine = p.author === me;
    const card = p.payload ? cleanCard(p.payload) : null;
    const caption = card && p.body === cardFallback(card) ? '' : p.body;
    return h('article', { class: 'card feed-post', 'data-post': p.id },
      h('div', { class: 'feed-head' },
        h('button', { class: 'feed-author', 'aria-label': mine ? 'Aperçu de ton profil' : `Profil de ${p.name || 'ton ami'}`, onClick: () => openAuthor(p) },
          avatarEl({ name: p.name, url: p.avatar_url }),
          h('div', { class: 'feed-who' }, h('b', null, mine ? 'Toi' : p.name || 'Ami'), h('span', null, when(p.created_at)))),
        mine ? h('button', { class: 'icon-btn', 'aria-label': 'Options', onClick: async () => {
          const c = await actionSheet('Ma publication', [{ id: 'delete', label: 'Supprimer', icon: 'trash', danger: true }]);
          if (c !== 'delete') return;
          try {
            await social.deletePost(p.id);
            posts = posts.filter((x) => x.id !== p.id);
            render();
          } catch (e) {
            toast(e.message);
          }
        } }, icon('more', 18)) : ''),
      caption ? h('p', { class: 'feed-text' }, caption) : '',
      p.payload ? renderCard(p.payload, { from: mine ? '' : p.name }) : '',
      reactionBar(p));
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
  const tabBadge = h('span', { class: 'badge seg-badge hidden' });
  const tabsBox = h('div', { class: 'feed-tabs' });
  function setTabs() {
    tabsBox.replaceChildren(segmented([['posts', 'Publications'], ['notifs', ['Notifications', tabBadge]]], tab, (t) => {
      tab = t;
      showTab();
    }));
  }
  setTabs();

  function updateTabBadge() {
    const seen = social.feedSeenAt();
    const n = tab === 'notifs' || !activity ? 0 : activity.filter((x) => social.isUnseen(x, seen)).length;
    tabBadge.textContent = n > 99 ? '99+' : String(n);
    tabBadge.classList.toggle('hidden', !n);
  }

  function showTab() {
    content.classList.toggle('hidden', tab !== 'posts');
    notifsEl.classList.toggle('hidden', tab !== 'notifs');
    if (tab === 'notifs') {
      seenBefore = social.feedSeenAt();
      renderNotifs();
      if (activity) social.markFeedSeen();
    }
    updateTabBadge();
  }

  const quote = (t) => (t ? ` : « ${t.length > 60 ? `${t.slice(0, 60).trimEnd()}…` : t} »` : '');

  function notifText(n) {
    const who = h('b', null, n.name || 'Un ami');
    if (n.kind === 'react') return [who, ` a réagi ${n.emoji || ''} à ta publication`, h('span', { class: 'faint' }, quote(n.post_body))];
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
    if (!activity) return;
    if (!activity.length) {
      notifsEl.replaceChildren(h('div', { class: 'empty feed-empty' }, icon('bell'),
        h('p', null, 'Rien pour l’instant. Les réactions et commentaires sur tes publications, et ce que publient tes amis, apparaîtront ici.')));
      return;
    }
    const fresh = activity.filter((n) => new Date(n.at).getTime() > seenBefore);
    const older = activity.filter((n) => new Date(n.at).getTime() <= seenBefore);
    notifsEl.replaceChildren(
      fresh.length ? h('h3', { class: 'feed-notif-section' }, 'Nouveau') : '',
      fresh.length ? h('div', { class: 'card feed-notif-list' }, fresh.map(notifRow)) : '',
      older.length ? h('h3', { class: 'feed-notif-section' }, fresh.length ? 'Plus tôt' : 'Récemment') : '',
      older.length ? h('div', { class: 'card feed-notif-list' }, older.map(notifRow)) : '');
  }

  /** Toucher une notification : les commentaires de la publication, ou la publication dans le fil. */
  function openNotif(n) {
    if (n.kind === 'comment' || n.kind === 'reply') {
      const p = posts.find((x) => x.id === n.post_id);
      openComments(p || { id: n.post_id, author: n.post_author }, {
        onCount: (c) => {
          if (!p) return;
          p.comments = c;
          render();
        },
      });
      return;
    }
    const el = content.querySelector(`[data-post="${n.post_id}"]`);
    if (!el) return toast('Cette publication n’est plus dans le fil (supprimée ?)');
    tab = 'posts';
    setTabs();
    showTab();
    requestAnimationFrame(() => {
      const topbar = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
      window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - topbar - 12), behavior: 'smooth' });
      el.classList.remove('flash-post');
      void el.offsetWidth;
      el.classList.add('flash-post');
    });
  }

  async function loadActivity() {
    try {
      activity = await social.feedActivity({ fresh: true });
    } catch (e) {
      if (!activity) notifsEl.replaceChildren(errorBox(e, loadActivity));
      return;
    }
    if (tab === 'notifs') {
      renderNotifs();
      social.markFeedSeen();
    }
    updateTabBadge();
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
    } catch (e) {
      content.replaceChildren(errorBox(e, load));
    }
  }

  const onVis = () => {
    if (document.visibilityState !== 'visible') return;
    load();
    loadActivity();
  };
  document.addEventListener('visibilitychange', onVis);
  load();
  if (social.isConfigured()) loadActivity();
  showTab();

  root.append(h('div', { class: 'view' },
    pageHeader({ title: 'Feed', onBack: () => back('/'), actions: [h('button', { class: 'icon-btn', 'aria-label': 'Publier', onClick: () => openComposer({ onPosted: load }) }, icon('plus', 22))] }),
    h('div', { class: 'page feed-page' }, social.isConfigured() ? tabsBox : '', content, notifsEl)));
  if (state.settings.friendCode) {
    helpOnce('feed', { title: 'Le feed', iconName: 'feed', text: ['Ici, ce que tes amis partagent : leur plante, leur bilan de la semaine, une séance, un record…', 'Réagis avec un émoji ou commente. Pour publier : le bouton +, ou « Mon feed » quand tu partages une carte.'] });
  }
  return () => document.removeEventListener('visibilitychange', onVis);
}
