// Sauvegarde en ligne (compte sécurisé par e-mail) : une copie compressée des données de l'app, envoyée
// automatiquement après les modifications (au plus toutes les 10 minutes) et restaurée en se connectant
// sur un autre téléphone. Le compte (jetons) n'y figure pas : il se retrouve avec le code reçu par e-mail.

import { isConfigured, rest, userId, accessToken } from './supabase.js';
import { state, exportData, importData, subscribe, updateMeta } from './store.js';

const MIN_GAP = 10 * 60e3;
const QUIET = 20e3;

/** Compte sécurisé sur ce téléphone : { email, at } (null sinon). */
export const account = () => (isConfigured() && state.meta.account?.email ? state.meta.account : null);

async function gzip64(text) {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

async function gunzip64(b64) {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

let uploading = null;

/** Envoie la sauvegarde maintenant. */
export function uploadBackup() {
  if (uploading) return uploading;
  uploading = (async () => {
    const json = JSON.stringify(await exportData({ account: false }));
    const gz = await gzip64(json).catch(() => null);
    await accessToken();
    await rest('backups', {
      method: 'POST',
      body: { user_id: userId(), format: gz ? 'gz64' : 'json', data: gz || json, size: json.length, updated_at: new Date().toISOString() },
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
    await updateMeta({ cloudBackupAt: Date.now(), cloudDirty: false });
  })().finally(() => {
    uploading = null;
  });
  return uploading;
}

/** Sauvegarde en ligne du compte connecté : { data, updatedAt } ou null s'il n'y en a pas. */
export async function fetchBackup() {
  await accessToken();
  const rows = await rest(`backups?select=format,data,updated_at&user_id=eq.${encodeURIComponent(userId())}`);
  const row = rows?.[0];
  if (!row) return null;
  const text = row.format === 'gz64' ? await gunzip64(row.data) : row.data;
  return { data: JSON.parse(text), updatedAt: row.updated_at };
}

/** Remplace les données de ce téléphone par la sauvegarde en ligne (le compte connecté est gardé). */
export async function restoreBackup(backup, email) {
  const data = backup.data;
  data.meta = { ...(data.meta || {}), account: { email, at: Date.now() }, cloudBackupAt: Date.now(), cloudDirty: false };
  delete data.account;
  await importData(data);
}

let timer = null;
function schedule(delay = QUIET) {
  clearTimeout(timer);
  timer = setTimeout(run, delay);
}
async function run() {
  if (!account() || !state.meta.cloudDirty) return;
  const wait = (state.meta.cloudBackupAt || 0) + MIN_GAP - Date.now();
  if (wait > 0) return schedule(wait + 1000);
  try {
    await uploadBackup();
  } catch (e) {
    console.warn('Sauvegarde en ligne', e.message);
    schedule(MIN_GAP);
  }
}

/** Démarrage : suit les modifications et envoie la sauvegarde quand le téléphone est calme. */
export function startCloudSync() {
  subscribe((type) => {
    if (!account() || !['days', 'sessions', 'settings', 'templates', 'exercises'].includes(type)) return;
    if (!state.meta.cloudDirty) updateMeta({ cloudDirty: true });
    schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && account() && state.meta.cloudDirty) run();
  });
  // Rien envoyé depuis un jour : une sauvegarde au démarrage, même sans modification.
  if (account() && Date.now() - (state.meta.cloudBackupAt || 0) > 864e5) {
    updateMeta({ cloudDirty: true });
    schedule(8000);
  } else if (account() && state.meta.cloudDirty) schedule(8000);
}
