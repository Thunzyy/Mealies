import { test, expect, chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { login, testEmail, testPassword } from './auth-helper';

test('email/password persists through F5 and a real browser restart, then logout revokes it', async () => {
  const profile = await mkdtemp(join(tmpdir(),'mealie-auth-test-'));
  const options = {channel:'chrome',headless:true,baseURL:'http://127.0.0.1:8787'};
  let context = await chromium.launchPersistentContext(profile,options);
  try {
    let page = context.pages()[0];
    await login(page);
    const session = (await context.cookies()).find(cookie=>cookie.name==='__Host-mealie_admin');
    expect(session).toMatchObject({httpOnly:true,secure:true,sameSite:'Strict'});
    expect(session!.expires).toBeGreaterThan(Date.now()/1000+12*3600-60);
    expect(session!.expires).toBeLessThanOrEqual(Date.now()/1000+12*3600+2);
    expect(await page.evaluate(()=>document.cookie)).not.toContain('__Host-mealie_admin');
    await page.reload(); await expect(page.getByRole('button',{name:'Ingrédients et ustensiles',exact:true})).toBeVisible();
    await context.close();
    context = await chromium.launchPersistentContext(profile,options);
    page = context.pages()[0]; await page.goto('/');
    await expect(page.getByRole('button',{name:'Ingrédients et ustensiles',exact:true})).toBeVisible();
    const activity = page.waitForResponse(response => response.url().endsWith('/api/admin/auth/activity'));
    await page.getByRole('button',{name:testEmail,exact:true}).click();
    expect((await activity).status()).toBe(204);
    await page.getByRole('button',{name:'Se déconnecter',exact:true}).click();
    await expect(page.getByLabel('Identifiant',{exact:true})).toBeVisible();
    await page.reload(); await expect(page.getByLabel('Identifiant',{exact:true})).toBeVisible();
    const revoked = await page.request.get('/api/admin/entries',{headers:{Cookie:`${session!.name}=${session!.value}`}});
    expect(revoked.status()).toBe(401);
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:'../.local-data/cms-login-mobile.png',fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    await page.goto('/?tab=contributions');
    await page.getByLabel('Identifiant',{exact:true}).fill(testEmail);
    await page.getByLabel('Mot de passe',{exact:true}).fill(testPassword);
    await page.getByRole('button',{name:'Se connecter',exact:true}).click();
    await expect(page.getByRole('button',{name:'Ingrédients et ustensiles',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Contributions',exact:true})).toHaveAttribute('aria-current','page');
  } finally { await context.close(); await rm(profile,{recursive:true,force:true}); }
});
