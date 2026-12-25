// Chats and activity screens M1-M3 (PRD section 7).
import { W, H, M, T, rect, circle, line, txt, para, wrap, textW, icon, iconDisc, avatar, cover, flow, tabs, card, sectionLabel, statusBar, homeIndicator, topBar, tabBar, miniCallBar } from '../kit.mjs';

// Chat bubble. For own messages x is the right edge. Returns [svg, height, width].
const bubble = (x, y, text, o = {}) => {
  const lines = wrap(text, (o.maxW ?? 260) - 28, 14);
  const w = Math.max(...lines.map((l) => textW(l, 14))) + 30;
  const h = lines.length * 20 + 18;
  const bx = o.own ? x - w : x;
  return [
    rect(bx, y, w, h, { r: 16, fill: o.own ? T.primary : T.surface, stroke: o.own ? undefined : T.line }) + lines.map((l, i) => txt(bx + 14, y + 23 + i * 20, l, { size: 14, fill: o.own ? T.primaryInk : T.ink })).join(''),
    h,
    w,
  ];
};
const daySep = (y, label) => rect(W / 2 - 40, y, 80, 22, { r: 11, fill: T.surface2 }) + txt(W / 2, y + 15, label, { size: 11, weight: 600, fill: T.ink2, anchor: 'middle' });

export const M1 = () => {
  let s = statusBar() + topBar('Chats', { large: true, right: ['search', { icon: 'bell', dot: true }] });
  s += tabs(100, ['Chats', 'Requests · 2'], 0);
  const rows = [
    { n: 'Meera', msg: 'Typing…', time: '9:38 pm', online: true, pinned: true, tone: T.primaryText },
    { n: 'Kabir', msg: 'Voice message · 0:42', time: '9:12 pm', online: true, unread: 1, ic: 'mic' },
    { n: 'Ananya', msg: 'That interview tip worked!', time: '8:05 pm', unread: 2 },
    { n: 'Arjun', msg: 'You: See you at 9 then', time: '6:40 pm', online: true },
    { n: 'Zoya', msg: 'Photo', time: 'Yesterday', ic: 'image' },
    { n: 'Rohan', msg: 'Missed call', time: 'Yesterday', ic: 'phone', tone: T.dangerInk },
    { n: 'Isha', msg: 'Sent you a gift', time: 'Tue', ic: 'gift' },
    { n: 'Dev', msg: 'You: haha okay, next week then', time: 'Mon' },
  ];
  rows.forEach((r, i) => {
    const y = 148 + i * 68;
    s += avatar(44, y + 34, 24, r.n, { online: r.online, onlineStroke: T.bg });
    s += txt(82, y + 30, r.n, { size: 15, weight: 700 });
    if (r.pinned) s += icon('pinned', 82 + textW(r.n, 15, 700) + 6, y + 17, 15, T.ink3);
    const color = r.tone ?? (r.unread ? T.ink : T.ink2);
    if (r.ic) s += icon(r.ic, 82, y + 39, 15, color);
    s += txt(r.ic ? 102 : 82, y + 51, r.msg, { size: 13.5, weight: r.unread ? 600 : 400, fill: color });
    s += txt(W - M, y + 29, r.time, { size: 12, fill: r.unread ? T.primaryText : T.ink3, weight: r.unread ? 600 : 400, anchor: 'end' });
    if (r.unread) s += rect(W - M - 22, y + 38, 22, 20, { r: 10, fill: T.primary }) + txt(W - M - 11, y + 52, r.unread, { size: 11, weight: 700, fill: T.primaryInk, anchor: 'middle' });
    if (i < rows.length - 1) s += line(82, y + 68, W, y + 68);
  });
  return s + miniCallBar() + tabBar('Chats', { Chats: 3 });
};

export const M2 = () => {
  let s = statusBar() + topBar('', { back: true, right: ['phone', 'video', 'more'] });
  s += avatar(68, 72, 18, 'Meera', { online: true, onlineStroke: T.bg });
  s += txt(98, 70, 'Meera', { size: 16, weight: 700 }) + txt(98, 88, 'Online', { size: 12, weight: 500, fill: T.goodInk });
  s += line(0, 102, W, 102);
  let y = 116;
  const time = (x, yy, t, anchor) => txt(x, yy, t, { size: 11, fill: T.ink3, anchor });
  const left = (text, t) => {
    const [b, h, w] = bubble(16, y, text);
    s += b + time(16 + w + 8, y + h - 6, t);
    y += h + 10;
  };
  const right = (text, t, status) => {
    const [b, h, w] = bubble(W - 16, y, text, { own: true });
    s += b + time(W - 16 - w - 8, y + h - 6, t, 'end');
    y += h + (status ? 0 : 10);
    if (status) {
      s += icon('check', W - 68, y + 5, 12, T.primaryText, { sw: 2.6 }) + icon('check', W - 62, y + 5, 12, T.primaryText, { sw: 2.6 }) + txt(W - 16, y + 16, 'Read', { size: 11, weight: 600, fill: T.primaryText, anchor: 'end' });
      y += 28;
    }
  };
  s += daySep(y, 'Yesterday');
  y += 34;
  left('That call was fun! Thanks for the song list.', '10:52 pm');
  right("Same! I've had Lag Ja Gale on loop since.", '10:55 pm');
  s += daySep(y + 4, 'Today');
  y += 38;
  // Blurred photo (first photo from someone you have not called is blurred until tapped)
  s += rect(16, y, 196, 136, { r: 16, fill: T.surface, stroke: T.line });
  s += `<g filter="url(#blur)">${cover(28, y + 12, 172, 112, 'chai', { r: 10 })}${circle(96, y + 74, 26, { fill: '#8A3B12', opacity: 0.35 })}</g>`;
  s += circle(114, y + 54, 20, { fill: T.scrim, opacity: 0.55 }) + icon('eye', 103, y + 43, 22, '#FFFFFF');
  s += txt(114, y + 98, 'Tap to view photo', { size: 13, weight: 700, fill: '#1B1730', anchor: 'middle' });
  s += time(220, y + 130, '8:58 pm');
  y += 146;
  left("My chai setup for tonight's room", '8:58 pm');
  right('Looks cosy. Joining at 9!', '9:10 pm', true);
  // Reply with link warning
  left('Playlist is at gaana.example/90s', '9:36 pm');
  s += icon('warn', 18, y - 6, 14, T.accentInk) + txt(38, y + 5, 'Links show a warning before they open', { size: 11, fill: T.ink2 });
  y += 22;
  // Typing indicator
  s += rect(16, y, 62, 36, { r: 16, fill: T.surface, stroke: T.line }) + [0, 1, 2].map((i) => circle(35 + i * 12, y + 18, 3.5, { fill: T.ink3, opacity: 0.5 + i * 0.25 })).join('');
  s += txt(88, y + 23, 'Meera is typing…', { size: 12, fill: T.ink2 });
  // Input bar
  s += rect(0, 762, W, 82, { fill: T.surface }) + line(0, 762, W, 762);
  s += icon('image', 14, 780, 24, T.ink2);
  s += rect(48, 772, 226, 40, { r: 20, fill: T.surface2 }) + txt(64, 797, 'Message', { size: 14, fill: T.ink3 }) + icon('smile', 242, 782, 20, T.ink2);
  s += icon('gift', 284, 780, 24, T.ink2);
  s += circle(W - 36, 792, 20, { fill: T.primary }) + icon('mic', W - 46, 782, 20, T.primaryInk);
  return s + homeIndicator();
};

export const M3 = () => {
  let s = statusBar() + topBar('Activity', { back: true, right: [{ label: 'Mark all read' }] });
  s += flow(16, 108, 1000, ['All', 'Comments', 'Likes', 'Faves', 'Gifts', 'Clubs'], { active: [0] })[0];
  let y = 172;
  const section = (label) => {
    s += sectionLabel(M, y, label);
    y += 12;
  };
  const item = (o) => {
    const h = 62;
    if (o.notice) s += rect(12, y + 2, W - 24, h - 4, { r: 16, fill: T.accentSoft });
    if (o.avatar) s += avatar(40, y + h / 2, 20, o.avatar);
    else s += iconDisc(o.icon, 40, y + h / 2, 20, o.notice ? { bg: T.surface, color: T.accentInk } : o.tone === 'accent' ? { bg: T.accentSoft, color: T.accentInk } : o.tone === 'good' ? { bg: T.goodSoft, color: T.goodInk } : {});
    const lines = wrap(o.text, 236, 13.5);
    const ty = y + h / 2 + (lines.length > 1 ? -4 : 5);
    s += para(72, ty, o.text, 236, { size: 13.5, lh: 19, max: 2, weight: o.unread ? 600 : 400, fill: o.notice ? T.accentInk : T.ink })[0];
    s += txt(W - M, y + 26, o.time, { size: 12, fill: o.notice ? T.accentInk : T.ink3, anchor: 'end' });
    if (o.unread) s += circle(W - M - 5, y + 42, 4.5, { fill: o.notice ? T.accentInk : T.primary });
    y += h + 4;
  };
  section('Today');
  item({ icon: 'shield', notice: true, unread: true, text: 'Moderation notice: your report was reviewed. Tap to read.', time: '1h' });
  item({ avatar: 'Kabir', unread: true, text: 'Kabir replied to your comment: “Count me in for Friday!”', time: '2h' });
  item({ icon: 'heart', text: 'Meera and 11 others liked your topic', time: '3h' });
  item({ icon: 'gift', tone: 'accent', text: 'Arjun sent you a Chai cup', time: '5h' });
  y += 26;
  section('This week');
  item({ avatar: 'Zoya', text: 'Zoya added you to Faves', time: 'Tue' });
  item({ icon: 'speaker', tone: 'good', text: 'Hinglish Hangout is live: Friday night antakshari', time: 'Mon' });
  item({ icon: 'crown', text: "You're now an admin in Chai & Code", time: 'Mon' });
  y += 26;
  section('Earlier');
  item({ icon: 'users', text: 'Dev invited you to join Antakshari Nights', time: '14 Dec' });
  return s + homeIndicator();
};
