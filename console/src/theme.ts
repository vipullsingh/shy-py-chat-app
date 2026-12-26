// Colours, type and radii come from design/tokens.json (the single source of truth); nothing is hard-coded here.
import tokens from '../../design/tokens.json';

type Theme = Record<string, string | number>;

export function applyTheme() {
  const light = window.matchMedia('(prefers-color-scheme: light)');
  const set = () => {
    const theme: Theme = light.matches ? tokens.themes.light : tokens.themes.dark; // dark is the hero theme
    const root = document.documentElement.style;
    for (const [name, value] of Object.entries(theme)) root.setProperty(`--${name}`, String(value));
    root.setProperty('--font', tokens.font.family);
    for (const [name, value] of Object.entries(tokens.font.size)) root.setProperty(`--fs-${name}`, `${value}px`);
    for (const [name, value] of Object.entries(tokens.radius)) root.setProperty(`--r-${name}`, `${value}px`);
    document.documentElement.style.colorScheme = light.matches ? 'light' : 'dark';
  };
  set();
  light.addEventListener('change', set);
}
