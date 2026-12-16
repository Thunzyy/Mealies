const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');
const plist = require('@expo/plist').default;

// Use the same extension target builder and embed phase as the installed Expo Widgets plugin.
const widgets = path.dirname(require.resolve('expo-widgets/package.json'));
const withTarget = require(path.join(widgets, 'plugin/build/ios/xcode/withTargetXcodeProject')).default;
const targetName = 'MealieNotificationService';
const source = name => path.join(__dirname, 'notificationPhotos', name);

module.exports = function withNotificationPhotos(config) {
  const bundleIdentifier = config.ios.bundleIdentifier + '.' + targetName;
  const ios = (((config.extra.eas.build ??= {}).experimental ??= {}).ios ??= {});
  ios.appExtensions ??= [];
  if (!ios.appExtensions.some(entry => entry.targetName === targetName)) {
    ios.appExtensions.push({ targetName, bundleIdentifier, entitlements: {} });
  }
  const folder = path.join(config._internal.projectRoot, 'ios', targetName);
  const swift = path.join(folder, 'NotificationService.swift');
  config = withDangerousMod(config, ['ios', mod => {
    fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(source('NotificationService.swift'), swift);
    fs.writeFileSync(path.join(folder, targetName + '.entitlements'), plist.build({}));
    fs.writeFileSync(path.join(folder, 'Info.plist'), plist.build({
      CFBundleDisplayName: 'Mealie Mobile Photos',
      CFBundleVersion: '$(CURRENT_PROJECT_VERSION)',
      CFBundleShortVersionString: '$(MARKETING_VERSION)',
      NSExtension: {
        NSExtensionPointIdentifier: 'com.apple.usernotifications.service',
        NSExtensionPrincipalClass: '$(PRODUCT_MODULE_NAME).NotificationService',
      },
    }));
    return mod;
  }]);
  // INFOPLIST_FILE already points to this target's plist. Adding the basename to
  // the group makes node-xcode reuse the widget's Info.plist reference.
  config = withTarget(config, { targetName, bundleIdentifier, deploymentTarget: config.ios.deploymentTarget ?? '16.4',
    appleTeamId: config.ios.appleTeamId, getFileUris: () => [swift] });

  config = withDangerousMod(config, ['android', mod => {
    const dir = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java/mealie/notifications');
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(source('MealNotificationService.kt'), path.join(dir, 'MealNotificationService.kt'));
    return mod;
  }]);
  return withAndroidManifest(config, mod => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    const receiver = 'mealie.notifications.MealNotificationService';
    app.receiver ??= [];
    if (!app.receiver.some(entry => entry.$['android:name'] === receiver)) {
      app.receiver.push({
        $: { 'android:name': receiver, 'android:exported': 'false' },
        'intent-filter': [{ $: { 'android:priority': '1' },
          action: [{ $: { 'android:name': 'expo.modules.notifications.NOTIFICATION_EVENT' } }] }],
      });
    }
    return mod;
  });
};
