# Salesforce test automation – LYCS

Tests Playwright de non-régression (TNR) sur la sandbox Salesforce **LycsTA**, application **Console de vente** :
création de pistes, progression du statut des pistes, conversion en opportunité, clôture gagnée ou perdue.

Sandbox : `https://lycssas--lycsta.sandbox.lightning.force.com`

---

## 1. Structure du projet

```
Salesforce test automation/
├── playwright.config.ts          # projets « setup » (connexion) et « chromium » (tests)
├── playwright/.auth/
│   └── salesforce.json           # session Salesforce enregistrée (créée par auth.setup.ts, à ne pas committer)
├── test-data/
│   └── opportunities.json        # opportunités créées par les conversions (écrit par les tests)
└── tests/
    ├── auth.setup.ts             # connexion à Salesforce
    ├── create-leads.spec.ts      # création des pistes à partir du CSV
    ├── leads.csv                 # jeu de données : 20 pistes
    ├── lead-status.spec.ts       # statut des pistes : Out et conversion
    └── opportunity.spec.ts       # clôture des opportunités : gagnée et perdue
```

---

## 2. Installation (une seule fois)

Prérequis : Node.js 18 ou plus récent (`node -v`).

```bash
npm install
npx playwright install chromium
```

À ajouter dans `.gitignore` :

```
playwright/.auth/
test-data/
test-results/
playwright-report/
```

---

## 3. Première authentification

La connexion est gérée par le projet **setup** (`tests/auth.setup.ts`). Il ouvre Salesforce, se connecte et
enregistre la session dans `playwright/.auth/salesforce.json`. Tous les autres tests réutilisent cette session.

Lancer l'authentification seule (première fois, ou quand la session a expiré) :

```bash
npx playwright test --project=setup --headed
```

Le terminal affiche `✅ Session Salesforce enregistrée.` quand la session est prête.

Bon à savoir :
- Le projet **setup** est aussi lancé automatiquement avant chaque test (dépendance dans `playwright.config.ts`).
  La commande ci-dessus sert surtout la première fois, ou pour vérifier que la connexion fonctionne.
- Si un test retombe sur la page de connexion Salesforce, la session a expiré : relancer la commande ci-dessus.
- Ne jamais committer `playwright/.auth/salesforce.json` : il donne accès à la sandbox.

---

## 4. Lancer les tests

### Toute la suite, dans le bon ordre

```bash
npx playwright test --project=chromium
```

Avec un seul worker (`workers: 1` dans la config), les fichiers s'exécutent dans l'ordre alphabétique, qui est
aussi l'ordre logique : `create-leads` → `lead-status` → `opportunity`.

> Supprimer `tests/example.spec.ts` (fichier d'exemple de Playwright), qui n'a rien à voir avec Salesforce.

### Fichier par fichier

| Objectif | Commande |
| --- | --- |
| Créer les 20 pistes du CSV | `npx playwright test create-leads` |
| Une seule piste (ex. Martin) | `npx playwright test create-leads --grep "Martin"` |
| Statut des pistes (Out + 2 conversions) | `npx playwright test lead-status` |
| Seulement les 2 conversions | `npx playwright test lead-status --grep "Converti"` |
| Seulement le cas Out | `npx playwright test lead-status --grep "Out"` |
| Clôture des 2 opportunités | `npx playwright test opportunity` |
| Seulement l'opportunité gagnée | `npx playwright test opportunity --grep "gagnée"` |
| Seulement l'opportunité perdue | `npx playwright test opportunity --grep "perdue"` |

### Options utiles

| Option | Effet |
| --- | --- |
| `--headed` | Affiche le navigateur (pratique pour une démo) |
| `--trace on` | Enregistre chaque étape avec captures d'écran, même si le test réussit |
| `--ui` | Interface pour lancer et suivre les tests pas à pas |
| `--list` | Liste les tests trouvés sans les lancer |

### Voir le rapport

```bash
npx playwright show-report
```

Pour chaque test : les étapes, les annotations (piste, compte, contact, opportunité utilisés), et en cas d'échec
la capture d'écran et la trace.

---

## 5. Données de test

### `tests/leads.csv`

20 pistes fictives (e-mails en `.test`) réparties sur les 3 zones.

| Colonne | Valeurs autorisées |
| --- | --- |
| `civilite` | Valeurs de l'org (ex. `Mr.`, `Ms.`) |
| `prenom`, `nom`, `societe` | Texte libre |
| `email`, `telephone` | Facultatifs |
| `solution` | `Salesforce`, `Mulesoft`, `Odoo`, `Sap`, `Dev Custom`, `autres` |
| `zone` | `LYCS FRANCE`, `LYCS SENEGAL`, `LYCS Marketing` |
| `type` | `Audit/Conseil`, `Formations`, `Implémentation`, `TMA`, `Régie` |

Une valeur hors liste fait échouer le test avant l'ouverture de Salesforce.

### `test-data/opportunities.json`

Rempli automatiquement par les conversions de `lead-status.spec.ts`, lu par `opportunity.spec.ts`.

```json
{
  "piste": "Claire Bernard",
  "compte": "Transports Lumière",
  "contact": "Claire Bernard",
  "opportunite": "Transports Lumière-",
  "scenario": "gagnee",
  "utilisee": false,
  "date": "2026-12-11T00:10:00.000Z"
}
```

- `scenario` : `gagnee` ou `perdue` — chaque conversion est réservée à un cas de `opportunity.spec.ts`.
- `utilisee` : passe à `true` (avec `resultat` et `fermeLe`) quand le test a fermé l'opportunité ; elle n'est
  plus jamais reprise.
- Si un test d'opportunité échoue en cours de route, l'opportunité reste à `"utilisee": false` mais n'est plus
  à l'étape « Nouveau ». Soit la remettre à « Nouveau » dans Salesforce, soit passer `utilisee` à `true` et
  relancer les conversions.

### Pistes utilisées par `lead-status.spec.ts`

Chaque cas prend la **première piste du CSV** (e-mail en `.test`) encore au statut **Nouveau** dans la vue
« Toutes les pistes ouvertes ». Chaque lancement consomme donc une piste : relancer `create-leads` avec de
nouvelles lignes quand il n'en reste plus.

---

## 6. Scénarios et cas de test (Gherkin)

### 6.1 Création de pistes — `create-leads.spec.ts`

```gherkin
# language: fr
Fonctionnalité: Création de pistes à partir d'un fichier CSV

  Contexte:
    Étant donné que je suis connecté à la sandbox LycsTA dans la Console de vente

  Plan du scénario: Création d'une piste par ligne du CSV
    Étant donné une ligne du CSV dont la solution, la zone et le type font partie des listes autorisées
    Quand j'ouvre la liste « Toutes les pistes ouvertes »
    Alors je suis sur la page Pistes et le bouton « Nouveau » est visible
    Et aucune piste avec le même nom et la même société n'existe déjà
    Quand je clique sur « Nouveau »
    Alors le formulaire « Créer : Piste » s'affiche
    Quand je saisis la civilité « <civilite> », le prénom « <prenom> », le nom « <nom> » et la société « <societe> »
    Et je choisis la solution « <solution> », la zone « <zone> » et le type « <type> »
    Alors le statut de la piste est « Nouveau » par défaut
    Quand je saisis l'adresse e-mail et le téléphone
    Et je clique sur « Enregistrer »
    Alors un message confirme que la piste a été créée
    Et la fiche de la piste « <prenom> <nom> » s'affiche

    Exemples:
      | civilite | prenom | nom    | societe              | solution   | zone           | type           |
      | Mr.      | Julien | Martin | Groupe Arvalis       | Salesforce | LYCS FRANCE    | Implémentation |
      | Mr.      | Moussa | Diop   | Sénégal Télécom Services | Salesforce | LYCS SENEGAL | Implémentation |
      | Ms.      | Julie  | Lambert| Salon Tech Expo      | Salesforce | LYCS Marketing | Audit/Conseil  |
      # … une ligne par piste de tests/leads.csv

  Scénario: Piste déjà existante, saisie annulée
    Étant donné qu'une piste avec le même nom et la même société existe déjà
    Quand je lance la création de cette piste
    Alors la piste est retrouvée dans la liste avant l'ouverture du formulaire
    Et le test est marqué « ignoré » avec la mention « Piste déjà existante : saisie annulée »

  Scénario: Doublon détecté par Salesforce après l'enregistrement
    Étant donné que je viens de remplir le formulaire « Créer : Piste »
    Quand je clique sur « Enregistrer »
    Et que Salesforce affiche une alerte de doublon
    Alors je clique sur « Annuler »
    Et le test est marqué « ignoré » avec la mention « Doublon détecté par Salesforce : saisie annulée »
```

### 6.2 Statut des pistes — `lead-status.spec.ts`

```gherkin
# language: fr
Fonctionnalité: Progression du statut d'une piste

  Contexte:
    Étant donné que je suis connecté à la sandbox LycsTA dans la Console de vente
    Et que j'ouvre la liste « Toutes les pistes ouvertes »
    Et que je sélectionne la première piste du jeu de données (e-mail en .test) au statut « Nouveau »
    Alors la fiche de la piste s'affiche avec l'étape « Nouveau » dans le chemin
    Quand je clique sur « Marquer Statut comme terminé(e) »
    Alors un message de succès s'affiche
    Et le statut de la piste passe à « Contacted »

  Scénario: Cas 1 – Piste non qualifiée puis sortie (Out)
    Quand je sélectionne l'étape « Unqualified »
    Alors la section « Champs clés » affiche le champ « Raison de non qualification »
    Quand je clique sur « Modifier »
    Et je choisis la raison « Budget insuffisant ou non validé »
    Et je clique sur « Marquer Statut en cours »
    Alors le statut de la piste passe à « Unqualified »
    Quand je clique sur « Marquer Statut comme terminé(e) »
    Alors le statut de la piste passe à « Out »

  Plan du scénario: Cas 2 – Conversion de la piste en opportunité « <scenario> »
    Quand je sélectionne l'étape « Converti »
    Et je clique sur « Sélectionner Statut converti(e) »
    Alors la page « Convertir <piste> » s'affiche
    Et le nom du compte proposé est la société de la piste
    Et le contact proposé est « <civilité> <piste> »
    Et l'opportunité proposée s'appelle « <société>- »
    Et le statut converti est « Qualified »
    Quand je clique sur « Convertir »
    Alors la fenêtre « Votre piste a été convertie » s'affiche
    Et elle affiche le même compte, le même contact (sans civilité) et la même opportunité
    Et la conversion est enregistrée dans test-data/opportunities.json avec le scénario « <scenario> »
    Quand je clique sur « Accéder aux pistes »
    Alors je reviens sur la liste des pistes

    Exemples:
      | scenario |
      | gagnee   |
      | perdue   |
```

### 6.3 Clôture des opportunités — `opportunity.spec.ts`

```gherkin
# language: fr
Fonctionnalité: Clôture d'une opportunité issue d'une conversion de piste

  Contexte:
    Étant donné que je suis connecté à la sandbox LycsTA dans la Console de vente
    Et une opportunité de test-data/opportunities.json réservée au scénario et pas encore utilisée
    Quand j'ouvre le menu de navigation et je clique sur « Opportunités »
    Alors la page des opportunités s'affiche
    Et je retrouve l'opportunité avec son nom de compte sur la même ligne
    Quand je clique sur le nom de l'opportunité
    Alors sa fiche affiche le bon nom d'opportunité et le bon nom de compte
    Et l'étape est « Nouveau » dans le chemin et dans le champ « Étape »
    Et la probabilité est de 10 %
    Quand je passe l'opportunité à l'étape « Qualification » avec « Marquer Étape en cours »
    Alors le message « Étape a été modifié avec succès » s'affiche
    Et le champ « Étape » vaut « Qualification » et la probabilité 10 %
    Quand je passe l'opportunité à l'étape « Value Proposition »
    Alors le champ « Étape » vaut « Value Proposition » et la probabilité 50 %
    Quand je passe l'opportunité à l'étape « Proposal/Price Quote »
    Alors le champ « Étape » vaut « Proposal/Price Quote » et la probabilité 75 %
    Quand je passe l'opportunité à l'étape « Negotiation/Review »
    Alors le champ « Étape » vaut « Negotiation/Review » et la probabilité 90 %

  Scénario: Cas 1 – Opportunité gagnée (Closed Won)
    Étant donné l'opportunité réservée au scénario « gagnee »
    Quand je clique sur « Fermée » puis sur « Sélectionner Étape fermé(e) »
    Alors la fenêtre « Fermer cette opportunité » s'affiche
    Quand je choisis l'étape « Closed Won » et je clique sur « Enregistrer »
    Alors l'étape de l'opportunité est « Closed Won » dans le chemin et dans le champ « Étape »
    Et la probabilité est de 100 %
    Et l'opportunité est marquée comme utilisée dans test-data/opportunities.json

  Scénario: Cas 2 – Opportunité perdue (Closed Lost) avec raison de perte obligatoire
    Étant donné l'opportunité réservée au scénario « perdue »
    Quand je clique sur « Fermée » puis sur « Sélectionner Étape fermé(e) »
    Et je choisis l'étape « Closed Lost » et je clique sur « Enregistrer »
    Alors le message « Raison de perte: Merci de sélectionner la raison de perte de votre opportunité » s'affiche
    Quand je clique sur « Modifier Raison de perte »
    Et je mets l'étape à « Closed Lost »
    Et je choisis la raison de perte « Budget revu à la baisse ou supprimé »
    Et je clique sur « Enregistrer »
    Alors l'étape de l'opportunité est « Closed Lost » dans le chemin et dans le champ « Étape »
    Et la probabilité est de 0 %
    Et la raison de perte affichée est « Budget revu à la baisse ou supprimé »
    Et l'opportunité est marquée comme utilisée dans test-data/opportunities.json
```

---

## 7. Dépannage

| Symptôme | Cause probable | Solution |
| --- | --- | --- |
| Le test retombe sur la page de connexion | Session expirée | `npx playwright test --project=setup --headed` |
| `No tests found` | Fichier hors de `tests/` ou mal nommé | Le nom doit finir par `.spec.ts` ; vérifier avec `--list` |
| `Aucune piste du jeu de données au statut « Nouveau »` | Toutes les pistes du CSV ont été utilisées | Ajouter des lignes au CSV et relancer `create-leads` |
| `Aucune opportunité « gagnee » / « perdue » disponible` | Toutes les opportunités ont été fermées | `npx playwright test lead-status --grep "Converti"` |
| `Valeur « X » introuvable dans la liste « Y »` | Valeur du CSV différente de celle de l'org | Corriger le CSV avec une des « Valeurs disponibles » du message |
| Un test d'opportunité échoue sur l'étape « Nouveau » | L'opportunité a été avancée par un essai précédent | La remettre à « Nouveau » ou la marquer `"utilisee": true` |
