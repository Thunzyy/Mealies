const fs = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('@expo/config-plugins');

/**
 * Android Auto Backup for the user's own data. expo-secure-store's default rules back up shared
 * preferences only; these rules keep that (still without SecureStore, whose Keystore key never
 * survives an uninstall) and add the folder where src/lib/reinstallBackupStore.ts copies the nutrition
 * goals and weigh-ins, so Google restores them when the app is installed again.
 * expo-secure-store runs with configureAndroidBackup: false so the two sets of rules never compete.
 */
const RULES = 'mealie_backup_rules';
const EXTRACTION = 'mealie_data_extraction_rules';
const includes = `    <include domain="sharedpref" path="."/>
    <exclude domain="sharedpref" path="SecureStore"/>
    <include domain="file" path="reinstall-backup/"/>`;

module.exports = function withReinstallBackup(config) {
  config = withAndroidManifest(config, config => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    app.$['android:allowBackup'] = 'true';
    app.$['android:fullBackupContent'] = `@xml/${RULES}`;
    app.$['android:dataExtractionRules'] = `@xml/${EXTRACTION}`;
    return config;
  });
  return withDangerousMod(config, ['android', async config => {
    const xml = path.join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    await fs.mkdir(xml, { recursive: true });
    // Android 11 and lower.
    await fs.writeFile(path.join(xml, `${RULES}.xml`), `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
${includes.replace(/^ {2}/gm, '')}
</full-backup-content>
`);
    // Android 12 and higher: cloud backup and device-to-device transfer.
    await fs.writeFile(path.join(xml, `${EXTRACTION}.xml`), `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
${includes}
  </cloud-backup>
  <device-transfer>
${includes}
  </device-transfer>
</data-extraction-rules>
`);
    return config;
  }]);
};
