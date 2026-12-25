// Safety screens R1-R3 (PRD section 10).
import { W, H, M, T, rect, circle, line, txt, para, icon, iconDisc, avatar, btn, checkbox, radio, field, card, sectionLabel, statusBar, homeIndicator, topBar, dialog } from '../kit.mjs';
import { P2 } from './profile.mjs';

const CW = W - 2 * M;

export const R1 = () => {
  let s = statusBar() + topBar('Report', { close: true });
  s += card(M, 106, CW, 60) + avatar(M + 32, 136, 18, 'Kabir');
  s += txt(M + 60, 132, 'Reporting a message from Kabir', { size: 14, weight: 700 }) + txt(M + 60, 151, '“share your number, I will call…”', { size: 12.500, fill: T.ink2 });
  s += txt(M, 196, "What's wrong?", { size: 17, weight: 800 });
  const reasons = ['Someone may be under 18', 'Sexual content', 'Harassment or hate', 'Threat or danger', 'Self-harm concern', 'Scam or spam', 'Sharing personal data', 'Impersonation', 'Something else'];
  s += card(M, 210, CW, reasons.length * 43);
  reasons.forEach((r, i) => {
    const y = 210 + i * 43;
    const on = i === 6;
    if (on) s += rect(M + 1, y + 1, CW - 2, 41, { fill: T.primarySoft });
    s += radio(M + 26, y + 21.500, on) + txt(M + 50, y + 26.500, r, { size: 14.500, weight: on ? 700 : 500 });
    if (i < reasons.length - 1) s += line(M + 50, y + 43, W - M, y + 43);
  });
  s += field(M, 626, CW, { label: 'Details (optional)', placeholder: 'Tell us what happened', h: 46 });
  s += icon('info', M, 686, 16, T.ink3) + para(M + 24, 699, 'The last 20 messages in this chat are attached. Kabir will never learn who reported them.', CW - 24, { size: 12.500, fill: T.ink2, lh: 17 })[0];
  s += btn(M, 744, CW, 'Send report');
  return s + homeIndicator();
};

export const R2 = () => {
  const y = 250;
  let s = iconDisc('block', W / 2, y + 56, 30, { bg: T.dangerSoft, color: T.dangerInk });
  s += txt(W / 2, y + 122, 'Block Kabir?', { size: 22, weight: 800, anchor: 'middle' });
  s += txt(W / 2, y + 150, "You won't see or hear from each other.", { size: 15, fill: T.ink2, anchor: 'middle' });
  s += txt(W / 2, y + 173, "Kabir won't be told. You can undo this in Settings.", { size: 12.500, fill: T.ink2, anchor: 'middle' });
  s += rect(48, y + 192, W - 96, 46, { r: 14, fill: T.surface2 }) + checkbox(62, y + 204, false) + txt(96, y + 220, 'Also report Kabir', { size: 14.500, weight: 500 });
  s += btn(48, y + 254, W - 96, 'Block', { kind: 'danger', h: 48 });
  s += btn(48, y + 308, W - 96, 'Cancel', { kind: 'ghost', h: 42 });
  return P2() + dialog(y, 364, s);
};

export const R3 = () => {
  let s = statusBar();
  s += iconDisc('shield', M + 30, 104, 30, { bg: T.accentSoft, color: T.accentInk });
  s += txt(M, 176, 'Your calls are paused', { size: 26, weight: 800 });
  s += para(M, 204, 'A moderator reviewed a report and found that a rule was broken. You can still browse, chat and use clubs.', CW, { size: 14.500, fill: T.ink2, lh: 21 })[0];
  s += card(M, 282, CW, 286);
  const row = (y, label, value) => sectionLabel(M + 16, y + 22, label, { size: 11 }) + txt(M + 16, y + 44, value, { size: 15.500, weight: 700 });
  s += row(282, 'Action taken', 'Calls paused for 7 days') + line(M + 16, 340, W - M, 340);
  s += row(340, 'Rule broken', 'Be kind: no harassment') + line(M + 16, 398, W - M, 398);
  s += sectionLabel(M + 16, 420, 'Content involved', { size: 11 });
  s += rect(M + 16, 430, CW - 32, 66, { r: 12, fill: T.surface2 }) + rect(M + 16, 430, 4, 66, { r: 2, fill: T.accent });
  s += txt(M + 32, 452, 'Your comment on a topic · 22 Dec 2026', { size: 12, fill: T.ink2 });
  s += rect(M + 32, 464, 250, 9, { r: 4.500, fill: T.ink3, opacity: 0.45 }) + rect(M + 32, 479, 170, 9, { r: 4.500, fill: T.ink3, opacity: 0.45 });
  s += line(M + 16, 510, W - M, 510) + row(510, 'Ends', '2 Jan 2027, 10:30 am');
  s += icon('info', M, 584, 16, T.ink3) + para(M + 24, 597, 'One appeal per action. A different moderator replies within 3 days with a specific reason.', CW - 24, { size: 12.500, fill: T.ink2, lh: 17 })[0];
  s += btn(M, 640, CW, 'Appeal this decision');
  s += btn(M, 700, CW, 'Community rules', { kind: 'outline', h: 48 });
  s += btn(M, 754, CW, 'Contact us', { kind: 'ghost', h: 44 });
  return s + homeIndicator();
};
