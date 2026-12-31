# Arbre Généalogique Familial

**Version 1.6.1**

Application web professionnelle et interactive pour visualiser et gérer un arbre généalogique ascendant avec une interface moderne. Accès sécurisé par rôles (administrateur / visiteur).

## Fonctionnalités

### Visualisation
- Arbre généalogique interactif avec D3.js
- Nœuds rectangulaires avec bordures colorées (bleu/rose selon sexe)
- Zoom et navigation fluide (limites configurables 0.2x - 3x)
- Affichage de 2 à 6 générations
- Connexions visuelles entre parents et enfants
- Affichage des mariages avec dates (liens pointillés si plusieurs conjoints)
- Affichage des fratries

### Interface utilisateur
- Design moderne et responsive
- Mode sombre / clair
- Menu de navigation avec hamburger (mobile)
- Barre supérieure fixe avec contrôles
- Panneau latéral avec informations détaillées
- Quick View pour les documents
- Recherche universelle avec autocomplétion et insensibilité aux accents
- Effets d'animation et survol

### Authentification et rôles
- Deux accès par mot de passe : **administrateur** et **visiteur**
- Rôle **administrateur** : lecture + écriture + validation des liens ARK
- Rôle **visiteur** : lecture seule (éléments admin masqués via `readonly.css`)
- Mots de passe hashés bcrypt, session PHP avec cookie HttpOnly

### Gestion des données
- Base de données MySQL
- API REST PHP pour les opérations CRUD
- Système de backup de la base de données (SQL, JSON, CSV, GEDCOM)
- Gestion des documents et fichiers GEDCOM
- Table `liens_verification` pour la validation des permaliens ARK

### Pages
- **Arbre généalogique** — visualisation interactive
- **Ajouter/éditer une personne** — formulaire complet
- **Gestion des lieux** — lieux associés aux membres
- **Gestion des unions** — mariages multiples
- **Gestionnaire de documents** — notes, PDFs, photos
- **Statistiques** — analyse de la généalogie
- **Lien de parenté** — lien entre deux personnes (sang ou alliance), en phrases et en schéma
- **Permaliens** — consultation et validation des liens ARK (admin : édition + validation)
- **Backup** — sauvegarde et restauration de la base de données
- **Aide** — documentation utilisateur
- **Histoires & Anecdotes** — récits familiaux (lecture seule)
- **Convertisseur républicain** — conversion de dates

## Structure du projet

```
genealogie-famille/
├── index.html                      # Page principale - Arbre généalogique
├── add-person.html                 # Formulaire d'ajout/édition de personne
├── aide.html                       # Page d'aide utilisateur
├── backup-database.html            # Interface de backup base de données
├── convertisseur-republicain.html  # Convertisseur calendrier républicain
├── documents-manager.html          # Gestionnaire de documents
├── gestion-des-lieux.html          # Gestion des lieux
├── gestion_mariages_multiples.html # Gestion des unions multiples
├── histoires.html                  # Récits et histoires familiales
├── liens-documents.html            # Permaliens ARK (lecture/validation)
├── login.html                      # Page de connexion
├── parente.html                    # Lien de parenté entre deux personnes
├── statistics.html                 # Page de statistiques
├── .htaccess                       # Configuration Apache
├── README.md                       # Documentation
├── eslint.config.mjs               # Configuration ESLint (développement)
├── package.json                    # Outils de développement (+ package-lock.json)
│
├── menus/                          # Menus insérés dans les pages par js/menu-loader.js
│   ├── menu-navigation.html        # Menu navigation (admin)
│   └── menu-navigation-users.html  # Menu navigation (tous rôles)
│
├── admin/                          # Backend PHP
│   ├── api3.php                    # API principale pour les données
│   ├── api4.php                    # API pour les documents
│   ├── api-backup.php              # API de sauvegarde et restauration (admin)
│   ├── backups/.htaccess           # Bloque l'accès direct aux sauvegardes (non versionnées)
│   ├── api-liens.php               # API gestion des permaliens et vérification
│   ├── auth.php                    # Fonctions d'authentification et rôles
│   ├── login.php                   # Endpoint de connexion/déconnexion
│   ├── config.php                  # Configuration credentials (non versionné)
│   ├── config_serv.php             # Configuration serveur production (non versionné)
│   ├── config.example.php          # Template de configuration
│   ├── documents_membre.php        # Fichiers des documents à la suppression d'un membre
│   ├── famille_db.sql              # Structure de la base de données
│   ├── fichier.php                 # Sert les PDF et photos après contrôle d'accès
│   ├── generate-password.php       # Générateur de hashs bcrypt (première installation)
│   ├── mariage_manager.php         # Gestionnaire de mariages
│   └── .htaccess                   # Protection du dossier admin
│
├── js/                             # JavaScript modulaire
│   ├── auth.js                     # Gestion des rôles côté client
│   ├── burger.js                   # Menu hamburger mobile
│   ├── config.js                   # Configuration globale (dimensions, zoom)
│   ├── darkMode.js                 # Mode sombre/clair
│   ├── family-member.js            # Classe FamilyMember
│   ├── family-tree-app.js          # Application principale (arbre, liens, nœuds)
│   ├── helpers.js                  # Fonctions utilitaires
│   ├── init.js                     # Initialisation et événements
│   ├── menu-loader.js              # Chargeur de menu dynamique
│   ├── modal-system.js             # Système de modales (alert, confirm)
│   ├── parente.js                  # Calcul et affichage du lien de parenté
│   ├── person-quick-view.js        # Quick View des personnes
│   ├── photo-modal.js              # Modal photos
│   ├── search-engine.js            # Moteur de recherche
│   ├── tree-visualizer.js          # Visualisation D3.js (SVG, zoom)
│   └── ui-manager.js               # Gestionnaire d'interface
│
├── styles/                         # Feuilles de style CSS
│   ├── family-tree-styles.css      # Styles principaux et système de badges
│   ├── convertisseur-styles.css    # Styles convertisseur républicain
│   ├── modal-system.css            # Styles des modales
│   ├── person-quick-view.css       # Styles Quick View
│   └── readonly.css                # Masquage des éléments admin pour les visiteurs
│
└── uploads/                        # Documents et photos (non versionnés)
    └── .htaccess                   # Bloque l'accès direct aux fichiers
```

## Installation

### Prérequis

- Serveur web avec PHP en module (Apache recommandé — WampServer, XAMPP...)
- PHP 8.2 ou supérieur (testé en 8.4 et 8.5), avec les extensions `pdo_mysql`, `mbstring` et `fileinfo` (`zip` en plus pour la sauvegarde)
- MySQL 8.0 ou supérieur (ou MariaDB 10.6 ou supérieur)
- Navigateur web moderne

> ⚠️ Les protections des dossiers reposent sur des fichiers `.htaccess`, que seul Apache applique. Avec un autre serveur (Nginx, `php -S`...), bloquez vous-même l'accès à `uploads/` et `admin/backups/`.

### Configuration

1. **Télécharger la release**
   - Aller sur [github.com/zebruo/genealogie-famille/releases/latest](https://github.com/zebruo/genealogie-famille/releases/latest)
   - Télécharger l'archive ZIP, l'extraire et renommer le dossier obtenu en `genealogie-famille`

2. **Rendre le projet accessible via le serveur web**

   **Option A — Dossier public** : copier le dossier du projet dans le répertoire public du serveur (`htdocs`, `www`, `public_html`...). Le projet sera accessible à `http://localhost/genealogie-famille/`.

   **Option B — Virtual host** : déclarer un vhost dans `httpd-vhosts.conf` pointant vers le dossier du projet. Le projet sera accessible à `http://genealogie-famille/`.

3. **Créer la base de données et importer le schéma**
   - Ouvrir phpMyAdmin (ex. `http://localhost/phpmyadmin` avec WampServer, ou autre selon votre environnement)
   - Onglet **Bases de données** → créer `famille_db` (interclassement `utf8mb4_unicode_ci`)
   - Sélectionner la base `famille_db` → onglet **Importer** → importer le modèle `famille_db.sql` situé dans le dossier `admin` → **Exécuter**

4. **Configurer les credentials**
   - Renommer `admin/config.example.php` en `admin/config.php` (contient un mot de passe temporaire `admin`) et renseigner les informations de connexion à la base de données (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASS`)
   - Accéder à `http://genealogie-famille/login.html` et se connecter avec le mot de passe temporaire **`admin`** (valable pour les deux comptes)
   - Ouvrir `http://genealogie-famille/admin/generate-password.php` — l'outil est maintenant accessible
   - Saisir les vrais mots de passe (un pour le visiteur, un pour l'admin) → l'outil génère les deux hashs bcrypt
   - Copier le snippet affiché et le coller dans `config.php` en remplaçant les hashs temporaires
   - Se déconnecter et se reconnecter avec les vrais mots de passe — l'installation est terminée
   - ⚠️ Le mot de passe `admin` par défaut doit impérativement être remplacé avant toute mise en production

5. **Lancer l'application**
   - Accéder à `http://genealogie-famille/login.html` pour s'authentifier

> ⚠️ **Sauvegarde et restauration** (`backup-database.html`, réservé à l'administrateur) : restaurer un fichier SQL exécute tout ce qu'il contient, n'importez que vos propres sauvegardes. Les fichiers de `uploads/` ne sont pas inclus dans la sauvegarde. Si vous ne voulez pas de cette fonctionnalité, supprimez `admin/api-backup.php` : la page affichera un message d'indisponibilité.

### Formats de sauvegarde

- **SQL** et **JSON** : restaurent les tables sauvegardées à l'identique. SQL est le format à préférer.
- **GEDCOM** : format d'échange avec d'autres logiciels, pas une sauvegarde complète. Sa restauration remplace membres, mariages et relations, et perd les fratries, les dates affichées, les surnoms, les sources de naissance et de décès, les fins de mariage par décès, le statut « public » forcé et l'ordre des mariages
- **CSV** : consultation dans un tableur

## Utilisation

### Navigation dans l'arbre

- **Zoom** : molette de la souris ou pinch sur mobile
- **Pan** : cliquer-glisser pour déplacer l'arbre
- **Centrer** : bouton "Centrer" pour recentrer la vue

### Recherche

- Taper dans la barre de recherche pour trouver une personne
- Insensible aux accents ; chaque mot est cherché séparément, dans n'importe quel ordre (« jean emmanuel » trouve aussi « Jean-Emmanuel »)
- Même règle sur l'arbre, la gestion des personnes et le gestionnaire de documents
- Sur l'arbre : les 8 résultats les plus pertinents ; sélectionner un résultat centre l'arbre sur cette personne

### Informations détaillées

- Cliquer sur un nœud pour ouvrir le panneau latéral
- Affichage des dates, lieux, profession, notes
- Accès aux documents associés
- Navigation vers les parents et enfants
- Enfants listés avec accès direct à leur fiche *(non implémenté)*

### Permaliens (liens ARK)

- Page accessible à tous les utilisateurs connectés
- Les administrateurs peuvent éditer les liens (double-clic) et les valider (bouton ✓)
- La date de validation est visible directement dans le tableau

## Technologies utilisées

### Frontend
- HTML5, CSS3 (Flexbox, Grid, variables CSS)
- JavaScript ES6+ (architecture modulaire)
- D3.js v7.8.5 (visualisation)
- Font Awesome 6.4.0 (icônes)

### Backend
- PHP 8.2+ (testé en 8.4 et 8.5)
- MySQL 8.0+ / MariaDB 10.6+
- PDO pour les requêtes sécurisées
- API REST, sessions PHP

## Sécurité

- Credentials de base de données non versionnés (`.gitignore`)
- Redirection HTTPS permanente (301) et en-têtes de sécurité (HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy) dans le `.htaccess` racine
- Histoires servies par `admin/histoires.php` aux seules personnes connectées
- Mots de passe hashés avec `password_hash()` (bcrypt)
- Sessions PHP avec cookie HttpOnly/SameSite, et Secure en HTTPS
- Bibliothèques chargées depuis cdnjs avec contrôle d'intégrité (`integrity`)
- Requêtes préparées PDO contre les injections SQL
- Dossier `admin/` protégé par `.htaccess`
- Dossier `admin/backups/` protégé par `.htaccess` (accès direct aux dumps SQL bloqué)
- Dossier `uploads/` protégé par `.htaccess` : PDF et photos servis par `admin/fichier.php` (connexion et confidentialité vérifiées)
- Mode lecture seule pour les visiteurs (`readonly.css`)

### Confidentialité

- Sont masqués aux visiteurs les personnes vivantes nées il y a moins de 100 ans, ou décédées depuis moins de 10 ans, ainsi que leurs documents
- Exceptions : une personne rendue publique par l'administrateur, ou décédée avec une simple date d'affichage (sans date précise)
- Un document lié à plusieurs personnes reste visible si l'une d'elles est publique

### Suppression d'une personne

- Ses documents et leurs fichiers sont effacés définitivement (les sauvegardes SQL ne contiennent pas les fichiers)
- Un document partagé est conservé et passe à une autre personne liée

## Développement

Facultatif : l'application n'a besoin ni de Node.js ni d'étape de compilation.

- `npm install` puis `npm run lint` : vérification du JavaScript avec ESLint, y compris celui des pages HTML
- Un nom partagé entre plusieurs scripts doit être ajouté à la liste `partages` de `eslint.config.mjs`
- `npm run versionner` : après un changement de version dans `js/config.js`, ajoute `?v=<version>` aux scripts et feuilles de style des pages (les navigateurs rechargent alors les fichiers modifiés)
- `node_modules/`, `outils/`, `package.json`, `package-lock.json` et `eslint.config.mjs` ne sont pas à envoyer sur le serveur

## Historique des versions

- **v1.6.1** - Fiche : rubrique « Lien avec l'individu racine », phrases de parenté sans gras ; aide mise à jour (fiche, famille et documents, rôles dans les documents, lien de parenté, disposition des couples) et liens lisibles en mode sombre
- **v1.6.0** - Fiche : rubrique Parenté complète, avec le même calcul que la page Lien de parenté (tous les liens de sang et par alliance : belle-fille, gendre, grand-oncle…, termes aïeul, bisaïeul, trisaïeul), et schéma ouvert dans une fenêtre au-dessus de l'arbre ; arbre : quand une femme est au centre, son mari est à sa gauche et la fratrie à droite, comme les autres couples ; années des cartes plus discrètes
- **v1.5.0** - Documents : rôle de chaque personne liée (« Son acte », « Cité : père… », lien deviné à l'ajout et modifiable), personnes liées selon le vrai propriétaire du document ; famille (parents, frères et sœurs, conjoints, enfants par union) dans la fiche rapide et le gestionnaire de documents, avec clic sur un proche et « Retour à … » ; arbre : recentrage depuis une carte ; icône Lien de parenté retirée de la barre latérale
- **v1.4.0** - Nouvelle page « Lien de parenté » : liens de sang et par alliance entre deux personnes, en phrases et en schéma, depuis la barre de l'arbre ou les menus ; fiche avec événements en clair (« Le 16 septembre 1830 », lieu sur une ligne) ; « individu racine » à la place de « point de départ », fratries et mariages affichés par défaut ; redirection HTTPS et en-têtes de sécurité ; histoires réservées aux personnes connectées ; numéro de version sur les scripts et styles (`npm run versionner`) ; titres des onglets harmonisés ; corrections (tri par lettre, rôles époux/épouse à l'ajout d'un mariage)
- **v1.3.0** - Standard visuel commun à tout le site (palette de couleurs et de formes, encarts, boutons, badges, jour et nuit), page de connexion comprise ; arbre plus lisible (vue de départ, noms composés, fratries, dates, info-bulle, barre d'outils dans le bandeau du titre, « Centrer » cadre l'arbre dessiné) ; liens « Registre » vers les Archives de la Manche dans la fiche ; menus rangés dans `menus/`
- **v1.2.4** - Recherche : « Jean Emmanuel » est trouvé même séparé par un trait d'union ou un autre prénom, toutes les personnes trouvées sont affichées, règle commune à toutes les pages
- **v1.2.3** - Qualité du code PHP (remarques SonarQube, comportement inchangé) ; le numéro d'un document ajouté est correctement renvoyé
- **v1.2.2** - Correction importante : la restauration GEDCOM vidait la base sans rien importer ; restauration JSON réparée (dates à zéro) ; qualité du code de sauvegarde
- **v1.2.1** - Corrections de sécurité et de fiabilité signalées par SonarQube et ESLint, sauvegarde et restauration (`api-backup.php`) incluses dans le dépôt, contenu de la sauvegarde mieux indiqué, libellés des formulaires, halo sur le résultat du convertisseur
- **v1.2.0** - Documents et photos accessibles uniquement après connexion, règle de confidentialité unique, plus de fichiers orphelins ni de perte des documents partagés, correction du plantage de l'arbre quand les données arrivent avant le menu
- **v1.1.0** - Typage PHP 8.4, refonte de l'installation guidée, générateur de mots de passe (double compte visiteur/admin), sécurisation du dossier backups
- **v1.0.0** - Première version officielle : arbre D3.js, authentification admin/visiteur, permaliens ARK, backup, statistiques, aide

## Licence

Usage personnel — Tous droits réservés

## Auteur

Développé avec l'assistance de Claude (Anthropic)

---

**© 2026 - Généalogie familiale**

Créé avec soin pour préserver l'histoire familiale
