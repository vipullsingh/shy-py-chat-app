// Adds to app.json what depends on accounts that are set up outside this repository.
// Each part is skipped when its variable is not set, so a build without them still works
// (Google sign-in on iOS and Android push then stay off).
//
//   GOOGLE_IOS_URL_SCHEME   the reversed iOS client id (com.googleusercontent.apps.…) for Google sign-in on iOS
//   GOOGLE_SERVICES_JSON    path to google-services.json from Firebase, needed for push on Android
//
// The Google client ids the app uses at run time are EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and
// EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID (see src/features/onboarding/oauthNative.native.ts).
const { withGradleProperties } = require('expo/config-plugins');

// Windows without long-path support cannot build object files whose path passes 260 characters
// (react-native-gesture-handler's are about 340 under a normal project folder). Expo lifts CMake's
// limit to 1024 on the assumption that long paths are on; 0 gives CMake its own Windows limit back,
// so it shortens those file names itself.
const withShortNativePaths = (config) =>
  withGradleProperties(config, (cfg) => {
    const key = 'expo.android.cmakeObjectPathMax';
    cfg.modResults = cfg.modResults.filter((item) => !(item.type === 'property' && item.key === key));
    cfg.modResults.push({ type: 'property', key, value: '0' });
    return cfg;
  });

module.exports = ({ config }) => {
  const plugins = [...(config.plugins ?? [])];
  const android = { ...config.android };
  if (process.env.GOOGLE_IOS_URL_SCHEME) {
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme: process.env.GOOGLE_IOS_URL_SCHEME }]);
  }
  if (process.env.GOOGLE_SERVICES_JSON) {
    android.googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  }
  const next = { ...config, plugins, android };
  return process.platform === 'win32' ? withShortNativePaths(next) : next;
};
