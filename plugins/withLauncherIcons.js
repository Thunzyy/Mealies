const fs = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, IOSConfig, withAndroidManifest, withDangerousMod, withXcodeProject } = require('@expo/config-plugins');
const { generateImageAsync } = require('@expo/image-utils');

const variants = ['white', 'black'];
const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const iconSet = variant => `AppIcon-${variant}`;
const source = variant => `assets/launcher/${variant}.png`;
// The A5 apron stays transparent over both native background colours.
const foregroundSource = 'assets/adaptive-icon.png';

module.exports = function withLauncherIcons(config) {
  config = withAndroidManifest(config, config => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(config.modResults);
    const aliasName = variant => `.LauncherIcon_${variant}`;
    const styles = ['default', ...variants];
    const aliases = app['activity-alias'] ?? [];
    const defaultAlias = aliases.find(alias => alias.$['android:name'] === aliasName('default'));
    const filters = activity['intent-filter'] ?? [];
    const launcher = filters.find(filter => filter.action?.some(action => action.$['android:name'] === 'android.intent.action.MAIN')
      && filter.category?.some(category => category.$['android:name'] === 'android.intent.category.LAUNCHER'))
      ?? defaultAlias?.['intent-filter']?.[0];
    if (!launcher) throw new Error('Main launcher intent filter is missing');

    activity['intent-filter'] = filters.filter(filter => filter !== launcher);
    app['activity-alias'] = [
      ...aliases.filter(alias => !styles.some(style => alias.$['android:name'] === aliasName(style))),
      ...styles.map(style => ({
        $: {
          'android:name': aliasName(style),
          'android:targetActivity': activity.$['android:name'],
          'android:enabled': String(style === 'default'),
          'android:exported': 'true',
          'android:icon': style === 'default' ? '@mipmap/ic_launcher' : `@mipmap/mealie_launcher_${style}`,
        },
        'intent-filter': [launcher],
      })),
    ];
    return config;
  });

  config = withDangerousMod(config, ['android', async config => {
    const { projectRoot, platformProjectRoot } = config.modRequest;
    const res = path.join(platformProjectRoot, 'app', 'src', 'main', 'res');
    const foreground = path.join(res, 'drawable-nodpi');
    const adaptive = path.join(res, 'mipmap-anydpi-v26');
    await fs.mkdir(foreground, { recursive: true });
    await fs.mkdir(adaptive, { recursive: true });

    for (const variant of variants) {
      const resource = `mealie_launcher_${variant}`;
      await fs.copyFile(path.join(projectRoot, foregroundSource), path.join(foreground, `${resource}_foreground.png`));
      await fs.writeFile(path.join(adaptive, `${resource}.xml`), `<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/${variant}" />
    <foreground android:drawable="@drawable/${resource}_foreground" />
</adaptive-icon>\n`);
      for (const [density, size] of Object.entries(densities)) {
        const folder = path.join(res, `mipmap-${density}`);
        const icon = await generateImageAsync({ projectRoot, cacheType: 'launcher-icon' }, {
          src: source(variant), width: size, height: size, resizeMode: 'contain',
        });
        await fs.mkdir(folder, { recursive: true });
        await fs.writeFile(path.join(folder, `${resource}.png`), icon.source);
      }
    }
    return config;
  }]);

  return withXcodeProject(config, async config => {
    const { projectName, projectRoot, platformProjectRoot } = config.modRequest;
    const project = config.modResults;
    const { target } = IOSConfig.XcodeUtils.getApplicationNativeTarget({ project, projectName });
    const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(project, target.buildConfigurationList);
    for (const [, configuration] of configurations) {
      configuration.buildSettings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES = `"${variants.map(iconSet).join(' ')}"`;
    }
    for (const variant of variants) {
      const folder = path.join(platformProjectRoot, projectName, 'Images.xcassets', `${iconSet(variant)}.appiconset`);
      await fs.mkdir(folder, { recursive: true });
      await fs.copyFile(path.join(projectRoot, source(variant)), path.join(folder, 'Icon.png'));
      await fs.writeFile(path.join(folder, 'Contents.json'), JSON.stringify({
        images: [{ filename: 'Icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }],
        info: { author: 'xcode', version: 1 },
      }, null, 2));
    }
    return config;
  });
};
