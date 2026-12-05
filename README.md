# Grow

Compagnon quotidien pour iPhone : sommeil, nutrition, pas, routines et séances de musculation, avec une graine
à faire pousser. Chaque journée réussie l'arrose ; les jours d'affilée la font grandir jusqu'à l'arbre-monde.
(Anciennement « Eclipse » ; la clé de thème `eclipse-theme` et le format de sauvegarde sont conservés.)
Application web installable (PWA), hébergée gratuitement sur GitHub Pages, qui fonctionne hors-ligne.
**Les données restent sur le téléphone** (IndexedDB). Seule la partie Amis passe par un serveur (Supabase) :
prénom, code ami, messages, et — si l'utilisateur l'active — humeur du jour et date de la dernière séance.

## Fonctionnalités

- **Onboarding** (première ouverture), court : intro racontée (écran noir, « Bonjour. », le prénom, la planète
  endormie et la dernière graine), puis photo et prénom, thème, **jusqu'à 3 centres d'intérêt** (sport, alimentation, sommeil,
  bien-être, activité, santé, routines), les **objectifs du jour** proposés en fonction (à garder ou retirer), amis et
  notifications (avec un exemple de notification), et l'**e-mail** qui crée le compte (code reçu par e-mail, « Plus tard »
  possible). Tout se modifie ensuite dans le **Profil**.
- **Objectifs du jour** (appelés *widgets* dans le code) : sommeil, humeur, poids, nutrition, pas, entraînement, routines,
  et des modèles prêts à l'emploi : **Traitement** 💊 (une liste, un élément par médicament ou par prise), Eau, Méditation,
  Lecture. « Modifier » sous les objectifs : retirer, réordonner, choisir ce qui arrose la graine 💧 ; « Ajouter » :
  un objectif tout prêt ou le sien (liste à cocher, oui / non, émoji, chiffre, texte).
- **Sommeil personnalisable** : durée et / ou qualité, en émojis (comme l'humeur) ou en chiffres. Dans « Modifier »,
  le bouton de réglages de chaque objectif (sommeil, nutrition, pas, séances, routines, objectifs perso) change sa façon
  de se noter. La qualité des repas se note en chiffres (sans émoji).
- **Nutrition personnalisable** (à l'ajout, dans l'onboarding ou « Personnaliser ») : calories avec ou sans
  protéines, glucides, lipides au choix ; qualité des repas (note de 1 à 5) ; ou simple oui / non.
- **Goutte reçue** : un écran avec la goutte qui tombe sur sa plante et « Dire merci » ; aperçu de ce que reçoit
  un ami depuis son profil. **Aperçu de son propre profil** (Profil → Ce que voient mes amis). Dans le feed, la photo
  d'un auteur ouvre son profil, avec « Envoyer un message privé ».
- **Arrosage** : quand la journée est réussie, la graine attend son eau ; on l'arrose soi-même (arrosoir, gouttes, +1 jour).
  La croissance est comptée de toute façon. Au premier arrosage : partager sa plante ou inviter des amis.
- **Tutoriel** : 3 fenêtres (la graine, les objectifs, les modifier) ; chaque onglet s'explique à sa première ouverture.
- **Feed** (barre du bas) : ce que ses amis partagent (cartes ou messages), un « J'aime » ❤️ et des commentaires ; on y
  publie avec « + » ou en choisissant « Mon feed » au partage d'une carte (avec un message si on veut). Ses publications
  se modifient (⋯ → Modifier, « modifié » à côté de l'heure).
- **La graine** (`js/core/growth.js`) : une journée où tout ce qui l'arrose est fait = un jour arrosé 💧.
  Graine → pousse (7 jours de croissance) → arbuste (1 mois) → arbre (3 mois) → chêne (6 mois) → arbre-monde (1 an).
  Chaque semaine parfaite (7 jours arrosés) donne un **engrais** 🌾 (3 en réserve au plus). Un jour oublié, ou une
  semaine sous le minimum de séances, fait perdre un stade à la plante, qui repart du début de celui-ci (un arbre-monde
  redevient un chêne de 180 jours ; une pousse, une graine). Au retour dans l'app, une fenêtre propose d'**utiliser un
  engrais** pour rattraper l'oubli (avant / après affichés) ou de le garder ; sans réponse, la question revient à la
  prochaine ouverture et reste dans la fiche de la plante. Inutile (trop de jours oubliés d'affilée), elle n'est pas posée.
  Les oublis d'avant cette version gardent l'ancien fonctionnement (engrais utilisé tout seul). **Retour en force** : après une
  perte de stade, 3 jours arrosés d'affilée offrent un engrais. Fiche « Ta plante » au toucher de l'anneau, petite fête
  à chaque nouvelle étape.
- **La planète** : sous les widgets de l'accueil, l'horizon de la planète de l'histoire reprend vie au fil des stades
  (herbe, buissons et mare, arbres et nuages, forêt et oiseaux, atmosphère) ; perdre un stade en retire une part.
- **Bilan de la semaine** (`js/core/recap.js`) : jours arrosés (pastilles L→D), croissance de la plante, séances, records,
  moyennes (sommeil, pas, humeur, poids), engrais utilisés ; partageable en carte. S'ouvre le dimanche soir (notification
  à 19 h) ou au retour lundi / mardi, et depuis la fiche de la plante.
- **Déblocage progressif** (nouveaux comptes, `js/core/unlocks.js`) : les courbes après 3 jours arrosés, la progression
  (cibles) après 5, les groupes après 7 ; « Tout débloquer maintenant » dans la feuille d'un cadenas. Les installations existantes ont tout.
- **Discussions** : glisser une discussion vers la gauche pour la supprimer (de son côté seulement, après confirmation).
- **Streak à deux** 🌱 : une graine commune avec un ami (à planter depuis son profil), qui pousse chaque jour où les deux
  arrosent ; ses jours s'affichent à côté du nom de l'ami. **Profil d'un ami** (toucher son nom dans la discussion) :
  la streak à deux et ce qu'il a choisi de montrer (sa plante, ce qu'il a noté aujourd'hui pour certains objectifs,
  sa dernière séance, des cibles), rien par défaut
  (Profil → Ce que voient mes amis).
- **Gouttes** 💧 : un geste pour encourager un ami (ou un membre de groupe) à arroser sa plante, une par personne et par jour
  (notification « Camille t'envoie une goutte »).
- **Arbre de groupe** : il ne pousse que les jours où tous les membres ont arrosé leur plante (statut dans l'en-tête du
  groupe, détail et gouttes aux retardataires en touchant l'en-tête).
- **Compte sécurisé** (Paramètres → Mon compte) : ajouter son e-mail (code reçu par e-mail) ; sauvegarde en ligne
  automatique (compressée, au plus toutes les 10 minutes) ; sur un nouveau téléphone, « J'ai déjà un compte » au tout
  début de l'onboarding restaure la plante, les amis et les données.
- **Statistiques anonymes** (désactivables dans Paramètres → À propos) : jours d'ouverture et d'arrosage, onboardings
  commencés et terminés, jamais ce qui est noté. Tableau de bord réservé à l'administrateur (À propos → Statistiques de Grow).
- **Amis** : code ami à 6 chiffres, demandes d'ami, discussion, humeur, séances et journées parfaites partagées (si activé).
- **Discussions** : groupes d'amis (nom au choix, ajout de membres), cartes partagées (plante, objectif, record,
  séance terminée, valeurs du jour, graphique 7 / 30 jours) avec un message facultatif (le « + » joint la carte au
  message en cours ; « Partager » d'une séance a aussi son champ), émojis et réactions ; toucher son propre message
  puis ✏️ le modifie. « Voir plus » sur une séance, une séance type
  ou un programme partagés ouvre le détail, avec import dans ses propres séances. **Photo de profil** (onboarding ou profil).
- **Notifications** (iOS 16.4+, app installée) : messages, demandes d'ami, ami qui ne va pas fort, journée parfaite d'un ami.
- **Routines** : habitudes personnelles à cocher chaque jour (peuvent arroser la graine).
- **Widgets personnalisés** (bouton « + » de l'accueil) : liste à cocher, oui / non, émoji, chiffre (unité, objectif) ou texte,
  avec icône et couleur ; peuvent arroser la graine et servir d'objectifs (moyenne, dernière valeur, régularité).
- **Progression** (menu ☰, anciennement « Objectifs ») : les cibles à long terme, tirées des objectifs du jour (sommeil visé,
  pas, séances par semaine, poids, objectifs chiffrés) tant qu'elles n'ont pas été réglées à la main ; d'autres
  s'ajoutent avec « + » (moyenne, régularité, 1RM).
- **Barre du bas** : Amis, S'entraîner (si l'entraînement est suivi), Feed. L'historique des séances n'apparaît dans le menu
  qu'avec l'objectif Entraînement.
- **Coach IA** : programme de musculation créé par Claude d'après un questionnaire (séances, objectif, durée, niveau, matériel).
- **Rappel du soir** (notification) quand la graine n'est pas encore arrosée : « Ta pousse a soif 💧 ».
- **Accueil** épuré (verre dépoli, tient sur un écran) : date centrée, « Bonjour Lucas » et un message selon
  la journée, la plante (stade et jours de croissance) au centre de l'anneau. Rubriques repliables (titre coloré + résumé) : sommeil
  (durée, qualité /5), humeur (5 émojis + note), poids (rappel tous les 3 jours), nutrition, pas, entraînement.
  L'icône de courbe d'une rubrique ouverte mène à son suivi. Flèches pour corriger les jours passés.
- **Jour arrosé** : les rubriques choisies pour arroser la graine sont faites (par défaut sommeil, nutrition et humeur). L'anneau du jour
  montre ces saisies (rouge) et les séances de la semaine (or). Une semaine terminée avec moins de 3 séances
  (réglable) fait perdre un stade à la plante, sauf engrais ; les jours de repos ne pénalisent pas.
- **S'entraîner** : choix de la séance (la suivante du programme est suggérée), puis accompagnement :
  - chrono de séance, écran maintenu allumé ;
  - charges et reps proposées d'après la dernière fois (même séance en priorité), puis d'après tes premières séries ;
  - glisser une série vers la gauche la supprime (avec « Annuler ») ;
  - double progression : « ↑ passe à 102,5 kg » quand toutes les séries ont atteint le haut de la fourchette ;
  - une série d'échauffement au début de la séance (≈ 60 % de la charge du jour) ;
  - minuteur de repos automatique (bips 3-2-1, son et flash en fin de repos, ±15 s) ; **notification de fin de repos**
    quand l'iPhone est verrouillé ou dans une autre app (envoyée par le serveur, à quelques secondes près ; annulée si
    l'app est à l'écran à la fin), réglable dans Paramètres → Entraînement ;
  - supersets (A1 → B1 → repos → A2…), alternatives d'exercices (presse / hack squat…) ;
  - bilan de fin : durée, volume, records battus.
- **Historique** : séances (modifiables après coup) et progression par exercice (1RM estimé, charge max…). En corrigeant
  une séance, une série dont on a tapé la charge ou les reps compte même sans ✓ ; une séance ajoutée après coup sans
  séries est signalée (« Séries à saisir », et sur la fiche de l'exercice avec « Compléter »).
- **Éditeur de séances** : séries, fourchettes de reps, groupes (lourd / léger), repos, supersets, alternatives.
- **Sauvegarde** : en ligne avec un compte sécurisé, ou export/import d'un fichier JSON (Fichiers, iCloud Drive…).

## Installer sur l'iPhone

1. Ouvrir l'adresse GitHub Pages de l'app dans **Safari**.
2. Toucher **Partager** puis **Sur l'écran d'accueil**.
3. Toujours utiliser l'app depuis l'icône : sur iOS, les données de Safari et celles de l'app installée sont séparées.

Pense à exporter une sauvegarde de temps en temps (Réglages → Exporter une sauvegarde).

## Serveur des amis (Supabase)

1. Créer un projet sur supabase.com.
2. **Authentication → Sign In / Providers** : activer **Allow anonymous sign-ins** (chaque utilisateur reçoit un
   compte sans e-mail ; son code ami y est rattaché).
3. **SQL Editor → New query** : coller le contenu de `supabase/schema.sql` puis **Run** (ré-exécutable sans risque).
4. Mettre l'URL du projet et la clé *publishable* dans `js/config.js` (jamais la clé secrète / service_role).
5. **Notifications** : Edge Functions → *Deploy a new function* → *Via Editor*, nom **`push`**, coller
   `supabase/functions/push/index.ts`, **désactiver la vérification JWT** (la fonction vérifie elle-même l'utilisateur),
   puis *Deploy*. Les clés VAPID sont créées au premier appel et gardées dans la base : aucun secret à configurer.
   Les rappels du soir sont envoyés par la tâche planifiée `eclipse-rappels` (pg_cron, créée par `schema.sql`), les fins
   de repos par `grow-repos` (toutes les 5 secondes, elle n'appelle la fonction que si un repos se termine ;
   `grow-menage-cron` vide chaque nuit le journal des tâches de plus de 2 jours).
6. **Coach IA** : même procédure pour la fonction **`coach`** (`supabase/functions/coach/index.ts`, vérification JWT
   désactivée), puis Edge Functions → *Secrets* : ajouter **`ANTHROPIC_API_KEY`** (clé créée sur console.anthropic.com).
   Limite : 5 programmes par utilisateur et par jour.
7. **Compte sécurisé par e-mail** :
   - **Authentication → Emails → Templates** : dans **Magic Link** et **Change Email Address**, mettre le code
     `{{ .Token }}` dans le message (ex. « Ton code Grow : {{ .Token }} ») : l'app demande le code, pas le lien
     (sur iPhone, un lien s'ouvrirait dans Safari et non dans l'app installée).
   - **Authentication → Emails → SMTP Settings** : brancher un service d'envoi (Brevo, Resend…). Sans lui, Supabase
     n'envoie les e-mails qu'aux membres du projet, quelques-uns par heure.
8. **Tableau de bord des statistiques** : dans SQL Editor, avec ton code ami à 6 chiffres :
   `insert into private.app_admins select id from public.profiles where code = '123456' on conflict do nothing;`
   puis Paramètres → À propos → Statistiques de Grow.

Les règles de sécurité (RLS) limitent chacun à son profil, ses liens d'amitié, ses messages et sa sauvegarde en ligne
(réservée aux comptes sécurisés). Les jours arrosés ne sont visibles des autres membres d'un groupe qu'à travers l'arbre commun.

## Développement

Aucune dépendance ni étape de build : HTML, CSS et modules JavaScript natifs.

```sh
npm run dev       # serveur local sur http://localhost:8080
npm test          # tests de la logique (progression, repos, statistiques…)
npm run release   # à lancer avant chaque commit publié : version + liste du cache hors-ligne
```

Structure :

```
index.html, manifest.webmanifest, sw.js   point d'entrée, manifeste PWA, service worker
css/app.css                               styles (4 thèmes × clair/sombre, via variables)
js/main.js                                démarrage et routes
js/core/                                  stockage, dates, formats, logique d'entraînement, statistiques, UI
js/components/                            graphiques, éditeur de séries, sélecteur d'exercices
js/views/                                 écrans
js/config.js                              adresse et clé publique du serveur Supabase
supabase/schema.sql                       tables, règles de sécurité et fonctions du serveur des amis
supabase/functions/push/index.ts          fonction Edge d'envoi des notifications (Web Push, sans dépendance) et rappels du soir
supabase/functions/coach/index.ts         fonction Edge du coach IA (Claude, SDK Anthropic)
js/data/seed.js                           exercices et séances initiales
tools/                                    release, icônes, serveur local
tests/                                    tests unitaires (node --test)
```
