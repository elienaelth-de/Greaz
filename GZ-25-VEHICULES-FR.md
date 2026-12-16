# GZ-25 — Associations des véhicules

Les demandes, rendez-vous, factures, entretiens et dépenses enregistrent le `vehicle_id` du véhicule sélectionné. Les formulaires proposent la saisie manuelle ou l’option « Sans véhicule associé » selon le dossier. Les sélecteurs distinguent deux véhicules identiques par leur plaque, leur couleur ou leur référence. Les modifications relisent le profil dans une transaction et conservent les données déjà enregistrées, notamment la photo et les entretiens déclarés. Retirer un véhicule du profil conserve les dossiers historiques et leurs libellés.

Dans l’admin local, sélectionner le véhicule dans **Répertoire clients → Dossier** permet d’ajouter un entretien, une facture ou une photo au véhicule voulu. Le panneau de production est maintenu séparément. Son adaptation et la vérification de ses règles Firestore restent nécessaires avant le déploiement.

## Simulation et sauvegarde

Utiliser un accès Firestore Admin au projet prévu. Avant toute application en production, prendre une sauvegarde Firestore et conserver le rapport dans un emplacement réservé aux opérations. Le rapport enregistre les identifiants techniques, les motifs de rapprochement et la valeur précédente de chaque champ à modifier. Il omet les VIN, plaques, coordonnées et notes.

Exemple sur l’émulateur local avec un nom de rapport libre.

```sh
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
node scripts/migrate-vehicle-links.cjs plan --project demo-greaz --report /tmp/greaz-gz25-plan.json
```

La simulation n’écrit aucun document Firestore. Un VIN unique ou une plaque concordant avec le libellé du véhicule permet une association automatique au sein du même profil. Un libellé seul peut aussi correspondre à un véhicule déjà retiré. Examiner les dossiers signalés et préparer, si leur identité est confirmée, un fichier JSON qui associe chaque chemin de document à son identifiant de véhicule vérifié. Les cas sans identifiant véhicule exploitable restent à examiner.

```json
{
  "service_history/exemple": "identifiant-vehicule-verifie"
}
```

Relancer `plan` avec `--reviews` et un nouveau chemin de rapport. Conserver le rapport exact utilisé pour l’application et le retour arrière.

## Appliquer et revenir en arrière

```sh
node scripts/migrate-vehicle-links.cjs apply --project demo-greaz --report /tmp/greaz-gz25-plan.json
node scripts/migrate-vehicle-links.cjs rollback --project demo-greaz --report /tmp/greaz-gz25-plan.json
```

Chaque application vérifie le propriétaire, la version du document et l’identité du véhicule. Une entrée de journal est créée dans la même transaction que le rattachement. Une nouvelle exécution reprend les dossiers inachevés et saute ceux déjà traités. Un retour arrière restaure le champ d’origine des lignes journalisées tant que le dossier appartient au même client et que son lien n’a pas changé. Les conflits sont signalés avec le code de sortie 2.

Le transfert historique sélectionne désormais les entretiens par identifiant. GZ-26 couvre le contrôle serveur et la reprise des transferts de propriété.
