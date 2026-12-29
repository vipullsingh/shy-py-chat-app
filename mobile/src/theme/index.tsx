import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { prefs } from '@/lib/storage';

import { avatarColors, border, brandGradient, coinColors, control, fontFamily, fontSize, fontWeight, lineRatio, logoColors, motion, night, radius, screen, space, themes, type Colors, type ThemeName } from './tokens';

export * from './tokens';

export type ThemeMode = 'system' | ThemeName;

export type Theme = {
  /** Colours of the active theme. */
  c: Colors;
  /** 'light' or 'dark' after resolving the system setting. */
  name: ThemeName;
  isDark: boolean;
  /** The user's choice: follow the system, or force light / dark. */
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  night: typeof night;
  radius: typeof radius;
  /** Heights of the shared controls: button, chip, field, row, topBar… */
  control: typeof control;
  /** Border widths: hairline, thin, control, ring, badge, stage. */
  border: typeof border;
  /** Animation durations in ms: fast, base, slow, pulse. */
  motion: typeof motion;
  space: typeof space;
  fontSize: typeof fontSize;
  lineRatio: typeof lineRatio;
  fontWeight: typeof fontWeight;
  fontFamily: typeof fontFamily;
  screen: typeof screen;
  brandGradient: typeof brandGradient;
  coinColors: typeof coinColors;
  logoColors: typeof logoColors;
  avatarColors: typeof avatarColors;
};

const KEY = 'shypy.theme';
const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');

  useEffect(() => {
    prefs.get(KEY).then((v) => {
      if (v === 'light' || v === 'dark' || v === 'system') setModeState(v);
    });
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void prefs.set(KEY, next);
  }, []);

  const name: ThemeName = mode === 'system' ? (system === 'dark' ? 'dark' : 'light') : mode;
  const value = useMemo<Theme>(() => ({ c: themes[name], name, isDark: name === 'dark', mode, setMode, night, radius, control, border, motion, space, fontSize, lineRatio, fontWeight, fontFamily, screen, brandGradient, coinColors, logoColors, avatarColors }), [name, mode, setMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const t = useContext(ThemeContext);
  if (!t) throw new Error('useTheme must be used inside <ThemeProvider>');
  return t;
}
