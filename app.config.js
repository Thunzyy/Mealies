const { existsSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');

module.exports = ({ config }) => {
  const localFile = join(homedir(), '.config', 'mealie-mobile', 'google-services.json');
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON?.trim() || config.android?.googleServicesFile
    || (existsSync(localFile) ? localFile : undefined);
  const apnsEnvironment = process.env.MEALIE_APNS_ENV;
  const relayUrl = process.env.MEALIE_PUSH_RELAY_URL?.trim() || 'https://push-mealie.pgnrd.fr';
  const expoOwner = process.env.MEALIE_EXPO_OWNER;
  const expoProjectId = process.env.MEALIE_EAS_PROJECT_ID;
  if (expoOwner) config.owner = expoOwner;
  if (expoProjectId) {
    config.extra = { ...config.extra, eas: { ...config.extra?.eas, projectId: expoProjectId } };
  }
  if (googleServicesFile) config.android = { ...config.android, googleServicesFile };
  if (apnsEnvironment === 'development' || apnsEnvironment === 'production') {
    config.ios = { ...config.ios, entitlements: { ...config.ios?.entitlements, 'aps-environment': apnsEnvironment } };
  }
  const relay = new URL(relayUrl);
  if (relay.protocol !== 'https:' || relay.username || relay.password
      || /[\s\\?#]/.test(relayUrl) || relayUrl.length > 512) throw new Error('Invalid MEALIE_PUSH_RELAY_URL');
  config.extra = { ...config.extra, pushRelayUrl: relay.href.replace(/\/+$/, '') };
  return config;
};
