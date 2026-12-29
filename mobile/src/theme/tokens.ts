// GENERATED from design/tokens.json by tools/sync-tokens.mjs. Do not edit by hand:
// change design/tokens.json, then run `node tools/sync-tokens.mjs`.
// Never hard-code a hex value, border width or duration in a screen: read them
// from useTheme() — colours from .c, plus .border and .motion.

export const screen = {width: 390, height: 844, margin: 16, touchTarget: 44} as const;

export const fontSize = {display: 24, title: 19, heading: 16, body: 14, label: 12, caption: 11, micro: 10} as const;
// Line height as a multiple of the font size, so the whole scale stays in step when sizes change.
export const lineRatio = {display: 1.14, title: 1.2, heading: 1.28, body: 1.42, label: 1.33, caption: 1.36, micro: 1.3} as const;
export const fontWeight = {regular: '400', medium: '500', semibold: '600', bold: '700', black: '800'} as const;
// One loaded face per weight. Android ignores a numeric fontWeight on a custom font, so every
// weight is its own family and @/ui Text picks the family, never the number. Loaded in _layout.tsx.
export const fontFamily = {regular: 'Poppins_400Regular', medium: 'Poppins_500Medium', semibold: 'Poppins_600SemiBold', bold: 'Poppins_700Bold', black: 'Poppins_800ExtraBold'} as const;

export const radius = {chip: 15, field: 12, card: 16, sheet: 26, button: 22, screen: 36} as const;
// Heights of the shared @/ui controls. Never type a control height into a screen.
export const control = {button: 44, buttonSmall: 38, chip: 30, field: 44, fieldMultiline: 104, topBar: 52, row: 50, rowSub: 58, segment: 34, tabBar: 56, avatar: 36, icon: 20, tag: 18} as const;
export const space = [0, 4, 8, 12, 16, 20, 24, 32, 40, 48] as const;
export const border = {hairline: 1, thin: 1.5, control: 2, ring: 2.5, badge: 3, stage: 4} as const;
export const motion = {fast: 160, base: 240, slow: 450, pulse: 700} as const;

export const avatarPalette: readonly (readonly [string, string])[] = [
  ['#FFD0DF', '#8A1746'],
  ['#FFE0B8', '#8A4A00'],
  ['#E2F7B5', '#3B6100'],
  ['#CFE7FF', '#0B4A7A'],
  ['#FFD9CC', '#8A2B12'],
  ['#C9F2EE', '#0B5A52'],
  ['#FFF0A8', '#6B5200'],
];

// Geometry of the floating glass navigation pill (see `bar*` colours in the themes).
export const bar = {blur: 34, gap: 20, inset: 14, merge: 18, overlap: 14, pad: 6, shadowOpacity: 0.2, shadowRadius: 16, shadowY: 8} as const;

// Frosted panels over a photo (O2 sign-in). Blur radii, translucent fills and the photo scrim.
export const glass = {blur: 48, photoBlur: 0, maxWidth: 430, fade: ['rgba(20, 6, 15, 0)', 'rgba(20, 6, 15, 1)'], blurSoft: 28, fill: 'rgba(255, 255, 255, 0.10)', fillStrong: 'rgba(255, 255, 255, 0.16)', line: 'rgba(255, 255, 255, 0.26)', scrim: ['rgba(20, 6, 15, 0.50)', 'rgba(20, 6, 15, 0.10)', 'rgba(20, 6, 15, 0.10)', 'rgba(20, 6, 15, 0.80)', 'rgba(20, 6, 15, 1)']} as const;

// Full-bleed call screens use the same night palette in both themes.
export const night = {top: '#5C1242', bottom: '#14060F', ink: '#FFFFFF', ink2: '#F2C4D8', glass: '#FFFFFF'} as const;
export const brandGradient = ['#FF4D94', '#B00E5A'] as const;
export const coinColors = {fill: '#FFB020', ring: '#B86E00', ink: '#7A4B00', softInk: '#4A2D00'} as const;
export const logoColors = {blush: '#FF8FA8'} as const;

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
  dangerOn: string;
  shadow: string;
  scrim: string;
  barFill: string;
  barFillFlat: string;
  barLine: string;
  barSheen: string;
  barTab: string;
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
    dangerOn: '#FFFFFF',
    shadow: '#1D0B16',
    scrim: '#1D0B16',
    barFill: 'rgba(255,255,255,0.84)',
    barFillFlat: 'rgba(255,252,249,0.96)',
    barLine: 'rgba(29,11,22,0.10)',
    barSheen: 'rgba(255,255,255,0.90)',
    barTab: 'rgba(255,255,255,0.55)',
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
    dangerOn: '#2A0710',
    shadow: '#000000',
    scrim: '#000000',
    barFill: 'rgba(40,23,35,0.86)',
    barFillFlat: 'rgba(38,22,33,0.97)',
    barLine: 'rgba(255,243,238,0.16)',
    barSheen: 'rgba(255,255,255,0.14)',
    barTab: 'rgba(255,255,255,0.08)',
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
