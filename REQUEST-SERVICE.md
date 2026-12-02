# Opération serveur locale des demandes Greaz

GZ-06 — Version locale du 24 novembre 2026. Le service utilise le
[contrat GZ-05](REQUEST-CONTRACT.md) pour enregistrer une demande et sa preuve
de reprise dans une transaction Firestore. Il prépare les notifications et
crédite les points de soumission admissibles dans l’émulateur.

## Périmètre disponible

- `server/request-service.cjs` : validation, transaction, admissibilité locale,
  quotas, références et création des effets à traiter.
- `server/local-store.cjs` : adaptateur Firebase Admin limité au projet
  `demo-greaz` et aux destinations d'émulateur `127.0.0.1`.
- `server/local-request-api.cjs` : session visiteur signée, vérification du jeton
  Auth et endpoints HTTP sur le serveur de développement.

Le service refuse `NODE_ENV=production`, un autre projet ou une adresse
d'émulateur hors loopback. Le formulaire court de l’accueil (GZ-07) utilise cette
opération en local. Le changement d'hébergement, le déploiement des fonctions et la
fermeture des anciennes écritures ne sont pas effectués ici.

## API locale

| Route | Usage |
| --- | --- |
| `GET /__test/request-session` | Établir une session visiteur avant le premier envoi ; retourne `{ready: true, environment: local}` |
| `POST /__test/requests` | Envoyer uniquement le corps v1 défini dans GZ-05, avec `Content-Type: application/json` et l'origine locale exacte |

Pour un visiteur, le cookie signé `greaz_test_session` est HttpOnly, SameSite
Strict, limité à `/__test/` et expire après huit heures. Sa clé locale reste dans
`tmp/greaz-request-service.key`, créé avec des permissions 0600 et ignoré par Git.
La suppression de cette clé invalide les sessions et change les clés de reprise ;
ne pas la supprimer au milieu d'un essai de reprise.

Pour un compte, fournir `Authorization: Bearer <jeton de l'émulateur Auth>`.
Le serveur vérifie le jeton et sa révocation avant de choisir l'UID. Un jeton
fourni mais invalide provoque une erreur 401, sans repli vers le visiteur.

Les clés des sessions, UID et identifiants d'envoi sont combinés par HMAC côté
serveur. Ni les coordonnées ni la référence publique ne déterminent la propriété
du dossier ou son droit à la première demande gratuite.

### Réponse après enregistrement

Un premier enregistrement retourne HTTP 201 ; une reprise reconnue retourne
HTTP 200 avec le même corps :

```json
{
  "request": {
    "request_id": "identifiant-interne",
    "public_reference": "GZ-REFERENCE0001",
    "state": "received",
    "label": "Demande reçue",
    "missing": [],
    "contact": { "channel": "email", "masked_value": "c***@***" },
    "appointment_state": "none"
  }
}
```

Ce corps est un accusé de soumission. Les changements ultérieurs d'admissibilité
ou de rendez-vous devront être lus via un suivi autorisé ; rejouer un accusé ne
recalcule pas l'adhésion. Aucun endpoint public de lecture par référence n'est
créé.

### Erreurs

| HTTP | Code | Action du client |
| --- | --- | --- |
| 400 | `INVALID_JSON`, `REQUEST_INTERRUPTED` | Corriger ou reprendre l'envoi sans changer son identifiant logique |
| 401 | `AUTH_REQUIRED` | Restaurer la session du compte ; ne pas convertir silencieusement en demande visiteur |
| 403 | `ORIGIN_REJECTED`, `VEHICLE_NOT_AUTHORIZED` | Ne pas répéter sans corriger le contexte |
| 405 | `METHOD_NOT_ALLOWED` | Utiliser la méthode et la route documentées |
| 409 | `IDEMPOTENCY_CONFLICT` | L'identifiant existe avec un autre contenu ; conserver l'accusé initial et demander une action explicite avant un nouvel envoi |
| 413 | `PAYLOAD_TOO_LARGE` | Réduire le corps, limité à 16 384 octets |
| 415 | `JSON_REQUIRED` | Envoyer du JSON |
| 422 | `VALIDATION_FAILED`, `PROFESSIONAL_UNAVAILABLE` | Corriger le champ fixe indiqué ou choisir un professionnel disponible |
| 428 | `SESSION_REQUIRED` | Établir une session avant le premier envoi visiteur |
| 429 | `RATE_LIMITED` | Respecter `Retry-After: 60`, sans générer un nouvel identifiant de reprise |
| 500 | `INVALID_CONTEXT` | Erreur du contexte produit par le serveur ; investigation technique nécessaire |
| 503 | `STORE_UNAVAILABLE`, `SERVICE_UNAVAILABLE` | Conserver le corps et l'identifiant ; l'issue peut être inconnue, reprendre avec les mêmes valeurs |

Les erreurs ne renvoient pas le texte brut du SDK, la coordonnée, le jeton ou le
contenu du besoin. Aucun message d'échec ne prétend que le dossier est reçu.

## Transaction et dédoublonnage

Le navigateur doit créer un UUID `submission_id` une seule fois pour l'envoi
logique, puis conserver le même corps pour une reprise. Le serveur normalise le
corps, calcule une empreinte privée et recherche la réception dans le contexte
authentifié ou visiteur correspondant.

Si une réception existe, le même contenu restitue son accusé ; un contenu
différent retourne 409. Sinon, la transaction lit les droits, compteurs et
autorisations puis écrit ensemble :

| Collection privée | Contenu |
| --- | --- |
| `requests_v1` | Dossier normalisé, identité vérifiée et état exact |
| `request_submissions` | Empreinte et accusé de reprise liés au contexte serveur |
| `request_public_refs` | Index d'unicité de la référence affichée |
| `request_ledgers` | Droit gratuit consommé selon la politique de démonstration |
| `request_limits` | Compteurs par contexte et global, par minute |
| `request_outbox` | Un effet de notification administrative et, si applicable, un effet de récompense, avec clés stables |

Une demande admissible d’un membre actif connecté crédite 10 points dans le
solde existant. Le dossier, l’inscription du crédit et le solde sont modifiés
dans la même transaction. L’ouverture de la liste récente, l’actualisation
d’un dossier ou une reprise de l’envoi peuvent traiter une récompense déjà
en attente. Un crédit confirmé est affiché sur le reçu. Ces opérations ne
déclenchent aucun nouvel envoi ni double crédit.

Un effet déjà marqué en échec ne disparaît pas lorsqu'un client rejoue sa
soumission. La livraison de l'effet doit utiliser sa clé d'idempotence. Le worker
de livraison des notifications reste à réaliser ; une panne
après acceptation par un fournisseur exige une preuve de déduplication chez ce
fournisseur ou une procédure de réconciliation. La création unique d'un effet
ne démontre pas à elle seule une livraison externe exactement une fois.

Le contexte de reprise ne change pas silencieusement après connexion ou
changement de compte. Le passage visiteur-compte et la reprise sur un autre
appareil nécessitent le rattachement prouvé de GZ-11, sans déduction sur courriel
ou téléphone.

## Politique de démonstration

La version `demo-session-v1-not-for-production` sert uniquement aux essais :
une première demande gratuite par session visiteur signée, puis attente
d'adhésion. Pour un compte, l'admissibilité reste inconnue tant qu'un document
privé `request_entitlements` ne fournit pas un état vérifié. Le booléen `membre`
du profil client n'est pas utilisé.

Un abonnement de test est actif si le document privé déclare `verified: true`,
`active: true` et une date `active_until` future. Un registre ou droit mal formé
laisse le dossier en vérification, sans inventer de droit gratuit ni remplacer le
registre corrompu. Les documents de droits et de rattachement véhicule sont
préparés exclusivement par un outil serveur ; les fixtures d'intégration le font
avec Firebase Admin dans l'émulateur.

Cette règle ne tranche pas l'unité commerciale d'un « client » anonyme,
l'annulation, le rétablissement d'un droit ou le décompte entre appareils. Elle
ne permet pas de porter directement les quotas de démonstration en production.

## Contrôles disponibles

- Cinq nouveaux dossiers par contexte et par minute, cent au total par minute,
  vérifiés dans la même transaction. Une reprise reconnue ne consomme pas un
  nouveau quota de création.
- Cent vingt appels HTTP par minute par processus local, y compris les appels
  invalides et les reprises. Ce compteur n'est pas une protection distribuée de
  production.
- Corps limité à 16 Ko même sans `Content-Length`, champs strictement autorisés
  par GZ-05 et vérification de l'origine locale. L'origine n'est pas une preuve
  d'identité.
- Un `vehicle_id` exige un compte authentifié. La transaction vérifie que le
  véhicule figure toujours dans le profil de ce compte. Le dossier conserve
  les valeurs confirmées dans la demande, indépendamment des modifications du
  profil. Un professionnel sélectionné exige un enregistrement actif dans
  `request_professionals`.
- Les règles de test refusent aux clients la lecture, l'énumération et l'écriture
  de toutes les collections de cette opération. Les autres collections restent
  celles du banc de test GZ-02 ; ces règles ne sont pas des règles de production.

## Essayer localement

Suivre [DEVELOPMENT.md](DEVELOPMENT.md), puis démarrer les émulateurs et le serveur
avec Node 22 ou supérieur et Java 21 ou supérieur. Aucune création de compte
n'est nécessaire pour un essai visiteur.

```sh
npm run emulators
```

Dans un autre terminal :

```sh
npm run dev
curl -b tmp/greaz-session.cookies -c tmp/greaz-session.cookies http://127.0.0.1:4173/__test/request-session
```

Préparer un corps fictif depuis le premier exemple, en conservant le fichier
pour les reprises :

```sh
node -e "const fs=require('node:fs');const b=require('./test-support/request-examples.json')[0].submission;b.submission_id=require('node:crypto').randomUUID();fs.writeFileSync('tmp/greaz-submission.json',JSON.stringify(b));"
curl -b tmp/greaz-session.cookies -H 'Origin: http://127.0.0.1:4173' -H 'Content-Type: application/json' --data-binary @tmp/greaz-submission.json http://127.0.0.1:4173/__test/requests
```

Rejouer le même `curl` retourne le même dossier. Ne pas régénérer le fichier pour
une reprise. La session et le corps fictif restent dans `tmp/`, ignoré par Git.

## Validation et conditions de clôture

`npm test` couvre les reprises, les conflits de contenu, l'isolation des comptes,
les quotas, l'admissibilité et le contrat HTTP. `npm run test:integration` couvre
la concurrence réelle dans Firestore Emulator, l'identité Auth et les refus des
écritures directes sur les collections protégées.

Résultat local au 24 novembre 2026 : **40 tests et 2 tests d'intégration réussis**,
dont concurrence sur un même identifiant, concurrence sur le droit gratuit,
reprise avec effet marqué en échec, identité Auth vérifiée et neuf collections
protégées contre les écritures client. Vérifications syntaxiques et
`git diff --check` réussies. Aucun appel de livraison ou de récompense réel n'a
été exécuté.

GZ-06 reste **En cours** dans Kellasi. Avant clôture : arrêter les modalités
commerciales de GZ-03 ; obtenir les fonctions Supabase, les règles et le code
administratif déployés ; décider le raccordement approprié ; tester le worker
et la déduplication des livraisons/récompenses ; raccorder les formulaires puis
fermer les anciennes écritures qui permettraient de contourner l'opération.
Définir également les limites distribuées, la conservation et la purge des
dossiers, sessions, droits et reçus de reprise, puis vérifier le retour arrière.

Références techniques : [transactions Firestore](https://firebase.google.com/docs/firestore/manage-data/transactions)
et [connexion Admin à l'émulateur](https://firebase.google.com/docs/emulator-suite/connect_firestore).
