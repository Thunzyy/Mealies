import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { unzipSync } from 'fflate';
import { relayPackage } from '../scripts/package-relay.mjs';

test('Windows relay runs outside the checkout and checks the automation role without claiming jobs', async () => {
  const files = unzipSync(await relayPackage());
  assert.deepEqual(Object.keys(files).sort(), [
    'Installer.cmd', 'LICENSE', 'Reconfigurer.cmd', 'codex-relay.mjs', 'install-codex-relay.ps1',
    'licenses/jpeg-js.txt', 'licenses/pngjs.txt', 'licenses/zod.txt',
  ]);
  const dir = await mkdtemp(join(tmpdir(), 'Mealie relay '));
  const script = join(dir, 'codex-relay.mjs');
  await writeFile(script, files['codex-relay.mjs']);
  const calls = [];
  let role = 'automation';
  const server = createServer((request, response) => {
    calls.push(request.url);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ role, job: null }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const config = JSON.stringify({ origin: 'http://127.0.0.1:' + server.address().port,
      automationToken: 'x'.repeat(48), cliPath: 'unused', codexHome: dir });
    const path = join(dir, 'config.json');
    await writeFile(path, config);
    const run = option => promisify(execFile)(process.execPath, [script, path, option], { cwd: dir });
    await run('--check');
    if (process.platform === 'win32') {
      const installer = join(dir, 'install-codex-relay.ps1');
      await writeFile(installer, files['install-codex-relay.ps1']);
      await writeFile(join(dir, 'cms-origin.txt'), JSON.parse(config).origin);
      const credentials = join(dir, 'credentials.json');
      await writeFile(credentials, JSON.stringify({ AUTOMATION_TOKEN: 'x'.repeat(48) }));
      const env = { ...process.env, LOCALAPPDATA: dir, APPDATA: dir };
      const { mkdir } = await import('node:fs/promises');
      const cli = join(dir, 'npm/node_modules/@openai/codex/bin');
      await mkdir(cli, { recursive: true });
      await writeFile(join(cli, 'codex.js'), '');
      const install = (...args) => promisify(execFile)('powershell.exe',
        ['-NoProfile', '-File', installer, '-NoShortcuts', '-NoStart', ...args], {env, cwd: dir, windowsHide: true});
      const saved = join(dir, 'MealieCatalogue/relay/config.json');
      await install('-SecretsFile', credentials);
      const valid = await readFile(saved, 'utf8');
      assert.equal(JSON.parse(valid).origin, JSON.parse(config).origin);
      await install();
      role = 'admin';
      await writeFile(credentials, JSON.stringify({ AUTOMATION_TOKEN: 'y'.repeat(48) }));
      await assert.rejects(install('-SecretsFile', credentials));
      assert.equal(JSON.parse(await readFile(saved,'utf8')).automationToken, JSON.parse(valid).automationToken);
      assert.deepEqual(calls.splice(1), Array(3).fill('/api/admin/session'));
    }
    role = 'admin';
    await assert.rejects(run('--check'), error => !error.stderr.includes('x'.repeat(48)));
    assert.deepEqual(calls, ['/api/admin/session', '/api/admin/session']);
    await run('--once');
    assert.deepEqual(calls.slice(2), ['/api/admin/contribution-batches/claim', '/api/admin/generations/claim']);
  } finally { server.close(); }
});
