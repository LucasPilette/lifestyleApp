// Déblocage progressif (comptes créés depuis cette version) : les courbes, les objectifs et les groupes arrivent
// au fil des jours arrosés, pour ne pas tout montrer d'un coup. Les installations existantes ont tout d'office ;
// une fonction débloquée ne se reverrouille jamais. Pur : testable sous Node.

export const UNLOCKS = [
  { id: 'charts', at: 3, emoji: '📈', name: 'Les courbes', hint: 'Touche l’icône de courbe d’un objectif.', text: 'Touche l’icône de courbe d’un objectif pour voir ton évolution jour après jour.' },
  { id: 'goals', at: 5, emoji: '🏆', name: 'Les cibles', hint: 'Menu ☰ → Progression.', text: 'Fixe-toi des cibles à long terme (poids visé, moyenne de sommeil, charges…) et suis ta progression (menu ☰ → Progression).' },
  { id: 'groups', at: 7, emoji: '👥', name: 'Les groupes', hint: 'Bouton « Groupe » dans Amis.', text: 'Crée un groupe avec tes amis : une discussion à plusieurs et un arbre commun, qui ne pousse que les jours où tout le monde arrose.' },
];

export const unlockDef = (id) => UNLOCKS.find((u) => u.id === id) || null;

/** meta.progressive : compte au déblocage progressif ; meta.unlocked : ids déjà débloqués. */
export function isUnlockedIn(meta, id) {
  return !meta?.progressive || (meta.unlocked || []).includes(id);
}

/** Fonctions qui se débloquent maintenant, d'après le nombre total de jours arrosés. */
export function newUnlocks(meta, wateredDays) {
  if (!meta?.progressive) return [];
  const have = new Set(meta.unlocked || []);
  return UNLOCKS.filter((u) => !have.has(u.id) && wateredDays >= u.at);
}

/** Prochaine fonction à débloquer (null si tout est débloqué). */
export function nextUnlock(meta) {
  if (!meta?.progressive) return null;
  const have = new Set(meta.unlocked || []);
  return UNLOCKS.find((u) => !have.has(u.id)) || null;
}
