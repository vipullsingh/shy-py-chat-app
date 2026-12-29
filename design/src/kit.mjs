// ShyPy SVG design kit. Every screen is composed from these helpers so that
// spacing, type and colour stay consistent. Colours come from design/tokens.json
// through the mutable theme object T (set by build.mjs before each render).
import { readFileSync } from 'node:fs';
import { ICONS } from './icons.mjs';

export const TOKENS = JSON.parse(readFileSync(new URL('../tokens.json', import.meta.url), 'utf8'));
export const W = TOKENS.screen.width;
export const H = TOKENS.screen.height;
export const M = TOKENS.screen.margin;
export const NIGHT = TOKENS.night;
export const COIN = TOKENS.coin;
export const LOGO = TOKENS.logo;
export const BORDER = TOKENS.border;
// Control heights, shared with the app (mobile/src/ui reads the same tokens).
export const CTRL = TOKENS.control;
export const T = {};
export const setTheme = (name) => {
  for (const k of Object.keys(T)) delete T[k];
  Object.assign(T, TOKENS.themes[name], { name });
};

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attrs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join('');

// ---------- primitives ----------
export const rect = (x, y, w, h, o = {}) =>
  `<rect${attrs({ x, y, width: w, height: h, rx: o.r, fill: o.fill ?? 'none', stroke: o.stroke, 'stroke-width': o.stroke ? o.sw ?? 1 : undefined, opacity: o.opacity, 'stroke-dasharray': o.dash, filter: o.filter })}/>`;
export const circle = (cx, cy, r, o = {}) =>
  `<circle${attrs({ cx, cy, r, fill: o.fill ?? 'none', stroke: o.stroke, 'stroke-width': o.stroke ? o.sw ?? 1 : undefined, opacity: o.opacity, filter: o.filter })}/>`;
export const line = (x1, y1, x2, y2, o = {}) =>
  `<line${attrs({ x1, y1, x2, y2, stroke: o.stroke ?? T.line, 'stroke-width': o.sw ?? 1, 'stroke-linecap': 'round', opacity: o.opacity })}/>`;
export const txt = (x, y, s, o = {}) =>
  `<text${attrs({ x, y, 'font-size': o.size ?? 14, 'font-weight': o.weight ?? 400, fill: o.fill ?? T.ink, 'text-anchor': o.anchor, opacity: o.opacity, 'letter-spacing': o.ls ?? ((o.size ?? 14) >= 20 && (o.weight ?? 400) >= 700 ? -0.6 : undefined) })}>${esc(s)}</text>`;

// ---------- text measuring and wrapping (approximate, tuned for Inter / Segoe UI) ----------
export const textW = (s, size = 14, weight = 400) => {
  let w = 0;
  for (const ch of String(s)) {
    if (ch === ' ') w += 0.28;
    else if ("il.,:;'|!jI·".includes(ch)) w += 0.27;
    else if ('ftr()-'.includes(ch)) w += 0.36;
    else if ('mwMW@'.includes(ch)) w += 0.84;
    else if (ch >= 'A' && ch <= 'Z') w += 0.67;
    else if (ch >= '0' && ch <= '9') w += 0.6;
    else w += 0.55;
  }
  return w * size * (weight >= 600 ? 1.05 : 1);
};
export const wrap = (s, maxW, size = 14, weight = 400) => {
  const lines = [];
  let cur = '';
  for (const word of String(s).split(' ')) {
    const next = cur ? cur + ' ' + word : word;
    if (cur && textW(next, size, weight) > maxW) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
};
// Wrapped paragraph. y is the first baseline. Returns [svg, height].
export const para = (x, y, s, maxW, o = {}) => {
  const size = o.size ?? 14;
  const lh = o.lh ?? Math.round(size * 1.45);
  let lines = wrap(s, maxW, size, o.weight);
  if (o.max && lines.length > o.max) {
    lines = lines.slice(0, o.max);
    lines[o.max - 1] = lines[o.max - 1].replace(/.{0,2}$/, '') + '…';
  }
  return [lines.map((l, i) => txt(x, y + i * lh, l, { ...o, size })).join(''), lines.length * lh];
};

// ---------- icons ----------
export const icon = (name, x, y, size = 24, color = T.ink, o = {}) => {
  if (!ICONS[name]) throw new Error(`Unknown icon: ${name}`);
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="${o.fill ?? 'none'}" stroke="${color}" color="${color}" stroke-width="${o.sw ?? 2}" stroke-linecap="round" stroke-linejoin="round"${o.opacity ? ` opacity="${o.opacity}"` : ''}>${ICONS[name]}</g>`;
};
// Icon inside a tinted circle, used for list rows and feature bullets.
export const iconDisc = (name, cx, cy, r, o = {}) =>
  circle(cx, cy, r, { fill: o.bg ?? T.primarySoft }) + icon(name, cx - r * 0.55, cy - r * 0.55, r * 1.1, o.color ?? T.primaryText, o);

// ---------- brand ----------
// The ShyPy mark: a speech bubble with two shy eyes and a blush.
export const logo = (cx, cy, s = 1, o = {}) => {
  const fill = o.fill ?? T.primary;
  const eye = o.eye ?? '#FFFFFF';
  return `<g transform="translate(${cx} ${cy}) scale(${s})"><path d="M-34 -8a26 26 0 0 1 26-26h16a26 26 0 0 1 26 26v6a26 26 0 0 1-26 26h-10l-16 13 3-15a26 26 0 0 1-19-24z" fill="${fill}"/><ellipse cx="-10" cy="-7" rx="4.500" ry="6.500" fill="${eye}"/><ellipse cx="12" cy="-7" rx="4.500" ry="6.500" fill="${eye}"/><ellipse cx="-20" cy="6" rx="5.500" ry="3" fill="${LOGO.blush}" opacity="0.9"/><ellipse cx="22" cy="6" rx="5.500" ry="3" fill="${LOGO.blush}" opacity="0.9"/></g>`;
};
export const coin = (cx, cy, r) =>
  circle(cx, cy, r, { fill: COIN.fill }) + circle(cx, cy, r * 0.7, { stroke: COIN.ring, sw: Math.max(1, r * 0.12) }) + txt(cx, cy + r * 0.34, 'S', { size: r * 0.95, weight: 800, fill: COIN.ink, anchor: 'middle' });
export const coinPill = (xRight, y, amount, o = {}) => {
  const label = String(amount);
  const w = 38 + textW(label, 13, 700);
  return rect(xRight - w, y, w, 30, { r: 15, fill: o.fill ?? T.accentSoft }) + coin(xRight - w + 15, y + 15, 9) + txt(xRight - 10, y + 20, label, { size: 13, weight: 700, fill: o.color ?? T.accentInk, anchor: 'end' });
};

// ---------- people ----------
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
export const avatarColors = (name) => TOKENS.avatar[hash(name) % TOKENS.avatar.length];
export const avatar = (cx, cy, r, name, o = {}) => {
  const [bg, fg] = avatarColors(name);
  let s = '';
  if (o.ring) s += circle(cx, cy, r + 4, { stroke: o.ring === true ? T.good : o.ring, sw: 2.5 });
  s += circle(cx, cy, r, { fill: bg, filter: o.blur ? 'url(#blur)' : undefined });
  if (!o.blur) s += txt(cx, cy + r * 0.34, name[0].toUpperCase(), { size: r * 0.95, weight: 700, fill: fg, anchor: 'middle' });
  if (o.online) s += circle(cx + r * 0.7, cy + r * 0.7, Math.max(4.5, r * 0.26), { fill: T.good, stroke: o.onlineStroke ?? T.surface, sw: 2 });
  return s;
};
// Placeholder for a photo or cover image.
export const cover = (x, y, w, h, seed, o = {}) => {
  const [bg, fg] = avatarColors(seed);
  const r = Math.min(w, h);
  return (
    rect(x, y, w, h, { r: o.r ?? 0, fill: bg }) +
    circle(x + w * 0.78, y + h * 0.3, r * 0.2, { fill: fg, opacity: 0.12 }) +
    circle(x + w * 0.2, y + h * 0.72, r * 0.14, { fill: fg, opacity: 0.1 }) +
    (o.icon ? icon(o.icon, x + w / 2 - r * 0.18, y + h / 2 - r * 0.18, r * 0.36, fg, { opacity: 0.55 }) : '')
  );
};
export const ratingText = (x, y, value, o = {}) => {
  const size = o.size ?? 12;
  return icon('star', x, y - size + 1, size, COIN.fill, { fill: COIN.fill, sw: 1 }) + txt(x + size + 3, y, value, { size, weight: 600, fill: o.fill ?? T.ink2 });
};
export const stars = (x, y, n, size = 36, gap = 10) =>
  [0, 1, 2, 3, 4].map((i) => icon('star', x + i * (size + gap), y, size, i < n ? COIN.fill : T.ink3, { fill: i < n ? COIN.fill : 'none', sw: 1.6 })).join('');

// ---------- controls ----------
export const btn = (x, y, w, label, o = {}) => {
  const h = o.h ?? CTRL.button;
  const kinds = {
    primary: [T.primary, T.primaryInk, null],
    soft: [T.primarySoft, T.primaryText, null],
    outline: [T.surface, T.ink, T.line],
    ghost: ['none', T.primaryText, null],
    danger: [T.danger, T.dangerOn, null],
    dangerSoft: [T.dangerSoft, T.dangerInk, null],
    glass: ['#FFFFFF', '#FFFFFF', null],
  };
  const [fill, color, stroke] = kinds[o.kind ?? 'primary'];
  const solid = (o.kind ?? 'primary') === 'primary' || o.kind === 'danger';
  const size = o.size ?? (h >= 48 ? 16 : 14);
  const tw = textW(label, size, 600);
  const iw = o.icon ? size + 6 + 8 : 0;
  const start = x + (w - tw - iw) / 2;
  return (
    `<g${o.disabled ? ' opacity="0.45"' : ''}>` +
    // Solid buttons sit on a hard "sticker" shadow instead of a soft blur.
    (solid && h >= 44 && !o.flat ? rect(x, y + 4, w, h, { r: h / 2, fill: T.shadow }) : '') +
    (o.kind === 'glass' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#FFFFFF" fill-opacity="0.14"/>` : rect(x, y, w, h, { r: h / 2, fill, stroke: solid && h >= 44 ? T.shadow : stroke, sw: 1.5 })) +
    (o.icon ? icon(o.icon, start, y + (h - size - 6) / 2, size + 6, color) : '') +
    txt(start + iw, y + h / 2 + size * 0.36, label, { size, weight: 600, fill: color }) +
    '</g>'
  );
};
export const link = (x, y, s, o = {}) => txt(x, y, s, { size: 14, weight: 600, fill: T.primaryText, ...o });

export const chipW = (label, o = {}) => textW(label, o.size ?? 13, 500) + (o.padX ?? 14) * 2 + (o.icon ? 20 : 0);
export const chip = (x, y, label, o = {}) => {
  const h = o.h ?? CTRL.chip;
  const size = o.size ?? 13;
  const w = chipW(label, o);
  const tones = {
    default: o.active ? [T.primary, T.primaryInk, null] : [T.surface, T.ink, T.line],
    soft: [T.primarySoft, T.primaryText, null],
    good: [T.goodSoft, T.goodInk, null],
    accent: [T.accentSoft, T.accentInk, null],
    danger: [T.dangerSoft, T.dangerInk, null],
    muted: [T.surface2, T.ink2, null],
  };
  const [fill, color, stroke] = tones[o.tone ?? 'default'];
  return (
    rect(x, y, w, h, { r: h / 2, fill, stroke }) +
    (o.icon ? icon(o.icon, x + (o.padX ?? 14) - 2, y + (h - 16) / 2, 16, color) : '') +
    txt(x + (o.padX ?? 14) + (o.icon ? 20 : 0), y + h / 2 + size * 0.36, label, { size, weight: 500, fill: color })
  );
};
// Wrapping row of chips. Returns [svg, height].
export const flow = (x, y, maxW, labels, o = {}) => {
  const h = o.h ?? CTRL.chip;
  const gap = o.gap ?? 8;
  let cx = x;
  let cy = y;
  let s = '';
  labels.forEach((label, i) => {
    const co = { ...o, active: o.active?.includes(i), icon: o.icons?.[i], tone: o.tones?.[i] ?? o.tone };
    const w = chipW(label, co);
    if (cx + w > x + maxW && cx > x) {
      cx = x;
      cy += h + gap;
    }
    s += chip(cx, cy, label, co);
    cx += w + gap;
  });
  return [s, cy + h - y];
};
// Small label such as "Plus", "LIVE" or "Promoted".
export const tagW = (label, size = 11) => textW(label, size, 700) + 14;
export const tag = (x, y, label, o = {}) => {
  const size = o.size ?? 11;
  const tones = { primary: [T.primary, T.primaryInk], accent: [T.accentSoft, T.accentInk], good: [T.goodSoft, T.goodInk], danger: [T.danger, T.dangerOn], soft: [T.primarySoft, T.primaryText], muted: [T.surface2, T.ink2], gold: [COIN.fill, COIN.softInk] };
  const [fill, color] = tones[o.tone ?? 'soft'];
  return rect(x, y, tagW(label, size), size + 9, { r: (size + 9) / 2, fill }) + txt(x + 7, y + size + 3, label, { size, weight: 700, fill: color });
};
export const toggle = (x, y, on) => rect(x, y, 48, 28, { r: 14, fill: on ? T.primary : T.ink3, opacity: on ? 1 : 0.5 }) + circle(on ? x + 34 : x + 14, y + 14, 11, { fill: '#FFFFFF' });
export const checkbox = (x, y, on, size = 22) => rect(x, y, size, size, { r: 6, fill: on ? T.primary : T.surface, stroke: on ? T.primary : T.ink3, sw: 1.5 }) + (on ? icon('check', x + 3, y + 3, size - 6, T.primaryInk, { sw: 2.6 }) : '');
export const radio = (cx, cy, on) => circle(cx, cy, 10, { stroke: on ? T.primary : T.ink3, sw: 2 }) + (on ? circle(cx, cy, 5, { fill: T.primary }) : '');

export const field = (x, y, w, o = {}) => {
  const h = o.h ?? CTRL.field;
  let s = '';
  if (o.label) s += txt(x + 2, y - 9, o.label, { size: 13, weight: 600, fill: T.ink2 });
  s += rect(x, y, w, h, { r: 14, fill: T.surface, stroke: o.error ? T.danger : o.focus ? T.primary : T.line, sw: o.focus || o.error ? 1.8 : 1 });
  let tx = x + 16;
  if (o.icon) {
    s += icon(o.icon, x + 14, y + (o.multiline ? 14 : h / 2 - 10), 20, T.ink3);
    tx = x + 44;
  }
  const ty = o.multiline ? y + 28 : y + h / 2 + 5;
  if (o.value) s += o.multiline ? para(tx, ty, o.value, w - (tx - x) - 16, { size: 15 })[0] : txt(tx, ty, o.value, { size: 15 });
  else if (o.placeholder) s += txt(tx, ty, o.placeholder, { size: 15, fill: T.ink3 });
  if (o.right) s += icon(o.right, x + w - 36, y + h / 2 - 10, 20, T.ink3);
  if (o.counter) s += txt(x + w - 14, y + h - 12, o.counter, { size: 12, fill: T.ink3, anchor: 'end' });
  if (o.help) s += txt(x + 2, y + h + 18, o.help, { size: 12, fill: o.error ? T.danger : T.ink3 });
  return s;
};

export const segments = (x, y, w, labels, active, o = {}) => {
  const h = o.h ?? 40;
  const sw = (w - 8) / labels.length;
  return (
    rect(x, y, w, h, { r: h / 2, fill: T.surface2 }) +
    labels
      .map((l, i) => (i === active ? rect(x + 4 + i * sw, y + 4, sw, h - 8, { r: (h - 8) / 2, fill: T.surface }) : '') + txt(x + 4 + i * sw + sw / 2, y + h / 2 + 5, l, { size: o.size ?? 14, weight: i === active ? 700 : 500, fill: i === active ? T.primaryText : T.ink2, anchor: 'middle' }))
      .join('')
  );
};
export const tabs = (y, labels, active, o = {}) => {
  const x = o.x ?? 0;
  const w = (o.w ?? W) / labels.length;
  return (
    line(x, y + 44, x + (o.w ?? W), y + 44) +
    labels
      .map((l, i) => txt(x + i * w + w / 2, y + 28, l, { size: 15, weight: i === active ? 700 : 500, fill: i === active ? T.primaryText : T.ink2, anchor: 'middle' }) + (i === active ? rect(x + i * w + w / 2 - 28, y + 41, 56, 3, { r: 1.5, fill: T.primary }) : ''))
      .join('')
  );
};

// ---------- surfaces ----------
export const card = (x, y, w, h, o = {}) => rect(x, y, w, h, { r: o.r ?? 22, fill: o.fill ?? T.surface, stroke: o.stroke === null ? undefined : o.stroke ?? T.line, sw: o.sw });
export const sectionLabel = (x, y, s, o = {}) => txt(x, y, s.toUpperCase(), { size: 12, weight: 700, fill: T.ink2, ls: 0.6, ...o });

// A grouped list card (settings style). rows: {icon,title,sub,value,toggle,chev,danger,tag,avatar,iconTone}
// Returns [svg, height].
export const group = (y, rows, o = {}) => {
  const x = o.x ?? 16;
  const w = o.w ?? W - 32;
  const rh = o.rh ?? 54;
  let s = '';
  let cy = y;
  if (o.label) {
    s += sectionLabel(x + 6, y + 12, o.label);
    cy += 26;
  }
  const top = cy;
  const heights = rows.map((r) => r.h ?? (r.sub ? Math.max(rh, 64) : rh));
  const total = heights.reduce((a, b) => a + b, 0);
  s += card(x, top, w, total);
  rows.forEach((r, i) => {
    const h = heights[i];
    const mid = cy + h / 2;
    let tx = x + 16;
    const color = r.danger ? T.dangerInk : T.ink;
    if (r.icon) {
      s += icon(r.icon, x + 16, mid - 11, 22, r.danger ? T.dangerInk : T.ink2);
      tx = x + 52;
    }
    if (r.avatar) {
      s += avatar(x + 34, mid, 18, r.avatar, { online: r.online });
      tx = x + 64;
    }
    s += txt(tx, r.sub ? mid - 3 : mid + 5, r.title, { size: 15, weight: 500, fill: color });
    if (r.tag) s += tag(tx + textW(r.title, 15, 500) + 8, mid - (r.sub ? 17 : 9), r.tag, { tone: r.tagTone ?? 'gold' });
    if (r.sub) s += txt(tx, mid + 15, r.sub, { size: 12, fill: T.ink2 });
    let rx = x + w - 16;
    if (r.toggle !== undefined) s += toggle(rx - 48, mid - 14, r.toggle);
    else {
      if (r.chev !== false && !r.plain) {
        s += icon('chev', rx - 18, mid - 9, 18, T.ink3);
        rx -= 24;
      }
      if (r.value) s += txt(rx, mid + 5, r.value, { size: 14, fill: r.valueFill ?? T.ink2, anchor: 'end' });
    }
    if (i < rows.length - 1) s += line(tx, cy + h, x + w, cy + h);
    cy += h;
  });
  return [s, cy - y];
};

// ---------- chrome ----------
export const statusBar = (o = {}) => {
  const c = o.fill ?? T.ink;
  return (
    txt(30, 30, '9:41', { size: 15, weight: 700, fill: c }) +
    [0, 1, 2, 3].map((i) => rect(W - 96 + i * 6, 26 - i * 3, 4, 5 + i * 3, { r: 1, fill: c })).join('') +
    `<path d="M${W - 67} 23a9 9 0 0 1 14 0M${W - 64.500} 26.500a5.500 5.500 0 0 1 9 0" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` +
    circle(W - 60, 30, 1.6, { fill: c }) +
    rect(W - 46, 19.5, 24, 12, { r: 3.5, stroke: c, sw: 1.2, opacity: 0.6 }) +
    rect(W - 44, 21.5, 16, 8, { r: 2, fill: c }) +
    rect(W - 20.5, 23.5, 2, 4, { r: 1, fill: c, opacity: 0.6 })
  );
};
export const homeIndicator = (o = {}) => rect((W - 134) / 2, H - 13, 134, 5, { r: 2.5, fill: o.fill ?? T.ink, opacity: 0.3 });

// Top bar. o: back, close, title, sub, right:[icon|{icon,dot,label}], color
export const topBar = (title, o = {}) => {
  const c = o.color ?? T.ink;
  let s = '';
  let tx = M;
  if (o.back || o.close) {
    s += icon(o.back ? 'back' : 'close', 14, 60, 24, c);
    tx = 52;
  }
  if (title) s += txt(tx, o.sub ? 72 : 79, title, { size: o.large ? 26 : 18, weight: o.large ? 800 : 700, fill: c });
  if (o.sub) s += txt(tx, 91, o.sub, { size: 12, fill: o.subFill ?? T.ink2 });
  let rx = W - 16;
  for (const r of [...(o.right ?? [])].reverse()) {
    const it = typeof r === 'string' ? { icon: r } : r;
    if (it.label) {
      s += txt(rx, 79, it.label, { size: 15, weight: 600, fill: it.fill ?? T.primaryText, anchor: 'end' });
      rx -= textW(it.label, 15, 600) + 16;
    } else {
      s += icon(it.icon, rx - 24, 60, 24, it.color ?? c);
      if (it.dot) s += circle(rx - 3, 62, 4.5, { fill: T.danger, stroke: T.bg, sw: 1.5 });
      rx -= 40;
    }
  }
  return s;
};

const TABS = [
  ['Home', 'home'],
  ['Carousel', 'cards'],
  ['Clubs', 'users'],
  ['Chats', 'chat'],
  ['Profile', 'user'],
];
// Bottom navigation: a glass pill floating over the content, near the bottom edge (it reaches
// into the home-indicator strip, as the system tab bar does, instead of sitting above it).
// The app draws it with real Liquid Glass / blur (mobile/src/features/nav); a mockup can only show
// the translucent fill, which is the part legibility actually rests on. badges: { Home: 'dot', Chats: 3 }
export const tabBar = (active, badges = {}) => {
  const { gap, inset, pad } = TOKENS.bar;
  const h = TOKENS.control.tabBar;
  const y = H - gap - h; // gap is measured from the screen edge, not from the safe area
  const w = (W - inset * 2 - pad * 2) / TABS.length;
  let s = rect(inset, y, W - inset * 2, h, { r: h / 2, fill: T.barFillFlat, stroke: T.barLine, filter: 'url(#lift)' });
  const sel = TABS.findIndex(([label]) => label === active);
  if (sel >= 0) s += rect(inset + pad + sel * w, y + pad, w, h - pad * 2, { r: (h - pad * 2) / 2, fill: T.primarySoft });
  TABS.forEach(([label, ic], i) => {
    const on = label === active;
    const cx = inset + pad + i * w + w / 2;
    s += icon(ic, cx - 11, y + 9, 22, on ? T.primary : T.ink2, on ? { sw: 2.3 } : {});
    s += txt(cx, y + 45, label, { size: 10, weight: on ? 700 : 500, fill: on ? T.primaryText : T.ink2, anchor: 'middle' });
    const b = badges[label];
    if (b === 'dot') s += circle(cx + 11, y + 11, 4.5, { fill: T.danger, stroke: T.bg, sw: 1.5 });
    else if (b) s += rect(cx + 4, y + 3, 18, 16, { r: 8, fill: T.danger }) + txt(cx + 13, y + 15, b, { size: 10, weight: 700, fill: '#FFFFFF', anchor: 'middle' });
  });
  return s + homeIndicator();
};
// Mini call bar shown above the tab bar on every screen during a call.
export const miniCallBar = (name = 'Meera', time = '04:32') => {
  const y = H - TOKENS.bar.gap - TOKENS.control.tabBar - 60;
  return (
    rect(12, y, W - 24, 52, { r: 26, fill: T.good }) +
    avatar(38, y + 26, 16, name) +
    txt(64, y + 23, `In call with ${name}`, { size: 14, weight: 700, fill: '#FFFFFF' }) +
    txt(64, y + 40, `${time} · Tap to return`, { size: 12, fill: '#FFFFFF', opacity: 0.9 }) +
    circle(W - 40, y + 26, 16, { fill: '#FFFFFF', opacity: 0.22 }) +
    icon('mic', W - 49, y + 17, 18, '#FFFFFF')
  );
};

export const scrim = () => rect(0, 0, W, H, { fill: T.scrim, opacity: T.scrimOpacity });
// Bottom sheet starting at y = top. The caller draws content in absolute coordinates.
export const sheet = (top, inner, o = {}) =>
  (o.scrim === false ? '' : scrim()) +
  rect(0, top, W, H - top + 40, { r: 28, fill: T.surface }) +
  rect((W - 40) / 2, top + 10, 40, 4, { r: 2, fill: T.ink3, opacity: 0.5 }) +
  (o.title ? txt(M, top + 50, o.title, { size: 20, weight: 800 }) : '') +
  (o.close ? icon('close', W - 44, top + 30, 24, T.ink2) : '') +
  inner +
  homeIndicator();
export const dialog = (y, h, inner) => scrim() + rect(28, y, W - 56, h, { r: 26, fill: T.surface }) + inner;

// Full-bleed night background for call screens (same in both themes).
export const nightBg = () => rect(0, 0, W, H, { fill: 'url(#night)' });
export const glassBtn = (cx, cy, name, label, o = {}) =>
  circle(cx, cy, o.r ?? 30, { fill: o.fill ?? '#FFFFFF', opacity: o.fill ? 1 : o.on ? 0.95 : 0.14 }) +
  icon(name, cx - 12, cy - 12, 24, o.on ? NIGHT.bottom : '#FFFFFF') +
  (label ? txt(cx, cy + (o.r ?? 30) + 18, label, { size: 12, weight: 500, fill: NIGHT.ink2, anchor: 'middle' }) : '');

// ---------- composite: topic card ----------
// d: {name, rating, state, lang, time, text, comments, likes, promoted, plus, online, calls}
// Returns [svg, height].
export const topicCard = (y, d, o = {}) => {
  const x = o.x ?? 16;
  const w = o.w ?? W - 32;
  const [body, bh] = para(x + 16, y + 86, d.text, w - 32, { size: 15, lh: 22, max: o.maxLines ?? 4 });
  const h = 70 + bh + 60;
  let s = card(x, y, w, h, d.promoted ? { fill: T.accentSoft, stroke: T.accent } : {});
  s += avatar(x + 36, y + 36, 20, d.name, { online: d.online, onlineStroke: d.promoted ? T.accentSoft : T.surface });
  s += txt(x + 66, y + 32, d.name, { size: 15, weight: 700 });
  let nx = x + 66 + textW(d.name, 15, 700) + 8;
  if (d.plus) {
    s += tag(nx, y + 18, 'Plus', { tone: 'gold' });
    nx += tagW('Plus') + 6;
  }
  if (d.promoted) s += tag(x + w - 48 - tagW('Promoted'), y + 18, 'Promoted', { tone: 'accent' }).replace(`fill="${T.accentSoft}"`, `fill="${T.surface}"`);
  s += icon('more', x + w - 38, y + 16, 22, T.ink2);
  s += ratingText(x + 66, y + 52, d.rating ?? 'New');
  s += txt(x + 66 + 19 + textW(d.rating ?? 'New', 12, 600), y + 52, ` · ${[d.state, d.lang, d.time].filter(Boolean).join(' · ')}`, { size: 12, fill: T.ink2 });
  s += body;
  const fy = y + h - 48;
  s += icon('chat', x + 16, fy + 8, 20, T.ink2) + txt(x + 42, fy + 23, d.comments ?? 0, { size: 13, weight: 500, fill: T.ink2 });
  s += icon('heart', x + 78, fy + 8, 20, T.ink2) + txt(x + 104, fy + 23, d.likes ?? 0, { size: 13, weight: 500, fill: T.ink2 });
  if (d.calls !== false) s += btn(x + w - 16 - 96, fy, 96, 'Talk', { h: 36, icon: 'mic', size: 14 });
  return [s, h];
};

// ---------- document frame ----------
export const frame = (id, title, inner, o = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${TOKENS.font.family}">` +
  `<title>${esc(id)} ${esc(title)} (${T.name})</title>` +
  '<defs>' +
  `<clipPath id="scr"><rect width="${W}" height="${H}" rx="44"/></clipPath>` +
  `<linearGradient id="night" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${NIGHT.top}"/><stop offset="1" stop-color="${NIGHT.bottom}"/></linearGradient>` +
  `<linearGradient id="brand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${TOKENS.brand.from}"/><stop offset="1" stop-color="${TOKENS.brand.to}"/></linearGradient>` +
  `<filter id="lift" x="-30%" y="-60%" width="160%" height="260%"><feDropShadow dx="0" dy="${TOKENS.bar.shadowY}" stdDeviation="${TOKENS.bar.shadowRadius / 2}" flood-color="${T.shadow}" flood-opacity="${TOKENS.bar.shadowOpacity}"/></filter>` +
  '<filter id="blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>' +
  '</defs>' +
  `<g clip-path="url(#scr)">${rect(0, 0, W, H, { fill: o.bg ?? T.bg })}${inner}</g>` +
  rect(0.5, 0.5, W - 1, H - 1, { r: 44, stroke: T.line }) +
  '</svg>';
