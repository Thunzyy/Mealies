import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { login } from './auth-helper';

test('ingredient and utensil with the same name remain separate when creating or linking a contribution', async ({ page }) => {
  await login(page);
  const name = `Moule QA ${Date.now()}`;
  for (const kind of ['food', 'tool']) {
    const response = await page.request.post('/api/contributions', { data: { name, kind, language: 'fr', consent: true } });
    expect(response.status()).toBe(202);
  }
  const nav = page.getByRole('button', { name: 'Contributions', exact: true });
  const food = page.getByRole('listitem', { name, exact: true }).filter({ hasText: 'Ingrédient' });
  const utensil = page.getByRole('listitem', { name, exact: true }).filter({ hasText: 'Ustensile' });
  await nav.click();
  await expect(food).toBeVisible();
  await expect(utensil).toBeVisible();
  await food.getByRole('button', {name: 'Créer la fiche', exact: true}).click();
  await expect(page.getByRole('group', {name: 'Type'}).getByRole('button', {name: 'Ingrédient'})).toHaveAttribute('aria-pressed', 'true');
  const foodId = await page.getByLabel('Identifiant stable').inputValue();
  await nav.click();
  await expect(food).toHaveCount(0);
  await utensil.getByRole('button', {name: 'Créer la fiche', exact: true}).click();
  await expect(page.getByRole('group', {name: 'Type'}).getByRole('button', {name: 'Ustensile'})).toHaveAttribute('aria-pressed', 'true');
  const utensilId = await page.getByLabel('Identifiant stable').inputValue();
  expect(utensilId).not.toBe(foodId);
  await nav.click();
  await page.getByRole('button', {name: /^Traitées/}).click();
  await utensil.getByRole('button', {name: 'Remettre en attente'}).click();
  await page.getByRole('button', {name: /^En attente/}).click();
  await utensil.getByRole('button', {name: 'Créer la fiche', exact: true}).click();
  await expect(page.getByRole('status')).toContainText('Fiche existante liée');
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(utensilId);
});

test('contribution badges, filters and one-click creation/generation update from real saved records',async({page})=>{
  const secrets=Object.fromEntries(readFileSync('.dev.vars','utf8').trim().split(/\r?\n/).map(line=>line.split('=')));
  const headers={Authorization:`Bearer ${secrets.ADMIN_TOKEN}`};
  const stamp=Date.now();const name=`Tofu vérification ${stamp}`;const manual=`Farine vérification ${stamp}`;
  for(const name of [`Tofu vérification ${stamp}`,manual]){
    const response=await page.request.post('/api/contributions',{data:{name,language:'fr',consent:true}});expect(response.status()).toBe(202);
  }
  await login(page);
  const summaryBefore=await(await page.request.get('/api/admin/contributions/summary',{headers})).json();
  const nav=page.getByRole('button',{name:'Contributions',exact:true});
  await expect(nav.locator('.contribution-count')).toHaveText(String(summaryBefore.pending));
  await expect(nav.locator('.contribution-count')).toBeVisible();
  await nav.click();
  await expect(page.getByRole('button',{name:/^En attente/})).toHaveAttribute('aria-pressed','true');
  const row=page.getByRole('listitem',{name,exact:true});
  await row.getByRole('button',{name:'Créer et générer',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Demande d’image envoyée');
  const pendingJobs=await(await page.request.get('/api/admin/generations',{headers})).json();
  const job=pendingJobs.jobs.find((job:{entry_id:string})=>job.entry_id===`tofu-verification-${stamp}`);expect(job).toBeTruthy();
  const processed=await(await page.request.get('/api/admin/contributions?status=resolved',{headers})).json();
  const item=processed.items.find((item:{name:string})=>item.name===name);expect(item.entry_id).toBe(job.entry_id);
  const after=await(await page.request.get('/api/admin/contributions/summary',{headers})).json();expect(after.pending).toBe(summaryBefore.pending-1);
  await nav.click();await expect(page.getByRole('listitem',{name,exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:/^Traitées/}).click();await expect(page.getByRole('listitem',{name,exact:true})).toBeVisible();
  await page.getByRole('listitem',{name,exact:true}).getByRole('button',{name:'Ouvrir la fiche'}).click();
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(job.entry_id);
  await nav.click();await page.getByRole('button',{name:/^Traitées/}).click();
  await page.getByRole('listitem',{name,exact:true}).getByRole('button',{name:'Remettre en attente'}).click();
  await page.getByRole('button',{name:/^En attente/}).click();
  await page.getByRole('listitem',{name,exact:true}).getByRole('button',{name:'Créer la fiche',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Fiche existante liée');
  const entries=await(await page.request.get('/api/admin/entries',{headers})).json();
  expect(entries.entries.find((row:{entry:{id:string}})=>row.entry.id===job.entry_id).revision).toBe(1);
  // A manually-created fiche also treats its exact pending contribution.
  await page.getByRole('button',{name:'Nouvelle fiche',exact:true}).click();
  await page.getByLabel('Nom affiché (FR)').fill(manual);
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Contributions correspondantes traitées');
  await nav.click();await page.getByRole('button',{name:/^Traitées/}).click();
  await expect(page.getByRole('listitem',{name:manual,exact:true})).toBeVisible();
  await page.screenshot({path:'../.local-data/cms-contributions-desktop.png',fullPage:true});
  await page.getByRole('listitem',{name:manual,exact:true}).getByRole('button',{name:'Remettre en attente'}).click();
  await page.getByRole('button',{name:/^En attente/}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole('listitem',{name:manual,exact:true}).getByRole('button',{name:'Créer et générer',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await page.getByRole('listitem',{name:manual,exact:true}).getByRole('button',{name:/^Rejeter/}).click();
  await page.getByRole('button',{name:/^Rejetées/}).click();
  await expect(page.getByRole('listitem',{name:manual,exact:true})).toBeVisible();
  await page.screenshot({path:'../.local-data/cms-contributions-mobile.png',fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  // Keep the subsequent relay test free to claim its own new job.
  const cancelled=await page.request.patch(`/api/admin/generations/${job.id}`,{headers,data:{action:'cancel'}});expect(cancelled.status()).toBe(200);
});
