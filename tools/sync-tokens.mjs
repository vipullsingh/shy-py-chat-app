// Generates mobile/src/theme/tokens.ts from design/tokens.json so app and designs share one palette.
//   node tools/sync-tokens.mjs          (run after every change to design/tokens.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const t = JSON.parse(readFileSync(join(root, 'design', 'tokens.json'), 'utf8'));
const j = (v) => JSON.stringify(v).replace(/"([A-Za-z_][A-Za-z0-9_]*)":/g, '$1: ').replace(/"/g, "'").replace(/,/g, ', ');
const colorKeys = Object.keys(t.themes.light);
const theme = (name) => `  ${name}: {\n${colorKeys.map((k) => `    ${k}: ${JSON.stringify(t.themes[name][k]).replace(/"/g, "'")},`).join('\n')}\n  },`;
const weights = Object.fromEntries(Object.entries(t.font.weight).map(([k, v]) => [k, String(v)]));

const out = `// GENERATED from design/tokens.json by tools/sync-tokens.mjs. Do not edit by hand:
// change design/tokens.json, then run \`node tools/sync-tokens.mjs\`.
// Never hard-code a hex value, border width or duration in a screen: read them
// from useTheme() — colours from .c, plus .border and .motion.

export const screen = ${j(t.screen)} as const;

export const fontSize = ${j(t.font.size)} as const;
// Line height as a multiple of the font size, so the whole scale stays in step when sizes change.
export const lineRatio = ${j(t.font.line)} as const;
export const fontWeight = ${j(weights)} as const;
// One loaded face per weight. Android ignores a numeric fontWeight on a custom font, so every
// weight is its own family and @/ui Text picks the family, never the number. Loaded in _layout.tsx.
export const fontFamily = ${j(t.font.app)} as const;

export const radius = ${j(t.radius)} as const;
// Heights of the shared @/ui controls. Never type a control height into a screen.
export const control = ${j(t.control)} as const;
export const space = ${j(t.space)} as const;
export const border = ${j(t.border)} as const;
export const motion = ${j(t.motion)} as const;

export const avatarPalette: readonly (readonly [string, string])[] = [
${t.avatar.map((p) => `  ['${p[0]}', '${p[1]}'],`).join('\n')}
];

// Geometry of the floating glass navigation pill (see \`bar*\` colours in the themes).
export const bar = ${j(t.bar)} as const;

// Frosted panels over a photo (O2 sign-in). Blur radii, translucent fills and the photo scrim.
export const glass = ${j(t.glass)} as const;

// Full-bleed call screens use the same night palette in both themes.
export const night = ${j(t.night)} as const;
export const brandGradient = ['${t.brand.from}', '${t.brand.to}'] as const;
export const coinColors = ${j(t.coin)} as const;
export const logoColors = ${j(t.logo)} as const;

export type Colors = {
${colorKeys.map((k) => `  ${k}: ${typeof t.themes.light[k]};`).join('\n')}
};

export const themes: { light: Colors; dark: Colors } = {
${theme('light')}
${theme('dark')}
};

export type ThemeName = keyof typeof themes;

// Same hash as design/src/kit.mjs so a person keeps one colour in design and app.
export function avatarColors(name: string): readonly [string, string] {
  let h = 7;
  for (const ch of String(name)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return avatarPalette[h % avatarPalette.length];
}
`;
writeFileSync(join(root, 'mobile', 'src', 'theme', 'tokens.ts'), out);
console.log('Wrote mobile/src/theme/tokens.ts');
