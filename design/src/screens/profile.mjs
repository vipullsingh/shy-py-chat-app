// Profile and settings screens P1-P9 (PRD section 8).
import { TOKENS, W, H, M, T, COIN, rect, circle, line, txt, para, icon, iconDisc, avatar, avatarColors, cover, btn, link, chip, flow, tag, tagW, field, card, sectionLabel, group, tabs, statusBar, homeIndicator, topBar, tabBar, topicCard, ratingText, textW } from '../kit.mjs';

const CW = W - 2 * M;

// Three-or-two column stat strip inside a card.
const stats = (y, items) => {
  const w = CW / items.length;
  let s = card(M, y, CW, 62);
  items.forEach(([value, label, star], i) => {
    const cx = M + i * w + w / 2;
    if (star) {
      const tw = textW(value, 18, 800);
      s += icon('star', cx - tw / 2 - 11, y + 13, 16, COIN.fill, { fill: COIN.fill, sw: 1 }) + txt(cx + 9, y + 28, value, { size: 18, weight: 800, anchor: 'middle' });
    } else s += txt(cx, y + 28, value, { size: 18, weight: 800, anchor: 'middle' });
    s += txt(cx, y + 47, label, { size: 12, fill: T.ink2, anchor: 'middle' });
    if (i) s += line(M + i * w, y + 14, M + i * w, y + 48);
  });
  return s;
};

export const P1 = () => {
  let s = rect(0, 0, W, 170, { fill: 'url(#brand)' }) + circle(W - 60, 40, 90, { fill: '#FFFFFF', opacity: 0.06 }) + circle(60, 150, 60, { fill: '#FFFFFF', opacity: 0.05 });
  s += statusBar({ fill: '#FFFFFF' });
  s += icon('share', W - 96, 60, 24, '#FFFFFF') + icon('settings', W - 48, 60, 24, '#FFFFFF');
  s += circle(M + 44, 170, 45, { fill: T.bg }) + avatar(M + 44, 170, 40, 'Priya');
  s += btn(W - M - 124, 182, 124, 'Edit profile', { kind: 'outline', h: 36, icon: 'edit', size: 13 });
  s += txt(M, 242, 'NightOwl_Priya', { size: 20, weight: 800 }) + tag(M + textW('NightOwl_Priya', 20, 800) + 10, 226, 'Plus', { tone: 'gold' });
  s += txt(M, 262, 'ID 4821 1907 · Maharashtra · 26', { size: 12.5, fill: T.ink2 });
  s += stats(276, [
    ['4.8', 'Rating', true],
    ['132', 'Calls'],
    ['48', 'Faves'],
  ]);
  s += para(M, 362, 'Night-shift designer. Old Hindi songs, bad puns and long talks about nothing in particular.', CW, { size: 14, fill: T.ink, lh: 20 })[0];
  s += flow(M, 398, CW, ['Hindi · Fluent', 'English · Good', 'Marathi · Learning'], { tone: 'soft', h: 28, size: 12, padX: 11 })[0];
  s += flow(M, 432, CW, ['Old Hindi songs', 'Poetry', 'Cooking', 'Indie music'], { tone: 'muted', h: 28, size: 12, padX: 11 })[0];
  // Entry points: Faves, Visitors, Call history, Coins, Plus
  const tiles = [
    ['heart', 'Faves', '48'],
    ['eye', 'Visitors', '27', true],
    ['clock', 'History', '100'],
    ['gift', 'Coins', '120'],
    ['crown', 'Plus', 'Active'],
  ];
  const tw = (CW - 32) / 5;
  tiles.forEach(([ic, label, value, dot], i) => {
    const x = M + i * (tw + 8);
    s += card(x, 474, tw, 68, { r: 16 }) + icon(ic, x + tw / 2 - 10, 482, 20, T.primaryText);
    if (dot) s += circle(x + tw / 2 + 11, 484, 4, { fill: T.danger, stroke: T.surface, sw: 1.5 });
    s += txt(x + tw / 2, 517, value, { size: 13, weight: 700, anchor: 'middle' }) + txt(x + tw / 2, 532, label, { size: 10.5, fill: T.ink2, anchor: 'middle' });
  });
  // Received gifts
  s += sectionLabel(M, 569, 'Gifts received · 12');
  [
    ['cup', 'Chai'],
    ['heart', 'Rose'],
    ['music', 'Song'],
    ['star', 'Star'],
  ].forEach(([ic, seed], i) => {
    const [bg, fg] = avatarColors(seed);
    s += circle(W - M - 14 - i * 34, 564, 14, { fill: bg }) + icon(ic, W - M - 22 - i * 34, 556, 16, fg);
  });
  s += tabs(584, ['Topics', 'Clubs'], 0);
  s += topicCard(640, { name: 'NightOwl_Priya', rating: '4.8', lang: 'Hindi', time: '18m', text: 'Night shift people, what keeps you awake at 3 am? Tell me your survival tricks.', comments: 9, likes: 31, plus: true, online: true, calls: false })[0];
  return s + tabBar('Profile', { Profile: 'dot' });
};

export const P2 = () => {
  const [bg, fg] = avatarColors('Kabir');
  let s = cover(0, 0, W, 160, 'Kabir') + statusBar({ fill: fg });
  s += icon('back', 14, 60, 24, fg) + icon('more', W - 40, 60, 24, fg);
  s += circle(M + 44, 160, 45, { fill: T.bg }) + avatar(M + 44, 160, 40, 'Kabir', { online: true, onlineStroke: T.bg });
  s += chip(W - M - 80, 174, 'Online', { tone: 'good', h: 28, size: 12, padX: 12 });
  s += txt(M, 232, 'Kabir, 27', { size: 20, weight: 800 });
  s += icon('pin', M, 239, 14, T.ink2) + txt(M + 18, 251, 'Karnataka · ID 7730 2254', { size: 12.5, fill: T.ink2 });
  s += stats(264, [
    ['4.7', 'Rating', true],
    ['89', 'Calls'],
  ]);
  s += para(M, 350, 'Backend dev by day, bathroom singer by night. Happy to help you practise English.', CW, { size: 14, lh: 20 })[0];
  s += flow(M, 386, CW, ['Hindi · Fluent', 'English · Good', 'Kannada · Learning'], { tone: 'soft', h: 28, size: 12, padX: 11 })[0];
  s += sectionLabel(M, 440, '3 shared interests');
  s += flow(M, 450, CW, ['Old Hindi songs', 'Indie music', 'Cooking'], { tone: 'good', h: 28, size: 12, padX: 11 })[0];
  s += sectionLabel(M, 504, 'Shared clubs');
  s += flow(M, 514, CW, ['Hinglish Hangout', 'Indie Music Addicts'], { tone: 'muted', h: 28, size: 12, padX: 11, icons: ['users', 'users'] })[0];
  s += sectionLabel(M, 568, 'Top compliments');
  s += flow(M, 578, CW, ['Great listener · 24', 'Funny · 11', 'Kind · 9'], { tone: 'accent', h: 28, size: 12, padX: 11 })[0];
  s += tabs(614, ['Topics', 'Clubs'], 0);
  s += topicCard(670, { name: 'Kabir', rating: '4.7', state: 'Karnataka', lang: 'English', time: '6m', text: 'Which Kishore Kumar song fixes a bad day for you?', comments: 4, likes: 12, online: true })[0];
  // Fixed action bar
  s += rect(0, 736, W, 108, { fill: T.surface }) + line(0, 736, W, 736);
  s += btn(M, 750, 186, "Let's talk", { icon: 'mic' });
  s += btn(M + 194, 750, 100, 'Message', { kind: 'outline', size: 15 });
  s += circle(W - M - 26, 776, 25, { fill: T.surface, stroke: T.line, sw: 1.5 }) + icon('heart', W - M - 38, 764, 24, T.primaryText);
  return s + homeIndicator();
};

export const P3 = () => {
  let s = statusBar() + topBar('Edit profile', { close: true, right: [{ label: 'Save' }] });
  s += avatar(M + 36, 150, 34, 'Priya') + circle(M + 62, 174, 14, { fill: T.primary, stroke: T.bg, sw: 2.5 }) + icon('camera', M + 54, 166, 16, T.primaryInk);
  s += txt(112, 126, 'Photos · 2 of 5', { size: 13, weight: 600, fill: T.ink2 });
  [0, 1, 2, 3, 4].forEach((i) => {
    const x = 112 + i * 52;
    if (i < 2) s += cover(x, 136, 46, 46, i ? 'Dev' : 'Isha', { r: 12, icon: 'image' });
    else s += rect(x, 136, 46, 46, { r: 12, fill: T.surface, stroke: T.ink3, dash: '4 4' }) + icon('plus', x + 13, 149, 20, T.ink3);
  });
  s += tag(164 + 23 - tagW('In review', 9.5) / 2, 187, 'In review', { tone: 'accent', size: 9.5 });
  s += field(M, 236, CW, { label: 'Nickname', value: 'NightOwl_Priya', counter: '14/20', help: 'You can change your nickname again in 9 days.' });
  s += field(M, 344, CW, { label: 'Bio', multiline: true, h: 88, value: 'Night-shift designer. Old Hindi songs, bad puns and long talks about nothing.', counter: '77/300' });
  s += group(
    448,
    [
      { title: 'Gender', value: 'Woman · Hidden' },
      { title: 'State', value: 'Maharashtra · Shown' },
      { title: 'Languages', value: 'Hindi, English, Marathi' },
      { title: 'Interests', value: '4 of 15' },
      { title: 'Gift wish list', value: '2 gifts' },
      { title: 'Avatar shape and colour', tag: 'Plus' },
    ],
    { rh: 50, x: M, w: CW },
  )[0];
  return s + homeIndicator();
};

export const P4 = () => {
  let s = statusBar() + topBar('Faves', { back: true });
  s += tabs(100, ['My Faves · 48', 'Faved me · 61'], 0);
  const people = [
    ['Kabir', 'Available to talk', true],
    ['Meera', 'Available to talk', true],
    ['Ananya', 'Available to talk', true],
    ['Arjun', 'Online', false, true],
    ['Zoya', 'In a call', false, true],
    ['Rohan', 'Last seen 2 hours ago'],
    ['Tanvi', 'Last seen yesterday'],
    ['Dev', 'Last seen 3 days ago'],
  ];
  people.forEach(([name, status, avail, online], i) => {
    const y = 152 + i * 72;
    s += avatar(M + 24, y + 36, 24, name, { online: avail || online, onlineStroke: T.bg });
    s += txt(M + 62, y + (avail ? 28 : 32), name, { size: 16, weight: 700 });
    if (avail) s += tag(M + 62, y + 36, status, { tone: 'good' });
    else s += txt(M + 62, y + 51, status, { size: 12.5, fill: T.ink2 });
    s += circle(W - M - 74, y + 36, 22, { fill: avail ? T.primary : T.primarySoft }) + icon('mic', W - M - 85, y + 25, 22, avail ? T.primaryInk : T.primaryText);
    s += circle(W - M - 22, y + 36, 22, { fill: T.surface, stroke: T.line }) + icon('chat', W - M - 32, y + 26, 20, T.ink2);
    if (i < people.length - 1) s += line(M + 62, y + 72, W - M, y + 72);
  });
  s += txt(W / 2, 760, '48 of 500 Faves · Swipe a row to remove', { size: 12, fill: T.ink2, anchor: 'middle' });
  return s + homeIndicator();
};

export const P5 = () => {
  let s = statusBar() + topBar('Visitors', { back: true });
  s += card(M, 110, CW, 108);
  s += iconDisc('eye', M + 46, 164, 28);
  s += txt(M + 90, 162, '27', { size: 38, weight: 800 }) + txt(M + 144, 150, 'people visited', { size: 14, weight: 600 }) + txt(M + 144, 169, 'your profile this week', { size: 13, fill: T.ink2 });
  s += sectionLabel(M, 250, 'Recent visitors');
  const names = ['Kabir', 'Meera', 'Arjun', 'Ananya', 'Rohan', 'Zoya', 'Dev', 'Isha', 'Tanvi', 'Priya'];
  names.forEach((n, i) => {
    const cx = M + 35 + (i % 5) * 70;
    const cy = 296 + Math.floor(i / 5) * 92;
    s += avatar(cx, cy, 26, n, { blur: true });
    s += rect(cx - 22, cy + 36, 44, 8, { r: 4, fill: T.surface2 }) + rect(cx - 14, cy + 49, 28, 6, { r: 3, fill: T.surface2 });
  });
  // Plus offer
  s += rect(M, 458, CW, 220, { r: 24, fill: 'url(#brand)' }) + circle(W - M - 30, 480, 70, { fill: '#FFFFFF', opacity: 0.07 });
  s += circle(M + 44, 506, 24, { fill: '#FFFFFF', opacity: 0.18 }) + icon('crown', M + 31, 493, 26, '#FFFFFF');
  s += txt(M + 80, 502, 'See who visited you', { size: 19, weight: 800, fill: '#FFFFFF' });
  s += txt(M + 80, 523, 'with ShyPy Plus', { size: 13, fill: '#FFFFFF', opacity: 0.85 });
  [
    ['The full visitor list for 30 days', 558],
    ['Visit time and visit count for each person', 584],
  ].forEach(([t, y]) => (s += icon('check', M + 22, y - 14, 18, '#FFFFFF', { sw: 2.4 }) + txt(M + 48, y, t, { size: 13.5, fill: '#FFFFFF' })));
  s += rect(M + 20, 610, CW - 40, 48, { r: 24, fill: '#FFFFFF' }) + txt(W / 2, 640, 'Try ShyPy Plus', { size: 16, weight: 700, fill: TOKENS.brand.to, anchor: 'middle' });
  s += icon('info', M, 700, 16, T.ink3) + para(M + 24, 713, 'Private-browsing visits, blocked users and restricted accounts never appear or count.', CW - 24, { size: 12.5, fill: T.ink2 })[0];
  return s + homeIndicator();
};

export const P6 = () => {
  let s = statusBar() + topBar('Settings', { back: true });
  let y = 108;
  const add = (rows) => {
    const [g, h] = group(y, rows, { rh: 52 });
    s += g;
    y += h + 16;
  };
  add([
    { icon: 'user', title: 'Account' },
    { icon: 'lock', title: 'Privacy' },
    { icon: 'bell', title: 'Notifications' },
  ]);
  add([
    { icon: 'phone', title: 'Calls', value: 'Noise suppression on' },
    { icon: 'globe', title: 'App language', value: 'English' },
    { icon: 'moon', title: 'Theme', value: 'System' },
    { icon: 'block', title: 'Blocked people', value: '4' },
    { icon: 'trash', title: 'Archived and cleared chats' },
  ]);
  add([
    { icon: 'crown', title: 'ShyPy Plus and purchases' },
    { icon: 'help', title: 'Help centre' },
    { icon: 'mail', title: 'Contact us' },
    { icon: 'shield', title: 'Grievance Officer' },
    { icon: 'check', title: 'My consents' },
  ]);
  add([
    { icon: 'doc', title: 'Community rules' },
    { icon: 'doc', title: 'Terms' },
  ]);
  return s + homeIndicator();
};

export const P7 = () => {
  let s = statusBar() + topBar('Privacy', { back: true });
  s += group(
    108,
    [
      { title: 'Who can ask to talk', value: 'Everyone' },
      { title: 'Who can send message requests', value: 'Everyone' },
      { title: 'Who can ring me directly', value: 'No one' },
      { title: 'Limit my topics by state', value: 'All states' },
    ],
    { rh: 52, label: 'Who can reach me' },
  )[0];
  s += group(
    358,
    [
      { title: 'Show online status', toggle: true },
      { title: 'Show age', toggle: true },
      { title: 'Show gender', toggle: false },
      { title: 'Show call count', toggle: true },
      { title: 'Read receipts', toggle: true },
      { title: 'Appear in search', toggle: true },
      { title: 'Private browsing', tag: 'Plus', toggle: false },
    ],
    { rh: 50, label: 'What others see' },
  )[0];
  s += txt(M + 2, 762, 'Private browsing hides your visits to other profiles.', { size: 12.5, fill: T.ink2 });
  return s + homeIndicator();
};

export const P8 = () => {
  let s = statusBar() + topBar('Notifications', { back: true });
  s += rect(16, 108, W - 32, 60, { r: 18, fill: T.accentSoft }) + icon('warn', 30, 126, 24, T.accentInk);
  s += txt(64, 134, 'Notifications are off for ShyPy', { size: 14, weight: 700, fill: T.accentInk }) + txt(64, 153, 'Open system settings to turn them on', { size: 12.5, weight: 600, fill: T.accentInk });
  s += icon('chev', W - 44, 129, 18, T.accentInk);
  const on = ['Talk requests', 'Private messages', 'Message requests', 'Comments and replies', 'Faves posting a topic', 'Faves available to talk', 'Club rooms', 'Club mentions', 'Gifts'];
  s += group(180, [...on.map((title) => ({ title, toggle: true })), { title: 'Offers and tips', toggle: false }], { rh: 46 })[0];
  s += group(
    650,
    [
      { title: 'Quiet hours', sub: 'Only Wake me up calls ring', toggle: true, h: 58 },
      { title: 'From 11:00 pm to 7:00 am', h: 46 },
    ],
    { label: 'Quiet hours' },
  )[0];
  s += txt(W / 2, 804, 'Safety and account notices are always on.', { size: 12, fill: T.ink2, anchor: 'middle' });
  return s + homeIndicator();
};

export const P9 = () => {
  let s = statusBar() + topBar('Account', { back: true });
  s += group(
    108,
    [
      { icon: 'phone', title: 'Phone', sub: '+91 ••••• 43210', value: 'Verified', valueFill: T.goodInk, h: 60 },
      { icon: 'globe', title: 'Google', sub: 'pri•••@gmail.com', value: 'Connected', valueFill: T.goodInk, h: 60 },
      { icon: 'mail', title: 'Email', value: 'Add', valueFill: T.primaryText, h: 50 },
    ],
    { label: 'Sign-in methods' },
  )[0];
  s += group(
    320,
    [
      { icon: 'device', title: 'Redmi Note 13', sub: 'This phone · Active now', chev: false, h: 60 },
      { icon: 'device', title: 'Samsung Galaxy M14', sub: 'Pune · 3 days ago', value: 'Log out', valueFill: T.dangerInk, chev: false, h: 60 },
    ],
    { label: 'Active devices' },
  )[0];
  s += group(
    482,
    [
      { icon: 'download', title: 'Download my data', h: 50 },
      { icon: 'moon', title: 'Take a break', sub: 'Hide your profile and pause notifications', h: 60 },
    ],
    { label: 'Your data' },
  )[0];
  s += group(634, [{ icon: 'trash', title: 'Delete account', sub: 'You can cancel for 14 days, then data is erased', danger: true, h: 62 }])[0];
  s += icon('info', M, 714, 16, T.ink3) + para(M + 24, 727, 'An active store subscription must be cancelled separately in your store account.', CW - 24, { size: 12.5, fill: T.ink2 })[0];
  return s + homeIndicator();
};
