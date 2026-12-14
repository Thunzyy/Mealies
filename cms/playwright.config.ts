import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: './e2e', timeout: 45_000, workers: 1, use: { channel: 'chrome', headless: true, locale: 'fr-FR', baseURL: 'http://127.0.0.1:8787', viewport: { width: 1280, height: 850 }, trace: 'off', video: 'off' } });
