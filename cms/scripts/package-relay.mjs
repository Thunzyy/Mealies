import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { strToU8, zipSync } from 'fflate';

const source = path => readFile(new URL(path, import.meta.url));
const launcher = option => strToU8([
  '@echo off', 'setlocal',
  'powershell.exe -NoProfile -File "%~dp0install-codex-relay.ps1" ' + option,
  'if errorlevel 1 (pause & exit /b 1)', 'pause', '',
].join('\r\n'));

// Bundle only the relay and its JS dependencies. Never copy a checkout, .dev.vars or local config.
async function relayBundle() {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('./codex-relay.mjs', import.meta.url))],
    bundle: true, platform: 'node', format: 'esm', target: 'node22', write: false,
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  return bundle.outputFiles[0].contents;
}
export async function relayPackage() {
  return zipSync({
    'Installer.cmd': launcher(''),
    'Reconfigurer.cmd': launcher('-Reconfigure'),
    'install-codex-relay.ps1': strToU8('\ufeff' + (await source('./install-codex-relay.ps1')).toString('utf8').replace(/^\ufeff/, '')),
    'codex-relay.mjs': await relayBundle(),
    'LICENSE': await source('../../LICENSE'),
    'licenses/zod.txt': await source('../node_modules/zod/LICENSE'),
    'licenses/jpeg-js.txt': await source('../node_modules/jpeg-js/LICENSE'),
    'licenses/pngjs.txt': await source('../node_modules/pngjs/LICENSE'),
  }, { level: 6, mtime: new Date(2026, 0, 1) });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--bundle') await writeFile(process.argv[3], await relayBundle());
  else await writeFile(new URL('../dist/relay-windows.zip', import.meta.url), await relayPackage());
}
