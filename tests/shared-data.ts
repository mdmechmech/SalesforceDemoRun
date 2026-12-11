// shared-data.ts
import fs from 'fs';
import path from 'path';

const DATA_FILE = path.join(__dirname, '.tmp', 'shared-data.json');

function readData(): Record<string, string> {
  if (!fs.existsSync(DATA_FILE)) return {};
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
}

export function saveValue(key: string, value: string) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const data = readData();
  data[key] = value;
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

export function getValue(key: string): string {
  const data = readData();
  if (!(key in data)) {
    throw new Error(`Clé "${key}" introuvable dans shared-data.json — as-tu bien lancé le test qui la génère avant ?`);
  }
  return data[key];
}
