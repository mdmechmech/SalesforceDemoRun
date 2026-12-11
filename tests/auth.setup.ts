import { test as setup } from '@playwright/test';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const AUTH_FILE = path.join(__dirname, '..', 'playwright', '.auth', 'salesforce.json');
const ORG_ALIAS = process.env.SF_ORG_ALIAS ?? 'lycsta';

setup('authentification Salesforce', async ({ page }) => {
  setup.setTimeout(3 * 60 * 1000);

  // Salesforce CLI fournit une URL de connexion temporaire : ni mot de passe, ni passkey.
  const sortie = execFileSync(
    'sf',
    ['org', 'open', '--target-org', ORG_ALIAS, '--path', 'lightning/page/home', '--url-only', '--json'],
    { encoding: 'utf-8', env: { ...process.env, FORCE_COLOR: '0' } },
  );
  const { url } = JSON.parse(sortie).result;

  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('#oneHeader').waitFor({ state: 'visible', timeout: 90_000 });

  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  await page.context().storageState({ path: AUTH_FILE });
  console.log('✅ Session Salesforce enregistrée.');
});