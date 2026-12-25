// Call screens C1-C8 (PRD section 5).
import { W, H, M, T, NIGHT, rect, circle, line, txt, para, icon, iconDisc, avatar, cover, ratingText, stars, btn, flow, tag, tagW, field, card, sectionLabel, group, statusBar, homeIndicator, topBar, sheet, nightBg, glassBtn, textW } from '../kit.mjs';
import { H1 } from './home.mjs';

const CW = W - 2 * M;
const WHITE = '#FFFFFF';
const glass = (x, y, w, h, r, op = 0.12) => rect(x, y, w, h, { r, fill: WHITE, opacity: op });
const TOPIC = 'Old Hindi songs and chai, anyone? Tell me the one song you never skip.';

export const C1 = () => {
  const top = 318;
  let s = avatar(W / 2, top + 62, 30, 'Meera', { online: true });
  s += txt(W / 2, top + 118, 'Meera', { size: 19, weight: 800, anchor: 'middle' });
  s += ratingText(W / 2 - 82, top + 140, '4.8') + txt(W / 2 - 42, top + 140, '· Maharashtra · Hindi', { size: 12, fill: T.ink2 });
  s += rect(M, top + 158, CW, 64, { r: 16, fill: T.surface2 }) + para(M + 16, top + 184, TOPIC, CW - 32, { size: 13.5, lh: 19, max: 2 })[0];
  s += field(M, top + 258, CW, { label: 'Add a note (optional)', placeholder: 'Say hi or why you want to talk', counter: '0/100', h: 48 });
  s += flow(M, top + 318, CW, ["Hi! I'd love to talk", 'Same here!', 'I can help'], { tone: 'soft', h: 32 })[0];
  s += btn(M, top + 372, CW, "Let's talk", { icon: 'mic' });
  s += txt(W / 2, top + 450, 'Request lasts 2 minutes · 17 of 20 left today', { size: 12, fill: T.ink2, anchor: 'middle' });
  return H1() + sheet(top, s, { close: true });
};

export const C2 = () => {
  const top = 196;
  const x = 16;
  const w = W - 32;
  let s = txt(W - M, top + 50, 'Newest first', { size: 12.5, fill: T.ink2, anchor: 'end' });
  [
    { name: 'Kabir', rating: '4.7', meta: 'Karnataka · Hindi, English', note: 'Kishore Kumar fan here. Got a song for you!', left: '1:42', fave: true },
    { name: 'Ananya', rating: '4.9', meta: 'Delhi · Hindi', note: 'Same here! Chai is ready.', left: '1:05' },
    { name: 'Rohan', rating: 'New', meta: 'English, Hindi', note: "Hi! I'd love to talk", left: '0:38' },
  ].forEach((d, i) => {
    const y = top + 72 + i * 162;
    s += card(x, y, w, 152, { fill: T.bg });
    s += avatar(x + 38, y + 38, 22, d.name, { online: true, onlineStroke: T.bg });
    s += txt(x + 70, y + 33, d.name, { size: 15, weight: 700 });
    if (d.fave) s += tag(x + 70 + textW(d.name, 15, 700) + 8, y + 19, 'Fave', { tone: 'good' });
    s += ratingText(x + 70, y + 53, d.rating) + txt(x + 70 + 20 + textW(d.rating, 12, 600), y + 53, `· ${d.meta}`, { size: 12, fill: T.ink2 });
    s += circle(x + w - 38, y + 38, 20, { stroke: T.line, sw: 3 }) + `<path d="M${x + w - 38} ${y + 18}a20 20 0 1 1 -19 26" fill="none" stroke="${T.primary}" stroke-width="3" stroke-linecap="round"/>`;
    s += txt(x + w - 38, y + 42, d.left, { size: 11, weight: 700, anchor: 'middle' });
    s += txt(x + 16, y + 86, `“${d.note}”`, { size: 13.5, fill: T.ink2 });
    s += btn(x + 16, y + 100, 168, 'Accept', { h: 40, icon: 'check' }) + btn(x + 192, y + 100, 98, 'Skip', { kind: 'outline', h: 40 });
    s += circle(x + w - 36, y + 120, 20, { fill: T.surface, stroke: T.line, sw: 1.5 }) + icon('more', x + w - 47, y + 109, 22, T.ink2);
  });
  return H1() + sheet(top, s, { title: '3 people want to talk' });
};

export const C3 = () => {
  let s = nightBg() + statusBar({ fill: WHITE });
  [96, 124, 152].forEach((r, i) => (s += circle(W / 2, 290, r, { stroke: WHITE, sw: 1.5, opacity: 0.22 - i * 0.06 })));
  s += circle(W / 2 - 42, 290, 56, { fill: NIGHT.top }) + avatar(W / 2 - 42, 290, 52, 'Priya');
  s += circle(W / 2 + 42, 290, 56, { fill: NIGHT.top }) + avatar(W / 2 + 42, 290, 52, 'Meera');
  s += txt(W / 2, 436, 'Connecting…', { size: 28, weight: 800, fill: WHITE, anchor: 'middle' });
  s += txt(W / 2, 464, 'You and Meera', { size: 15, fill: NIGHT.ink2, anchor: 'middle' });
  s += glass(M, 492, CW, 82, 18) + sectionLabel(M + 16, 516, 'Topic', { fill: NIGHT.ink2 }) + para(M + 16, 538, TOPIC, CW - 32, { size: 14, lh: 20, fill: WHITE, max: 2 })[0];
  [
    ['Microphone ready', true],
    ['Network looks good', true],
    ['Joining the call…', false],
  ].forEach(([l, done], i) => {
    const y = 618 + i * 34;
    if (done) s += circle(M + 26, y, 10, { fill: '#34D399' }) + icon('check', M + 19, y - 7, 14, NIGHT.bottom, { sw: 3 });
    else s += circle(M + 26, y, 9, { stroke: WHITE, sw: 2, opacity: 0.3 }) + `<path d="M${M + 26} ${y - 9}a9 9 0 0 1 9 9" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>`;
    s += txt(M + 46, y + 5, l, { size: 14, weight: done ? 500 : 700, fill: done ? NIGHT.ink2 : WHITE });
  });
  s += btn(M, 744, CW, 'Cancel', { kind: 'glass' });
  return s + homeIndicator({ fill: WHITE });
};

export const C4 = () => {
  let s = nightBg() + statusBar({ fill: WHITE });
  s += icon('down', 14, 60, 24, WHITE) + txt(52, 78, 'Voice call', { size: 16, weight: 600, fill: WHITE });
  s += glass(W - M - 96, 56, 96, 34, 17, 0.14) + icon('flag', W - M - 84, 64, 18, WHITE) + txt(W - M - 60, 78, 'Report', { size: 13, weight: 600, fill: WHITE });
  // Speaking rings
  s += circle(W / 2, 196, 100, { fill: WHITE, opacity: 0.05 }) + circle(W / 2, 196, 82, { fill: WHITE, opacity: 0.07 });
  s += avatar(W / 2, 196, 64, 'Meera', { ring: '#34D399' });
  s += txt(W / 2, 330, 'Meera', { size: 28, weight: 800, fill: WHITE, anchor: 'middle' });
  s += ratingText(W / 2 - 66, 354, '4.8', { size: 13, fill: NIGHT.ink2 }) + txt(W / 2 - 24, 354, '· Hindi, English', { size: 13, fill: NIGHT.ink2 });
  s += txt(W / 2, 388, '04:32', { size: 22, weight: 700, fill: WHITE, anchor: 'middle' });
  s += glass(W / 2 - 78, 404, 156, 36, 18, 0.14) + icon('heart', W / 2 - 62, 413, 18, WHITE) + txt(W / 2 - 36, 427, 'Add to Faves', { size: 13, weight: 600, fill: WHITE });
  s += glass(M, 452, CW, 80, 18) + sectionLabel(M + 16, 474, 'Topic', { fill: NIGHT.ink2 }) + para(M + 16, 495, TOPIC, CW - 32, { size: 13.5, lh: 19, fill: WHITE, max: 2 })[0];
  s += icon('shield', M + 4, 544, 16, NIGHT.ink2) + txt(M + 26, 557, 'First call tip: keep personal details private.', { size: 12.5, fill: NIGHT.ink2 });
  const xs = [W / 2 - 110, W / 2, W / 2 + 110];
  s += glassBtn(xs[0], 608, 'mic', 'Mute', { r: 28 }) + glassBtn(xs[1], 608, 'speaker', 'Speaker', { r: 28, on: true }) + glassBtn(xs[2], 608, 'video', 'Video', { r: 28 });
  s += glassBtn(xs[0], 692, 'game', 'Games', { r: 28 }) + glassBtn(xs[1], 692, 'gift', 'Gift', { r: 28 }) + glassBtn(xs[2], 692, 'chat', 'Chat', { r: 28 });
  s += rect(W / 2 - 100, 762, 200, 52, { r: 26, fill: '#E5324F' }) + icon('phoneend', W / 2 - 50, 775, 26, WHITE) + txt(W / 2 - 14, 794, 'End', { size: 16, weight: 700, fill: WHITE });
  return s + homeIndicator({ fill: WHITE });
};

export const C5 = () => {
  let s = nightBg();
  // Remote video placeholder
  s += circle(W / 2, 380, 230, { fill: WHITE, opacity: 0.04 }) + circle(W / 2, 380, 150, { fill: WHITE, opacity: 0.05 });
  s += avatar(W / 2, 380, 96, 'Meera');
  s += statusBar({ fill: WHITE });
  s += icon('down', 14, 60, 24, WHITE) + txt(52, 72, 'Meera', { size: 17, weight: 700, fill: WHITE }) + txt(52, 91, '06:10 · Video', { size: 12, fill: NIGHT.ink2 });
  s += glass(W - M - 96, 56, 96, 34, 17, 0.14) + icon('flag', W - M - 84, 64, 18, WHITE) + txt(W - M - 60, 78, 'Report', { size: 13, weight: 600, fill: WHITE });
  // Own video tile (movable)
  s += rect(W - M - 108, 112, 108, 150, { r: 20, fill: NIGHT.bottom }) + cover(W - M - 105, 115, 102, 144, 'Priya', { r: 17 }) + avatar(W - M - 54, 180, 26, 'Priya');
  s += rect(W - M - 98, 232, 36, 20, { r: 10, fill: NIGHT.bottom, opacity: 0.7 }) + txt(W - M - 80, 246, 'You', { size: 11, weight: 700, fill: WHITE, anchor: 'middle' });
  s += glass(M, 640, 196, 32, 16, 0.14) + icon('lock', M + 12, 648, 16, WHITE) + txt(M + 34, 661, 'Screenshots are blocked', { size: 12.5, weight: 500, fill: WHITE });
  const xs = [47, 121, 195, 269, 343];
  s += glassBtn(xs[0], 730, 'video', 'Camera', { r: 27, on: true }) + glassBtn(xs[1], 730, 'flip', 'Flip', { r: 27 }) + glassBtn(xs[2], 730, 'sparkle', 'Filters', { r: 27 }) + glassBtn(xs[3], 730, 'mic', 'Mute', { r: 27 });
  s += circle(xs[4], 730, 27, { fill: '#E5324F' }) + icon('phoneend', xs[4] - 13, 717, 26, WHITE) + txt(xs[4], 775, 'End', { size: 12, weight: 500, fill: NIGHT.ink2, anchor: 'middle' });
  return s + homeIndicator({ fill: WHITE });
};

export const C6 = () => {
  const top = 296;
  const tw = (CW - 12) / 2;
  let s = txt(M, top + 76, 'Pick an icebreaker. Meera gets an invite.', { size: 13.5, fill: T.ink2 });
  [
    ['cards', 'Question cards', 'Take turns answering a card.'],
    ['smile', 'Two truths and a lie', 'Say three things. They spot the lie.'],
    ['flip', 'Would you rather', 'Pick one and say why.'],
    ['chat', 'Guess the word', 'Describe it without saying it.'],
  ].forEach(([ic, title, rule], i) => {
    const x = M + (i % 2) * (tw + 12);
    const y = top + 96 + Math.floor(i / 2) * 142;
    const on = i === 0;
    s += rect(x, y, tw, 130, { r: 18, fill: on ? T.primarySoft : T.surface, stroke: on ? T.primary : T.line, sw: on ? 2 : 1 });
    s += iconDisc(ic, x + 32, y + 32, 18, on ? { bg: T.primary, color: T.primaryInk } : {});
    s += txt(x + 14, y + 74, title, { size: 14.5, weight: 700 });
    s += para(x + 14, y + 94, rule, tw - 26, { size: 12, lh: 16, fill: T.ink2 })[0];
  });
  s += btn(M, top + 392, CW, 'Invite Meera to play', { icon: 'game' });
  s += txt(W / 2, top + 470, 'Leaving a game does not end the call.', { size: 12.5, fill: T.ink2, anchor: 'middle' });
  return C4() + sheet(top, s, { title: 'Voice games', close: true });
};

export const C7 = () => {
  let s = statusBar() + icon('close', W - M - 24, 60, 24, T.ink);
  s += avatar(W / 2, 134, 42, 'Meera');
  s += txt(W / 2, 208, 'How was your call with Meera?', { size: 20, weight: 800, anchor: 'middle' });
  s += txt(W / 2, 232, '12 min 08 s', { size: 14, fill: T.ink2, anchor: 'middle' });
  s += stars(75, 252, 4, 40, 10);
  s += sectionLabel(M, 330, 'Add a compliment (optional)');
  const [f, fh] = flow(M, 342, CW, ['Great listener', 'Funny', 'Kind', 'Helped my language'], { active: [0, 2] });
  s += f;
  s += group(342 + fh + 20, [
    { icon: 'heart', title: 'Add to Faves' },
    { icon: 'chat', title: 'Send message request' },
    { icon: 'gift', title: 'Send gift' },
    { icon: 'flag', title: 'Report', danger: true },
  ])[0];
  s += icon('lock', M, 692, 16, T.ink3) + txt(M + 22, 705, 'Meera never sees who gave which rating.', { size: 12.5, fill: T.ink2 });
  s += btn(M, 744, CW, 'Done');
  return s + homeIndicator();
};

export const C8 = () => {
  let s = statusBar() + topBar('Call history', { back: true });
  [
    { name: 'Meera', when: 'Today · 12 min', topic: 'Old Hindi songs and chai, anyone?', fave: true },
    { name: 'Kabir', when: 'Today · 27 min', topic: 'Which Indian indie bands should I hear?', fave: true },
    { name: 'Arjun', when: 'Yesterday · 16 min', topic: 'First job interview in English' },
    { name: 'Tanvi', when: 'Yesterday · 4 min', topic: 'Wake me up at 6 for my exam' },
    { name: null, when: '22 Dec · 9 min', topic: 'Topic no longer available' },
    { name: 'Ananya', when: '21 Dec · 41 min', topic: 'Learning Tamil, week two', fave: true },
    { name: 'Dev', when: '20 Dec · 8 min', topic: 'Starting a small business after college' },
    { name: 'Isha', when: '19 Dec · 19 min', topic: 'Guess the song from the riff' },
  ].forEach((d, i) => {
    const y = 106 + i * 80;
    if (d.name) s += avatar(M + 22, y + 40, 22, d.name);
    else s += circle(M + 22, y + 40, 22, { fill: T.surface2 }) + icon('user', M + 11, y + 29, 22, T.ink3);
    s += txt(M + 58, y + 29, d.name ?? 'Unavailable user', { size: 15, weight: 700, fill: d.name ? T.ink : T.ink3 });
    s += txt(M + 58, y + 48, d.when, { size: 12.5, fill: T.ink2 });
    s += para(M + 58, y + 66, d.topic, 200, { size: 12.5, fill: T.ink3, max: 1 })[0];
    if (d.name) s += icon('heart', W - M - 68, y + 29, 22, d.fave ? T.primary : T.ink3, d.fave ? { fill: T.primary } : {}) + icon('chat', W - M - 24, y + 29, 22, T.ink2);
    else s += icon('more', W - M - 24, y + 29, 22, T.ink3);
    s += line(M + 58, y + 80, W - M, y + 80);
  });
  s += rect(0, 762, W, 82, { fill: T.bg }) + txt(W / 2, 792, 'Your last 100 calls are kept here.', { size: 12, fill: T.ink2, anchor: 'middle' });
  return s + homeIndicator();
};
