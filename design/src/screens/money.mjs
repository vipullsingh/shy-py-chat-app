// ShyPy Plus, coins and gifts S1-S3 (PRD section 9).
import { W, H, M, T, rect, circle, line, txt, para, icon, iconDisc, avatarColors, coin, btn, link, flow, tag, tagW, field, card, sectionLabel, group, statusBar, homeIndicator, topBar, sheet, textW } from '../kit.mjs';
import { P2 } from './profile.mjs';

const CW = W - 2 * M;

export const S1 = () => {
  let s = rect(0, 0, W, 246, { fill: 'url(#brand)' }) + circle(W / 2, 128, 120, { fill: '#FFFFFF', opacity: 0.06 }) + statusBar({ fill: '#FFFFFF' });
  // Always-visible Close button
  s += circle(M + 18, 72, 18, { fill: '#FFFFFF', opacity: 0.2 }) + icon('close', M + 7, 61, 22, '#FFFFFF');
  s += circle(W / 2, 118, 36, { fill: '#FFFFFF', opacity: 0.16 }) + icon('crown', W / 2 - 20, 97, 40, '#FFFFFF');
  s += txt(W / 2, 194, 'ShyPy Plus', { size: 28, weight: 800, fill: '#FFFFFF', anchor: 'middle' });
  s += txt(W / 2, 218, 'Talking stays free. Plus removes the limits.', { size: 14, fill: '#FFFFFF', anchor: 'middle', opacity: 0.88 });
  const benefits = ['Unlimited talk requests', 'Unlimited Carousel cards, with Undo', 'State and age filters', 'See who visited your profile', 'Private browsing and a Plus badge', '100 coins a month · lead up to 5 clubs'];
  benefits.forEach((b, i) => {
    const y = 262 + i * 33;
    if (i === 0) s += rect(M - 6, y, CW + 12, 32, { r: 12, fill: T.accentSoft }) + tag(W - M - tagW('You just hit this limit', 10.5), y + 6, 'You just hit this limit', { tone: 'gold', size: 10.500 });
    s += icon('check', M + 2, y + 6, 20, T.good, { sw: 2.6 }) + txt(M + 32, y + 21, b, { size: 14, weight: i === 0 ? 700 : 500 });
  });
  // Plans
  const plans = [
    ['1 month', '₹149', '₹149 a month'],
    ['3 months', '₹349', '₹116 a month'],
    ['12 months', '₹999', '₹83 a month'],
  ];
  const pw = (CW - 16) / 3;
  plans.forEach(([name, price, per], i) => {
    const x = M + i * (pw + 8);
    const on = i === 2;
    s += rect(x, 482, pw, 108, { r: 18, fill: on ? T.primarySoft : T.surface, stroke: on ? T.primary : T.line, sw: on ? 2 : 1 });
    if (on) s += tag(x + pw / 2 - tagW('Best value') / 2, 472, 'Best value', { tone: 'primary' });
    s += txt(x + pw / 2, 512, name, { size: 13, weight: 600, fill: on ? T.primaryText : T.ink2, anchor: 'middle' });
    s += txt(x + pw / 2, 544, price, { size: 24, weight: 800, anchor: 'middle' });
    s += txt(x + pw / 2, 570, per, { size: 11.500, fill: T.ink2, anchor: 'middle' });
  });
  s += btn(M, 608, CW, 'Subscribe for ₹999');
  s += txt(W / 2, 684, 'Renews at ₹999 every 12 months until you cancel', { size: 12, fill: T.ink2, anchor: 'middle' });
  s += txt(W / 2, 701, 'in your store account. Price includes GST.', { size: 12, fill: T.ink2, anchor: 'middle' });
  s += link(W / 2, 742, 'Restore purchases', { anchor: 'middle' });
  s += txt(W / 2, 780, 'Terms  ·  Privacy Policy', { size: 13, weight: 600, fill: T.ink2, anchor: 'middle' });
  return s + homeIndicator();
};

export const S2 = () => {
  let s = statusBar() + topBar('Coins', { back: true });
  s += rect(16, 106, W - 32, 96, { r: 22, fill: 'url(#brand)' }) + circle(W - 60, 120, 60, { fill: '#FFFFFF', opacity: 0.07 });
  s += txt(36, 136, 'Your balance', { size: 13, fill: '#FFFFFF', opacity: 0.85 }) + coin(50, 168, 14) + txt(74, 180, '120', { size: 32, weight: 800, fill: '#FFFFFF' });
  s += txt(W - 36, 178, 'Bought coins never expire', { size: 12, fill: '#FFFFFF', anchor: 'end', opacity: 0.85 });
  s += sectionLabel(22, 232, 'Buy coins');
  const packs = [
    ['100', '₹89'],
    ['300', '₹229', 'Popular'],
    ['1,000', '₹649'],
  ];
  const pw = (W - 32 - 16) / 3;
  packs.forEach(([n, price, badge], i) => {
    const x = 16 + i * (pw + 8);
    s += card(x, 246, pw, 122, badge ? { stroke: T.primary, sw: 2 } : {});
    if (badge) s += tag(x + pw / 2 - tagW(badge) / 2, 236, badge, { tone: 'primary' });
    s += coin(x + pw / 2, 276, 14) + txt(x + pw / 2, 314, n, { size: 20, weight: 800, anchor: 'middle' });
    s += rect(x + 14, 326, pw - 28, 30, { r: 15, fill: T.primarySoft }) + txt(x + pw / 2, 346, price, { size: 14, weight: 700, fill: T.primaryText, anchor: 'middle' });
  });
  s += group(
    382,
    [
      { icon: 'gift', title: 'Send a gift', value: 'from 10 coins' },
      { icon: 'megaphone', title: 'Promote a topic', value: 'from 50 coins' },
    ],
    { rh: 48, label: 'Ways to spend' },
  )[0];
  s += group(516, [{ icon: 'shield', title: 'Monthly spending limit', value: '500 coins' }], { rh: 48 })[0];
  s += group(
    578,
    [
      { title: 'Gift to Kabir', sub: 'Today, 9:12 pm', value: '−30', chev: false, h: 56 },
      { title: 'Bought 300 coins', sub: '22 Dec · ₹229', value: '+300', valueFill: T.goodInk, chev: false, h: 56 },
      { title: 'ShyPy Plus monthly coins', sub: '1 Dec', value: '+100', valueFill: T.goodInk, chev: false, h: 56 },
    ],
    { label: 'History' },
  )[0];
  return s + homeIndicator();
};

export const S3 = () => {
  const top = 292;
  let s = '';
  s += flow(M, top + 68, CW, ['Wish list', 'Popular', 'Cute', 'Festive'], { active: [0], h: 32 })[0];
  const gifts = [
    ['Chai', 'cup', 10, true],
    ['Rose', 'heart', 30, true],
    ['Song', 'music', 50],
    ['Star', 'star', 20],
    ['Story', 'book', 40],
    ['Sparkle', 'sparkle', 80],
    ['Crown', 'crown', 150],
    ['Cheer', 'bolt', 25],
  ];
  const tw = (CW - 24) / 4;
  gifts.forEach(([name, ic, price, wish], i) => {
    const x = M + (i % 4) * (tw + 8);
    const y = top + 114 + Math.floor(i / 4) * 110;
    const on = i === 1;
    const [bg, fg] = avatarColors(name);
    s += rect(x, y, tw, 102, { r: 16, fill: on ? T.primarySoft : T.surface, stroke: on ? T.primary : T.line, sw: on ? 2 : 1 });
    s += circle(x + tw / 2, y + 34, 21, { fill: bg }) + icon(ic, x + tw / 2 - 12, y + 22, 24, fg);
    if (wish) s += tag(x + tw - tagW('Wish', 9.5) - 5, y + 5, 'Wish', { tone: 'gold', size: 9.500 });
    s += txt(x + tw / 2, y + 73, name, { size: 12.500, weight: 600, anchor: 'middle' });
    const pwid = textW(String(price), 12, 700);
    s += coin(x + tw / 2 - pwid / 2 - 4, y + 87, 6) + txt(x + tw / 2 + 6, y + 91.500, price, { size: 12, weight: 700, fill: T.ink2, anchor: 'middle' });
  });
  s += field(M, top + 340, CW, { placeholder: 'Add a note (optional)', h: 44 }) + txt(W - M - 14, top + 367, '0/80', { size: 12, fill: T.ink3, anchor: 'end' });
  s += txt(M, top + 414, 'Your balance', { size: 12, fill: T.ink2 }) + coin(M + 9, top + 432, 9) + txt(M + 24, top + 437, '120', { size: 16, weight: 800 });
  s += btn(W - M - 210, top + 400, 210, 'Send · 30 coins', { icon: 'gift' });
  return P2() + sheet(top, s, { title: 'Send a gift to Kabir', close: true });
};
