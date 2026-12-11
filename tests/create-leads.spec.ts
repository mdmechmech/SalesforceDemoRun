import { test, expect, Page, Locator } from '@playwright/test';
import { parse } from 'csv-parse/sync';
import fs from 'fs';
import path from 'path';

// Adresse de la sandbox LYCS. La session vient de playwright.config.ts (projet "setup").
const ORG_URL = process.env.SF_URL ?? 'https://lycssas--lycsta.sandbox.lightning.force.com';

type LeadRow = {
  civilite: string;
  prenom: string;
  nom: string;
  societe: string;
  email: string;
  telephone: string;
  solution: string;
  zone: string;
  type: string;
};

// Valeurs autorisées : une ligne du CSV hors liste fait échouer le test avant même d'ouvrir Salesforce.
const SOLUTIONS = ['Salesforce', 'Mulesoft', 'Odoo', 'Sap', 'Dev Custom', 'autres'];
const ZONES = ['LYCS FRANCE', 'LYCS SENEGAL', 'LYCS Marketing'];
const TYPES = ['Audit/Conseil', 'Formations', 'Implémentation', 'TMA', 'Régie'];
const STATUT_PAR_DEFAUT = 'Nouveau';

const rows: LeadRow[] = parse(
  fs.readFileSync(path.join(__dirname, 'leads.csv'), 'utf-8'),
  { columns: true, skip_empty_lines: true, trim: true, bom: true },
);

// Dans la Console de vente, les onglets fermés ou en arrière-plan restent dans la page :
// on ne garde que l'élément visible, celui de l'onglet actif.
const visible = (locator: Locator) => locator.filter({ visible: true }).first();

// Libellé d'un champ, avec ou sans l'astérisque des champs obligatoires
const libelle = (texte: string) => new RegExp(`^\\*?\\s*${texte}$`);

// Choisit une valeur dans une liste de sélection Lightning (lightning-combobox).
async function selectPicklist(page: Page, label: string, value: string) {
  const combo = visible(page.getByRole('combobox', { name: libelle(label) }));
   const options = page.locator('lightning-base-combobox-item, [role="option"]').filter({ visible: true });

  // Clic répété tant que la liste ne s'ouvre pas (le champ peut être rechargé par Salesforce)
  await expect(async () => {
    await combo.scrollIntoViewIfNeeded();
    await combo.click();
    await expect(options.first()).toBeVisible({ timeout: 2_000 });
  }, `La liste « ${label} » ne s'ouvre pas`).toPass({ timeout: 15_000 });

  // Comparaison sans tenir compte des majuscules ni des espaces autour
  const textes = (await options.allInnerTexts()).map((t) => t.trim());
  const index = textes.findIndex((t) => t.toLowerCase() === value.trim().toLowerCase());
  if (index === -1) {
    throw new Error(
      `Valeur « ${value} » introuvable dans la liste « ${label} ». Valeurs disponibles : ${textes.join(' | ')}`,
    );
  }
  await options.nth(index).click();
}

// Cherche la piste dans la vue de liste ouverte. Renvoie true si une ligne avec le même nom et la même société existe.
async function pisteExiste(page: Page, lead: LeadRow): Promise<boolean> {
  const recherche = visible(page.getByPlaceholder(/Recherchez dans cette liste/));
  await recherche.fill(lead.email || lead.nom);
  await recherche.press('Enter');

  const ligne = page
    .getByRole('row')
    .filter({ hasText: lead.nom })
    .filter({ hasText: lead.societe })
    .filter({ visible: true });
  try {
    await expect(ligne.first()).toBeVisible({ timeout: 5_000 });
    return true;
  } catch {
    return false;
  }
}

// Un test par ligne du CSV : chaque piste a son propre résultat dans le rapport.
for (const lead of rows) {
  test(`Création de la piste ${lead.civilite} ${lead.prenom} ${lead.nom} (${lead.societe})`, async ({ page }) => {
    // Contrôle du jeu de données
    expect(SOLUTIONS, 'Solution inconnue').toContain(lead.solution);
    expect(ZONES, 'Zone inconnue').toContain(lead.zone);
    expect(TYPES, 'Type inconnu').toContain(lead.type);

    // Étape 1 : ouvrir la liste de toutes les pistes ouvertes
    await page.goto(`${ORG_URL}/lightning/o/Lead/list?filterName=AllOpenLeads`);

    // Étape 2 : vérifier qu'on est bien sur la page Pistes
    await expect(page).toHaveURL(/\/lightning\/o\/Lead\/list/);
    await expect(visible(page.getByText('Pistes', { exact: true }))).toBeVisible({ timeout: 20_000 });
    const boutonNouveau = visible(page.getByRole('button', { name: 'Nouveau', exact: true }));
    await expect(boutonNouveau).toBeVisible();

    // Étape 3 : contrôle de doublon avant saisie
    if (await pisteExiste(page, lead)) {
      test.info().annotations.push({ type: 'doublon', description: `${lead.prenom} ${lead.nom} (${lead.societe}) existe déjà` });
      test.skip(true, 'Piste déjà existante : saisie annulée');
    }

    // Étape 4 : cliquer sur « Nouveau »
    await boutonNouveau.click();

    // Étape 5 : le formulaire « Créer : Piste » s'ouvre (Console de vente)
    await expect(visible(page.getByText('Créer : Piste', { exact: true }))).toBeVisible({ timeout: 20_000 });

    // Champs obligatoires
    await selectPicklist(page, 'Civilité', lead.civilite);
    await visible(page.getByLabel('Prénom', { exact: true })).fill(lead.prenom);
    await visible(page.getByLabel(libelle('Nom'))).fill(lead.nom);
    await visible(page.getByLabel(libelle('Société'))).fill(lead.societe);
    await selectPicklist(page, 'Solution', lead.solution);
    await selectPicklist(page, 'Zone', lead.zone);
    await selectPicklist(page, 'Type', lead.type);

    // Statut de la piste : on ne le touche pas, on vérifie la valeur par défaut
    await expect(visible(page.getByRole('combobox', { name: /Statut de la piste/ }))).toContainText(STATUT_PAR_DEFAUT);

    // Champs facultatifs
    if (lead.email) await visible(page.getByLabel('Adresse e-mail', { exact: true })).fill(lead.email);
    if (lead.telephone) await visible(page.getByLabel('Téléphone', { exact: true })).fill(lead.telephone);

    await visible(page.getByRole('button', { name: 'Enregistrer', exact: true })).click();

    // Étape 6 : succès, ou alerte de doublon de Salesforce
    const succes = visible(page.locator('.toastMessage'));
    const alerteDoublon = visible(page.getByText(/semble.*doublon|enregistrement en double/i));
    await expect(succes.or(alerteDoublon).first()).toBeVisible({ timeout: 15_000 });

    if (!(await succes.isVisible()) && (await alerteDoublon.isVisible())) {
      await visible(page.getByRole('button', { name: 'Annuler', exact: true })).click();
      test.info().annotations.push({ type: 'doublon', description: 'Alerte de doublon Salesforce : saisie annulée' });
      test.skip(true, 'Doublon détecté par Salesforce : saisie annulée');
    }

    // Vérification : fiche de la piste ouverte avec son nom
    await expect(succes).toContainText('a été cré');
    await expect(page).toHaveURL(/\/lightning\/r\/Lead\/00Q\w+\/view/);
    await expect(visible(page.getByText(`${lead.prenom} ${lead.nom}`))).toBeVisible();
  });
}