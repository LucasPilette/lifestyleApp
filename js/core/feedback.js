// Retours sensoriels : sons (Web Audio), vibrations, écran toujours allumé.

import { state } from './store.js';

// --- Son -----------------------------------------------------------------
let ctx = null;

/** À appeler dans un geste utilisateur (iOS n'autorise l'audio qu'après une interaction). */
export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      // 'ambient' : se mélange à la musique en cours au lieu de la couper.
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
      ctx = new AC();
    }
    if (ctx.state !== 'running') ctx.resume();
    const buf = ctx.createBuffer(1, 1, 22050);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    /* audio indisponible */
  }
}

function tone(freq, start, dur, vol = 0.3) {
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function ready() {
  if (!state.settings.sound || !ctx) return false;
  if (ctx.state !== 'running') ctx.resume();
  return true;
}

export function countdownBeep() {
  if (ready()) tone(740, 0, 0.09, 0.18);
}

export function restDoneSound() {
  if (!ready()) return;
  tone(880, 0, 0.14);
  tone(880, 0.22, 0.14);
  tone(1320, 0.44, 0.4);
}

export function successSound() {
  if (!ready()) return;
  tone(660, 0, 0.12, 0.2);
  tone(990, 0.12, 0.25, 0.2);
}

// --- Vibrations ----------------------------------------------------------
// iOS ne supporte pas navigator.vibrate ; depuis iOS 18, basculer un <input switch>
// déclenche un retour haptique (uniquement pendant un geste utilisateur).
// La case ne doit pas être en display:none : iOS fait défiler la page jusqu'au champ qui prend le focus
// (après coup, côté système) et, pour une case sans position, renvoyait la page tout en haut à chaque
// retour haptique (séries validées en séance…). Elle est donc rendue, invisible, fixée au milieu de l'écran.
let hapticLabel = null;

export function haptic(pattern = 12) {
  if (!state.settings.haptics) return;
  try {
    if (navigator.vibrate) {
      navigator.vibrate(pattern);
      return;
    }
    if (!hapticLabel) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.id = 'haptic-switch';
      input.tabIndex = -1;
      hapticLabel = document.createElement('label');
      hapticLabel.htmlFor = 'haptic-switch';
      hapticLabel.setAttribute('aria-hidden', 'true');
      hapticLabel.style.cssText = 'position:fixed;left:0;top:50%;width:1px;height:1px;overflow:hidden;opacity:0;'
        + 'pointer-events:none;z-index:-1;clip-path:inset(50%)';
      hapticLabel.append(input);
      document.body.append(hapticLabel);
    }
    const y = window.scrollY;
    hapticLabel.click();
    if (window.scrollY !== y) window.scrollTo(0, y);
    holdScroll(y);
  } catch {
    /* ignore */
  }
}

/**
 * Filet de sécurité : pendant un court instant, un saut tout en haut de la page qui ne vient pas
 * de l'utilisateur (iOS qui « révèle » un champ, clavier qui se ferme…) est annulé.
 */
export function holdScroll(y = window.scrollY, ms = 800) {
  if (y < 80) return;
  const until = performance.now() + ms;
  const onScroll = () => {
    if (performance.now() > until) return window.removeEventListener('scroll', onScroll);
    if (window.scrollY < 10) window.scrollTo(0, y);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  setTimeout(() => window.removeEventListener('scroll', onScroll), ms + 50);
}

// --- Écran allumé --------------------------------------------------------
let lock = null;
let wanted = false;

async function acquire() {
  if (!('wakeLock' in navigator) || lock || document.visibilityState !== 'visible') return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => {
      lock = null;
    });
  } catch {
    lock = null;
  }
}

export function keepAwake(on) {
  wanted = on && state.settings.keepAwake;
  if (wanted) acquire();
  else if (lock) {
    lock.release().catch(() => {});
    lock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible') acquire();
});
