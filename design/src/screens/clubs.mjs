// Clubs screens K1-K6 (PRD section 6).
import { W, H, M, T, COIN, rect, circle, line, txt, para, wrap, textW, icon, iconDisc, avatar, avatarColors, cover, btn, link, chip, flow, tag, tagW, toggle, field, tabs, card, sectionLabel, group, statusBar, homeIndicator, topBar, tabBar } from '../kit.mjs';

const CW = W - 2 * M;
const CLUB = 'Hinglish Hangout';

// Chat bubble. For own messages x is the right edge. Returns [svg, height, width].
const bubble = (x, y, text, o = {}) => {
  const lines = wrap(text, (o.maxW ?? 250) - 28, 14);
  const w = Math.max(...lines.map((l) => textW(l, 14))) + 30;
  const h = lines.length * 20 + 18;
  const bx = o.own ? x - w : x;
  return [
    rect(bx, y, w, h, { r: 16, fill: o.own ? T.primary : T.surface, stroke: o.own ? undefined : T.line }) + lines.map((l, i) => txt(bx + 14, y + 23 + i * 20, l, { size: 14, fill: o.own ? T.primaryInk : T.ink })).join(''),
    h,
    w,
  ];
};

export const K1 = () => {
  let s = statusBar() + topBar('Clubs', { large: true, right: ['search', 'plus'] });
  s += sectionLabel(M, 124, 'Live now');
  [
    ['Hinglish Hangout', 'Friday antakshari', '86', 'music'],
    ['Chai & Code', 'Debugging stories', '41', 'code'],
    ['Midnight Poets', 'Open mic', '23', 'book'],
  ].forEach(([name, room, n, ic], i) => {
    const x = 16 + i * 160;
    s += card(x, 136, 150, 150);
    s += cover(x + 6, 142, 138, 78, name, { r: 14, icon: ic });
    s += tag(x + 12, 148, 'LIVE', { tone: 'danger' });
    s += rect(x + 92, 148, 46, 20, { r: 10, fill: T.surface }) + icon('users', x + 97, 152, 12, T.ink2) + txt(x + 113, 162, n, { size: 11, weight: 700, fill: T.ink2 });
    s += txt(x + 10, 244, name, { size: 14, weight: 700 }) + txt(x + 10, 264, room, { size: 12, fill: T.ink2 });
  });
  s += sectionLabel(M, 316, 'My clubs');
  [
    ['Hinglish Hangout', 'Arjun: haha same here · 2m', true],
    ['Chai & Code', 'Isha shared a topic · 1h', false],
  ].forEach(([name, sub, live], i) => {
    const y = 328 + i * 72;
    s += card(16, y, W - 32, 64);
    s += cover(26, y + 10, 44, 44, name, { r: 12 });
    s += txt(82, y + 28, name, { size: 15, weight: 700 });
    if (live) s += tag(82 + textW(name, 15, 700) + 8, y + 14, 'LIVE', { tone: 'danger' });
    s += txt(82, y + 47, sub, { size: 12.5, fill: T.ink2 });
    s += btn(W - 16 - 12 - 68, y + 16, 68, 'Open', { kind: 'soft', h: 32 });
  });
  s += sectionLabel(M, 496, 'Discover');
  s += flow(16, 508, 1000, ['Languages', 'Music', 'Gaming', 'Advice', 'Tech', 'Lifestyle'], { active: [0] })[0];
  [
    ['Antakshari Nights', 'Sing along, any language', 'Hindi · 3.1k members', 'Join', 'primary', 'music'],
    ['English Adda', 'Practise spoken English', 'English · 5.4k members', 'Request', 'outline', 'globe'],
  ].forEach(([name, desc, meta, action, kind, ic], i) => {
    const y = 554 + i * 104;
    s += card(16, y, W - 32, 96);
    s += cover(28, y + 16, 64, 64, name, { r: 14, icon: ic });
    s += txt(104, y + 32, name, { size: 15, weight: 700 }) + txt(104, y + 52, desc, { size: 12.5, fill: T.ink2 }) + txt(104, y + 72, meta, { size: 12, fill: T.ink3 });
    s += btn(W - 16 - 12 - 78, y + 31, 78, action, { kind, h: 34, size: 13 });
  });
  return s + tabBar('Clubs', { Clubs: 'dot' });
};

export const K2 = () => {
  const fg = avatarColors(CLUB)[1];
  let s = cover(0, 0, W, 150, CLUB, { icon: 'music' }) + statusBar({ fill: fg });
  const hb = (cx, name) => circle(cx, 72, 18, { fill: '#FFFFFF', opacity: 0.8 }) + icon(name, cx - 11, 61, 22, fg);
  s += hb(34, 'back') + hb(W - 78, 'share') + hb(W - 34, 'more');
  s += txt(M, 180, CLUB, { size: 20, weight: 800 });
  s += txt(M, 201, '2,431 members · Hindi, English · Public', { size: 12.5, fill: T.ink2 });
  s += icon('info', W - M - 66, 166, 16, T.primaryText) + link(W - M, 179, 'About', { anchor: 'end', size: 13 });
  // Live banner
  s += rect(16, 214, W - 32, 56, { r: 18, fill: T.goodSoft });
  s += tag(28, 224, 'LIVE', { tone: 'danger' }) + txt(28 + tagW('LIVE') + 8, 238, 'Friday night antakshari', { size: 14, weight: 700, fill: T.goodInk });
  s += txt(28, 259, '86 listening · 7 speaking', { size: 12, fill: T.goodInk });
  s += btn(W - 16 - 10 - 88, 224, 88, 'Listen', { h: 36, icon: 'speaker', size: 13 });
  s += tabs(274, ['Chat', 'Topics'], 0);
  // Chat
  s += rect(W / 2 - 30, 330, 60, 22, { r: 11, fill: T.surface2 }) + txt(W / 2, 345, 'Today', { size: 11, weight: 600, fill: T.ink2, anchor: 'middle' });
  let y = 362;
  const other = (name, text, o = {}) => {
    s += avatar(30, y + 32, 14, name);
    s += txt(52, y + 12, name, { size: 12, weight: 700, fill: T.ink2 });
    if (o.role) s += tag(52 + textW(name, 12, 700) + 6, y - 1, o.role, { size: 10, tone: 'soft' });
    s += txt(52 + textW(name, 12, 700) + (o.role ? tagW(o.role, 10) + 12 : 6), y + 12, o.time, { size: 11, fill: T.ink3 });
    const [b, h, w] = bubble(52, y + 18, text);
    s += b;
    if (o.likes) s += rect(52 + w - 36, y + 18 + h - 8, 42, 20, { r: 10, fill: T.surface, stroke: T.line }) + icon('heart', 52 + w - 30, y + 18 + h - 4, 12, T.danger, { fill: T.danger }) + txt(52 + w - 14, y + 18 + h + 6, o.likes, { size: 11, weight: 700, fill: T.ink2 });
    y += h + 18 + (o.likes ? 22 : 12);
  };
  other('Kabir', 'Room starts at 9. Bring your best 90s songs!', { role: 'Leader', time: '8:41 pm' });
  other('Zoya', 'Finally a place to practise Hindi without feeling judged', { time: '8:44 pm', likes: 4 });
  // Voice message
  s += avatar(30, y + 32, 14, 'Rohan') + txt(52, y + 12, 'Rohan', { size: 12, weight: 700, fill: T.ink2 }) + txt(52 + textW('Rohan', 12, 700) + 6, y + 12, '8:47 pm', { size: 11, fill: T.ink3 });
  s += rect(52, y + 18, 196, 44, { r: 16, fill: T.surface, stroke: T.line }) + circle(76, y + 40, 14, { fill: T.primary }) + icon('play', 69, y + 33, 14, T.primaryInk, { fill: T.primaryInk });
  [8, 14, 20, 12, 18, 24, 10, 16, 22, 14, 8, 18, 12, 6, 10].forEach((bh, i) => (s += rect(98 + i * 7, y + 40 - bh / 2, 3, bh, { r: 1.5, fill: i < 6 ? T.primary : T.ink3 })));
  s += txt(238, y + 45, '0:42', { size: 11, weight: 600, fill: T.ink2, anchor: 'end' });
  y += 74;
  const [own, oh] = bubble(W - 16, y, 'Count me in. Koi Kishore Kumar fan hai?', { own: true });
  s += own;
  y += oh + 12;
  other('Meera', 'Me! Always.', { role: 'Admin', time: '8:52 pm' });
  // Input bar
  s += rect(0, 744, W, 100, { fill: T.surface }) + line(0, 744, W, 744);
  s += icon('clock', W / 2 - 92, 751, 12, T.ink3) + txt(W / 2 - 76, 761, 'Slow mode · 1 message every 10 s', { size: 11, fill: T.ink2 });
  s += icon('plus', 14, 780, 24, T.ink2);
  s += rect(48, 772, 226, 40, { r: 20, fill: T.surface2 }) + txt(64, 797, 'Message the club', { size: 14, fill: T.ink3 }) + icon('smile', 242, 782, 20, T.ink2);
  s += icon('gift', 284, 780, 24, T.ink2);
  s += circle(W - 36, 792, 20, { fill: T.primary }) + icon('mic', W - 46, 782, 20, T.primaryInk);
  return s + homeIndicator();
};

export const K3 = () => {
  let s = statusBar() + topBar('Create club', { close: true, right: [{ label: 'Step 1 of 3', fill: T.ink2 }] });
  const steps = ['Basics', 'Access', 'Rules'];
  s += line(65, 128, 325, 128, { stroke: T.line, sw: 2 }) + line(65, 128, 130, 128, { stroke: T.primary, sw: 2 });
  steps.forEach((l, i) => {
    const cx = 65 + i * 130;
    const on = i === 0;
    s += circle(cx, 128, 14, { fill: on ? T.primary : T.surface, stroke: on ? T.primary : T.ink3, sw: 1.5 });
    s += txt(cx, 133, i + 1, { size: 13, weight: 700, fill: on ? T.primaryInk : T.ink2, anchor: 'middle' });
    s += txt(cx, 162, l, { size: 12.5, weight: on ? 700 : 500, fill: on ? T.primaryText : T.ink2, anchor: 'middle' });
  });
  s += rect(M, 184, CW, 96, { r: 18, fill: T.surface, stroke: T.ink3, sw: 1.5, dash: '6 6' });
  s += iconDisc('image', M + 44, 232, 22) + txt(M + 80, 228, 'Add a cover image', { size: 15, weight: 700, fill: T.primaryText }) + txt(M + 80, 248, 'Checked automatically before it shows', { size: 12, fill: T.ink2 });
  s += field(M, 316, CW, { label: 'Club name', value: 'Chai & Code', counter: '11/40', focus: true });
  s += field(M, 404, CW, { label: 'Description', value: 'Developers who like to talk shop over chai. Hindi and English welcome.', multiline: true, h: 96, counter: '70/300' });
  s += field(M, 536, 169, { label: 'Language', value: 'Hindi', right: 'down' });
  s += field(M + 181, 536, 169, { label: 'Category', value: 'Tech', right: 'down' });
  s += card(M, 612, CW, 64, { fill: T.surface2, stroke: null });
  s += icon('info', M + 16, 633, 22, T.ink2) + para(M + 50, 639, 'Free accounts can lead 1 club. ShyPy Plus members can lead 5.', CW - 66, { size: 13, fill: T.ink2 })[0];
  s += btn(M, 744, CW, 'Next: Access');
  return s + homeIndicator();
};

export const K4 = () => {
  let s = statusBar();
  s += icon('down', 14, 60, 24, T.ink) + txt(52, 68, CLUB, { size: 12, fill: T.ink2 }) + txt(52, 89, 'Friday night antakshari', { size: 17, weight: 800 });
  s += tag(W - 96, 62, 'LIVE', { tone: 'danger' }) + icon('more', W - 40, 60, 24, T.ink);
  s += sectionLabel(M, 126, 'Speakers · 7 of 10');
  const speakers = [
    ['Kabir', { speaking: true, mod: true }],
    ['Meera', { speaking: true }],
    ['Arjun', { muted: true }],
    ['Zoya', {}],
    ['Rohan', { muted: true }],
    ['Isha', { mod: true }],
    ['Dev', {}],
  ];
  const pos = (i) => [58 + (i % 4) * 91.3, 176 + Math.floor(i / 4) * 104];
  speakers.forEach(([name, o], i) => {
    const [cx, cy] = pos(i);
    if (o.speaking) s += circle(cx, cy, 39, { stroke: T.good, sw: 2, opacity: 0.35 });
    s += avatar(cx, cy, 30, name, { ring: o.speaking ? T.good : undefined });
    if (o.mod) s += circle(cx + 23, cy - 23, 11, { fill: T.accent, stroke: T.bg, sw: 2 }) + icon('crown', cx + 16, cy - 30, 14, COIN.softInk);
    if (o.muted) s += circle(cx + 23, cy + 23, 11, { fill: T.surface, stroke: T.line }) + icon('micoff', cx + 16, cy + 16, 14, T.danger);
    s += txt(cx, cy + 54, name, { size: 12.5, weight: 600, anchor: 'middle' });
    if (o.mod) s += txt(cx, cy + 69, 'Moderator', { size: 10.5, fill: T.ink2, anchor: 'middle' });
  });
  const [ex, ey] = pos(7);
  s += circle(ex, ey, 30, { fill: T.surface, stroke: T.ink3, sw: 1.5 }).replace('/>', ' stroke-dasharray="5 5"/>') + icon('plus', ex - 11, ey - 11, 22, T.ink2) + txt(ex, ey + 54, 'Open seat', { size: 12.5, fill: T.ink2, anchor: 'middle' });
  s += sectionLabel(M, 388, 'Listeners · 86');
  s += icon('hand', W - M - 112, 375, 16, T.primaryText) + link(W - M, 388, '2 hands raised', { anchor: 'end', size: 13 });
  ['Priya', 'Ananya', 'Tanvi', 'Nikhil', 'Sana', 'Dev', 'Zoya'].forEach((n, i) => {
    const cx = 38 + i * 44;
    s += avatar(cx, 420, 18, n);
    if (i === 1 || i === 4) s += circle(cx + 13, 407, 9, { fill: T.primary, stroke: T.bg, sw: 1.5 }) + icon('hand', cx + 7, 401, 12, T.primaryInk);
  });
  s += circle(38 + 7 * 44, 420, 18, { fill: T.surface2 }) + txt(38 + 7 * 44, 424, '+79', { size: 11, weight: 700, fill: T.ink2, anchor: 'middle' });
  // Live chat
  s += card(16, 452, W - 32, 220);
  [
    ['Priya', 'Kabir your voice is unreal'],
    ['Tanvi', 'Next one from the 90s please!'],
    ['Nikhil', 'First time here, loving this'],
  ].forEach(([n, t], i) => {
    const y = 476 + i * 34;
    s += avatar(40, y, 11, n) + txt(58, y + 5, n, { size: 13, weight: 700, fill: T.ink2 }) + txt(58 + textW(n, 13, 700) + 8, y + 5, t, { size: 13 });
  });
  s += rect(28, 570, 226, 30, { r: 15, fill: T.accentSoft }) + icon('gift', 38, 577, 16, T.accentInk) + txt(60, 590, 'Ananya sent Kabir a Marigold', { size: 12.5, weight: 600, fill: T.accentInk });
  s += rect(28, 618, W - 56 - 48, 40, { r: 20, fill: T.surface2 }) + txt(44, 643, 'Say something…', { size: 14, fill: T.ink3 });
  s += circle(W - 48, 638, 20, { fill: T.primarySoft }) + icon('send', W - 58, 628, 20, T.primaryText);
  // Bottom bar
  s += rect(0, 690, W, 154, { fill: T.surface }) + line(0, 690, W, 690);
  [
    ['mic', 'Mute', 'on'],
    ['hand', 'Raise hand'],
    ['smile', 'React'],
    ['gift', 'Gift'],
    ['speaker', 'Volume'],
    ['logout', 'Leave', 'danger'],
  ].forEach(([ic, label, state], i) => {
    const cx = 40 + i * 62;
    const fill = state === 'on' ? T.primary : state === 'danger' ? T.dangerSoft : T.surface2;
    const color = state === 'on' ? T.primaryInk : state === 'danger' ? T.dangerInk : T.ink;
    s += circle(cx, 734, 25, { fill }) + icon(ic, cx - 12, 722, 24, color);
    s += txt(cx, 780, label, { size: 11, weight: 500, fill: state === 'danger' ? T.dangerInk : T.ink2, anchor: 'middle' });
  });
  return s + homeIndicator();
};

export const K5 = () => {
  let s = statusBar() + topBar('Members', { back: true, sub: `${CLUB} · 2,431` });
  s += field(M, 108, CW, { icon: 'search', placeholder: 'Search members', h: 44 });
  s += flow(M, 164, CW, ['All', 'Leader', 'Admins · 4', 'Members'], { active: [0] })[0];
  s += sectionLabel(22, 226, 'Join requests · 2');
  s += card(16, 238, W - 32, 128);
  [
    ['Ananya', 'Hindi · 4.6'],
    ['Nikhil', 'English · New'],
  ].forEach(([n, sub], i) => {
    const y = 238 + i * 64;
    s += avatar(50, y + 32, 18, n) + txt(80, y + 29, n, { size: 15, weight: 600 }) + txt(80, y + 47, sub, { size: 12, fill: T.ink2 });
    s += btn(W - 28 - 84, y + 16, 84, 'Approve', { h: 32, size: 13 }) + btn(W - 28 - 84 - 8 - 78, y + 16, 78, 'Decline', { kind: 'outline', h: 32, size: 13 });
    if (i === 0) s += line(80, y + 64, W - 16, y + 64);
  });
  s += sectionLabel(22, 394, 'Members');
  const rows = [
    ['Kabir', 'Leader', 'gold', true, 'Started the club'],
    ['Meera', 'Admin', 'soft', true, 'Admin since Oct 2026'],
    ['Arjun', 'Admin', 'soft', false, 'Admin since Nov 2026'],
    ['Priya', 'You', 'muted', true, 'Joined Nov 2026'],
    ['Zoya', null, null, false, 'Joined Dec 2026'],
    ['Rohan', 'Muted · 1 day', 'accent', false, 'Joined Dec 2026'],
  ];
  s += card(16, 406, W - 32, rows.length * 58);
  rows.forEach(([n, role, tone, online, sub], i) => {
    const y = 406 + i * 58;
    s += avatar(50, y + 29, 18, n, { online });
    s += txt(80, y + 26, n, { size: 15, weight: 600 });
    if (role) s += tag(80 + textW(n, 15, 600) + 8, y + 12, role, { tone });
    s += txt(80, y + 44, sub, { size: 12, fill: T.ink2 });
    if (role !== 'You') s += icon('more', W - 54, y + 18, 22, T.ink2);
    if (i < rows.length - 1) s += line(80, y + 58, W - 16, y + 58);
  });
  return s + homeIndicator();
};

export const K6 = () => {
  let s = statusBar() + topBar('Club settings', { back: true, sub: CLUB });
  s += group(
    108,
    [
      { icon: 'edit', title: 'Edit basics and access', value: 'Public' },
      { icon: 'mic', title: 'Who can start rooms', value: 'Admins' },
      { icon: 'clock', title: 'Slow mode', value: '10 s' },
      { icon: 'speaker', title: 'Pause new rooms', toggle: false },
      { icon: 'block', title: 'Banned members', value: '3' },
    ],
    { rh: 48 },
  )[0];
  s += sectionLabel(22, 378, 'Reports queue · 3') + link(W - 22, 378, 'See all', { anchor: 'end', size: 13 });
  const y = 390;
  s += card(16, y, W - 32, 176);
  s += rect(28, y + 12, W - 56, 44, { r: 12, fill: T.surface2 }) + txt(42, y + 31, 'Message by Rohan · Chat', { size: 11, weight: 600, fill: T.ink2 }) + txt(42, y + 48, '“Go back to where you came from”', { size: 13 });
  s += tag(28, y + 66, 'Harassment or hate', { tone: 'danger' }) + txt(28 + tagW('Harassment or hate') + 10, y + 80, '4 reports · 12 min ago', { size: 12, fill: T.ink2 });
  const bw = (W - 56 - 18) / 4;
  [
    ['Dismiss', 'outline'],
    ['Delete', 'outline'],
    ['Mute 1 day', 'outline'],
    ['Ban', 'dangerSoft'],
  ].forEach(([l, kind], i) => (s += btn(28 + i * (bw + 6), y + 98, bw, l, { kind, h: 34, size: 12 })));
  s += icon('shield', 28, y + 144, 16, T.ink3) + txt(50, y + 157, 'Reports also go to ShyPy moderators.', { size: 12, fill: T.ink2 });
  s += group(
    582,
    [
      { icon: 'doc', title: 'Action log', value: '24 actions' },
      { icon: 'crown', title: 'Transfer leadership' },
      { icon: 'trash', title: 'Delete club', sub: 'Type the club name to confirm', danger: true },
    ],
    { rh: 48 },
  )[0];
  return s + homeIndicator();
};
