import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { login } from './auth-helper';

async function proposePhoto(request:APIRequestContext, name:string) {
  // Keep this recognizable fixture unique even if an earlier run published its source illustration.
  const image = PNG.sync.read(readFileSync('../assets/catalogue/whisk.png'));
  const pixel = image.data.findIndex((value, index) => index % 4 === 3 && value === 255);
  expect(pixel).toBeGreaterThan(2);
  image.data.set(randomBytes(3), pixel - 3);
  // The isolated Worker rate-limits a contributor across all photo/name requests.
  // Use a dedicated test identity so other local browser scenarios retain their own quota.
  return request.post('/api/contributions/photo', {headers:{'CF-Connecting-IP':'192.0.2.102'},multipart:{
    name, language:'fr', kind:'tool', consent:'true', image:{name:'whisk.png', mimeType:'image/png', buffer:PNG.sync.write(image)},
  }});
}

test('a proposed utensil photo is private until reviewed, accepted into a draft and published', async ({page, request, baseURL}) => {
  expect(new URL(baseURL!).hostname).toBe('127.0.0.1');
  await login(page);
  const name = `Fouet photo QA ${Date.now()}`;
  expect((await proposePhoto(request, name)).status()).toBe(202);
  const list = await (await page.request.get('/api/admin/contributions?status=pending')).json();
  const row = list.items.find((item:{name:string}) => item.name === name);
  expect(row.photo_status).toBe('pending');expect(row.photo_hash).toMatch(/^[a-f0-9]{64}$/);
  const media = `/media/${row.photo_hash}.png`;
  const review = `/api/admin/contributions/${row.id}/photo`;
  expect((await request.get(review)).ok()).toBe(false);
  expect((await request.get(media)).ok()).toBe(false);
  const nav = page.getByRole('button',{name:'Contributions',exact:true});
  await nav.click();
  const article = page.getByRole('listitem',{name,exact:true});
  await expect(article).toContainText('Photo à examiner');
  await expect(article.getByRole('button',{name:'Créer et générer'})).toHaveCount(0);
  await article.getByRole('button',{name:'Examiner la photo'}).click();
  await expect(article.getByRole('img',{name:`Photo proposée pour ${name}`})).toBeVisible();
  await article.getByRole('button',{name:'Agrandir la photo'}).click();
  await expect(article.getByRole('button',{name:'Réduire la photo'})).toHaveAttribute('aria-expanded','true');
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(article.getByRole('button',{name:'Accepter dans le brouillon'})).toBeEnabled();
  await page.setViewportSize({width:1280,height:850});
  await article.getByRole('button',{name:'Accepter dans le brouillon'}).click();
  await expect(page.getByRole('status')).toContainText('Photo acceptée dans le brouillon');
  await expect(page.getByRole('img',{name:'Aperçu de l’ustensile'})).toBeVisible();
  await expect(page.getByLabel('Nom affiché (FR)')).toHaveValue(name);
  const id = await page.getByLabel('Identifiant stable').inputValue();
  expect((await request.get(media)).ok()).toBe(false);
  expect((await (await request.get('/api/catalogue')).json()).entries.some((item:{id:string}) => item.id === id)).toBe(false);

  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.getByRole('status')).toContainText('Fiche publiée');
  const published = (await (await request.get('/api/catalogue')).json()).entries.find((item:{id:string}) => item.id === id);
  expect(published.image.hash).toBe(row.photo_hash);
  const png = await request.get(media);
  expect(png.ok()).toBe(true);expect(png.headers()['content-type']).toBe('image/png');
  await nav.click();await page.getByRole('button',{name:/^Traitées/}).click();
  await expect(article).toContainText('Photo acceptée');
});

test('a proposed photo can be linked to an existing unillustrated draft, or rejected without replacing it', async ({page, request, baseURL}) => {
  const origin = new URL(baseURL!).origin;
  expect(new URL(origin).hostname).toBe('127.0.0.1');
  await login(page);
  const stamp = Date.now();
  const name = `Cuillère longue QA ${stamp}`, id = `cuillere-qa-${stamp}`;
  const draft = {id,kind:'tool',translations:{en:{label:`Long spoon ${stamp}`,aliases:[]}},image:null,status:'draft'};
  expect((await page.request.put(`/api/admin/entries/${id}`,{headers:{Origin:origin},data:{entry:draft,expectedRevision:0}})).ok()).toBe(true);
  const nav = page.getByRole('button',{name:'Contributions',exact:true});
  expect((await proposePhoto(request,name)).status()).toBe(202);
  await nav.click();
  const article = page.getByRole('listitem',{name,exact:true});
  await article.getByRole('button',{name:'Examiner la photo'}).click();
  await article.getByRole('combobox',{name:'Fiche destinataire'}).selectOption(id);
  await article.getByRole('button',{name:'Accepter dans le brouillon'}).click();
  await expect(page.getByRole('status')).toContainText('Photo acceptée dans le brouillon');
  await expect(page.getByLabel('Identifiant stable')).toHaveValue(id);
  await expect(page.getByLabel('Nom affiché (FR)')).toHaveValue(name);
  const entries = async () => (await (await page.request.get('/api/admin/entries')).json()).entries.find((row:{entry:{id:string}}) => row.entry.id === id);
  const accepted = await entries();
  expect(accepted.entry.translations.en).toEqual(draft.translations.en);
  const other = `Autre cuillère QA ${stamp}`;
  expect((await proposePhoto(request,other)).status()).toBe(202);
  await nav.click();
  const second = page.getByRole('listitem',{name:other,exact:true});
  await second.getByRole('button',{name:'Examiner la photo'}).click();
  await expect(second.getByRole('combobox',{name:'Fiche destinataire'})).toBeEnabled();
  await expect(second.locator(`option[value="${id}"]`)).toHaveCount(0);
  page.once('dialog', dialog => dialog.accept());
  await second.getByRole('button',{name:'Rejeter la photo'}).click();
  await expect(second).toHaveCount(0);
  await page.getByRole('button',{name:/^Rejetées/}).click();
  await expect(second).toContainText('Photo rejetée');
  await expect(second.getByRole('button',{name:'Examiner la photo'})).toHaveCount(0);
  expect(await entries()).toEqual(accepted);
});
