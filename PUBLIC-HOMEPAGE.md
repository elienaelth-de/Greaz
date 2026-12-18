# Accueil public et installation de Greaz

## Parcours

L’accueil en français présente le produit, les raccourcis, la carte, les tarifs d’énergie, l’installation, les abonnements, les partenaires et la FAQ. Le menu compact utilise une boîte de dialogue accessible au clavier. Les sections restent dans la page. Les liens vers la carte (#carte), le compte (#mon-espace), les soumissions, les outils et les pages légales réutilisent le routeur existant. Aucun nouveau compte ni paiement n’est créé par un clic sur une offre.

La carte conserve Leaflet et la recherche de garages. Les filtres permettent de chercher des stations et des bornes. La localisation demande une action explicite et la saisie d’une ville reste disponible en cas de refus. Un prix public ouvre la carte centrée sur la station quand ses coordonnées sont connues. Dans Mon espace, les liens de station continuent d’ouvrir Google Maps.

Le carrousel reprend les données du tableau de bord et accepte le balayage, les commandes manuelles et la pause. Il respecte la préférence de réduction des animations. Les relevés de plus de 24 heures portent la mention « À vérifier ». Les données locales sont marquées « Démo ». En production, les tarifs régionaux dépendent de Firestore (settings/market_prices) et les recherches à proximité des services Supabase existants. La couverture et la fraîcheur des données réelles restent à vérifier.

## Installation

Les vues publique et connectée partagent la détection de l’appareil. Le bouton lance l’invite native lorsqu’elle est disponible. Sinon, il affiche le guide Android, iPhone/iPad ou ordinateur. Sur iOS, le guide explique comment passer par Safari et ajouter Greaz à l’écran d’accueil. L’utilisateur peut choisir un autre guide. Le mode autonome et l’événement appinstalled mettent à jour les commandes. Un onglet ordinaire ne permet pas toujours de détecter une installation antérieure.

Le manifeste conserve l’identité, la portée et les icônes de l’application. Le service worker actualise les ressources publiques et conserve la page hors connexion. Les données privées ne sont pas disponibles hors ligne.

## Fichiers et composants

- `index.html`, `greaz-public.css` et `greaz-public.js` définissent la présentation, le menu, les interactions et les métadonnées. Ils réutilisent le logo, les icônes, les formulaires, le prix GREAZ_PRICE et les conditions existantes.
- `greaz-energy.js` relie les tarifs, les filtres et les marqueurs à la carte. `scripts/dev-server.cjs` autorise les nouveaux fichiers et expose les relevés de démonstration en local.
- `greaz-install.js`, `greaz-space.js`, `manifest.json` et `sw.js` gèrent l’installation partagée et le cache.
- `greaz-quebec.webp` et `greaz-quebec-mobile.webp` illustrent la bannière. `greaz-preview.webp` et `greaz-preview-mobile.webp` présentent le tableau de bord de démonstration. `greaz-share.jpg`, `robots.txt` et `sitemap.xml` complètent les métadonnées de partage, l’URL canonique et les données WebApplication. Le domaine retenu est https://greaz.inno-iot.ca. Pour la préproduction, configurer aussi X-Robots-Tag avec noindex côté serveur pour les robots sans JavaScript.
- Les tests couvrent l’environnement, l’installation et les données publiques dans `tests/environment.test.cjs`, `tests/installation.test.cjs` et `tests/public.test.cjs`. Les scénarios Chrome sont indiqués ci-dessous.

## Vérification locale

Avec les prérequis de [développement](DEVELOPMENT.md), Chrome et Playwright disponibles, démarrer les émulateurs et le serveur avec `npm run dev`. Dans un autre terminal, lancer le serveur de test PWA si le port 8000 est libre.

```sh
node -e "require('./scripts/dev-server.cjs').createServer({pwa:true}).listen(8000,'127.0.0.1')"
```

Ouvrir [l’accueil déconnecté](http://localhost:8000/) ou [le mode de test PWA](http://localhost:8000/?pwa-test=1). La session connectée redirige vers Mon espace. Exécuter les commandes suivantes dans un terminal distinct. Le dernier scénario nécessite les comptes de démonstration et GREAZ_DEMO_PASSWORD décrits dans [la documentation du tableau de bord](DASHBOARD.md).

```sh
npm test
npm run test:integration
export GREAZ_PORT=8000
node tests/public.e2e.cjs
node tests/install-browser.e2e.cjs
node tests/dashboard.e2e.cjs
```

- 145 tests unitaires et 19 tests d’intégration réussis.
- Accueil validé à 360, 390, 430, 768, 1024, 1280, 1440, 1920 et 2560 px. Les scénarios couvrent le menu, les formulaires d’accès, les conditions, le carrousel, la géolocalisation refusée, la recherche et le retour de la carte. Le marqueur Leaflet utilise une réponse de station simulée.
- Installation validée dans Chrome avec profils simulés, guide de secours, refus et événement d’installation simulé. Le contrôle de la page par le service worker, le cache public et le repli hors connexion ont été vérifiés dans le navigateur. Les installations natives sur appareils physiques et le rendu dans Safari et Firefox restent à vérifier.
- Les deux scénarios du tableau de bord, essence et électrique, ont réussi après rechargement des règles Firestore locales, y compris le kilométrage et la pièce jointe.
- Sur une ouverture locale dans Chrome à 1440 px, le LCP était de 788 ms et le CLS de 0,0012. Le navigateur a signalé 37 ressources et 648 800 octets transférés mesurables. Cette mesure isolée ne prédit pas les performances en production.

Les captures générées localement par le scénario public restent hors Git. Voir [ordinateur](output/home/guest-1440.png), [tablette](output/home/guest-768.png) et [mobile](output/home/guest-390.png). Le bandeau Firebase signale les émulateurs locaux.

## Choix par rapport à la maquette

La scène automobile québécoise est une illustration générée. Les aperçus proviennent du tableau de bord réel avec données de démonstration. « Découvrir Greaz » mène à cette présentation, faute de vidéo fournie. Les prix sont regroupés dans le carrousel pour laisser davantage de place à la carte et aux trois guides d’installation. La carte miniature est illustrative. La carte interactive charge les résultats à la demande. Seuls les tarifs, les langues et les liens disponibles dans le projet sont proposés. Aucune nouvelle intégration de paiement ou de boutique mobile n’a été ajoutée.
