// Signs the Android release build with your own key instead of the shared debug key.
// Set SNAPBITE_KEYSTORE (path) and SNAPBITE_KEYSTORE_PASSWORD when building; without
// them the build falls back to the debug key, so nothing breaks for other developers.
// The key alias is "snapbite" (SNAPBITE_KEY_ALIAS overrides it).
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = (config) =>
  withAppBuildGradle(config, (cfg) => {
    let s = cfg.modResults.contents;
    if (s.includes('SNAPBITE_KEYSTORE')) return cfg;

    const signing = `signingConfigs {
        release {
            if (System.getenv('SNAPBITE_KEYSTORE')) {
                storeFile file(System.getenv('SNAPBITE_KEYSTORE'))
                storePassword System.getenv('SNAPBITE_KEYSTORE_PASSWORD')
                keyAlias System.getenv('SNAPBITE_KEY_ALIAS') ?: 'snapbite'
                keyPassword System.getenv('SNAPBITE_KEYSTORE_PASSWORD')
            }
        }
`;
    if (!/signingConfigs \{\n/.test(s)) throw new Error('withReleaseSigning: signingConfigs block not found');
    s = s.replace(/signingConfigs \{\n/, signing);

    // The release build type is the last one that uses the debug signing config.
    const marker = 'signingConfig signingConfigs.debug';
    const at = s.lastIndexOf(marker);
    if (at < 0) throw new Error('withReleaseSigning: release signingConfig not found');
    s = s.slice(0, at) + "signingConfig System.getenv('SNAPBITE_KEYSTORE') ? signingConfigs.release : signingConfigs.debug" + s.slice(at + marker.length);

    cfg.modResults.contents = s;
    return cfg;
  });
