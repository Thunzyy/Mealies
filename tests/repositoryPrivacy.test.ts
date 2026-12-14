import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { test } from 'node:test';

// A source archive has no index. In a checkout, use only the repository's rules.
test('Git excludes local configuration, credentials and build artifacts', { skip: !existsSync('.git') }, () => {
  const privateFiles = [
    '.env.local', 'cms/.dev.vars.production', 'cms/wrangler.production.jsonc',
    'push-relay/wrangler.staging.jsonc', 'google-services.json', 'GoogleService-Info.plist',
    'credentials.json', 'AuthKey_example.p8', 'release.keystore', 'cert.pem', 'data.sqlite',
    '.preview-expo-qr.png', '.local-data/session.json', '.workflow/profile.json',
  ];
  const tracked = execFileSync('git', ['ls-files', '-ci', '--exclude-per-directory=.gitignore'], { encoding: 'utf8' });
  assert.equal(tracked, '');
  const matches = execFileSync('git', ['check-ignore', '--verbose', '--no-index', '--stdin', '-z'], {
    encoding: 'utf8', input: privateFiles.join('\0') + '\0',
  }).split('\0');
  // Each record contains the rules file, line, pattern and input path.
  assert.deepEqual(matches.filter((_, i) => i % 4 === 3), privateFiles);
  for (let i = 0; i < privateFiles.length; i++) assert.equal(matches[i * 4], '.gitignore', privateFiles[i]);
});
