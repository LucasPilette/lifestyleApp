// Compte sécurisé par e-mail : ajouter son e-mail (code de confirmation), sauvegarde en ligne automatique,
// et connexion sur un autre téléphone (« J'ai déjà un compte ») qui restaure ses données.

import { h, icon } from '../core/dom.js';
import { sheet, toast, confirmSheet } from '../core/ui.js';
import { state, updateMeta } from '../core/store.js';
import { isConfigured, linkEmail, confirmEmail, sendLoginCode, verifyLoginCode, authMessage } from '../core/supabase.js';
import { account, uploadBackup, fetchBackup, restoreBackup } from '../core/cloud.js';
import { ensureProfile, ping } from '../core/social.js';
import { agoLabel, dateKey } from '../core/date.js';

const cleanEmail = (v) => String(v || '').trim().toLowerCase();
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const cleanCode = (v) => String(v || '').replace(/\D/g, '').slice(0, 10);

const emailInput = (value = '') => h('input', {
  class: 'text-input', type: 'email', inputmode: 'email', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false',
  placeholder: 'ton@email.fr', value, 'aria-label': 'Adresse e-mail', enterkeyhint: 'send',
});
const codeInput = () => h('input', {
  class: 'text-input tnum acct-code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 10,
  placeholder: '123456', 'aria-label': 'Code reçu par e-mail', enterkeyhint: 'done',
});

/** Bouton qui se désactive pendant l'action (et affiche une roue). */
function busyButton(label, iconName, cls, action) {
  const btn = h('button', { class: `btn ${cls}`, onClick: async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    const prev = [...btn.childNodes];
    btn.replaceChildren(h('span', { class: 'spinner' }), label);
    try {
      await action();
    } finally {
      btn.disabled = false;
      if (btn.isConnected) btn.replaceChildren(...prev);
    }
  } }, iconName ? icon(iconName, 18) : null, label);
  return btn;
}

/** Contenu du sous-menu « Mon compte » (paramètres). onChange : le résumé du sous-menu a changé. */
export function accountBody({ onChange } = {}) {
  const box = h('div', { class: 'acct' });
  let step = 'email';
  let pending = '';

  const done = async (email) => {
    await updateMeta({ account: { email, at: Date.now() } });
    try {
      await uploadBackup();
      toast('Compte sécurisé ✓ Ta sauvegarde en ligne est faite.', { duration: 4000 });
    } catch {
      toast('Compte sécurisé ✓ La sauvegarde en ligne partira dès que possible.', { duration: 4000 });
    }
    render();
    onChange?.();
  };

  function secured() {
    const a = account();
    const last = state.meta.cloudBackupAt;
    const info = h('div', { class: 'row-sub' }, last ? `Automatique · ${agoLabel(dateKey(new Date(last)))}` : 'Automatique · pas encore envoyée');
    return [
      h('div', { class: 'list' },
        h('div', { class: 'row' }, icon('check', 20, 'acct-ok'),
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Compte sécurisé'), h('div', { class: 'row-sub' }, a.email))),
        h('div', { class: 'row' }, icon('cloud', 20),
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Sauvegarde en ligne'), info),
          busyButton('Maintenant', null, 'small', async () => {
            try {
              await uploadBackup();
              info.textContent = 'Automatique · à l’instant';
              toast('Sauvegarde en ligne faite ✓');
            } catch (e) {
              toast(authMessage(e), { duration: 4000 });
            }
          }))),
      h('p', { class: 'acct-text' }, 'Nouveau téléphone ? Installe Grow, touche « J’ai déjà un compte » au tout début et entre cet e-mail : ta plante, tes amis et tes données reviennent.'),
      h('button', { class: 'link-btn', onClick: () => openLoginSheet() }, 'Se connecter à un autre compte'),
    ];
  }

  function toSecure() {
    if (step === 'code') {
      const code = codeInput();
      const verify = busyButton('Valider', 'check', 'primary', async () => {
        const c = cleanCode(code.value);
        if (c.length < 6) return toast('Le code fait 6 chiffres');
        try {
          await confirmEmail(pending, c);
          await done(pending);
        } catch (e) {
          toast(authMessage(e), { duration: 4500 });
        }
      });
      code.addEventListener('keydown', (e) => e.key === 'Enter' && verify.click());
      setTimeout(() => code.focus(), 80);
      return [
        h('p', { class: 'acct-text' }, `Un code vient d’être envoyé à ${pending}. Entre-le ici (pense à regarder dans les indésirables).`),
        h('div', { class: 'acct-row' }, code, verify),
        h('button', { class: 'link-btn', onClick: () => { step = 'email'; render(); } }, 'Changer d’e-mail ou renvoyer le code'),
      ];
    }
    const email = emailInput(pending);
    const send = busyButton('Recevoir un code', 'mail', 'primary block', async () => {
      const v = cleanEmail(email.value);
      if (!validEmail(v)) return toast('Cette adresse e-mail n’est pas valide');
      try {
        await ensureProfile();
        const u = await linkEmail(v);
        pending = v;
        // Serveur réglé sans confirmation : l'e-mail est déjà rattaché.
        if (cleanEmail(u?.email) === v && !u?.new_email) return done(v);
        step = 'code';
        render();
      } catch (e) {
        toast(authMessage(e), { duration: 4500 });
      }
    });
    email.addEventListener('keydown', (e) => e.key === 'Enter' && send.click());
    return [
      h('p', { class: 'acct-text' }, 'Ton compte est lié à ce téléphone. Ajoute ton e-mail : en cas de perte ou de changement de téléphone, tu retrouveras ta plante, tes amis et toutes tes données (sauvegardées en ligne automatiquement).'),
      email, send,
      h('button', { class: 'link-btn', onClick: () => openLoginSheet() }, 'J’ai déjà un compte : me connecter'),
    ];
  }

  function render() {
    if (!isConfigured()) {
      box.replaceChildren(h('p', { class: 'acct-text' }, 'Le serveur n’est pas configuré.'));
      return;
    }
    box.replaceChildren(...(account() ? secured() : toSecure()));
  }
  render();
  return box;
}

/**
 * Connexion à un compte sécurisé : code envoyé par e-mail, puis restauration de la sauvegarde en ligne.
 * onboarding : depuis le tout début de l'app (rien à perdre sur ce téléphone).
 */
export function openLoginSheet({ onboarding = false } = {}) {
  sheet((close) => {
    const box = h('div', { class: 'acct' });
    let email = '';
    const finish = async () => {
      let backup = null;
      try {
        backup = await fetchBackup();
      } catch (e) {
        console.warn('Sauvegarde en ligne', e.message);
      }
      ping('login');
      if (backup) {
        if (!onboarding && (state.days.size || state.sessions.length)) {
          const ok = await confirmSheet({
            title: 'Remplacer les données de ce téléphone ?',
            message: 'Elles seront remplacées par la sauvegarde en ligne de ce compte.',
            confirmLabel: 'Remplacer', danger: true,
          });
          if (!ok) {
            await updateMeta({ account: { email, at: Date.now() } });
            close();
            location.reload();
            return;
          }
        }
        await restoreBackup(backup, email);
        toast('Bon retour ! Tes données sont restaurées 🌱', { duration: 3500 });
        setTimeout(() => { location.hash = '/'; location.reload(); }, 700);
        return;
      }
      await updateMeta({ account: { email, at: Date.now() } });
      close();
      toast(onboarding ? 'Connecté ✓ Pas de sauvegarde en ligne sur ce compte : tes amis sont là, ta graine repart de zéro.' : 'Connecté ✓ Aucune sauvegarde en ligne sur ce compte pour l’instant.', { duration: 5000 });
      if (!onboarding) setTimeout(() => location.reload(), 900);
    };

    const askEmail = () => {
      const input = emailInput(email);
      const send = busyButton('Recevoir un code', 'mail', 'primary block', async () => {
        const v = cleanEmail(input.value);
        if (!validEmail(v)) return toast('Cette adresse e-mail n’est pas valide');
        try {
          await sendLoginCode(v);
          email = v;
          askCode();
        } catch (e) {
          toast(authMessage(e), { duration: 4500 });
        }
      });
      input.addEventListener('keydown', (e) => e.key === 'Enter' && send.click());
      box.replaceChildren(
        h('p', { class: 'acct-text' }, onboarding
          ? 'Entre l’e-mail de ton compte Grow : tu recevras un code pour retrouver ta plante, tes amis et tes données.'
          : 'Entre l’e-mail du compte : tu recevras un code. Les données de ce téléphone seront remplacées par sa sauvegarde en ligne.'),
        input, send);
      setTimeout(() => input.focus(), 300);
    };

    const askCode = () => {
      const code = codeInput();
      const verify = busyButton('Me connecter', 'check', 'primary block', async () => {
        const c = cleanCode(code.value);
        if (c.length < 6) return toast('Le code fait 6 chiffres');
        try {
          await verifyLoginCode(email, c);
        } catch (e) {
          toast(authMessage(e), { duration: 4500 });
          return;
        }
        await finish();
      });
      code.addEventListener('keydown', (e) => e.key === 'Enter' && verify.click());
      box.replaceChildren(
        h('p', { class: 'acct-text' }, `Code envoyé à ${email}. Regarde aussi dans les indésirables.`),
        code, verify,
        h('button', { class: 'link-btn', onClick: askEmail }, 'Changer d’e-mail ou renvoyer le code'));
      setTimeout(() => code.focus(), 80);
    };

    askEmail();
    return box;
  }, { title: 'J’ai déjà un compte', cls: 'acct-sheet' });
}
