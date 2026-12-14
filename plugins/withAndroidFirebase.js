const { withDangerousMod } = require('@expo/config-plugins');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');

// Secret file variables exist on the EAS worker, not during local config evaluation.
module.exports = function withAndroidFirebase(config) {
  return withDangerousMod(config, ['android', async mod => {
    const file = mod.android?.googleServicesFile;
    if (!file) throw new Error('Android push requires GOOGLE_SERVICES_JSON or ~/.config/mealie-mobile/google-services.json');
    const data = JSON.parse(await readFile(resolve(mod.modRequest.projectRoot, file), 'utf8'));
    const client = data.client?.find(item => item.client_info?.android_client_info?.package_name === mod.android.package);
    const sender = data.project_info?.project_number;
    if (data.private_key || data.client_email || !sender || !client?.client_info?.mobilesdk_app_id?.startsWith(`1:${sender}:android:`)
        || !client.api_key?.some(key => key.current_key)) {
      throw new Error(`Expected the Firebase Android client configuration for ${mod.android.package}`);
    }
    return mod;
  }]);
};
