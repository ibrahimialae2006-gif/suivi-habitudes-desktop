# Suivi d'Habitudes — Application de Bureau Windows (Electron)

Application de bureau locale, calme et épurée (palette **bleu ciel**, interface 100 % en français) pour suivre vos habitudes jour après jour sans dépendre d'un navigateur ni d'un serveur distant.

## Fonctionnalités
- **Application autonome PC** (Electron) fonctionnant 100 % hors ligne.
- **Sauvegarde automatique locale** dans un fichier JSON (`habitudes-data.json` dans le dossier `AppData` de votre session Windows) + boutons **Exporter JSON** et **Importer JSON**.
- **Liste d'habitudes libre** : démarre vide par défaut, ajout et suppression à tout moment.
- **Grille mensuelle interactive** : sélection du mois et de l'année, cases à cocher quotidiennes, mise en évidence du jour actuel et des week-ends.
- **Courbe mensuelle dynamique (Chart.js)** et **statistiques mensuelles** recalculées instantanément (total accompli, taux global et par habitude, moyenne par jour, meilleur(s) jour(s), série actuelle et meilleure série).

## Prérequis sur Windows
1. Installez **Node.js (version LTS)** depuis https://nodejs.org (inclut `npm`).

## Installation et lancement en mode bureau
Ouvrez un terminal (PowerShell ou Invite de commandes) dans le dossier du projet, puis exécutez :

```powershell
npm install
npm start
```

## Créer l'installateur Windows (.exe) et la version portable
Pour générer une véritable application installable sur votre PC (avec raccourci Bureau et Menu Démarrer) ainsi qu'un exécutable portable :

```powershell
npm run build:win
```

Les fichiers générés se trouveront dans le dossier `dist/` :
- `Suivi d'Habitudes Setup 1.0.0.exe` : installateur Windows classique.
- `Suivi d'Habitudes 1.0.0.exe` : version portable autonome (à placer où vous voulez et lancer directement).

> Pour générer uniquement la version portable : `npm run build:portable`.
