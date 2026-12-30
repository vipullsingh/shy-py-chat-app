// Generates mobile/src/voice/webview/livekitUmd.ts from the installed livekit-client, so the page
// that carries real voice inside Expo Go (a hidden WebView) runs the same client version as the
// rest of the app, with no network download.
//   node tools/voice-bridge.mjs         (run after every livekit-client upgrade)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = join(root, 'mobile', 'node_modules', 'livekit-client');
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;

let code = readFileSync(join(pkg, 'dist', 'livekit-client.umd.js'), 'utf8').replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '');
// The code sits inside a <script> element: nothing in it may look like the end of that element.
code = code.replace(/<\/(script)/gi, '<\\/$1');
if (code.includes('<!--')) throw new Error('livekit-client contains "<!--", which is not safe inside an inline <script>');

const out = `// GENERATED from livekit-client ${version} by tools/voice-bridge.mjs. Do not edit by hand:
// run \`node tools/voice-bridge.mjs\` after upgrading livekit-client.
// Development only: it is loaded behind __DEV__, so production bundles do not contain it.

export const LIVEKIT_CLIENT_VERSION = ${JSON.stringify(version)};

export const LIVEKIT_CLIENT_UMD = ${JSON.stringify(code)};
`;

writeFileSync(join(root, 'mobile', 'src', 'voice', 'webview', 'livekitUmd.ts'), out);
console.log(`voice bridge: livekit-client ${version}, ${Math.round(code.length / 1024)} KB`);
