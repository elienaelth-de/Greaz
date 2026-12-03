# GZ-41 — Affichage des données externes

Périmètre vérifié le 3 décembre 2026. Les essais de rendu utilisent des libellés fictifs. Les écritures d’avis de test ciblent uniquement le projet `demo-greaz` de l’émulateur.

| Surface | Champs et rendu contrôlés |
| --- | --- |
| Annuaire et carte | Noms, villes, rayons, biographies, services, types de véhicules et tarifs échappés dans les gabarits. La ville dominante d’un groupe de marqueurs est insérée en texte brut. Les certifications sont choisies parmi les niveaux prévus. Les couleurs des partenaires passent une validation hexadécimale. Les photos et liens passent un contrôle de protocole et d’identifiants dans l’URL. |
| Avis et rendez-vous | Auteurs, commentaires et dates d’avis insérés via `textContent`. Les étoiles utilisent une note numérique bornée. Le nom du professionnel dans les formulaires est échappé. Les préférences de rendez-vous sont copiées dans des champs de formulaire. |
| Mon espace et entretien | Coordonnées, libellés, rappels, dossiers et messages Greaz vérifiés aux points d’affichage. Les rappels et l’introduction du questionnaire échappent les libellés dynamiques. Le simulateur écrit la marque et le modèle en texte. Les factures utilisent les liens Web validés et les photos de véhicules sont limitées à HTTPS, avec une exception JPEG bornée pour le test local. |
| Notifications et transferts | Les alertes système utilisent un texte fixe et une destination interne vérifiée par le service worker. Les confirmations historiques de transfert affichent le nom et le véhicule en texte. L’identifiant du transfert passe par un gestionnaire JavaScript attaché au bouton. |
| Prix des stations | Les libellés restent du texte. Les liens d’itinéraire pointent vers une adresse Google Maps construite à partir de coordonnées numériques bornées. |

## Validation côté serveur

Les règles Firestore de test imposent les champs autorisés, une note entière de 1 à 5, un auteur de 80 caractères au maximum, un commentaire de 2 000 caractères au maximum et un horodatage serveur à la création. Les essais incluent la lecture d’un avis fictif avec chevrons, le rejet des champs non conformes et le rejet de la modification d’un professionnel par un visiteur. Le service de demandes conserve ses validations de contrat. Le répertoire en lecture seule garde sa liste de champs publics autorisés.

Les règles effectivement déployées et le panneau d’administration hébergé séparément restent à examiner avec accès à leurs sources. Le contrôle local ne confirme pas leur politique de modération ou leurs règles d’écriture. La vérification des en-têtes et la procédure de déploiement sont suivies dans [GZ-42](GZ-42-PROTECTIONS-FR.md).
