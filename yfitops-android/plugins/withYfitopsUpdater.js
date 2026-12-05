const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

function getPackagePath(packageName) {
  if (typeof packageName !== 'string' || !/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(packageName)) {
    throw new Error('Yfitops updater requires a valid Android package name.');
  }
  return packageName.split('.');
}

module.exports = function withYfitopsUpdater(config) {
  const packageName = config.android && config.android.package;
  const packagePath = getPackagePath(packageName);
  const javaPackagePath = packagePath.join(path.sep);
  const pluginDir = __dirname;

  config = withMainApplication(config, mod => {
    let contents = mod.modResults.contents;
    const packageImport = `import ${packageName}.YfitopsUpdaterPackage`;
    if (!contents.includes(packageImport)) {
      const packageDeclaration = /^(package\s+[\w.]+\s*\n)/m;
      if (!packageDeclaration.test(contents)) {
        throw new Error('Unable to register YfitopsUpdater: MainApplication has no package declaration.');
      }
      contents = contents.replace(packageDeclaration, `$1\n${packageImport}\n`);
    }

    const packageList = /(PackageList\(this\)\.packages\.apply\s*\{)/;
    if (!contents.includes('add(YfitopsUpdaterPackage())')) {
      if (!packageList.test(contents)) {
        throw new Error('Unable to register YfitopsUpdater in MainApplication.');
      }
      contents = contents.replace(packageList, '$1\n          add(YfitopsUpdaterPackage())');
    }

    mod.modResults.contents = contents;
    return mod;
  });

  config = withAndroidManifest(config, mod => {
    const application = mod.modResults.manifest.application?.[0];
    if (!application) throw new Error('Unable to configure the Yfitops APK installer provider.');
    application.provider = application.provider || [];
    if (!application.provider.some(provider =>
      provider.$?.['android:name'] === 'androidx.core.content.FileProvider'
      && provider.$?.['android:authorities'] === '${applicationId}.yfitops.fileprovider'
    )) {
      application.provider.push({
        $: {
          'android:name': 'androidx.core.content.FileProvider',
          'android:authorities': '${applicationId}.yfitops.fileprovider',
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
    application.receiver = application.receiver || [];
    if (!application.receiver.some(receiver =>
      receiver.$?.['android:name'] === `${packageName}.YfitopsWidgetProvider`
    )) {
      application.receiver.push({
        $: {
          'android:name': `${packageName}.YfitopsWidgetProvider`,
          'android:exported': 'false',
        },
        'intent-filter': [{
          action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }],
        }],
        'meta-data': [{
          $: {
            'android:name': 'android.appwidget.provider',
            'android:resource': '@xml/yfitops_widget_info',
          },
        }],
      });
    }
    return mod;
  });

  return withDangerousMod(config, ['android', async mod => {
    const projectRoot = mod.modRequest.platformProjectRoot;
    const sourceDir = path.join(projectRoot, 'app', 'src', 'main', 'java', ...packagePath);
    const resourceDir = path.join(projectRoot, 'app', 'src', 'main', 'res', 'xml');
    await fs.promises.mkdir(sourceDir, { recursive: true });
    await fs.promises.mkdir(resourceDir, { recursive: true });

    for (const file of ['YfitopsUpdaterModule.java', 'YfitopsUpdaterPackage.java', 'YfitopsWidgetProvider.java']) {
      const source = await fs.promises.readFile(path.join(pluginDir, 'android', file), 'utf8');
      const namespacedSource = source.replaceAll('__PACKAGE_NAME__', packageName);
      await fs.promises.writeFile(path.join(sourceDir, file), namespacedSource, 'utf8');
    }
    for (const file of ['yfitops_file_paths.xml', 'yfitops_widget_info.xml']) {
      await fs.promises.copyFile(path.join(pluginDir, 'android', file), path.join(resourceDir, file));
    }
    const layoutDir = path.join(projectRoot, 'app', 'src', 'main', 'res', 'layout');
    await fs.promises.mkdir(layoutDir, { recursive: true });
    await fs.promises.copyFile(
      path.join(pluginDir, 'android', 'yfitops_widget.xml'),
      path.join(layoutDir, 'yfitops_widget.xml')
    );
    return mod;
  }]);
};
