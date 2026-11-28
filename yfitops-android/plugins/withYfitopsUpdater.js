const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

function withUpdaterPackage(config) {
  return withMainApplication(config, mod => {
    const importLine = 'import com.musicapp.YfitopsUpdaterPackage';
    if (!mod.modResults.contents.includes(importLine)) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /^package .*$/m,
        match => `${match}\n\n${importLine}`
      );
    }

    const packageList = /PackageList\(this\)\.packages\.apply\s*\{/;
    if (!packageList.test(mod.modResults.contents)) {
      throw new Error('Could not register YfitopsUpdaterPackage in MainApplication');
    }
    if (!mod.modResults.contents.includes('add(YfitopsUpdaterPackage())')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        packageList,
        match => `${match}\n        add(YfitopsUpdaterPackage())`
      );
    }
    return mod;
  });
}

function withUpdaterProvider(config) {
  return withAndroidManifest(config, mod => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) throw new Error('Android manifest has no application element');

    application.provider ||= [];
    const authority = '${applicationId}.fileprovider';
    if (!application.provider.some(provider => provider.$?.['android:authorities'] === authority)) {
      application.provider.push({
        $: {
          'android:name': 'androidx.core.content.FileProvider',
          'android:authorities': authority,
          'android:exported': 'false',
          'android:grantUriPermissions': 'true',
        },
        'meta-data': [{
          $: {
            'android:name': 'android.support.FILE_PROVIDER_PATHS',
            'android:resource': '@xml/yfitops_file_paths',
          },
        }],
      });
    }
    return mod;
  });
}

function withUpdaterFiles(config) {
  return withDangerousMod(config, ['android', async mod => {
    const pluginDirectory = __dirname;
    const androidRoot = mod.modRequest.platformProjectRoot;
    const packageDirectory = path.join(androidRoot, 'app', 'src', 'main', 'java', 'com', 'musicapp');
    const resourceDirectory = path.join(androidRoot, 'app', 'src', 'main', 'res', 'xml');
    await fs.promises.mkdir(packageDirectory, { recursive: true });
    await fs.promises.mkdir(resourceDirectory, { recursive: true });
    for (const filename of ['YfitopsUpdaterModule.java', 'YfitopsUpdaterPackage.java']) {
      await fs.promises.copyFile(path.join(pluginDirectory, 'android', filename), path.join(packageDirectory, filename));
    }
    await fs.promises.writeFile(
      path.join(resourceDirectory, 'yfitops_file_paths.xml'),
      '<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="apk_updates" path="apk-updates/" /></paths>\n'
    );
    return mod;
  }]);
}

module.exports = config => withUpdaterFiles(withUpdaterProvider(withUpdaterPackage(config)));
