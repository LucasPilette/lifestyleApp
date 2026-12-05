# Notes pour Claude

- L'app s'appelle **Grow** (anciennement Eclipse). La « flamme » est devenue une graine qui pousse (`js/core/growth.js`,
  illustrations dans `js/components/plant.js`) ; dans le code et les données, les noms `flame` (critères, colonne
  `profiles.flame`) sont conservés pour la compatibilité, seuls les textes ont changé.
- Engrais : proposé, plus utilisé tout seul. `growth()` reçoit `rescues` (`meta.rescues`, clé = jour ou `w` + lundi) et
  `manualFrom` (`meta.rescueFrom`, avant : ancien fonctionnement automatique) ; un oubli sans décision compte comme une
  chute et figure dans `g.pending` ; `rescueOffer()` calcule la fenêtre « Utiliser un engrais ? ». Toujours passer par
  `growthOptions()` (`plant-state.js`) pour calculer la plante.
- Fin du repos : notification envoyée par le serveur (fonction `push`, events `rest` / `rest_cancel`, table
  `private.rest_timers`, tâche pg_cron `grow-repos` toutes les 5 s) ; `workout.js` la (re)programme et l'annule.

- Vocabulaire de l'interface : les rubriques de l'accueil (`widgets` dans le code et les données) s'appellent
  « objectifs » ; les objectifs à long terme (`objectives`, `goalList`, vue `goals.js`) s'appellent « cibles », dans
  l'onglet « Progression ». Ne jamais écrire « widget » dans un texte affiché.
- Rétention (voir README) : bilan de la semaine (`js/core/recap.js`, pur), déblocage progressif (`js/core/unlocks.js`,
  `meta.progressive` / `meta.unlocked`, seulement les comptes créés depuis), planète (`planetScene` dans `plant.js`),
  gouttes et arbre de groupe (`social.js`, tables `drops` / `waterings`), sauvegarde en ligne (`js/core/cloud.js`,
  compte sécurisé dans `meta.account`), statistiques anonymes (`trackOpen` / `ping`, désactivables : `settings.analytics`).
  Le serveur peut avoir un `schema.sql` plus ancien que l'app : chaque appel aux nouvelles fonctions SQL tolère leur absence.

- App web statique sans build ni dépendance (le dossier est synchronisé par OneDrive : ne pas ajouter de `node_modules`).
  Modules ES natifs, rendu DOM via `h()` dans `js/core/dom.js`. Interface et commentaires en français.
- Cible principale : iPhone, PWA installée (Safari standalone). Penser safe areas, champs ≥ 16px (sinon zoom iOS),
  pas de `navigator.vibrate` sur iOS, audio débloqué seulement après un geste utilisateur.
- Données : tout est chargé en mémoire au démarrage (`js/core/store.js`), écrit dans IndexedDB à chaque modification.
  Ne jamais casser la compatibilité des données existantes : migrer dans `initStore` si le modèle change.
- La logique pure (`js/core/training.js`, `metrics.js`, `date.js`, `format.js`) n'importe rien du DOM : la garder testable sous Node.
- Avant chaque commit destiné à être publié : `npm test` puis `npm run release` (met à jour `sw.js` et `js/version.js` ;
  sans ça les iPhones gardent l'ancienne version en cache).
- Dates : toujours des clés locales `YYYY-MM-DD` via `dateKey()`, jamais `toISOString()`.
- Thèmes (`data-theme` × `data-mode` sur `<html>`, voir fin de `css/app.css`) : pas de couleur claire/sombre en dur.
  Utiliser les jetons : `rgb(var(--hi) / a)` au lieu de `rgba(255,255,255,a)`, `var(--text-hi)` au lieu de `#fff` pour du
  texte sur fond de page, `var(--on-accent)` sur l'accent, `var(--mix-hi)` pour éclaircir un texte coloré. Vérifier en clair.
- Amis : Supabase via `js/core/supabase.js` (fetch, sans SDK). Tout changement de base passe par `supabase/schema.sql`
  (ré-exécutable) et doit garder les règles RLS. Notifications : fonction Edge `supabase/functions/push` (déployée à la main
  depuis le tableau de bord), qui décide des destinataires via `push_targets` ; l'app n'envoie que des événements.
  Coach IA : fonction Edge `supabase/functions/coach` (SDK Anthropic, sortie JSON contrainte) ; la réponse est toujours
  revalidée côté app par `programToTemplates` (`js/core/program.js`).
- Widgets : intégrés (`WIDGETS`) ou personnalisés (`settings.customWidgets`, valeurs dans `day.custom[id]`) ;
  toujours passer les widgets personnalisés à `cleanWidgets` / `dayChecklist` / `goalDef` (voir `js/core/prefs.js`).
- `el.append(...)` / `replaceChildren(...)` écrivent « null » en texte : passer `''`, pas `null` (contrairement à `h()`).
