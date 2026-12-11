import { test, expect, Page, Locator } from '@playwright/test';
import fs from 'fs';
import path from 'path';

// Adresse de la sandbox LYCS. La session vient de playwright.config.ts (projet "setup").
const ORG_URL = process.env.SF_URL ?? 'https://lycssas--lycsta.sandbox.lightning.force.com';

// Raison de non-qualification choisie pour le cas « Out »
const RAISON = 'Budget insuffisant ou non validé';

// Fichier partagé avec les autres tests : une entrée par piste convertie
const FICHIER_OPPORTUNITES = path.join(__dirname, '..', 'test-data', 'opportunities.json');

function enregistrerConversion(donnees: Record<string, string | boolean>) {
  fs.mkdirSync(path.dirname(FICHIER_OPPORTUNITES), { recursive: true });
  const liste = fs.existsSync(FICHIER_OPPORTUNITES)
    ? JSON.parse(fs.readFileSync(FICHIER_OPPORTUNITES, 'utf-8') || '[]')
    : [];
  liste.push({ ...donnees, date: new Date().toISOString() });
  fs.writeFileSync(FICHIER_OPPORTUNITES, JSON.stringify(liste, null, 2), 'utf-8');
}

// Civilités affichées par Salesforce devant le nom d'un contact
const CIVILITES = '(Mr\\.|Ms\\.|Mrs\\.|Dr\\.|Prof\\.)';

// Dans la Console de vente, les onglets en arrière-plan restent dans la page : on ne garde que l'élément visible.
const visible = (locator: Locator) => locator.filter({ visible: true }).first();

// Étape en cours du chemin de statut (Path)
const etapeEnCours = (page: Page) => visible(page.locator('.slds-path__item.slds-is-current'));

// Étape du chemin de statut, par son nom
const etape = (page: Page, nom: string) =>
  visible(page.locator('.slds-path__item').filter({ hasText: new RegExp(`^\\s*${nom}\\s*$`) }));

const boutonTermine = (page: Page) => visible(page.getByRole('button', { name: /Marquer Statut comme terminé/ }));
const boutonEnCours = (page: Page) => visible(page.getByRole('button', { name: /Marquer Statut en cours/ }));

// Ouvre une piste du jeu de données (e-mail en .test) au statut « Nouveau » et vérifie sa fiche.
// Renvoie le nom de la piste et sa société.
async function ouvrirPisteNouveau(page: Page) {
  await page.goto(`${ORG_URL}/lightning/o/Lead/list?filterName=AllOpenLeads`);
  await expect(page).toHaveURL(/\/lightning\/o\/Lead\/list/);
  await expect(visible(page.getByText('Pistes', { exact: true }))).toBeVisible({ timeout: 20_000 });

  /*/ Attendre que le tableau soit chargé, puis lire le texte de chaque ligne
  const lignes = page.locator('tbody tr').filter({ visible: true });
  await expect(lignes.first()).toBeVisible({ timeout: 20_000 });
  const textes = await lignes.allInnerTexts(); */

    // Attendre que le tableau soit chargé
  const lignes = page.locator('tbody tr').filter({ visible: true });
  await expect(lignes.first()).toBeVisible({ timeout: 20_000 });

  // Salesforce ne charge qu'une partie des lignes : faire défiler jusqu'en bas
  // tant que de nouvelles lignes apparaissent
  let nombre = 0;
  for (let i = 0; i < 15; i++) {
    const nouveauNombre = await lignes.count();
    if (nouveauNombre === nombre) break;
    nombre = nouveauNombre;
    await lignes.last().scrollIntoViewIfNeeded();
    await page.waitForTimeout(1_500);
  }
  const textes = await lignes.allInnerTexts();
  

  // Première ligne avec un e-mail en .test et le statut « Nouveau »
  const index = textes.findIndex((t) => /@\S+\.test\b/.test(t) && /\bNouveau\b/.test(t));
  if (index === -1) {
    throw new Error(
      `Aucune piste du jeu de données au statut « Nouveau ». Première ligne lue : ${textes[0]?.replace(/\s+/g, ' ')}`,
    );
  }
  const ligne = lignes.nth(index);

  // 1er lien de la ligne = nom de la piste, 2e lien = société
  const lien = ligne.getByRole('link').first();
  const nomPiste = (await lien.innerText()).trim();
  const societe = (await ligne.getByRole('link').nth(1).innerText()).trim();
  await lien.click();

  await expect(page).toHaveURL(/\/lightning\/r\/Lead\/00Q\w+\/view/, { timeout: 20_000 });
  await expect(visible(page.getByText(nomPiste))).toBeVisible();
  await expect(etapeEnCours(page)).toContainText('Nouveau', { timeout: 20_000 });
  return { nomPiste, societe };
}

// Nouveau → Contacted avec « Marquer Statut comme terminé(e) »
async function passerAContacted(page: Page) {
  await boutonTermine(page).click();
  await expect(visible(page.locator('.toastMessage'))).toBeVisible({ timeout: 15_000 });
  await expect(etapeEnCours(page)).toContainText('Contacted', { timeout: 15_000 });
}

test.describe.serial('Progression du statut de piste', () => {
  test('Cas 1 : Nouveau → Contacted → Unqualified → Out', async ({ page }) => {
    const { nomPiste, societe } = await ouvrirPisteNouveau(page);
    test.info().annotations.push({ type: 'piste', description: `${nomPiste} (${societe})` });

    // Nouveau → Contacted
    await passerAContacted(page);

    // Sélection de l'étape « Unqualified » → section « Champs clés »
    await etape(page, 'Unqualified').click();
    await expect(visible(page.getByText('Champs clés', { exact: true }))).toBeVisible({ timeout: 10_000 });

    // Passer en modification si le champ n'est pas encore éditable (« Modifier » est un lien)
    const champRaison = visible(page.getByRole('combobox', { name: /Raison de non qualification/ }));
    if (!(await champRaison.isVisible())) {
      await visible(page.getByText('Modifier', { exact: true })).click();
    }

    // Choisir la raison de non-qualification
    const options = page.locator('lightning-base-combobox-item, [role="option"]').filter({ visible: true });
    await expect(async () => {
      await champRaison.click();
      await expect(options.first()).toBeVisible({ timeout: 2_000 });
    }, "La liste « Raison de non qualification » ne s'ouvre pas").toPass({ timeout: 15_000 });

    const textes = (await options.allInnerTexts()).map((t) => t.trim());
    expect(textes, `Option manquante : ${RAISON}`).toContain(RAISON);
    await options.nth(textes.indexOf(RAISON)).click();
    await expect(champRaison).toContainText(RAISON);

    // Enregistrer le champ clé s'il est en mode modification
    const enregistrer = visible(page.getByRole('button', { name: 'Enregistrer', exact: true }));
    if (await enregistrer.isVisible()) {
      await enregistrer.click();
    }

    // « Marquer Statut en cours » → Unqualified
    await boutonEnCours(page).click();
    await expect(etapeEnCours(page)).toContainText('Unqualified', { timeout: 15_000 });

    // « Marquer Statut comme terminé(e) » → Out
    await boutonTermine(page).click();
    await expect(etapeEnCours(page)).toContainText('Out', { timeout: 15_000 });
  });
});

// Deux conversions : une opportunité réservée au scénario « gagnée », une au scénario « perdue »
const SCENARIOS_OPPORTUNITE = ['gagnee', 'perdue'];

test.describe.serial('Conversion de pistes en opportunités', () => {
  for (const scenario of SCENARIOS_OPPORTUNITE) {
    test(`Cas 2 : Nouveau → Contacted → Converti (opportunité « ${scenario} »)`, async ({ page }) => {
      const { nomPiste, societe } = await ouvrirPisteNouveau(page);
      test
        .info()
        .annotations.push(
          { type: 'piste', description: `${nomPiste} (${societe})` },
          { type: 'scénario', description: scenario },
        );

      // Nouveau → Contacted
      await passerAContacted(page);

      // Sélection de l'étape « Converti » puis « Sélectionner Statut converti(e) »
      await etape(page, 'Converti').click();
      const boutonConverti = visible(page.getByRole('button', { name: /Sélectionner Statut converti/ }));
      await expect(boutonConverti).toBeVisible({ timeout: 10_000 });
      await boutonConverti.click();

      // Page « Convertir <piste> »
      await expect(visible(page.getByText(`Convertir ${nomPiste}`))).toBeVisible({ timeout: 20_000 });

      // Compte : case « Nom du compte » = société de la piste
      const champCompte = visible(page.getByLabel(/Nom du compte/));
      await expect(champCompte).toHaveValue(societe);
      const compteAffiche = (await champCompte.inputValue()).trim();

      // Contact : « <civilité> <nom> », par ex. « Ms. Claire Bernard »
      const contact = new RegExp(`^\\s*${CIVILITES}?\\s*${nomPiste}\\s*$`);
      const champContact = visible(page.getByText(contact));
      await expect(champContact, `Contact « ${nomPiste} » absent`).toBeVisible();
      const contactAffiche = (await champContact.innerText()).trim();
      // La fenêtre de confirmation affiche le contact sans civilité
      const contactSansCivilite = contactAffiche.replace(new RegExp(`^${CIVILITES}\\s*`), '');

      // Opportunité : « <société>- », par ex. « Transports Lumière- »
      const champOpportunite = visible(page.getByText(`${societe}-`, { exact: true }));
      await expect(champOpportunite, "Nom de l'opportunité incorrect").toBeVisible();
      const opportuniteAffichee = (await champOpportunite.innerText()).trim();

      // Statut converti
      await expect(visible(page.getByText('Qualified', { exact: true }))).toBeVisible();

      // Garder les valeurs dans le rapport
      test
        .info()
        .annotations.push(
          { type: 'compte', description: compteAffiche },
          { type: 'contact', description: contactAffiche },
          { type: 'opportunité', description: opportuniteAffichee },
        );

      // « Convertir »
      await visible(page.getByRole('button', { name: 'Convertir', exact: true })).click();

      // Fenêtre « Votre piste a été convertie » : mêmes compte, contact et opportunité
      const confirmation = visible(page.getByRole('dialog').filter({ hasText: 'Votre piste a été convertie' }));
      await expect(confirmation).toBeVisible({ timeout: 30_000 });
      await expect(confirmation, 'Compte différent dans la confirmation').toContainText(compteAffiche);
      await expect(confirmation, 'Contact différent dans la confirmation').toContainText(contactSansCivilite);
      await expect(confirmation, 'Opportunité différente dans la confirmation').toContainText(opportuniteAffichee);

      // Enregistrer la conversion pour les tests suivants (seulement si la confirmation est correcte)
      enregistrerConversion({
        piste: nomPiste,
        compte: compteAffiche,
        contact: contactSansCivilite,
        opportunite: opportuniteAffichee,
        scenario,
        utilisee: false,
      });

      // « Accéder aux pistes » → retour sur la liste des pistes
      await confirmation.getByRole('button', { name: 'Accéder aux pistes' }).click();
      await expect(page).toHaveURL(/\/lightning\/o\/Lead\/list/, { timeout: 20_000 });
      await expect(visible(page.getByText('Pistes', { exact: true }))).toBeVisible();
    });
  }
});
