import { test, expect, Page, Locator } from '@playwright/test';
import fs from 'fs';
import path from 'path';

// Adresse de la sandbox LYCS. La session vient de playwright.config.ts (projet "setup").
const ORG_URL = process.env.SF_URL ?? 'https://lycssas--lycsta.sandbox.lightning.force.com';

// Opportunités créées par lead-status.spec.ts (cas 2 : conversion d'une piste)
const FICHIER_OPPORTUNITES = path.join(__dirname, '..', 'test-data', 'opportunities.json');

type Conversion = {
  piste: string;
  compte: string;
  contact: string;
  opportunite: string;
  date: string;
  scenario?: string; // « gagnee » ou « perdue »
  utilisee?: boolean; // true une fois l'opportunité fermée par un test
};

function lireConversions(): Conversion[] {
  if (!fs.existsSync(FICHIER_OPPORTUNITES)) {
    throw new Error(
      `Fichier introuvable : ${FICHIER_OPPORTUNITES}. Lance d'abord les conversions de lead-status.spec.ts.`,
    );
  }
  return JSON.parse(fs.readFileSync(FICHIER_OPPORTUNITES, 'utf-8') || '[]');
}

// Première opportunité réservée à ce scénario et pas encore utilisée
function prendreOpportunite(scenario: string): Conversion {
  const data = lireConversions().find((c) => c.scenario === scenario && !c.utilisee);
  if (!data) {
    throw new Error(
      `Aucune opportunité « ${scenario} » disponible dans opportunities.json. ` +
        'Lance d\'abord : npx playwright test lead-status --grep "Converti"',
    );
  }
  return data;
}

// Marque l'opportunité comme utilisée pour qu'aucun test ne la reprenne
function marquerUtilisee(opportunite: string, resultat: string) {
  const liste = lireConversions();
  const entree = liste.find((c) => c.opportunite === opportunite && !c.utilisee);
  if (entree) {
    Object.assign(entree, { utilisee: true, resultat, fermeLe: new Date().toISOString() });
    fs.writeFileSync(FICHIER_OPPORTUNITES, JSON.stringify(liste, null, 2), 'utf-8');
  }
}

// Dans la Console de vente, les onglets en arrière-plan restent dans la page : on ne garde que l'élément visible.
const visible = (locator: Locator) => locator.filter({ visible: true }).first();

// Étape en cours du chemin (Path)
const etapeEnCours = (page: Page) => visible(page.locator('.slds-path__item.slds-is-current'));

// Valeur d'un champ de la fiche, retrouvée par son libellé (ex. « Étape », « Probabilité (%) »)
const champ = (page: Page, libelle: string) =>
  visible(
    page
      .locator('records-record-layout-item, .slds-form-element')
      .filter({ has: page.getByText(libelle, { exact: true }) }),
  );

// Ouvre la page Opportunités depuis le menu de navigation de la Console de vente
async function allerSurOpportunites(page: Page) {
  await page.goto(`${ORG_URL}/lightning/page/home`);
  await visible(page.getByRole('button', { name: 'Afficher le menu de navigation' })).click({ timeout: 20_000 });
  await visible(
    page.getByRole('menuitem', { name: 'Opportunités' }).or(page.getByRole('option', { name: 'Opportunités' })),
  ).click();

  await expect(page).toHaveURL(/\/lightning\/o\/Opportunity\//, { timeout: 20_000 });
  await expect(visible(page.getByText('Opportunités', { exact: true }))).toBeVisible();
}

// Cherche l'opportunité dans la page, vérifie son compte sur la même ligne, puis ouvre sa fiche
async function ouvrirOpportunite(page: Page, data: Conversion) {
  const lienOpportunite = visible(page.getByRole('link', { name: data.opportunite, exact: true }));

  // Si elle n'est pas dans la vue « Mon pipeline » (filtres), passer par la liste de toutes les opportunités
  if (!(await lienOpportunite.isVisible({ timeout: 10_000 }).catch(() => false))) {
    await page.goto(`${ORG_URL}/lightning/o/Opportunity/list?filterName=AllOpportunities`);
    await visible(page.getByPlaceholder(/Recherchez dans cette liste/)).fill(data.opportunite);
    await page.keyboard.press('Enter');
  }
  await expect(lienOpportunite, `Opportunité « ${data.opportunite} » introuvable`).toBeVisible({ timeout: 20_000 });

  // Même ligne : nom de l'opportunité + nom du compte
  const ligne = visible(
    page.locator('tr').filter({ has: page.getByRole('link', { name: data.opportunite, exact: true }) }),
  );
  await expect(ligne, `Compte « ${data.compte} » absent de la ligne`).toContainText(data.compte);

  await lienOpportunite.click();
  await expect(page).toHaveURL(/\/lightning\/r\/Opportunity\/006\w+\/view/, { timeout: 20_000 });

  // S'assurer que la fiche affichée est bien celle de cette opportunité (et pas un onglet rouvert par la Console)
  await expect(
    visible(page.getByRole('heading', { name: data.opportunite, exact: true })),
    'Mauvaise fiche ouverte',
  ).toBeVisible({ timeout: 20_000 });
}

// Vérifie les données de la fiche d'une opportunité qui vient d'être créée
async function verifierOpportunite(page: Page, data: Conversion) {
  await expect(champ(page, "Nom de l'opportunité"), "Nom de l'opportunité").toContainText(data.opportunite, {
    timeout: 20_000,
  });
  await expect(champ(page, 'Nom du compte'), 'Nom du compte').toContainText(data.compte);
  await expect(etapeEnCours(page), 'Étape en cours du chemin').toContainText('Nouveau');
  await expect(champ(page, 'Étape'), 'Champ Étape').toContainText('Nouveau');
  await expect(champ(page, 'Probabilité (%)'), 'Probabilité').toContainText('10');
}

// Étape du chemin, par son nom (ex. « Qualification », « Proposal/Price Quote »)
const etape = (page: Page, nom: string) =>
  visible(page.locator('.slds-path__item').filter({ hasText: new RegExp(`^\\s*${nom}\\s*$`) }));

// Clique sur une étape du chemin, « Marquer Étape en cours », puis vérifie le résultat
async function passerALEtape(page: Page, nomEtape: string, probabilite: string) {
  await test.step(`Passage à l'étape « ${nomEtape} » (${probabilite} %)`, async () => {
    await etape(page, nomEtape).click();
    await visible(page.getByRole('button', { name: /Marquer.*Étape.*en cours/ })).click();

    // Message « Étape a été modifié(e) avec succès »
    await expect(visible(page.locator('.toastMessage')), 'Message de succès').toContainText(/modifié.*avec succès/, {
      timeout: 15_000,
    });

    // Chemin, champ « Étape » et probabilité mis à jour
    await expect(etapeEnCours(page), 'Étape en cours du chemin').toContainText(nomEtape, { timeout: 15_000 });
    await expect(champ(page, 'Étape'), 'Champ Étape').toContainText(nomEtape);
    await expect(champ(page, 'Probabilité (%)'), 'Probabilité').toContainText(probabilite);
  });
}

// Raison de perte choisie pour le cas « perdue »
const RAISON_PERTE = 'Budget revu à la baisse ou supprimé';

// Choisit une valeur dans une liste Lightning, en ne cherchant les options QUE dans cette liste
// (sinon les étapes du chemin, elles aussi des « options », peuvent être prises par erreur)
// Champ liste Lightning retrouvé par son libellé (<label>), sans passer par les rôles d'accessibilité :
// après l'erreur de fermeture, Salesforce laisse la fiche marquée « aria-hidden » et getByRole ne la voit plus.
function listeParLibelle(zone: Page | Locator, libelle: RegExp) {
  const page = 'goto' in zone ? zone : zone.page();
  return visible(
    zone.locator('lightning-combobox, lightning-picklist').filter({ has: page.locator('label', { hasText: libelle }) }),
  );
}

async function choisirDansListe(zone: Page | Locator, libelle: RegExp, valeur: string) {
  const liste = listeParLibelle(zone, libelle);
  const champListe = liste.locator('[role="combobox"]').first();
  const options = liste.locator('lightning-base-combobox-item, [role="option"]').filter({ visible: true });

  await champListe.scrollIntoViewIfNeeded();
  await expect(async () => {
    await champListe.click();
    await expect(options.first()).toBeVisible({ timeout: 2_000 });
  }, `La liste « ${libelle.source} » ne s'ouvre pas`).toPass({ timeout: 15_000 });

  const textes = (await options.allInnerTexts()).map((t) => t.trim());
  expect(textes, `Option « ${valeur} » absente. Options : ${textes.join(' | ')}`).toContain(valeur);
  await options.nth(textes.indexOf(valeur)).click();
  await expect(champListe).toContainText(valeur);
}

// Clique sur « Fermée », « Sélectionner Étape fermé(e) », choisit l'étape dans la fenêtre
// « Fermer cette opportunité », puis clique sur « Enregistrer ». Renvoie la fenêtre.
async function demanderFermeture(page: Page, etapeFermee: string) {
  await etape(page, 'Fermée').click();
  await visible(page.getByRole('button', { name: /Sélectionner.*Étape.*ferm/ })).click();

  const fenetre = visible(page.getByRole('dialog').filter({ hasText: 'Fermer cette opportunité' }));
  await expect(fenetre).toBeVisible({ timeout: 15_000 });

  // Champ « Étape » : liste classique (<select>) ou liste Lightning
  const listeClassique = fenetre.locator('select');
  if ((await listeClassique.count()) > 0) {
    await listeClassique.first().selectOption({ label: etapeFermee });
  } else {
    await choisirDansListe(fenetre, /Étape/, etapeFermee);
  }

  await fenetre.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  return fenetre;
}

// Vérifie le chemin, le champ « Étape » et la probabilité d'une opportunité fermée
async function verifierFermeture(page: Page, etapeFermee: string, probabilite: string) {
  await expect(
    visible(
      page.locator('.slds-path__item.slds-is-current, .slds-path__item.slds-is-won, .slds-path__item.slds-is-lost'),
    ),
    'Étape du chemin',
  ).toContainText(etapeFermee, { timeout: 15_000 });
  await expect(champ(page, 'Étape'), 'Champ Étape').toContainText(etapeFermee);
  await expect(champ(page, 'Probabilité (%)'), 'Probabilité').toContainText(probabilite);
}

// Fermeture en « Closed Won » (aucun champ supplémentaire demandé)
async function fermerOpportunite(page: Page, etapeFermee: string, probabilite: string) {
  await test.step(`Fermeture en « ${etapeFermee} » (${probabilite} %)`, async () => {
    const fenetre = await demanderFermeture(page, etapeFermee);
    await expect(fenetre).toBeHidden({ timeout: 15_000 });
    await verifierFermeture(page, etapeFermee, probabilite);
  });
}

// Fermeture en « Closed Lost » : Salesforce exige la raison de perte
async function fermerOpportunitePerdue(page: Page, raison: string) {
  await test.step('Fermeture en « Closed Lost » : erreur attendue sans raison de perte', async () => {
    await demanderFermeture(page, 'Closed Lost');
    await expect(
      visible(page.getByText(/Merci de sélectionner la raison de perte/)),
      'Message « Merci de sélectionner la raison de perte de votre opportunité »',
    ).toBeVisible({ timeout: 15_000 });
  });

  await test.step(`Saisie de la raison de perte « ${raison} » et enregistrement`, async () => {
    // Salesforce ferme normalement la fenêtre tout seul après l'erreur : on attend qu'elle disparaisse,
    // et on ne clique sur « Annuler » que si elle est encore là au bout de 5 secondes
    const fenetre = visible(page.getByRole('dialog').filter({ hasText: 'Fermer cette opportunité' }));
    await fenetre.waitFor({ state: 'hidden', timeout: 5_000 }).catch(async () => {
      await fenetre.getByRole('button', { name: 'Annuler', exact: true }).click();
    });

    // Champ « Raison de perte » modifiable ? Sinon, crayon « Modifier Raison de perte »
    const champRaison = listeParLibelle(page, /Raison de perte/)
      .locator('[role="combobox"]')
      .first();
    if (!(await champRaison.isVisible())) {
      // Crayon « Modifier Raison de perte » (repéré par son texte, pas par son rôle)
      await visible(page.locator('button', { hasText: 'Modifier Raison de perte' })).click();
      await expect(champRaison).toBeVisible({ timeout: 10_000 });
    }

    // Étape « Closed Lost » dans le formulaire, si elle n'y est pas déjà
    const champEtapeFormulaire = listeParLibelle(page, /^\*?\s*Étape$/)
      .locator('[role="combobox"]')
      .first();
    if ((await champEtapeFormulaire.isVisible()) && !(await champEtapeFormulaire.innerText()).includes('Closed Lost')) {
      await choisirDansListe(page, /^\*?\s*Étape$/, 'Closed Lost');
    }

    // Raison de perte, puis « Enregistrer » en bas du formulaire
    await choisirDansListe(page, /Raison de perte/, raison);
    // « Enregistrer » repéré par son texte exact (la fiche peut rester marquée « aria-hidden »)
    await visible(page.locator('button', { hasText: /^\s*Enregistrer\s*$/ })).click();
    await expect(champRaison, "Le formulaire doit se fermer après l'enregistrement").toBeHidden({ timeout: 15_000 });
  });

  await test.step('Vérification : Closed Lost, probabilité 0 %, raison de perte enregistrée', async () => {
    await verifierFermeture(page, 'Closed Lost', '0');
    await expect(champ(page, 'Raison de perte'), 'Raison de perte').toContainText(raison);
  });
}

test.describe.serial("Clôture d'une opportunité issue d'une conversion", () => {
  test('Cas 1 : opportunité gagnée', async ({ page }) => {
    // Opportunité réservée au scénario « gagnée »
    const data = prendreOpportunite('gagnee');
    test
      .info()
      .annotations.push(
        { type: 'opportunité', description: data.opportunite },
        { type: 'compte', description: data.compte },
      );

    // Étape 1 : menu de navigation → Opportunités
    await allerSurOpportunites(page);

    // Étape 2 : retrouver l'opportunité et son compte, puis ouvrir sa fiche
    await ouvrirOpportunite(page, data);

    // Étape 3 : vérifier nom, compte, étape « Nouveau » et probabilité 10 %
    await verifierOpportunite(page, data);

    // Étape 4 : Qualification → probabilité 10 %
    await passerALEtape(page, 'Qualification', '10');

    // Étape 5 : Value Proposition → probabilité 50 %
    await passerALEtape(page, 'Value Proposition', '50');

    // Étape 6 : Proposal/Price Quote → probabilité 75 %
    await passerALEtape(page, 'Proposal/Price Quote', '75');

    // Étape 7 : Negotiation/Review → probabilité 90 %
    await passerALEtape(page, 'Negotiation/Review', '90');

    // Étape 8 : Fermée → « Closed Won » → probabilité 100 %
    await fermerOpportunite(page, 'Closed Won', '100');

    // L'opportunité est fermée : elle ne sera plus reprise
    marquerUtilisee(data.opportunite, 'Closed Won');
  });

  test('Cas 2 : opportunité perdue', async ({ page }) => {
    // Opportunité réservée au scénario « perdue »
    const data = prendreOpportunite('perdue');
    test
      .info()
      .annotations.push(
        { type: 'opportunité', description: data.opportunite },
        { type: 'compte', description: data.compte },
      );

    // Étape 1 : menu de navigation → Opportunités
    await allerSurOpportunites(page);

    // Étape 2 : retrouver l'opportunité et son compte, puis ouvrir sa fiche
    await ouvrirOpportunite(page, data);

    // Étape 3 : vérifier nom, compte, étape « Nouveau » et probabilité 10 %
    await verifierOpportunite(page, data);

    // Étapes 4 à 7 : mêmes passages que pour le cas « gagnée », jusqu'à Negotiation/Review (90 %)
    await passerALEtape(page, 'Qualification', '10');
    await passerALEtape(page, 'Value Proposition', '50');
    await passerALEtape(page, 'Proposal/Price Quote', '75');
    await passerALEtape(page, 'Negotiation/Review', '90');

    // Étape 8 : Fermée → « Closed Lost » → erreur, raison de perte, enregistrement, vérification
    await fermerOpportunitePerdue(page, RAISON_PERTE);

    // L'opportunité est fermée : elle ne sera plus reprise
    marquerUtilisee(data.opportunite, 'Closed Lost');
  });
});