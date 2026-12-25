// GENERATED from design/tokens.json by tools/sync-tokens.mjs. Do not edit by hand:
// change design/tokens.json, then run `node tools/sync-tokens.mjs`.
// Never hard-code a hex value in a screen: read colours from useTheme().c.

export const screen = {width: 390, height: 844, margin: 20, touchTarget: 44} as const;

export const fontSize = {display: 28, title: 22, heading: 18, body: 15, label: 13, caption: 12, micro: 11} as const;
export const fontWeight = {regular: '400', medium: '500', semibold: '600', bold: '700', black: '800'} as const;

export const radius = {chip: 18, field: 16, card: 22, sheet: 32, button: 28, screen: 44} as const;
export const space = [0, 4, 8, 12, 16, 20, 24, 32, 40, 48] as const;

export const avatarPalette: readonly (readonly [string, string])[] = [
  ['#FFD0DF', '#8A1746'],
  ['#FFE0B8', '#8A4A00'],
  ['#E2F7B5', '#3B6100'],
  ['#CFE7FF', '#0B4A7A'],
  ['#FFD9CC', '#8A2B12'],
  ['#C9F2EE', '#0B5A52'],
  ['#FFF0A8', '#6B5200'],
];

// Full-bleed call screens use the same night palette in both themes.
export const night = {top: '#5C1242', bottom: '#14060F', ink: '#FFFFFF', ink2: '#F2C4D8', glass: '#FFFFFF'} as const;
export const brandGradient = ['#FF4D94', '#B00E5A'] as const;
export const coinColors = { fill: '#FFB020', ring: '#B86E00', ink: '#7A4B00' } as const;

export type Colors = {
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  primary: string;
  primaryInk: string;
  primarySoft: string;
  primaryText: string;
  accent: string;
  accentSoft: string;
  accentInk: string;
  good: string;
  goodSoft: string;
  goodInk: string;
  danger: string;
  dangerSoft: string;
  dangerInk: string;
  shadow: string;
  scrim: string;
  scrimOpacity: number;
};

export const themes: { light: Colors; dark: Colors } = {
  light: {
    bg: '#FFF6EE',
    surface: '#FFFFFF',
    surface2: '#FBE8DE',
    ink: '#1D0B16',
    ink2: '#6B5560',
    ink3: '#A38F98',
    line: '#F0DCD2',
    primary: '#DD0F66',
    primaryInk: '#FFFFFF',
    primarySoft: '#FFE1EC',
    primaryText: '#B80A52',
    accent: '#FF9A1F',
    accentSoft: '#FFEDD3',
    accentInk: '#8A4A00',
    good: '#12A150',
    goodSoft: '#E4FAB8',
    goodInk: '#2D6A00',
    danger: '#C81E1E',
    dangerSoft: '#FDE5E2',
    dangerInk: '#A11616',
    shadow: '#1D0B16',
    scrim: '#1D0B16',
    scrimOpacity: 0.55,
  },
  dark: {
    bg: '#140A12',
    surface: '#21121D',
    surface2: '#301C2A',
    ink: '#FFF3EE',
    ink2: '#CBB4C0',
    ink3: '#917A87',
    line: '#40283A',
    primary: '#FF4D94',
    primaryInk: '#2A0012',
    primarySoft: '#4A142E',
    primaryText: '#FF8FBB',
    accent: '#FFB347',
    accentSoft: '#40290B',
    accentInk: '#FFD08A',
    good: '#C6F432',
    goodSoft: '#2B3510',
    goodInk: '#D8FF70',
    danger: '#FF5A52',
    dangerSoft: '#451512',
    dangerInk: '#FF9C96',
    shadow: '#000000',
    scrim: '#000000',
    scrimOpacity: 0.65,
  },
};

export type ThemeName = keyof typeof themes;

// Same hash as design/src/kit.mjs so a person keeps one colour in design and app.
export function avatarColors(name: string): readonly [string, string] {
  let h = 7;
  for (const ch of String(name)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return avatarPalette[h % avatarPalette.length];
}
