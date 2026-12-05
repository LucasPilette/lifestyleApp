// Amis et messages (Supabase). Profil serveur : code ami à 6 chiffres + prénom,
// humeur du jour et date de la dernière séance seulement si l'utilisateur choisit de les partager.

import { isConfigured, rpc, rpcAnon, rest, invoke, accessToken, userId, uploadFile } from './supabase.js';
import { state, doneSessions, updateSettings, updateMeta } from './store.js';
import { todayKey, dateKey, addDays, weekStart } from './date.js';
import { debounce } from './util.js';
import { dayChecklist, weekTraining } from './metrics.js';
import { myGrowth } from './plant-state.js';
import { todoItems, frenchList } from './greeting.js';
import { flameRules } from './prefs.js';
import { showcaseOf } from './showcase.js';

export { isConfigured };

let profilePromise = null;

/** Profil serveur ({ id, code, name, share }), créé au premier appel. Le code est mémorisé localement. */
export function ensureProfile({ force = false } = {}) {
  if (!force && profilePromise) return profilePromise;
  profilePromise = (async () => {
    await accessToken();
    const p = await rpc('ensure_profile', { p_name: state.settings.name || '' });
    if (p?.code && p.code !== state.settings.friendCode) updateSettings({ friendCode: p.code });
    syncAvatar().catch((e) => console.warn('Photo de profil', e.message));
    return p;
  })();
  profilePromise.catch(() => {
    profilePromise = null;
  });
  return profilePromise;
}

/** Prénom modifié : mis à jour sur le serveur (silencieux si hors ligne). */
export const syncName = debounce(() => {
  if (!isConfigured() || !state.settings.friendCode) return;
  rpc('ensure_profile', { p_name: state.settings.name || '' }).catch(() => {});
}, 1200);

export async function listFriends() {
  await ensureProfile();
  return (await rpc('my_friends')) || [];
}

// Messages non lus + demandes reçues (pastille du menu et de la barre du bas), gardé 30 s.
let inboxCache = { at: 0, n: 0 };
const countInbox = (list) => list.reduce((n, f) => n + (f.unread || 0) + (f.status === 'pending' && f.direction === 'in' ? 1 : 0), 0);
export async function inboxCount() {
  if (!isConfigured() || !state.settings.friendCode) return 0;
  if (Date.now() - inboxCache.at < 30000) return inboxCache.n;
  const [friends, groups] = await Promise.all([listFriends(), listGroups()]);
  inboxCache = { at: Date.now(), n: countInbox(friends) + groups.reduce((n, g) => n + (g.unread || 0), 0) };
  return inboxCache.n;
}
export const resetInbox = () => { inboxCache = { at: 0, n: 0 }; };

// --- Groupes ---------------------------------------------------------------------

/** Mes groupes (membres, dernier message, non lus). Vide si le serveur n'a pas encore les groupes. */
export async function listGroups() {
  await ensureProfile();
  try {
    return (await rpc('my_groups')) || [];
  } catch (e) {
    if (e?.code === 'PGRST202') return [];
    throw e;
  }
}
export const createGroup = (name, memberIds) => rpc('create_group', { p_name: name, p_members: memberIds });
export const renameGroup = (id, name) => rpc('rename_group', { p_group: id, p_name: name });
export const addGroupMembers = (id, memberIds) => rpc('add_group_members', { p_group: id, p_members: memberIds });
export const leaveGroup = (id) => rpc('leave_group', { p_group: id });
export const markGroupRead = (id) => rpc('mark_group_read', { p_group: id }).catch(() => {});

export async function groupConversation(id, after = 0, since = null) {
  return (await rpc('group_conversation', { p_group: id, p_after: after, p_since: since })) || [];
}

export async function sendGroupMessage(id, body, payload = null) {
  const rows = await rest('messages', { method: 'POST', body: { group_id: id, body, ...(payload ? { payload } : {}) }, prefer: 'return=representation' });
  notify('group_message', id);
  return rows?.[0];
}

// --- Photo de profil ----------------------------------------------------------------
// La photo est gardée sur le téléphone (settings.avatar, carré 256 px) et envoyée sur le serveur
// quand il y a un compte ; avatarVersion change à chaque nouvelle photo.

/** Nouvelle photo (données JPEG) ou null pour la retirer. */
export function setAvatar(dataUrl) {
  updateSettings({ avatar: dataUrl || null, avatarVersion: Date.now() });
  syncAvatar().catch((e) => console.warn('Photo de profil', e.message));
}

let avatarSyncing = null;
export function syncAvatar() {
  if (avatarSyncing) return avatarSyncing;
  avatarSyncing = (async () => {
    const st = state.settings;
    const version = st.avatarVersion || 0;
    if (!isConfigured() || !st.friendCode || (st.avatarSyncedVersion || 0) === version) return;
    await accessToken();
    const uid = userId();
    let url = null;
    if (st.avatar) {
      const blob = await (await fetch(st.avatar)).blob();
      url = `${await uploadFile('avatars', `${uid}/avatar.jpg`, blob, 'image/jpeg')}?v=${version}`;
    }
    await rest(`profiles?id=eq.${encodeURIComponent(uid)}`, { method: 'PATCH', body: { avatar_url: url } });
    updateSettings({ avatarSyncedVersion: version, avatarUrl: url });
  })().finally(() => {
    avatarSyncing = null;
  });
  return avatarSyncing;
}

/**
 * Notifie le(s) ami(s) concerné(s) via la fonction Edge « push » (sans attendre, silencieux en cas d'échec).
 * event : 'message' | 'friend_request' | 'friend_accept' (to = ami) ; 'mood' | 'perfect' (tous les amis).
 */
export function notify(event, to = null) {
  if (!isConfigured()) return;
  invoke('push', { event, to }).catch((e) => console.warn('Notification', event, e.message));
}

export async function requestFriend(code) {
  await ensureProfile();
  const r = await rpc('request_friend', { p_code: code });
  if (r?.status === 'requested') notify('friend_request', r.id);
  else if (r?.status === 'accepted') notify('friend_accept', r.id);
  return r;
}

export async function respondFriend(id, accept) {
  const r = await rpc('respond_friend', { p_other: id, p_accept: accept });
  if (accept) notify('friend_accept', id);
  return r;
}
export const removeFriend = (id) => rpc('remove_friend', { p_other: id });

// Le serveur peut ne pas encore avoir les cartes et réactions (script SQL pas relancé) : on se rabat alors
// sur la version précédente (texte seul) au lieu de casser la discussion.
let richChat = true;
const isOldSchema = (e) => e?.code === 'PGRST202' || e?.code === 'PGRST204' || e?.code === '42703' || /payload|p_since/.test(e?.message || '');

/** Messages nouveaux (id > after) et modifiés depuis since (réactions, lu). */
export async function conversation(id, after = 0, since = null) {
  if (richChat) {
    try {
      return (await rpc('conversation', { p_other: id, p_after: after, p_since: since })) || [];
    } catch (e) {
      if (!isOldSchema(e)) throw e;
      richChat = false;
    }
  }
  return (await rpc('conversation', { p_other: id, p_after: after })) || [];
}

/** Envoie un message ; payload = carte partagée (body reste le texte de repli). */
export async function sendMessage(id, body, payload = null) {
  let rows;
  try {
    rows = await rest('messages', { method: 'POST', body: { recipient: id, body, ...(payload && richChat ? { payload } : {}) }, prefer: 'return=representation' });
  } catch (e) {
    if (!payload || !isOldSchema(e)) throw e;
    richChat = false;
    rows = await rest('messages', { method: 'POST', body: { recipient: id, body }, prefer: 'return=representation' });
  }
  notify('message', id);
  return rows?.[0];
}

/** Réagit à un message (même émoji = retirer). Renvoie les réactions à jour. */
export async function react(messageId, emoji) {
  if (!richChat) throw new Error('Les réactions arrivent avec la prochaine mise à jour du serveur.');
  return rpc('react_message', { p_id: messageId, p_emoji: emoji });
}

export const markRead = (id) => rpc('mark_read', { p_other: id }).catch(() => {});
export const myId = userId;

// --- Statut partagé (humeur du jour, dernière séance, journée parfaite) -----------

let lastPushed = null;
const notified = new Set(); // événements déjà signalés pendant cette session (le serveur dédoublonne aussi)

/**
 * Plante du jour : arrosée ou non, jours de croissance, et ce qu'il reste à faire (pour le rappel du soir).
 * null si l'utilisateur n'a aucun critère quotidien.
 */
function flameToday(today, g) {
  const rules = flameRules(state.settings);
  if (!rules.items.length) return null;
  const sessionDates = doneSessions().map((x) => dateKey(new Date(x.startedAt)));
  const minSessions = state.settings.goals.minSessions || 3;
  // Ce qu'il reste, en toutes lettres pour le rappel : « ta nuit et ton humeur », « 2 séances d’ici dimanche »
  const todo = todoItems(dayChecklist(state.days, today, rules.items, rules.custom));
  if (rules.weekly) {
    const wk = weekTraining(sessionDates, today, minSessions);
    if (wk.needed > 0 && wk.needed >= wk.daysLeft) todo.push(`${wk.needed} séance${wk.needed > 1 ? 's' : ''} d’ici dimanche`);
  }
  return { perfect: g.todayDone, streak: g.streak, todo };
}

function statusPayload(today, g) {
  const share = !!state.settings.shareActivity;
  const mood = share ? state.days.get(today)?.mood ?? null : null;
  const last = share ? doneSessions()[0] : null;
  const flame = flameToday(today, g);
  const ws = weekStart(today);
  const n = state.settings.notifications || {};
  let tz = null;
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    tz = null;
  }
  return {
    share,
    mood,
    mood_date: mood != null ? today : null,
    last_workout_at: last ? new Date(last.endedAt || last.startedAt).toISOString() : null,
    // Journée parfaite et série : visibles par les amis seulement si share (voir my_friends).
    perfect_date: flame?.perfect ? today : null,
    streak: flame?.perfect ? flame.streak : null,
    // Rappel du soir (privé) : heure choisie, fuseau, jours de croissance et ce qu'il reste à faire.
    tz,
    remind_hour: n.enabled && flame && n.reminderHour != null ? n.reminderHour : null,
    flame: flame ? flame.streak : null,
    flame_date: flame ? today : null,
    todo: flame ? frenchList(flame.todo).slice(0, 200) || null : null,
    todo_date: flame ? today : null,
    // Bilan du dimanche (privé) : jours arrosés de la semaine en cours
    week_watered: [...g.watered].filter((k) => k >= ws && k <= today).length,
    week_start: ws,
    // Vitrine du profil (visible des amis) : seulement ce que l'utilisateur a choisi
    showcase: showcaseOf(state.settings, { days: state.days, sessions: doneSessions(), exercises: state.exercises, today, g }),
  };
}

/** Colonnes récentes : ignorées si le serveur n'a pas encore le script SQL à jour. */
const OPTIONAL_COLS = ['week_watered', 'week_start', 'showcase'];

// Le serveur peut ne pas avoir encore les colonnes du bilan ni les jours arrosés (script SQL pas relancé).
let weekCols = true;
let wateringsOk = true;
let lastWaterings = null;

/** Jours arrosés des 14 derniers jours (arbre de groupe, statistiques), envoyés quand ils changent. */
async function syncWaterings(today, g) {
  if (!wateringsOk) return;
  const from = addDays(today, -13);
  const list = [...g.watered].filter((k) => k >= from && k <= today).sort();
  const key = `${from}|${list.join(',')}`;
  if (key === lastWaterings) return;
  try {
    await rpc('sync_waterings', { p_from: from, p_days: list });
    lastWaterings = key;
  } catch (e) {
    if (e?.code === 'PGRST202') wateringsOk = false;
    else throw e;
  }
}

/** Envoie le statut si l'utilisateur a un compte et qu'il a changé (désactiver le partage efface tout). */
export async function pushStatus() {
  if (!isConfigured() || !state.settings.friendCode) return;
  const today = todayKey();
  const g = myGrowth(today);
  const body = statusPayload(today, g);
  if (!weekCols) OPTIONAL_COLS.forEach((k) => delete body[k]);
  const key = JSON.stringify(body);
  syncWaterings(today, g).catch((e) => console.warn('Arrosages', e.message));
  if (key === lastPushed) return;
  await accessToken();
  const patch = (b) => rest(`profiles?id=eq.${encodeURIComponent(userId())}`, { method: 'PATCH', body: { ...b, updated_at: new Date().toISOString() } });
  try {
    await patch(body);
  } catch (e) {
    if (!weekCols || !(e?.code === 'PGRST204' || e?.code === '42703' || /week_|showcase/.test(e?.message || ''))) throw e;
    weekCols = false;
    OPTIONAL_COLS.forEach((k) => delete body[k]);
    await patch(body);
  }
  lastPushed = key;
  // Prévenir les amis : coup de mou (humeur 1 ou 2) ou journée parfaite, une fois par jour.
  if (body.share && body.mood != null && body.mood <= 2 && !notified.has(`mood:${today}`)) {
    notified.add(`mood:${today}`);
    notify('mood');
  }
  if (body.share && body.perfect_date === today && !notified.has(`perfect:${today}`)) {
    notified.add(`perfect:${today}`);
    notify('perfect');
  }
}

export const schedulePushStatus = debounce(() => pushStatus().catch(() => {}), 2500);

// --- Gouttes d'encouragement ---------------------------------------------------------
// Une goutte par personne et par jour : une notification « Camille t'envoie une goutte 💧 ».

const missingFn = (e) => e?.code === 'PGRST202' || e?.code === '42883';

/** Goutte déjà envoyée aujourd'hui à cette personne (mémorisé sur ce téléphone). */
export const droppedToday = (id) => state.meta.dropsSent?.day === todayKey() && (state.meta.dropsSent.ids || []).includes(id);

export async function sendDrop(id) {
  let r;
  try {
    r = await rpc('send_drop', { p_other: id, p_day: todayKey() });
  } catch (e) {
    if (missingFn(e)) throw new Error('Les gouttes arrivent avec la prochaine mise à jour du serveur.');
    throw e;
  }
  if (r?.status === 'sent') notify('drop', id);
  const today = todayKey();
  const ids = state.meta.dropsSent?.day === today ? state.meta.dropsSent.ids || [] : [];
  updateMeta({ dropsSent: { day: today, ids: [...new Set([...ids, id])] } });
  return r?.status || 'sent';
}

/** Gouttes reçues depuis la dernière fois ([{ id, name, at }]), vide hors ligne ou sans compte. */
export async function takeDrops() {
  if (!isConfigured() || !state.settings.friendCode) return [];
  try {
    return (await rpc('take_drops')) || [];
  } catch (e) {
    if (missingFn(e)) return [];
    throw e;
  }
}

// --- Discussion effacée, streak à deux ---------------------------------------------------

/** Efface la discussion (ami ou groupe) de son côté : l'autre garde ses messages. */
export async function clearChat(peerId) {
  try {
    await rpc('clear_chat', { p_peer: peerId });
  } catch (e) {
    if (missingFn(e)) throw new Error('Arrive avec la prochaine mise à jour du serveur.');
    throw e;
  }
  resetInbox();
}

/** Plante une graine à deux avec un ami (elle pousse les jours où vous arrosez tous les deux). */
export async function startDuo(id) {
  let r;
  try {
    r = await rpc('start_duo', { p_other: id });
  } catch (e) {
    if (missingFn(e)) throw new Error('La streak à deux arrive avec la prochaine mise à jour du serveur.');
    throw e;
  }
  if (r?.status === 'started') notify('duo', id);
  return r?.status || 'started';
}
export const stopDuo = (id) => rpc('stop_duo', { p_other: id });

// --- Feed ------------------------------------------------------------------------------
// Publications visibles par tous ses amis (carte partagée et / ou texte), réactions et commentaires.

const feedMissing = () => new Error('Le feed arrive avec la prochaine mise à jour du serveur.');

/** Mes publications et celles de mes amis, les plus récentes d'abord (before : id pour charger la suite). */
export async function listFeed(before = null) {
  await ensureProfile();
  try {
    return (await rpc('my_feed', { p_before: before })) || [];
  } catch (e) {
    if (missingFn(e)) throw feedMissing();
    throw e;
  }
}

/** Publie dans son feed : body = texte (ou texte de repli de la carte), payload = carte facultative. */
export async function createPost(body, payload = null) {
  await ensureProfile();
  try {
    const rows = await rest('posts', { method: 'POST', body: { body, ...(payload ? { payload } : {}) }, prefer: 'return=representation' });
    notify('post');
    return rows?.[0];
  } catch (e) {
    if (e?.code === '42P01' || e?.code === 'PGRST205' || e?.status === 404) throw feedMissing();
    throw e;
  }
}
export const deletePost = (id) => rest(`posts?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
/** Réagit à une publication (même émoji = retirer). Renvoie les réactions à jour. */
export async function reactPost(id, emoji) {
  const reactions = await rpc('react_post', { p_id: id, p_emoji: emoji });
  if (reactions?.[userId()]) notify('react'); // ajoutée (pas retirée) : l'auteur est prévenu une fois
  return reactions;
}
/** Modifie une publication (son texte, ou le texte de repli d'une carte sans texte). Renvoie { body, edited_at }. */
export async function editPost(id, body) {
  try {
    return await rpc('edit_post', { p_id: id, p_body: body });
  } catch (e) {
    if (missingFn(e)) throw new Error('La modification arrive avec la prochaine mise à jour du serveur.');
    throw e;
  }
}

/**
 * Modifie un message envoyé : body = texte affiché (pour une carte : sa légende, sinon son texte de repli),
 * note = légende d'une carte (null pour la retirer). Renvoie le message à jour.
 */
export async function editMessage(id, body, note = null) {
  try {
    return await rpc('edit_message', { p_id: id, p_body: body, p_note: note });
  } catch (e) {
    if (missingFn(e)) throw new Error('La modification arrive avec la prochaine mise à jour du serveur.');
    throw e;
  }
}

export const postComments = async (id) => (await rpc('post_comments_of', { p_post: id })) || [];
export async function commentPost(id, body) {
  const rows = await rest('post_comments', { method: 'POST', body: { post_id: id, body }, prefer: 'return=representation' });
  notify('comment');
  return rows?.[0];
}
export const deleteComment = (id) => rest(`post_comments?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });

// --- Notifications du feed ---------------------------------------------------------------
// Réactions et commentaires sur mes publications, réponses après moi, publications de mes amis.
// « Vu » est retenu sur le téléphone (meta.feedSeenAt) : pastille du Feed et de l'onglet Notifications.

let activityCache = { at: 0, list: null };

/** Activité récente ([] si le serveur n'a pas encore la fonction). */
export async function feedActivity({ fresh = false } = {}) {
  if (!isConfigured() || !state.settings.friendCode) return [];
  if (!fresh && activityCache.list && Date.now() - activityCache.at < 30000) return activityCache.list;
  await ensureProfile();
  let list;
  try {
    list = (await rpc('feed_activity', { p_limit: 60 })) || [];
  } catch (e) {
    if (missingFn(e)) list = [];
    else throw e;
  }
  activityCache = { at: Date.now(), list };
  return list;
}

/** Date (ms) jusqu'à laquelle l'activité a été vue. Première fois : les 3 derniers jours restent nouveaux. */
export function feedSeenAt() {
  if (state.meta.feedSeenAt) return state.meta.feedSeenAt;
  const t = Date.now() - 3 * 864e5;
  updateMeta({ feedSeenAt: t });
  return t;
}
export const isUnseen = (item, seen = feedSeenAt()) => new Date(item.at).getTime() > seen;
export const markFeedSeen = () => updateMeta({ feedSeenAt: Date.now() });

/** Nombre de notifications du feed pas encore vues (pastille), 0 en cas d'échec. */
export async function feedUnseenCount() {
  try {
    const seen = feedSeenAt();
    return (await feedActivity()).filter((x) => isUnseen(x, seen)).length;
  } catch {
    return 0;
  }
}

// --- Arbre de groupe -------------------------------------------------------------------

/** { days, last_day, watered_today: [ids] } ou null si le serveur ne le connaît pas encore. */
export async function groupTree(id) {
  try {
    return await rpc('group_tree', { p_group: id, p_today: todayKey() });
  } catch (e) {
    if (missingFn(e)) return null;
    throw e;
  }
}

// --- Statistiques anonymes ----------------------------------------------------------------
// Jours d'ouverture (compte existant) et compteurs de l'onboarding, rien de ce qui est noté.
// Désactivables dans les paramètres (settings.analytics).

const statsOn = () => isConfigured() && state.settings.analytics !== false;

/** Ouverture de l'app, une fois par jour. */
export function trackOpen() {
  const today = todayKey();
  if (!statsOn() || !state.settings.friendCode || state.meta.openedDay === today) return;
  rpc('app_open', { p_day: today }).then(() => updateMeta({ openedDay: today })).catch(() => {});
}

/** Compteur anonyme : 'intro' (onboarding commencé), 'onboarded' (terminé), 'login' (connexion à un compte). */
export function ping(kind) {
  if (!statsOn()) return;
  rpcAnon('app_ping', { p_kind: kind }).catch(() => {});
}

/** Tableau de bord (null si l'utilisateur n'est pas administrateur). */
export async function adminStats() {
  if (!isConfigured() || !state.settings.friendCode) return null;
  try {
    return await rpc('grow_stats');
  } catch {
    return null;
  }
}
