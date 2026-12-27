// Adds to app.json what depends on accounts that are set up outside this repository.
// Each part is skipped when its variable is not set, so a build without them still works
// (Google sign-in on iOS and Android push then stay off).
//
//   GOOGLE_IOS_URL_SCHEME   the reversed iOS client id (com.googleusercontent.apps.…) for Google sign-in on iOS
//   GOOGLE_SERVICES_JSON    path to google-services.json from Firebase, needed for push on Android
//
// The Google client ids the app uses at run time are EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and
// EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID (see src/features/onboarding/oauthNative.native.ts).
module.exports = ({ config }) => {
  const plugins = [...(config.plugins ?? [])];
  const android = { ...config.android };
  if (process.env.GOOGLE_IOS_URL_SCHEME) {
    plugins.push(['@react-native-google-signin/google-signin', { iosUrlScheme: process.env.GOOGLE_IOS_URL_SCHEME }]);
  }
  if (process.env.GOOGLE_SERVICES_JSON) {
    android.googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  }
  return { ...config, plugins, android };
};
