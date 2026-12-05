// Client Supabase minimal (sans dépendance) : compte anonyme, REST et fonctions SQL (RPC).
// La session (jetons) est gardée dans IndexedDB, à côté des données de l'app.

import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import * as db from './db.js';

export const isConfigured = () => !!(SUPABASE_URL && SUPABASE_KEY);

let session = null; // { access_token, refresh_token, expires_at, user: { id } }
let pending = null;

export class ServerError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call(path, { method = 'GET', body, token, headers = {}, keepalive = false } = {}) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}${path}`, {
      method,
      headers: {
        apikey: SUPABASE_KEY,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive, // requête envoyée au moment où l'app passe en arrière-plan (téléphone verrouillé)
    });
  } catch {
    throw new ServerError('Pas de connexion internet.', { code: 'offline' });
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = data?.message || data?.msg || data?.error_description || data?.error || `Erreur serveur (${res.status})`;
    throw new ServerError(msg, { status: res.status, code: data?.code || data?.error_code || '' });
  }
  return data;
}

async function saveSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user: { id: s.user?.id } } : null;
  await db.kvSet('auth', session);
}

/** Jeton d'accès valide : crée un compte anonyme au premier appel, le rafraîchit au besoin. */
export function accessToken() {
  if (!isConfigured()) return Promise.reject(new ServerError('Serveur non configuré.', { code: 'not_configured' }));
  if (pending) return pending;
  pending = (async () => {
    if (!session) session = (await db.kvGet('auth')) || null;
    const now = Math.floor(Date.now() / 1000);
    if (session && session.expires_at - 60 > now) return session.access_token;
    if (session?.refresh_token) {
      try {
        await saveSession(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } }));
        return session.access_token;
      } catch (e) {
        if (e.code === 'offline') throw e;
        // Jeton refusé : impossible de retrouver ce compte, on en ouvre un nouveau.
        console.warn('Session perdue', e);
      }
    }
    try {
      await saveSession(await call('/auth/v1/signup', { method: 'POST', body: {} }));
    } catch (e) {
      if (/anonymous/i.test(e.message)) throw new ServerError('Connexion anonyme désactivée sur le serveur.', { code: 'anonymous_disabled' });
      throw e;
    }
    return session.access_token;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/** Identifiant du compte (après accessToken()). */
export const userId = () => session?.user?.id || null;

export async function rpc(fn, args = {}) {
  return call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args, token: await accessToken() });
}

export async function rest(path, { method = 'GET', body, prefer } = {}) {
  return call(`/rest/v1/${path}`, { method, body, token: await accessToken(), headers: prefer ? { Prefer: prefer } : {} });
}

/** Dépose un fichier dans Supabase Storage (remplace s'il existe). Renvoie l'adresse publique. */
export async function uploadFile(bucket, path, blob, contentType) {
  const token = await accessToken();
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}`, 'Content-Type': contentType, 'x-upsert': 'true', 'cache-control': '3600' },
      body: blob,
    });
  } catch {
    throw new ServerError('Pas de connexion internet.', { code: 'offline' });
  }
  if (!res.ok) {
    let msg = `Envoi impossible (${res.status})`;
    try {
      msg = (await res.json()).message || msg;
    } catch {
      /* réponse vide */
    }
    throw new ServerError(msg, { status: res.status });
  }
  return `${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`;
}

/** Fonction SQL appelable sans compte (compteurs anonymes de l'onboarding). */
export function rpcAnon(fn, args = {}) {
  if (!isConfigured()) return Promise.resolve(null);
  return call(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args });
}

// --- Compte sécurisé par e-mail (code à usage unique reçu par e-mail) -------------------------------
// Le compte anonyme du téléphone reçoit un e-mail : il devient un compte permanent, que l'on retrouve sur un
// autre téléphone en se connectant avec un code envoyé à cet e-mail.

/** Messages du serveur d'authentification, en français. */
export function authMessage(e) {
  const c = String(e?.code || '');
  const m = String(e?.message || '');
  if (c === 'offline') return 'Pas de connexion internet.';
  if (c === 'email_exists' || /already been registered|already registered/i.test(m)) return 'Cet e-mail est déjà utilisé par un autre compte. Connecte-toi plutôt avec lui.';
  if (c === 'otp_expired' || /expired|invalid/i.test(m) && /token|otp|code/i.test(m)) return 'Code incorrect ou expiré. Vérifie-le ou demande-en un nouveau.';
  if (c === 'otp_disabled' || c === 'user_not_found' || /signups not allowed/i.test(m)) return 'Aucun compte avec cet e-mail. Vérifie l’adresse, ou sécurise d’abord ton compte depuis ton ancien téléphone.';
  if (/rate limit|over_email_send_rate_limit|over_request_rate_limit|only request this after/i.test(`${c} ${m}`)) return 'Trop de demandes d’affilée. Réessaie dans une minute.';
  if (c === 'email_address_invalid' || /invalid.*email|email.*invalid/i.test(m)) return 'Cette adresse e-mail n’est pas valide.';
  if (/error sending|smtp/i.test(m)) return 'Le serveur n’a pas pu envoyer l’e-mail. Réessaie plus tard.';
  return m || 'Erreur du serveur.';
}

/** Compte actuel côté serveur : { id, email, new_email, is_anonymous… }. */
export async function getUser() {
  return call('/auth/v1/user', { token: await accessToken() });
}

/** Ajoute un e-mail à ce compte : le serveur y envoie un code de confirmation. Renvoie l'utilisateur. */
export async function linkEmail(email) {
  return call('/auth/v1/user', { method: 'PUT', body: { email }, token: await accessToken() });
}

/** Confirme l'e-mail ajouté avec le code reçu. */
export async function confirmEmail(email, code) {
  const s = await call('/auth/v1/verify', { method: 'POST', body: { type: 'email_change', email, token: code } });
  if (s?.access_token) await saveSession(s);
  else {
    // Pas de nouvelle session : on en redemande une, sinon le jeton dirait encore « anonyme » pendant une heure.
    await accessToken();
    await saveSession(await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } }));
  }
  return s;
}

/** Connexion à un compte existant : envoie un code à cet e-mail (sans jamais créer de compte). */
export async function sendLoginCode(email) {
  return call('/auth/v1/otp', { method: 'POST', body: { email, create_user: false } });
}

/** Connexion avec le code reçu : ce téléphone passe sur ce compte. */
export async function verifyLoginCode(email, code) {
  const s = await call('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token: code } });
  if (!s?.access_token) throw new ServerError('Code refusé.', { code: 'otp_expired' });
  await saveSession(s);
  return s;
}

/** Appel d'une fonction Edge (ex. « push »). keepalive : la requête part même si l'app passe en arrière-plan. */
export async function invoke(fn, body = {}, { keepalive = false } = {}) {
  return call(`/functions/v1/${fn}`, { method: 'POST', body, token: await accessToken(), keepalive });
}
