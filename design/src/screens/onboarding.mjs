// Onboarding screens O1-O8 (PRD section 3).
import { W, H, M, T, rect, circle, line, txt, para, icon, iconDisc, logo, avatar, btn, link, chip, flow, tag, checkbox, field, card, sectionLabel, statusBar, homeIndicator, topBar, textW } from '../kit.mjs';

const CW = W - 2 * M;
const heading = (y, title, sub) => txt(M, y, title, { size: 26, weight: 800 }) + (sub ? para(M, y + 30, sub, CW, { size: 15, fill: T.ink2 })[0] : '');
const progress = (step) => [0, 1, 2, 3, 4].map((i) => rect(M + 44 + i * 58, 70, 50, 4, { r: 2, fill: i < step ? T.primary : T.line })).join('');

export const O1 = () => ({
  svg:
    rect(0, 0, W, H, { fill: 'url(#brand)' }) +
    circle(W / 2, 372, 150, { fill: '#FFFFFF', opacity: 0.06 }) +
    circle(W / 2, 372, 100, { fill: '#FFFFFF', opacity: 0.08 }) +
    statusBar({ fill: '#FFFFFF' }) +
    logo(W / 2, 372, 1.7, { fill: '#FFFFFF', eye: '#B00E5A' }) +
    txt(W / 2, 496, 'ShyPy', { size: 44, weight: 800, fill: '#FFFFFF', anchor: 'middle' }) +
    txt(W / 2, 526, 'Pick a topic. Talk when you both agree.', { size: 15, fill: '#FFFFFF', anchor: 'middle', opacity: 0.85 }) +
    [0, 1, 2].map((i) => circle(W / 2 - 14 + i * 14, 760, 4, { fill: '#FFFFFF', opacity: 0.35 + i * 0.25 })).join('') +
    homeIndicator({ fill: '#FFFFFF' }),
});

export const O2 = () => {
  let s = statusBar();
  s += logo(M + 16, 72, 0.42) + txt(M + 38, 79, 'ShyPy', { size: 20, weight: 800 });
  // Language switch
  s += rect(W - M - 150, 56, 150, 34, { r: 17, fill: T.surface2 }) + rect(W - M - 147, 59, 72, 28, { r: 14, fill: T.surface });
  s += txt(W - M - 111, 78, 'English', { size: 13, weight: 700, fill: T.primaryText, anchor: 'middle' }) + txt(W - M - 38, 78, 'हिन्दी', { size: 13, weight: 500, fill: T.ink2, anchor: 'middle' });
  // Panel illustration: a topic, a request, and an agreement
  s += rect(M, 108, CW, 236, { r: 28, fill: T.primarySoft });
  s += card(M + 22, 130, 236, 86, { r: 18, stroke: null }) + avatar(M + 50, 158, 16, 'Meera', { online: true }) + txt(M + 74, 154, 'Meera', { size: 13, weight: 700 }) + txt(M + 74, 170, 'Hindi · just now', { size: 11, fill: T.ink2 });
  s += txt(M + 36, 198, 'Old Hindi songs and chai, anyone?', { size: 13, weight: 500 });
  s += card(M + 150, 232, 178, 52, { r: 26, stroke: null, fill: T.primary }) + icon('mic', M + 166, 247, 22, T.primaryInk) + txt(M + 196, 263, 'Arjun wants to talk', { size: 13, weight: 700, fill: T.primaryInk });
  s += circle(M + 60, 290, 24, { fill: T.good }) + icon('check', M + 46, 276, 28, '#FFFFFF', { sw: 2.6 });
  s += txt(M + 94, 296, 'Both said yes', { size: 13, weight: 700, fill: T.goodInk });
  s += txt(M, 388, 'Pick a topic', { size: 28, weight: 800 });
  s += para(M, 416, 'Say what you want to talk about. People who feel the same ask to talk.', CW, { size: 15, fill: T.ink2 })[0];
  s += rect(M, 474, 22, 6, { r: 3, fill: T.primary }) + circle(M + 33, 477, 3, { fill: T.ink3 }) + circle(M + 47, 477, 3, { fill: T.ink3 });
  s += btn(M, 508, CW, 'Continue with phone', { icon: 'phone' });
  s += btn(M, 568, CW, 'Continue with Google', { kind: 'outline', h: 48 });
  s += btn(M, 624, CW, 'Continue with Apple', { kind: 'outline', h: 48 });
  s += btn(M, 680, CW, 'Continue with email', { kind: 'outline', h: 48, icon: 'mail' });
  s += txt(W / 2, 762, 'By continuing you agree to our Terms and Privacy Policy.', { size: 12, fill: T.ink2, anchor: 'middle' });
  s += txt(W / 2, 782, 'ShyPy is for adults aged 18 and over.', { size: 12, fill: T.ink2, anchor: 'middle' });
  return s + homeIndicator();
};

export const O3 = () => {
  let s = statusBar() + topBar('', { back: true });
  s += heading(140, 'Enter the code', 'We sent a 6-digit code to +91 98765 43210');
  s += link(M, 204, 'Change number');
  const digits = ['4', '7', '2', '', '', ''];
  digits.forEach((d, i) => {
    const x = 31 + i * 56;
    s += rect(x, 232, 48, 60, { r: 14, fill: T.surface, stroke: i === 3 ? T.primary : T.line, sw: i === 3 ? 2 : 1 });
    if (d) s += txt(x + 24, 272, d, { size: 26, weight: 700, anchor: 'middle' });
    if (i === 3) s += rect(x + 23, 248, 2, 28, { fill: T.primary });
  });
  s += txt(M, 328, 'Resend code in 0:24', { size: 14, fill: T.ink2 });
  s += card(M, 352, CW, 56, { fill: T.primarySoft, stroke: null }) + icon('lock', M + 16, 369, 22, T.primaryText) + txt(M + 50, 385, 'Your number is never shown to other users.', { size: 13, weight: 500, fill: T.primaryText });
  // Numeric keypad
  s += rect(0, 500, W, H - 500, { fill: T.surface2 });
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  keys.forEach((k, i) => {
    if (!k) return;
    const x = 8 + (i % 3) * 126;
    const y = 512 + Math.floor(i / 3) * 74;
    if (k !== '⌫') s += rect(x, y, 120, 64, { r: 14, fill: T.surface });
    s += txt(x + 60, y + 42, k, { size: 26, weight: 500, anchor: 'middle' });
  });
  return s + homeIndicator();
};

export const O4 = () => {
  let s = statusBar() + topBar('', { back: true }) + progress(1);
  s += heading(140, 'When were you born?', 'ShyPy is for adults. We ask your date of birth to keep under-18s out.');
  s += field(M, 252, 86, { label: 'Day', placeholder: 'DD' });
  s += field(M + 98, 252, 142, { label: 'Month', placeholder: 'Month', right: 'down' });
  s += field(M + 252, 252, 98, { label: 'Year', placeholder: 'YYYY' });
  s += card(M, 332, CW, 112, { fill: T.surface2, stroke: null });
  s += icon('eye', M + 16, 350, 22, T.ink2) + para(M + 50, 366, 'Profiles can show your age in years, never your birth date.', CW - 66, { size: 13, fill: T.ink2 })[0];
  s += icon('lock', M + 16, 398, 22, T.ink2) + para(M + 50, 414, "You can't change this later. Only support can.", CW - 66, { size: 13, fill: T.ink2 })[0];
  s += btn(M, 744, CW, 'Continue', { disabled: true });
  return s + homeIndicator();
};

export const O5 = () => {
  let s = statusBar() + topBar('', { back: true }) + progress(2);
  s += heading(140, 'Five rules we all keep');
  const rules = [
    ['heart', 'Be kind', "Talk to people the way you'd like to be talked to."],
    ['block', 'No sexual content', 'Not in topics, calls, chats, photos or clubs.'],
    ['shield', 'No hate', 'No attacks on religion, caste, gender or region.'],
    ['lock', 'No sharing personal data', 'Keep phone numbers, addresses and socials private.'],
    ['micoff', 'No recording', 'Calls stay between the people in them.'],
  ];
  rules.forEach(([ic, title, sub], i) => {
    const y = 172 + i * 86;
    s += card(M, y, CW, 76);
    s += iconDisc(ic, M + 38, y + 38, 22) + txt(M + 74, y + 33, title, { size: 16, weight: 700 }) + txt(M + 74, y + 54, sub, { size: 12.5, fill: T.ink2 });
  });
  s += link(M, 632, 'Read the full community guidelines');
  s += checkbox(M, 678, true) + txt(M + 34, 694, 'I agree to follow the community rules', { size: 15, weight: 500 });
  s += btn(M, 744, CW, 'Continue');
  return s + homeIndicator();
};

export const O6 = () => {
  let s = statusBar() + topBar('', { back: true }) + progress(3);
  s += heading(140, 'Create your profile', 'No real name or face photo needed.');
  s += avatar(W / 2, 258, 54, 'Priya', { ring: T.primary });
  s += circle(W / 2 + 40, 298, 18, { fill: T.primary, stroke: T.bg, sw: 3 }) + icon('camera', W / 2 + 30, 288, 20, T.primaryInk);
  s += txt(W / 2, 346, 'Or pick a ShyPy illustration', { size: 13, fill: T.ink2, anchor: 'middle' });
  ['Priya', 'Arjun', 'Dev', 'Kabir', 'Isha', 'Zoya'].forEach((n, i) => (s += avatar(M + 30 + i * 58, 388, 24, n, i === 0 ? { ring: T.primary } : {})));
  s += field(M, 456, CW, { label: 'Nickname', value: 'NightOwl_Priya', counter: '14/20', focus: true });
  s += txt(M + 2, 548, 'Gender', { size: 13, weight: 600, fill: T.ink2 });
  s += flow(M, 560, CW, ['Woman', 'Man', 'Non-binary', 'Prefer not to say'], { active: [0], h: 38 })[0];
  s += icon('lock', M, 656, 16, T.ink3) + txt(M + 22, 669, 'Hidden on your profile unless you choose to show it.', { size: 12.5, fill: T.ink2 });
  s += btn(M, 744, CW, 'Continue');
  return s + homeIndicator();
};

export const O7 = () => {
  let s = statusBar() + topBar('', { back: true }) + progress(4);
  s += heading(140, 'What do you speak?');
  s += field(M, 160, CW, { icon: 'search', placeholder: 'Search languages and interests', h: 46 });
  s += sectionLabel(M, 236, 'Languages');
  const langRow = (y, name, level) => {
    let r = card(M, y, CW, 52) + txt(M + 16, y + 32, name, { size: 15, weight: 600 });
    let x = M + CW - 10;
    ['Fluent', 'Good', 'Learning'].forEach((l) => {
      const w = textW(l, 12, 500) + 20;
      x -= w;
      r += rect(x, y + 12, w, 28, { r: 14, fill: l === level ? T.primary : T.surface2 }) + txt(x + w / 2, y + 30, l, { size: 12, weight: l === level ? 700 : 500, fill: l === level ? T.primaryInk : T.ink2, anchor: 'middle' });
      x -= 6;
    });
    return r;
  };
  s += langRow(248, 'Hindi', 'Fluent') + langRow(308, 'English', 'Good');
  s += link(M + 2, 388, '+ Add a language');
  s += field(M, 426, CW, { label: 'Home state (optional)', placeholder: 'Choose a state', right: 'down', h: 48 });
  s += sectionLabel(M, 508, 'Interests · 4 of 15');
  s += txt(W - M, 508, 'Pick at least 3', { size: 12, fill: T.ink2, anchor: 'end' });
  s += flow(M, 522, CW, ['Old Hindi songs', 'Cricket', 'Startups', 'Cooking', 'Indie music', 'Poetry', 'Gaming', 'Career advice', 'Travel', 'Movies', 'Books'], { active: [0, 1, 4, 7] })[0];
  s += btn(M, 690, CW, 'Skip interests', { kind: 'ghost', h: 44 });
  s += btn(M, 744, CW, 'Continue');
  return s + homeIndicator();
};

export const O8 = () => {
  let s = statusBar() + topBar('', { back: true }) + progress(5);
  s += heading(140, 'Two quick permissions', "We'll ask for the camera and photos only when you use them.");
  const perm = (y, ic, title, sub, allowed) => {
    let r = card(M, y, CW, 152) + iconDisc(ic, M + 44, y + 46, 26) + txt(M + 84, y + 40, title, { size: 17, weight: 700 }) + txt(M + 84, y + 62, sub, { size: 13.5, fill: T.ink2 });
    if (allowed) r += rect(M + 16, y + 92, CW - 32, 44, { r: 22, fill: T.goodSoft }) + icon('check', M + CW / 2 - 50, y + 103, 22, T.goodInk, { sw: 2.4 }) + txt(M + CW / 2 - 22, y + 120, 'Allowed', { size: 15, weight: 700, fill: T.goodInk });
    else r += btn(M + 16, y + 92, 150, 'Not now', { kind: 'outline', h: 44 }) + btn(M + 178, y + 92, CW - 194, 'Allow', { h: 44 });
    return r;
  };
  s += perm(232, 'bell', 'Notifications', 'Know when someone wants to talk', false);
  s += perm(400, 'mic', 'Microphone', 'Needed for calls', true);
  s += line(M, 590, W - M, 590);
  s += icon('info', M, 606, 18, T.ink3) + para(M + 26, 620, 'You can change these any time in your phone settings.', CW - 26, { size: 13, fill: T.ink2 })[0];
  s += btn(M, 744, CW, 'Start talking');
  return s + homeIndicator();
};
