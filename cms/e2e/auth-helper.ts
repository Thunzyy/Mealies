import { expect, type Page, type Cookie } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Synthetic credentials, restricted to the local emulator. Never production.
// .dev.vars may name the local test account; otherwise the first run creates this one.
const local: Record<string, string> = Object.fromEntries(readFileSync('.dev.vars','utf8').trim().split(/\r?\n/).map(line=>line.split('=')));
export const testEmail = local.LOCAL_TEST_ADMIN_EMAIL || 'cms-browser@example.test';
export const testPassword = local.LOCAL_TEST_ADMIN_PASSWORD || 'x';
let sessionCookies:Cookie[]=[];
export async function login(page:Page) {
  if(sessionCookies.length)await page.context().addCookies(sessionCookies);
  await page.goto('/');
  expect(new URL(page.url()).hostname).toBe('127.0.0.1');
  const status = await (await page.request.get('/api/admin/auth/status')).json();
  if(status.email){await expect(page.getByRole('button',{name:'Ingrédients et ustensiles',exact:true})).toBeVisible();return;}
  if (!status.configured) {
    await page.getByLabel('Clé d’administration actuelle').fill(local.ADMIN_TOKEN);
    await page.getByRole('button',{name:'Continuer',exact:true}).click();
    await page.getByLabel('Confirmer le mot de passe',{exact:true}).fill(testPassword);
  }
  await page.getByLabel('Identifiant',{exact:true}).fill(testEmail);
  await page.getByLabel('Mot de passe',{exact:true}).fill(testPassword);
  await page.getByRole('button',{name:status.configured ? 'Se connecter':'Créer mon compte',exact:true}).click();
  await expect(page.getByRole('button',{name:'Ingrédients et ustensiles',exact:true})).toBeVisible();
  sessionCookies=await page.context().cookies();
}
