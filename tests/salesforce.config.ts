/**
 * Org Salesforce ciblée par toute la suite, authentification comprise.
 *
 * Source unique volontaire : les cookies de session sont liés à un domaine.
 * Si le setup se connectait sur une org et que les tests naviguaient sur une
 * autre, la session ne s'appliquerait pas et les tests atterriraient
 * silencieusement sur la page de login — un échec coûteux à diagnostiquer.
 *
 * Surchargeable par variable d'environnement pour viser une autre sandbox sans
 * toucher au code.
 
export const INSTANCE_URL =
  process.env.SF_INSTANCE_URL ?? 'https://lycssas--lycsta.sandbox.lightning.force.com/lightning/page/home';

  
*/

export type SFOrg = {
  name: string;
  instanceUrl: string;
  username: string;
  password: string;
};

export const ORGS: Record<'org1', SFOrg> = {
  org1: {
    name: 'Test',
    instanceUrl:
      process.env.lycssas_INSTANCE_URL_1 ??
      'https://lycssas--lycsta.sandbox.lightning.force.com/lightning/page/home',
    username: process.env.lycssas_USERNAME ?? 'mechmech.mahmoud@gmail.com.lycssastestat',
    password: process.env.lycssas_PASSWORD ?? 'Hello@2027!',
  },

};