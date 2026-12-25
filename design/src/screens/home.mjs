// Home and Carousel screens H1-H7 (PRD section 4).
import { W, H, M, T, rect, circle, line, txt, para, icon, logo, coin, coinPill, avatar, cover, ratingText, btn, flow, tag, tagW, toggle, field, tabs, card, sectionLabel, group, statusBar, homeIndicator, topBar, tabBar, sheet, topicCard, textW } from '../kit.mjs';

const CW = W - 2 * M;

const TOPICS = [
  { name: 'Meera', rating: '4.8', state: 'Maharashtra', lang: 'Hindi', time: '2m', text: 'Old Hindi songs and chai, anyone? Tell me the one song you never skip.', comments: 14, likes: 32, plus: true, online: true },
  { name: 'Arjun', rating: '4.6', state: 'Karnataka', lang: 'English', time: '5m', text: 'Preparing for my first job interview in English. Can someone practise with me for 15 minutes?', comments: 6, likes: 18, promoted: true, online: true },
  { name: 'Zoya', rating: 'New', lang: 'Hindi', time: '9m', text: "Can't sleep. Tell me a story from your hometown.", comments: 3, likes: 9, calls: false },
  { name: 'Dev', rating: '4.9', state: 'Gujarat', lang: 'Gujarati', time: '12m', text: 'Starting a small business after college. Looking for honest advice.', comments: 8, likes: 21, online: true },
];

export const H1 = () => {
  let s = statusBar();
  s += logo(M + 16, 72, 0.42) + txt(M + 38, 79, 'ShyPy', { size: 20, weight: 800 });
  s += coinPill(W - 16, 57, '120');
  s += icon('filter', W - 126, 60, 24, T.ink) + circle(W - 103, 62, 4.5, { fill: T.primary, stroke: T.bg, sw: 1.5 });
  s += icon('search', W - 166, 60, 24, T.ink);
  // Segments
  const segW = CW / 3;
  s += rect(M, 104, CW, 40, { r: 20, fill: T.surface2 });
  ['For you', 'New', 'Faves'].forEach((l, i) => {
    if (i === 0) s += rect(M + 4, 108, segW - 4, 32, { r: 16, fill: T.surface });
    s += txt(M + i * segW + segW / 2, 129, l, { size: 14, weight: i === 0 ? 700 : 500, fill: i === 0 ? T.primaryText : T.ink2, anchor: 'middle' });
  });
  // New topics pill
  s += rect(W / 2 - 74, 154, 148, 30, { r: 15, fill: T.primary }) + icon('down', W / 2 - 62, 161, 16, T.primaryInk, { sw: 2.4 }).replace('<g ', '<g ') + txt(W / 2 + 8, 174, '12 new topics', { size: 13, weight: 700, fill: T.primaryInk, anchor: 'middle' });
  let y = 194;
  for (const d of TOPICS) {
    const [c, h] = topicCard(y, d, { maxLines: 2 });
    s += c;
    y += h + 12;
  }
  // New topic button
  s += circle(W - 48, 716, 28, { fill: T.primary, stroke: T.bg, sw: 3 }) + icon('plus', W - 62, 702, 28, T.primaryInk, { sw: 2.4 });
  return s + tabBar('Home', { Home: 'dot', Chats: 3 });
};

export const H2 = () => {
  const top = 150;
  let s = '';
  s += sectionLabel(M, top + 88, 'Language');
  s += flow(M, top + 100, CW, ['Hindi', 'English', 'Tamil', 'Telugu', 'Bengali', 'Marathi', '+7 more'], { active: [0, 1] })[0];
  s += sectionLabel(M, top + 204, 'Topic category');
  s += flow(M, top + 216, CW, ['Get advice', 'Language practice', 'Just chat', 'Stories', 'Music', 'Tech'], { active: [1] })[0];
  s += line(M, 458, W - M, 458);
  s += txt(M, 492, 'Available to talk now', { size: 15, weight: 600 }) + toggle(W - M - 48, 473, true);
  s += line(M, 516, W - M, 516);
  s += txt(M, 550, 'State', { size: 15, weight: 600 }) + tag(M + 48, 536, 'Plus', { tone: 'gold' });
  s += icon('lock', W - M - 18, 536, 18, T.ink3) + txt(W - M - 26, 550, 'Any state', { size: 14, fill: T.ink2, anchor: 'end' });
  s += line(M, 574, W - M, 574);
  s += txt(M, 608, 'Age range', { size: 15, weight: 600 }) + tag(M + 84, 594, 'Plus', { tone: 'gold' });
  s += icon('lock', W - M - 18, 594, 18, T.ink3) + txt(W - M - 26, 608, '18 – 35', { size: 14, fill: T.ink2, anchor: 'end' });
  s += `<g opacity="0.5">` + rect(M + 10, 638, CW - 20, 4, { r: 2, fill: T.line }) + rect(M + 10, 638, 150, 4, { r: 2, fill: T.primary }) + circle(M + 10, 640, 10, { fill: T.surface, stroke: T.primary, sw: 2 }) + circle(M + 160, 640, 10, { fill: T.surface, stroke: T.primary, sw: 2 }) + '</g>';
  s += txt(M, 686, 'State and age filters need ShyPy Plus.', { size: 12.5, fill: T.ink2 });
  s += btn(M, 744, 108, 'Reset', { kind: 'outline' }) + btn(M + 120, 744, CW - 120, 'Show 48 topics');
  return H1() + sheet(top, s, { title: 'Filters', close: true });
};

export const H3 = () => {
  let s = statusBar() + topBar('New topic', { close: true });
  s += card(M, 112, CW, 150, { stroke: T.primary, sw: 1.8 });
  s += para(M + 16, 142, 'Preparing for my first job interview in English. Can someone practise with me for 15 minutes?', CW - 32, { size: 16, lh: 24 })[0];
  s += txt(W - M - 14, 248, '93/280', { size: 12, fill: T.ink3, anchor: 'end' });
  s += sectionLabel(M, 292, 'Starter prompts');
  s += flow(M, 304, CW, ['Get advice', 'Practise a language', 'Just chat', 'Tell me a story', 'Wake me up'], { active: [1], icons: { 4: 'clock' } })[0];
  s += group(398, [
    { icon: 'globe', title: 'Language', value: 'English' },
    { icon: 'book', title: 'Category', value: 'Language practice' },
    { icon: 'mic', title: 'Allow calls', toggle: true },
    { icon: 'users', title: 'Audience', value: 'Everyone' },
  ])[0];
  s += icon('info', M, 632, 18, T.ink3) + txt(M + 26, 646, 'No links, phone numbers or social handles.', { size: 13, fill: T.ink2 });
  s += txt(M + 26, 668, '1 of 5 free topics used today.', { size: 13, fill: T.ink2 });
  s += btn(M, 744, 136, 'Promote', { kind: 'outline', icon: 'megaphone' }) + btn(M + 148, 744, CW - 148, 'Post');
  return s + homeIndicator();
};

const comment = (y, d) => {
  const x = M + (d.indent ? 44 : 0);
  const w = W - M - x - 44;
  let s = avatar(x + 16, y + 16, 16, d.name) + txt(x + 42, y + 14, d.name, { size: 13.5, weight: 700 });
  let nx = x + 42 + textW(d.name, 13.5, 700) + 8;
  if (d.author) {
    s += tag(nx, y + 1, 'Author', { tone: 'soft' });
    nx += tagW('Author') + 8;
  }
  s += txt(nx, y + 14, d.time, { size: 12, fill: T.ink3 });
  const [p, ph] = para(x + 42, y + 36, d.text, w, { size: 14, lh: 20 });
  s += p;
  const fy = y + 22 + ph + 16;
  s += txt(x + 42, fy, 'Reply', { size: 12.5, weight: 600, fill: T.primaryText });
  s += icon('heart', x + 90, fy - 13, 16, T.ink2) + txt(x + 110, fy, d.likes, { size: 12.5, fill: T.ink2 });
  s += icon('more', W - M - 20, y + 2, 20, T.ink3);
  return [s, fy - y + 18];
};

export const H4 = () => {
  let s = statusBar() + topBar('Topic', { back: true, right: ['share', 'more'] });
  s += avatar(M + 22, 132, 22, 'Meera', { online: true, onlineStroke: T.bg });
  s += txt(M + 56, 128, 'Meera', { size: 16, weight: 700 }) + tag(M + 56 + textW('Meera', 16, 700) + 8, 114, 'Plus', { tone: 'gold' });
  s += ratingText(M + 56, 148, '4.8') + txt(M + 56 + 42, 148, '· Maharashtra · Hindi · 2m', { size: 12, fill: T.ink2 });
  const [body, bh] = para(M, 190, 'Old Hindi songs and chai, anyone? Tell me the one song you never skip, and why it stays with you.', CW, { size: 18, lh: 26, weight: 500 });
  s += body;
  let y = 172 + bh + 14;
  s += icon('heart', M, y, 22, T.ink2) + txt(M + 28, y + 16, '32', { size: 14, weight: 500, fill: T.ink2 });
  s += icon('chat', M + 68, y, 22, T.ink2) + txt(M + 96, y + 16, '14', { size: 14, weight: 500, fill: T.ink2 });
  s += icon('gift', M + 136, y, 22, T.ink2) + txt(M + 164, y + 16, 'Send gift', { size: 14, weight: 500, fill: T.ink2 });
  y += 38;
  s += btn(M, y, CW, 'Talk to Meera', { icon: 'mic' });
  y += 72;
  s += line(M, y, W - M, y);
  s += sectionLabel(M, y + 26, 'Comments · 14');
  y += 44;
  for (const d of [
    { name: 'Arjun', time: '1m', text: 'Lag Ja Gale. My mother used to hum it while cooking.', likes: 5 },
    { name: 'Meera', author: true, indent: true, time: 'now', text: 'That one always gets me too.', likes: 2 },
    { name: 'Ananya', time: '1m', text: 'Anything by Kishore Kumar on a rainy evening.', likes: 3 },
    { name: 'Dev', time: '2m', text: 'Pal Pal Dil Ke Paas. No contest.', likes: 1 },
  ]) {
    const [c, h] = comment(y, d);
    s += c;
    y += h + 8;
  }
  // Fixed comment field
  s += rect(0, 754, W, 90, { fill: T.surface }) + line(0, 754, W, 754);
  s += rect(M, 766, CW - 56, 44, { r: 22, fill: T.surface2 }) + txt(M + 18, 793, 'Add a comment', { size: 15, fill: T.ink3 });
  s += circle(W - M - 22, 788, 22, { fill: T.primary }) + icon('send', W - M - 33, 777, 22, T.primaryInk);
  return s + homeIndicator();
};

export const H5 = () => {
  let s = statusBar() + topBar('Promote topic', { back: true });
  s += sectionLabel(M, 124, 'Preview');
  const [c, h] = topicCard(136, TOPICS[1], { maxLines: 2 });
  s += c;
  let y = 136 + h + 30;
  s += sectionLabel(M, y, 'Card design');
  const sw = (CW - 30) / 4;
  [T.accentSoft, T.primarySoft, T.goodSoft, T.dangerSoft].forEach((f, i) => {
    const x = M + i * (sw + 10);
    s += rect(x, y + 12, sw, 52, { r: 14, fill: f, stroke: i === 0 ? T.primary : T.line, sw: i === 0 ? 2 : 1 });
    s += rect(x + 12, y + 26, sw - 40, 6, { r: 3, fill: T.ink3, opacity: 0.45 }) + rect(x + 12, y + 40, sw - 24, 6, { r: 3, fill: T.ink3, opacity: 0.25 });
    if (i === 0) s += circle(x + sw - 6, y + 16, 10, { fill: T.primary }) + icon('check', x + sw - 13, y + 9, 14, T.primaryInk, { sw: 3 });
  });
  y += 94;
  s += sectionLabel(M, y, 'Duration');
  const dw = (CW - 20) / 3;
  [
    ['1 hour', '50'],
    ['3 hours', '120'],
    ['12 hours', '300'],
  ].forEach(([d, c2], i) => {
    const x = M + i * (dw + 10);
    const on = i === 1;
    s += rect(x, y + 12, dw, 80, { r: 16, fill: on ? T.primarySoft : T.surface, stroke: on ? T.primary : T.line, sw: on ? 2 : 1 });
    s += txt(x + dw / 2, y + 44, d, { size: 15, weight: 700, fill: on ? T.primaryText : T.ink, anchor: 'middle' });
    const cw2 = textW(c2, 14, 700);
    s += coin(x + dw / 2 - cw2 / 2 - 6, y + 67, 8) + txt(x + dw / 2 + 8, y + 72, c2, { size: 14, weight: 700, fill: T.ink2, anchor: 'middle' });
  });
  y += 110;
  s += card(M, y, CW, 52) + txt(M + 16, y + 31, 'Your balance', { size: 15, weight: 500 }) + coin(W - M - 54, y + 26, 9) + txt(W - M - 16, y + 31, '180', { size: 15, weight: 700, anchor: 'end' });
  s += para(M, y + 78, 'A promoted topic takes at most 1 in 8 feed positions. Coins are not returned if the topic is removed for breaking the rules.', CW, { size: 12.5, fill: T.ink2, lh: 18 })[0];
  s += btn(M, 744, CW, 'Promote for 120 coins', { icon: 'megaphone' });
  return s + homeIndicator();
};

export const H6 = () => {
  let s = statusBar();
  s += icon('back', 14, 60, 24, T.ink);
  s += field(52, 50, W - 52 - M, { h: 44, icon: 'search', value: 'guitar', right: 'close', focus: true });
  s += tabs(102, ['Topics', 'People', 'Clubs'], 0);
  let y = 162;
  for (const d of [
    { name: 'Rohan', rating: '4.7', state: 'Goa', lang: 'English', time: '4m', text: 'Learning guitar at 30. Anyone want to swap beginner tips?', comments: 5, likes: 12, online: true },
    { name: 'Isha', rating: '4.5', lang: 'Hindi', time: '18m', text: 'Play me your favourite guitar riff and I will guess the song.', comments: 9, likes: 27 },
  ]) {
    const [c, h] = topicCard(y, d, { maxLines: 2 });
    s += c;
    y += h + 12;
  }
  y += 22;
  s += sectionLabel(M, y, 'Trending topics');
  const [f, fh] = flow(M, y + 12, CW, ['Interview practice', 'Late night talks', 'Antakshari', 'Cricket', 'Learn Tamil'], { tone: 'soft' });
  s += f;
  y += 12 + fh + 34;
  s += sectionLabel(M, y, 'Recent searches');
  ['english practice', 'old hindi songs'].forEach((q, i) => {
    const ry = y + 14 + i * 44;
    s += icon('clock', M, ry + 10, 20, T.ink3) + txt(M + 32, ry + 25, q, { size: 15 }) + icon('close', W - M - 18, ry + 11, 18, T.ink3);
    if (i === 0) s += line(M + 32, ry + 44, W - M, ry + 44);
  });
  return s + homeIndicator();
};

export const H7 = () => {
  let s = statusBar();
  s += txt(M, 82, 'Carousel', { size: 26, weight: 800 });
  s += txt(W - M - 58, 79, 'Available to talk', { size: 13, weight: 600, fill: T.goodInk, anchor: 'end' }) + toggle(W - M - 48, 60, true);
  s += txt(M, 108, '38 of 50 cards left today · 7 of 10 requests left', { size: 12, fill: T.ink2 });
  // Card stack
  s += rect(M + 16, 124, CW - 32, 480, { r: 28, fill: T.surface2, stroke: T.line });
  s += card(M, 132, CW, 496, { r: 28 });
  s += cover(M + 8, 140, CW - 16, 204, 'Kabir', { r: 22 });
  s += avatar(W / 2, 242, 62, 'Kabir', { online: true });
  s += txt(M + 20, 384, 'Kabir, 27', { size: 22, weight: 800 }) + ratingText(M + 20 + textW('Kabir, 27', 22, 800) + 12, 383, '4.7', { size: 14 });
  s += icon('pin', M + 20, 396, 16, T.ink2) + txt(M + 40, 409, 'Karnataka', { size: 13, fill: T.ink2 });
  s += flow(M + 20, 422, CW - 40, ['Hindi · Fluent', 'English · Good'], { tone: 'muted', h: 28, size: 12, padX: 11 })[0];
  s += sectionLabel(M + 20, 476, '3 shared interests');
  s += flow(M + 20, 486, CW - 40, ['Cricket', 'Indie music', 'Startups'], { tone: 'soft', h: 28, size: 12, padX: 11 })[0];
  s += rect(M + 16, 528, CW - 32, 84, { r: 16, fill: T.surface2 });
  s += sectionLabel(M + 30, 550, 'Talking about');
  s += para(M + 30, 572, 'Which Indian indie bands should I be listening to right now?', CW - 64, { size: 14, lh: 20 })[0];
  // Actions: every swipe has a button
  s += circle(M + 34, 676, 30, { fill: T.surface, stroke: T.line, sw: 1.5 }) + icon('close', M + 21, 663, 26, T.ink2, { sw: 2.4 });
  s += txt(M + 34, 730, 'Skip', { size: 12, weight: 500, fill: T.ink2, anchor: 'middle' });
  s += circle(M + 108, 676, 24, { fill: T.surface, stroke: T.line, sw: 1.5 }) + icon('undo', M + 97, 665, 22, T.ink2);
  s += txt(M + 94, 730, 'Undo', { size: 12, weight: 500, fill: T.ink2, anchor: 'middle' }) + tag(M + 112, 716, 'Plus', { tone: 'gold', size: 10 });
  s += btn(M + 156, 646, CW - 156, "Let's talk", { h: 60, icon: 'mic', size: 17 });
  return s + tabBar('Carousel', { Chats: 3 });
};
