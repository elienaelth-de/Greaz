# GZ-23 — Chargement initial sur mobile

Mesure locale du 2 décembre 2026. La référence est le commit `71e47b8`. Le scénario démarre sur l’accueil visiteur, ouvre « Décris ton problème » et saisit « Le volant vibre quand je freine. » dans le formulaire court. La description complète a été retrouvée dans le champ pour chacun des six parcours.

## Conditions

Chromium 158 en mode sans interface, fenêtre mobile de 390 × 844 pixels, densité 2× et processeur ralenti 4×. Le réseau est limité à 1,6 Mbit/s en réception, 0,75 Mbit/s en émission, avec 150 ms de latence. Les fichiers locaux sont servis en gzip. Les ressources CDN utilisent leurs réponses ordinaires. Les deux variantes partagent les mêmes émulateurs et la même réponse de répertoire, composée d’un garage fictif. Chaque mesure utilise un nouveau contexte navigateur sans cache et l’ordre avant/après est alterné. Trois passages par variante.

Les requêtes sont comptées au premier rendu de contenu ou à la fin du chargement initial et de la résolution Auth, selon l’événement le plus tardif. Les octets sont ceux des requêtes déjà terminées à cet instant, selon Chromium DevTools Protocol. La durée de saisie est mesurée depuis le début de la navigation jusqu’au dernier caractère tapé par le scénario automatisé.

| Indicateur, médiane des trois passages | Avant | Après |
| --- | ---: | ---: |
| Premier rendu de contenu (FCP) | 1,088 s | 0,992 s |
| Fin de `DOMContentLoaded` | 3,137 s | 2,731 s |
| Requêtes démarrées à l’arrivée | 40 | 26 |
| Octets des requêtes terminées à l’arrivée | 525 215 | 450 235 |
| HTML compressé | 165 529 octets | 165 980 octets |
| Arrivée jusqu’à la fin de la saisie | 4,258 s | 3,723 s |

Ces résultats décrivent le profil mobile simulé et le formulaire court en local. Les temps observés dépendent des réponses des CDN et ne constituent pas une mesure terrain, une mesure du formulaire de production ou un indicateur de conversion.

## Déclencheurs et solutions de repli

- Leaflet, ses styles et le regroupement des marqueurs sont chargés à l’ouverture de la carte. Le répertoire se charge en parallèle. En cas de panne de Leaflet, la liste reste utilisable et propose de réessayer la carte.
- Les notes de la liste se chargent à l’approche de leur carte. Les notes d’une fiche et les liens directs d’avis continuent à s’ouvrir à la demande.
- Les prix de référence du carburant et de la recharge se chargent à l’approche de la section dans Mon espace. Les prix à proximité restent accessibles par leur bouton.
- EmailJS est chargé au premier envoi de notification sur le parcours historique, après l’enregistrement. Le mode local garde son service simulé. Le formulaire principal ne dépend pas de ce SDK, de la carte ou du répertoire.

### Vérifications

Vérifier `#carte`, un lien `?garage=<identifiant>` et la saisie depuis l’accueil. Bloquer le script Leaflet pour vérifier le passage en liste, puis débloquer le script et utiliser « Réessayer la carte ». Simuler un HTTP 502 sur l’API du répertoire et vérifier le bouton « Réessayer le répertoire ». Les tests unitaires couvrent aussi la déduplication et la reprise du chargement des scripts et l’observation des éléments hors écran.
