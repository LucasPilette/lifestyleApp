// La plante de Grow : illustrations des stades (graine → arbre-monde), logo, fiche « Ta plante »
// et célébration quand elle change de stade. Les couleurs suivent le thème (--accent, --accent-2).

import { h, icon } from '../core/dom.js';
import { sheet } from '../core/ui.js';
import { STAGES, FERTILIZER_MAX, FERTILIZER_EVERY, daysLabel, stageOf } from '../core/growth.js';
import { relativeDay } from '../core/date.js';

let uidN = 0;

/** Élément SVG depuis un balisage statique (aucune donnée utilisateur dedans). */
function svgEl(markup, cls) {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  const el = t.content.firstElementChild;
  if (cls) el.setAttribute('class', cls);
  return el;
}

// --- Illustrations ------------------------------------------------------------------------
// viewBox 200 × 200. Sol : une planète dont on voit l'horizon. Feuillage : dégradé du thème.

const defs = (id) => `
  <defs>
    <linearGradient id="lf${id}" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" style="stop-color: var(--accent-2)"/><stop offset="1" style="stop-color: var(--accent)"/>
    </linearGradient>
    <linearGradient id="tk${id}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#a7765f"/><stop offset="1" stop-color="#6b4434"/>
    </linearGradient>
    <linearGradient id="sd${id}" x1="0.2" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="#ffd58c"/><stop offset="0.55" stop-color="#f0904f"/><stop offset="1" stop-color="#c9563d"/>
    </linearGradient>
    <linearGradient id="gd${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style="stop-color: rgb(var(--hi)); stop-opacity: 0.09"/><stop offset="0.13" style="stop-color: rgb(var(--hi)); stop-opacity: 0"/>
    </linearGradient>
    <radialGradient id="gl${id}" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" style="stop-color: var(--accent); stop-opacity: 0.35"/><stop offset="1" style="stop-color: var(--accent); stop-opacity: 0"/>
    </radialGradient>
  </defs>`;

const ground = (id, top = 160) => `
  <circle cx="100" cy="${top + 170}" r="170" fill="url(#gd${id})" style="stroke: rgb(var(--hi) / 0.16)" stroke-width="1.5"/>`;

const glow = (id, cy, r) => `<circle cx="100" cy="${cy}" r="${r}" fill="url(#gl${id})"/>`;

const sparkle = (x, y, s = 4, o = 0.8) =>
  `<path d="M${x} ${y - s}L${x + s * 0.28} ${y - s * 0.28}L${x + s} ${y}L${x + s * 0.28} ${y + s * 0.28}L${x} ${y + s}L${x - s * 0.28} ${y + s * 0.28}L${x - s} ${y}L${x - s * 0.28} ${y - s * 0.28}Z" style="fill: color-mix(in srgb, var(--accent-2) 35%, #ffe7b3)" opacity="${o}"/>`;

/** Feuillage : grappe de cercles dans le dégradé du thème, une ombre dessous pour le volume, quelques reflets. */
const canopy = (id, blobs, lights = []) => `<g class="plant-sway">
  ${blobs.map(([x, y, r]) => `<circle cx="${x}" cy="${y + 6}" r="${r}" style="fill: color-mix(in srgb, var(--accent) 62%, #000)"/>`).join('')}
  ${blobs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#lf${id})"/>`).join('')}
  ${lights.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity="0.14"/>`).join('')}</g>`;

const SEED_PATH = 'M0 -30C13 -20 18 -4 11 12C7 21 -7 21 -11 12C-18 -4 -13 -20 0 -30Z';
const seed = (id, x, y, scale = 1, rot = -18) => `
  <g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})">
    <path d="${SEED_PATH}" fill="url(#sd${id})"/>
    <path d="M0 -24C-4 -10 -4 2 0 16" fill="none" stroke="#fff2d6" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round"/>
    <ellipse cx="-5" cy="-10" rx="3" ry="7" fill="#fff" opacity="0.28"/>
  </g>`;

const ART = {
  seed: (id) => `${glow(id, 140, 60)}${seed(id, 100, 146, 1.15)}${ground(id, 160)}
    ${sparkle(64, 110, 5)}${sparkle(138, 98, 4, 0.6)}${sparkle(130, 134, 3, 0.5)}`,

  sprout: (id) => `${glow(id, 118, 70)}
    <g class="plant-sway">
      <path d="M100 164C100 144 97 126 101 104" fill="none" stroke="url(#lf${id})" stroke-width="5" stroke-linecap="round"/>
      <path d="M100 118C88 100 70 98 58 106C70 122 90 124 100 118Z" fill="url(#lf${id})"/>
      <path d="M101 106C110 84 132 78 146 86C138 104 116 112 101 106Z" fill="url(#lf${id})"/>
      <path d="M98 116C88 110 78 108 68 108M103 104C114 96 126 90 138 88" fill="none" stroke="#fff" stroke-opacity="0.25" stroke-width="1.5" stroke-linecap="round"/>
    </g>
    ${seed(id, 100, 168, 0.55, 8)}${ground(id, 160)}${sparkle(150, 70, 4, 0.6)}`,

  shrub: (id) => `${glow(id, 110, 80)}
    <path d="M97 166L98 128L102 128L103 166Z" fill="url(#tk${id})"/>
    ${canopy(id, [[76, 122, 26], [124, 120, 28], [100, 98, 32], [100, 130, 24], [66, 104, 16], [136, 100, 18]], [[90, 88, 10], [118, 110, 8]])}
    ${ground(id, 160)}`,

  tree: (id) => `${glow(id, 96, 88)}
    <path d="M93 166C95 140 96 112 97 92L103 92C104 112 105 140 107 166Z" fill="url(#tk${id})"/>
    <path d="M99 124C92 116 86 112 78 110M101 112C108 106 114 102 122 100" stroke="url(#tk${id})" stroke-width="4" stroke-linecap="round" fill="none"/>
    ${canopy(id, [[100, 76, 40], [68, 94, 26], [132, 94, 26], [100, 44, 26], [78, 58, 22], [124, 60, 22]], [[86, 56, 12], [116, 80, 9]])}
    ${ground(id, 160)}`,

  oak: (id) => `${glow(id, 90, 95)}
    <path d="M86 168C90 146 92 124 84 106L92 102C97 114 99 114 103 102L112 106C105 124 107 146 114 168Z" fill="url(#tk${id})"/>
    <path d="M86 168C80 166 74 167 68 170M114 168C120 166 126 167 132 170" stroke="url(#tk${id})" stroke-width="4" stroke-linecap="round" fill="none"/>
    ${canopy(id, [[56, 92, 30], [144, 92, 30], [100, 68, 44], [70, 58, 28], [130, 58, 28], [100, 100, 30], [100, 30, 24], [40, 70, 18], [160, 70, 18]],
      [[82, 44, 12], [120, 52, 10], [60, 84, 8], [140, 86, 8]])}
    ${ground(id, 162)}`,

  world: (id) => `${glow(id, 84, 100)}
    ${sparkle(22, 26, 4, 0.75)}${sparkle(180, 30, 3, 0.6)}${sparkle(172, 150, 3, 0.5)}${sparkle(26, 150, 3.5, 0.55)}${sparkle(150, 10, 2.5, 0.5)}
    <circle cx="100" cy="166" r="30" style="fill: rgb(var(--hi) / 0.1); stroke: rgb(var(--hi) / 0.22)" stroke-width="1.5"/>
    <path d="M74 152C86 158 114 158 126 152" fill="none" style="stroke: rgb(var(--hi) / 0.12)" stroke-width="1.5"/>
    <ellipse cx="100" cy="168" rx="52" ry="9" transform="rotate(-12 100 168)" fill="none" style="stroke: var(--accent-2)" stroke-opacity="0.5" stroke-width="2"/>
    <path d="M91 140C93 124 93 112 86 98L94 95C98 104 100 104 104 95L113 98C106 112 107 124 109 140Z" fill="url(#tk${id})"/>
    <path d="M91 138C82 140 76 146 72 156M109 138C118 140 124 146 128 156M97 140C95 148 92 156 88 164M103 140C105 148 108 156 112 164"
      stroke="url(#tk${id})" stroke-width="3.5" stroke-linecap="round" fill="none"/>
    ${canopy(id, [[56, 80, 26], [144, 80, 26], [100, 60, 38], [72, 52, 24], [128, 52, 24], [100, 90, 26], [100, 30, 20], [36, 66, 15], [164, 66, 15]],
      [[86, 42, 10], [120, 48, 8]])}
    <g class="plant-fruits">${[[64, 72], [100, 44], [136, 72], [84, 94], [118, 96], [46, 84], [154, 86], [100, 70], [76, 46], [124, 46]]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="#ffe7b3" opacity="0.2"/><circle cx="${x}" cy="${y}" r="3.2" fill="#ffe7b3"/>`).join('')}</g>`,
};

/** Illustration d'un stade (id de STAGES). */
export function plantArt(stageId, { size = 160, cls = '' } = {}) {
  const id = `p${++uidN}`;
  const draw = ART[stageId] || ART.seed;
  return svgEl(`<svg viewBox="0 0 200 200" width="${size}" height="${size}" aria-hidden="true">${defs(id)}${draw(id)}</svg>`, `plant-art st-${stageId} ${cls}`);
}

/** Logo de Grow : la graine qui germe (sans fond), comme l'icône de l'app (icons/logo.svg). */
export function logoMark(size = 40, cls = '') {
  const id = `g${++uidN}`;
  return svgEl(`<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="#ffd98a"/><stop offset="0.5" stop-color="#ff8a52"/><stop offset="1" stop-color="#e3436b"/></linearGradient></defs>
    <g transform="translate(29 40) scale(0.22)">
      <g transform="rotate(30)">
        <path d="M0 -104C66 -60 68 46 0 100C-68 46 -66 -60 0 -104Z" fill="url(#${id})"/>
        <path d="M0 -80C14 -30 14 30 0 78" fill="none" stroke="#fff3d9" stroke-opacity="0.55" stroke-width="12" stroke-linecap="round"/>
      </g>
      <path d="M52 -90C56 -110 52 -126 44 -140" fill="none" stroke="#ffcf87" stroke-width="12" stroke-linecap="round"/>
      <path d="M44 -136C30 -160 4 -166 -14 -156C-4 -136 20 -128 44 -136Z" fill="#ffcf87"/>
      <path d="M46 -138C54 -166 78 -178 100 -172C94 -148 72 -136 46 -138Z" fill="#ffcf87"/>
    </g>
  </svg>`, `logo-mark ${cls}`);
}

// --- La planète qui reprend vie -------------------------------------------------------------
// Horizon de la planète de l'histoire : désert au départ, puis herbe, buissons et mare, arbres et nuages,
// forêt et oiseaux, jusqu'à l'atmosphère de l'arbre-monde. Chaque stade ajoute sa part (et en perdre un l'enlève).

/** Ce que chaque stade fait apparaître sur la planète (fiche de la plante). */
export const PLANET_LIFE = [
  'une planète endormie, où plus rien ne pousse',
  'les premiers brins d’herbe',
  'des buissons et une mare',
  'des arbres et des nuages',
  'une forêt, des fleurs et des oiseaux',
  'une atmosphère : la vie est revenue',
];

const PX = 200;
const PY = 360;
const PRX = 520;
const PRY = 200;
/** Hauteur de l'horizon à l'abscisse x (haut de l'ellipse de la planète). */
const hy = (x) => PY - PRY * Math.sqrt(Math.max(0, 1 - ((x - PX) / PRX) ** 2));
const r1 = (v) => Math.round(v * 10) / 10;

const tuft = (x) => {
  const y = hy(x) + 1;
  return `<path d="M${x - 3} ${y}q1 -6 -1 -9M${x} ${y}q0 -8 1 -11M${x + 3} ${y}q1 -5 3 -8" fill="none" style="stroke: var(--accent)" stroke-opacity="0.75" stroke-width="1.4" stroke-linecap="round"/>`;
};
const bush = (id, x, s = 1) => {
  const y = hy(x) + 2;
  return `<g transform="translate(${x} ${r1(y)}) scale(${s})"><circle cx="-6" cy="-5" r="6" fill="url(#pl${id})"/><circle cx="5" cy="-6" r="7" fill="url(#pl${id})"/><circle cx="0" cy="-10" r="6" fill="url(#pl${id})"/></g>`;
};
const tree = (id, x, s = 1) => {
  const y = hy(x) + 2;
  return `<g transform="translate(${x} ${r1(y)}) scale(${s})">
    <path d="M-1.8 0L-1.2 -18L1.2 -18L1.8 0Z" fill="#8a5a44"/>
    <circle cx="0" cy="-26" r="10" style="fill: color-mix(in srgb, var(--accent) 62%, #000)"/>
    <circle cx="-6" cy="-22" r="7" fill="url(#pl${id})"/><circle cx="6" cy="-23" r="7.5" fill="url(#pl${id})"/><circle cx="0" cy="-29" r="8.5" fill="url(#pl${id})"/>
  </g>`;
};
const pine = (id, x, s = 1) => {
  const y = hy(x) + 2;
  return `<g transform="translate(${x} ${r1(y)}) scale(${s})"><path d="M-1.5 0L-1 -8L1 -8L1.5 0Z" fill="#8a5a44"/><path d="M0 -34L10 -8L-10 -8Z" fill="url(#pl${id})"/></g>`;
};
const flower = (x, c) => `<circle cx="${x}" cy="${r1(hy(x) - 2)}" r="1.8" style="fill: ${c}"/>`;
const cloud = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})" class="pl-cloud" style="fill: rgb(var(--hi) / 0.1)">
  <ellipse cx="0" cy="0" rx="16" ry="6"/><ellipse cx="-7" cy="-4" rx="8" ry="6"/><ellipse cx="6" cy="-5" rx="9" ry="7"/></g>`;
const bird = (x, y, s = 1) => `<path d="M${x - 5 * s} ${y}q${2.5 * s} ${-3 * s} ${5 * s} 0q${2.5 * s} ${-3 * s} ${5 * s} 0" fill="none" style="stroke: rgb(var(--hi) / 0.45)" stroke-width="1.2" stroke-linecap="round" class="pl-bird"/>`;
const star = (x, y, r, i) => `<circle cx="${x}" cy="${y}" r="${r}" style="fill: rgb(var(--hi) / 0.55); animation-delay: ${(i * 0.43).toFixed(2)}s" class="pl-star"/>`;

/** Décor de la planète au stade `index` (0 = graine … 5 = arbre-monde). */
export function planetScene(index = 0, { cls = '' } = {}) {
  const id = `w${++uidN}`;
  const i = Math.max(0, Math.min(5, index | 0));
  const parts = [];
  // Ciel : étoiles (moins visibles quand l'atmosphère revient), lueur, nuages, oiseaux
  const stars = [[24, 30, 1.1], [70, 62, 0.8], [118, 22, 1], [176, 52, 0.7], [232, 18, 1.1], [286, 58, 0.8], [338, 28, 1], [378, 70, 0.7], [150, 92, 0.6], [262, 100, 0.6]];
  parts.push(`<g opacity="${i >= 5 ? 0.45 : 1}">${stars.map(([x, y, r], k) => star(x, y, r, k)).join('')}</g>`);
  if (i >= 5) parts.push(`<ellipse cx="200" cy="170" rx="300" ry="70" fill="url(#pa${id})"/>`);
  if (i >= 3) parts.push(cloud(92, 104, 1), cloud(300, 88, 0.8));
  if (i >= 5) parts.push(cloud(48, 70, 0.7));
  if (i >= 4) parts.push(bird(250, 112), bird(266, 104, 0.8));
  if (i >= 5) parts.push(bird(120, 84, 0.9), bird(136, 92, 0.7));
  // Planète
  parts.push(`<ellipse cx="${PX}" cy="${PY}" rx="${PRX}" ry="${PRY}" fill="url(#pg${id})"/>`);
  parts.push(`<ellipse cx="${PX}" cy="${PY}" rx="${PRX}" ry="${PRY}" fill="none" style="stroke: var(--accent-2)" stroke-opacity="${0.22 + i * 0.05}" stroke-width="1.5"/>`);
  if (i < 2) parts.push(`<ellipse cx="88" cy="186" rx="14" ry="3" style="fill: rgb(var(--hi) / 0.06)"/><ellipse cx="300" cy="183" rx="10" ry="2.4" style="fill: rgb(var(--hi) / 0.06)"/><ellipse cx="226" cy="190" rx="7" ry="1.8" style="fill: rgb(var(--hi) / 0.05)"/>`);
  // Surface
  if (i === 0) parts.push(`<circle cx="200" cy="${r1(hy(200) - 1)}" r="7" fill="url(#ps${id})"/><circle cx="200" cy="${r1(hy(200) - 2)}" r="2.2" fill="#ffd58c"/>`);
  if (i >= 2) parts.push(`<ellipse cx="292" cy="${r1(hy(292) + 9)}" rx="26" ry="4.5" style="fill: var(--water)" opacity="0.45"/>`);
  if (i >= 1) [40, 74, 128, 168, 236, 268, 330, 364].forEach((x) => parts.push(tuft(x)));
  if (i >= 2) parts.push(bush(id, 104, 0.9), bush(id, 338, 1), bush(id, 222, 0.7));
  if (i >= 3) parts.push(tree(id, 150, 0.9), tree(id, 254, 1), pine(id, 60, 0.8));
  if (i >= 4) {
    parts.push(pine(id, 30, 0.7), tree(id, 86, 0.75), pine(id, 312, 0.85), tree(id, 372, 0.8), tree(id, 190, 0.7));
    [116, 138, 208, 244, 282, 352].forEach((x, k) => parts.push(flower(x, k % 2 ? 'var(--accent-2)' : '#ffe7b3')));
  }
  if (i >= 5) {
    parts.push(tree(id, 200, 1.25), pine(id, 228, 0.7), tree(id, 16, 0.7), pine(id, 392, 0.75));
    parts.push(`<g class="plant-fruits">${[[196, 133], [206, 128], [190, 125]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.8" fill="#ffe7b3"/>`).join('')}</g>`);
  }
  const sprout = i === 1 ? `<path d="M200 ${r1(hy(200))}v-9" style="stroke: var(--accent)" stroke-width="1.6" stroke-linecap="round"/><path d="M200 ${r1(hy(200) - 6)}q-7 -5 -10 0q5 4 10 0Z" fill="url(#pl${id})"/><path d="M200 ${r1(hy(200) - 8)}q7 -6 11 -1q-5 5 -11 1Z" fill="url(#pl${id})"/>` : '';
  return svgEl(`<svg viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="pl${id}" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" style="stop-color: var(--accent-2)"/><stop offset="1" style="stop-color: var(--accent)"/></linearGradient>
      <linearGradient id="pg${id}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" style="stop-color: color-mix(in srgb, var(--accent) ${6 + i * 3}%, rgb(var(--bg-rgb)))"/>
        <stop offset="0.35" style="stop-color: rgb(var(--bg-rgb))"/>
      </linearGradient>
      <radialGradient id="pa${id}" cx="0.5" cy="0.6" r="0.5"><stop offset="0" style="stop-color: var(--water); stop-opacity: 0.22"/><stop offset="1" style="stop-color: var(--water); stop-opacity: 0"/></radialGradient>
      <radialGradient id="ps${id}" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#ff8a52" stop-opacity="0.6"/><stop offset="1" stop-color="#ff8a52" stop-opacity="0"/></radialGradient>
    </defs>
    ${parts.join('')}${sprout}
  </svg>`, `planet-scene pl-${i} ${cls}`);
}

// --- Fiche « Ta plante » ----------------------------------------------------------------------

/** Réserve d'engrais : 3 emplacements. */
function fertilizerSlots(n) {
  return h('div', { class: 'fert-slots', 'aria-label': `${n} engrais sur ${FERTILIZER_MAX}` },
    Array.from({ length: FERTILIZER_MAX }, (_, i) => h('span', { class: `fert-slot ${i < n ? 'on' : ''}` }, icon('fertilizer', 18))));
}

/**
 * @param {object} g résultat de growth()
 * @param {{ rules?: string, todo?: string, onRecap?: Function, unlock?: { emoji, name, left }, rescue?: { used, open } }} opts
 *   rules = ce qui arrose la plante ; todo = ce qu'il reste aujourd'hui ; onRecap = ouvrir le bilan de la semaine ;
 *   unlock = prochaine fonction à débloquer (jours arrosés restants) ; rescue = chute qu'un engrais peut rattraper
 */
export function openPlantSheet(g, { rules = '', todo = '', onRecap, unlock, rescue = null } = {}) {
  sheet((close) => {
    const st = g.stage;
    const hero = h('div', { class: `plant-hero st-${st.id}` },
      plantArt(st.id, { size: 190 }),
      h('div', { class: 'plant-hero-text' },
        h('b', { class: 'plant-stage' }, st.name),
        h('span', { class: 'plant-days' }, g.streak ? `${daysLabel(g.streak)} de croissance` : 'Fraîchement plantée')));
    const nextBlock = g.next
      ? h('div', { class: 'plant-next' },
        h('div', { class: 'plant-next-line' }, h('span', null, `${g.next.emoji} ${g.next.name}`), h('b', null, `dans ${daysLabel(g.toNext)}`)),
        h('div', { class: 'plant-bar' }, h('i', { style: { width: `${Math.round(g.progress * 100)}%` } })))
      : h('p', { class: 'sheet-text' }, 'Ton arbre-monde a fait renaître la vie sur ta planète. Continue de l’arroser 🌍');
    const today = h('div', { class: `plant-today ${g.todayDone ? 'done' : ''}` }, icon('drop', 18),
      h('span', null, g.todayDone ? 'Arrosée aujourd’hui, bravo.' : todo ? `Pas encore arrosée aujourd’hui : note ${todo}.` : 'Pas encore arrosée aujourd’hui.'));
    const fertInfo = h('p', { class: 'plant-fert-more', hidden: true }, `Chaque semaine parfaite (${FERTILIZER_EVERY} jours arrosés) t’en donne un, ${FERTILIZER_MAX} au plus. Un jour oublié ? Ta plante redescend d’un stade, et l’app te propose d’utiliser un engrais pour la sauver.`);
    const fert = h('div', { class: 'plant-fert' },
      h('div', { class: 'plant-fert-head' },
        h('b', null, `Engrais : ${g.fertilizer}`),
        h('button', { class: 'info-btn', 'aria-label': 'À quoi sert l’engrais ?', 'aria-expanded': 'false', onClick: (e) => {
          fertInfo.hidden = !fertInfo.hidden;
          e.currentTarget.setAttribute('aria-expanded', String(!fertInfo.hidden));
        } }, icon('info', 17)),
        fertilizerSlots(g.fertilizer)),
      h('p', { class: 'faint' }, g.nextFertilizer ? `Prochain dans ${daysLabel(g.nextFertilizer)} arrosé${g.nextFertilizer > 1 ? 's' : ''}.` : 'Réserve pleine.'),
      fertInfo);
    // Chute qu'un engrais peut encore rattraper : la proposition reste accessible ici.
    const comeback = rescue
      ? h('div', { class: 'plant-today rescue' }, icon('fertilizer', 18),
        h('span', null, 'Ta plante a reculé d’un stade. Un engrais peut encore la sauver.'),
        h('button', { class: 'btn small primary', onClick: () => { close(); rescue.open(); } }, `Utiliser ${rescue.used > 1 ? `${rescue.used} engrais` : 'l’engrais'}`))
      : g.comebackIn != null
        ? h('div', { class: 'plant-today comeback' }, icon('fertilizer', 18),
          h('span', null, `Retour en force : encore ${daysLabel(g.comebackIn)} arrosé${g.comebackIn > 1 ? 's' : ''} d’affilée et un engrais t’est offert.`))
        : null;
    const nextLife = PLANET_LIFE[g.index + 1];
    const planet = h('div', { class: 'plant-planet' },
      planetScene(g.index),
      h('div', { class: 'plant-planet-txt' },
        h('b', null, 'Ta planète'),
        h('span', null, `Aujourd’hui : ${PLANET_LIFE[g.index]}.`),
        nextLife ? h('span', { class: 'faint' }, `Quand ${g.stage.ta} deviendra ${g.next.une} : ${nextLife}.`) : ''));
    const actions = onRecap
      ? h('button', { class: 'btn block plant-recap-btn', onClick: () => { close(); onRecap(); } }, icon('calendar', 18), 'Bilan de la semaine')
      : null;
    const unlockLine = unlock
      ? h('div', { class: 'plant-unlock' }, h('span', { class: 'plant-unlock-emoji' }, unlock.emoji),
        h('span', null, h('b', null, `${unlock.name} `), unlock.left > 0 ? `se débloquent dans ${daysLabel(unlock.left)} arrosé${unlock.left > 1 ? 's' : ''}.` : 'se débloquent aujourd’hui.'))
      : null;
    const ladder = h('div', { class: 'plant-ladder' }, STAGES.map((s, i) => h('div', { class: `pl-step ${i < g.index ? 'past' : i === g.index ? 'now' : ''}` },
      h('span', { class: 'pl-icon' }, icon(`st-${s.id}`, 18)),
      h('span', { class: 'pl-name' }, s.name),
      h('span', { class: 'pl-when' }, s.min === 0 ? 'au départ' : s.min === 7 ? '7 jours' : s.min === 30 ? '1 mois' : s.min === 90 ? '3 mois' : s.min === 180 ? '6 mois' : '1 an'),
      i < g.index ? icon('check', 15, 'pl-ok') : '')));
    return [
      hero, nextBlock, today, comeback, unlockLine, actions, fert, planet,
      h('div', { class: 'section-title' }, 'Les étapes'), ladder,
      g.best > g.streak ? h('p', { class: 'faint plant-best' }, `Ton record : ${g.bestStage.name.toLowerCase()}, ${daysLabel(g.best)} de croissance.`) : null,
    ];
  }, { title: `Ta plante`, cls: 'plant-sheet' });
}

/** Nouveau stade atteint : petite fête. `onShare` : partager la nouvelle avec ses amis. */
export function celebrateStage(g, { onShare } = {}) {
  const prev = STAGES[Math.max(0, g.index - 1)];
  sheet((close) => [
    h('div', { class: 'plant-celebrate' },
      plantArt(g.stage.id, { size: 220, cls: 'grow-in' }),
      h('h2', null, `${prev.ta[0].toUpperCase()}${prev.ta.slice(1)} est ${prev.ta.startsWith('ta ') ? 'devenue' : 'devenu'} ${g.stage.une} !`),
      h('p', null, `${daysLabel(g.streak)} de croissance. ${g.next ? `Prochaine étape : ${g.next.name.toLowerCase()}, dans ${daysLabel(g.toNext)}.` : 'La vie est revenue sur ta planète 🌍'}`)),
    h('div', { class: 'sheet-actions' },
      onShare ? h('button', { class: 'btn', onClick: () => { close(); onShare(); } }, icon('share', 16), 'Partager') : null,
      h('button', { class: 'btn primary', onClick: close }, 'Continuer')),
  ], { title: 'Ta plante grandit', cls: 'plant-sheet' });
}

/**
 * Retour après un oubli : la plante a perdu un stade et un engrais peut la sauver.
 * offer : growth.rescueOffer() (worth = true) ; onUse / onSkip : décision. Fermer sans choisir ne décide rien
 * (la question reviendra à la prochaine ouverture de l'app, et reste dans la fiche de la plante).
 */
export function openRescue(offer, { onUse, onSkip } = {}) {
  const { before, after, pending, used } = offer;
  const first = pending[0];
  const from = stageOf(first.from);
  const now = before.stage;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const days = pending.filter((p) => !p.week).length;
  const weeks = pending.length - days;
  const what = pending.length === 1
    ? first.week
      ? 'Ta semaine s’est terminée sous ton minimum de séances'
      : `${relativeDay(first.day)}, ta plante n’a pas été arrosée`
    : weeks === 0 ? `${days} jours sans arrosage`
      : days === 0 ? `${weeks} semaines sous ton minimum de séances`
        : 'Des jours sans arrosage et une semaine sous ton minimum de séances';
  const fell = from.id === now.id
    ? `${cap(from.ta)} a perdu ses jours de croissance.`
    : `${cap(from.ta)} est ${from.ta.startsWith('ta ') ? 'redevenue' : 'redevenu'} ${now.une}.`;
  const label = used > 1 ? `Utiliser ${used} engrais` : 'Utiliser un engrais';
  const state = (g, sub) => h('div', { class: 'rescue-state' },
    h('span', { class: 'rescue-ic' }, icon(`st-${g.stage.id}`, 20)),
    h('b', null, g.stage.name), h('span', null, `${daysLabel(g.streak)}`), h('small', null, sub));
  sheet((close) => [
    h('div', { class: 'plant-celebrate rescue-head' },
      plantArt(now.id, { size: 150, cls: 'rescue-art' }),
      h('h2', null, 'Ta plante a reculé 🍂'),
      h('p', null, `${what}. ${fell}`)),
    h('div', { class: 'rescue-compare' },
      state(before, 'maintenant'),
      icon('chevron', 18, 'rescue-arrow'),
      state(after, used > 1 ? `avec ${used} engrais` : 'avec l’engrais')),
    h('div', { class: 'plant-fert' },
      h('div', { class: 'plant-fert-head' }, h('b', null, `Engrais : ${before.fertilizer}`), fertilizerSlots(before.fertilizer)),
      h('p', null, used < pending.length
        ? `Tu n’as pas assez d’engrais pour tout rattraper, mais ${after.stage.ta} retrouve ${daysLabel(after.streak)} de croissance.`
        : `${cap(after.stage.ta)} retrouve ${daysLabel(after.streak)} de croissance, comme si de rien n’était.`)),
    h('div', { class: 'sheet-actions' },
      h('button', { class: 'btn ghost', onClick: () => { close(); onSkip?.(); } }, 'Non, tant pis'),
      h('button', { class: 'btn primary', onClick: () => { close(); onUse?.(); } }, icon('fertilizer', 17), label)),
    h('p', { class: 'faint rescue-note' }, 'Si tu refuses, l’engrais reste en réserve pour un prochain oubli.'),
  ], { title: 'Utiliser un engrais ?', cls: 'plant-sheet' });
}

/**
 * Présentation de Grow (une fois) pour qui utilisait déjà l'app : la flamme devient une graine,
 * ses étapes et l'engrais. Sa série actuelle est reprise telle quelle.
 */
export function introduceGrow(g, { onDone } = {}) {
  sheet((close) => [
    h('div', { class: 'plant-celebrate' },
      plantArt(g.stage.id, { size: 190, cls: 'grow-in' }),
      h('h2', null, 'Ta flamme devient une graine'),
      h('p', null, 'L’app s’appelle maintenant Grow. Chaque journée réussie arrose ta plante 💧 et la fait pousser.'),
      g.streak ? h('p', { class: 'plant-intro-now' }, `Grâce à tes journées passées, c’est déjà ${g.stage.une} ${g.stage.emoji}`) : null),
    h('div', { class: 'plant-ladder compact' }, STAGES.map((st, i) => h('div', { class: `pl-step ${i < g.index ? 'past' : i === g.index ? 'now' : ''}` },
      h('span', { class: 'pl-icon' }, icon(`st-${st.id}`, 18)), h('span', { class: 'pl-name' }, st.name),
      h('span', { class: 'pl-when' }, ['au départ', '7 jours', '1 mois', '3 mois', '6 mois', '1 an'][i])))),
    h('div', { class: 'plant-fert' },
      h('div', { class: 'plant-fert-head' }, h('b', null, 'L’engrais 🌾'), fertilizerSlots(g.fertilizer)),
      h('p', null, `Chaque semaine parfaite t’en donne un (${FERTILIZER_MAX} au plus). Un jour oublié fait perdre un stade à la plante (un arbre-monde redevient un chêne) : l’app te propose alors d’utiliser un engrais pour la sauver.`)),
    h('button', { class: 'btn primary block', onClick: () => close() }, 'C’est parti'),
  ], { title: 'Nouveau : Grow', cls: 'plant-sheet', onClose: () => onDone?.() });
}
