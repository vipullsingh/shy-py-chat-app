import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { prefs } from '@/lib/storage';

import { avatarColors, brandGradient, coinColors, fontSize, fontWeight, night, radius, screen, space, themes, type Colors, type ThemeName } from './tokens';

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
  space: typeof space;
  fontSize: typeof fontSize;
  fontWeight: typeof fontWeight;
  screen: typeof screen;
  brandGradient: typeof brandGradient;
  coinColors: typeof coinColors;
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
  const value = useMemo<Theme>(
    () => ({ c: themes[name], name, isDark: name === 'dark', mode, setMode, night, radius, space, fontSize, fontWeight, screen, brandGradient, coinColors, avatarColors }),
    [name, mode, setMode],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const t = useContext(ThemeContext);
  if (!t) throw new Error('useTheme must be used inside <ThemeProvider>');
  return t;
}
