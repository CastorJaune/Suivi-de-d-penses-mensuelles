# Mon budget

Application web statique en français, conçue pour GitHub Pages et les écrans mobiles. Les données restent dans le stockage local du navigateur.

## Première tranche

- Ajouter, modifier et supprimer des dépenses récurrentes mensuelles, trimestrielles, semestrielles ou annuelles.
- Lisser les dépenses sur le mois. Pour les dépenses communes, utiliser le partage 50/50 par défaut ou saisir votre part en euros ou en pourcentage.
- Ajouter, modifier et supprimer les revenus reçus pour un mois donné.
- Parcourir un calendrier mensuel avec les échéances récurrentes à leur date réelle.
- Afficher le reste disponible, le taux d’épargne potentiel, la part personnelle et commune, et les totaux par catégorie.
- Installer l’application comme PWA et servir les fichiers en cache pour un usage hors ligne après la première visite.

Le calendrier et les analyses graphiques sont disponibles. Les images des dépenses sont stockées dans IndexedDB sur cet appareil. La gestion des catégories personnalisées est prévue ensuite. Il n’y a pas d’export, d’import ni de synchronisation.

## Lancer localement

Ouvrir `index.html` fonctionne pour consulter l’interface, mais les fonctions PWA nécessitent un site servi en HTTPS ou en localhost. Pour un aperçu local, lancer un serveur statique dans ce dossier, par exemple `python -m http.server 8000`, puis ouvrir `http://localhost:8000`.

## Publier sur GitHub Pages

Dans les réglages du dépôt GitHub, ouvrir **Pages**, choisir **Deploy from a branch**, puis sélectionner la branche publiée et le dossier `/ (root)`. Les fichiers sont prêts à être servis depuis la racine du dépôt. GitHub Pages fournit le HTTPS nécessaire à l’installation PWA.

## Données et confidentialité

Les montants sont écrits par `app.js` dans `localStorage` sous la clé `mon-budget-data-v1`. Les images sont stockées localement dans IndexedDB. Elles ne sont pas envoyées par l’application vers un serveur. Ces données sont propres à ce navigateur et à cette adresse de site ; elles ne se synchronisent pas entre appareils. Effacer les données du site dans le navigateur les supprimera. Ne pas utiliser le navigateur privé pour des données que l’on souhaite conserver.

L’application utilise des polices système et ne charge pas de bibliothèque, police ou service externe.
