// End-to-end smoke test against a running dev API (npm run api):
//   node tools/e2e.mjs [http://localhost:8080]
// Two people sign up, one posts a topic, the other asks to talk, the first accepts,
// they connect, hang up, chat, send a gift, promote a topic, subscribe to Plus, run a club with a live
// room, and finally one blocks the other. Clubs need accounts a week old: to cover them, start the API
// with LIMITS_JSON={"clubMinAccountDays":0}.
// It also covers search, the Carousel, settings, a report and scheduling an account deletion. With
// E2E_STAFF=1 it makes two moderators (`go run ./cmd/staff`, which needs Go and reaches the database through
// DATABASE_URL, by default the dev database) and runs a case and its appeal through them.
// Exits non-zero on the first failed expectation.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BASE = (process.argv[2] ?? 'http://localhost:8080') + '/v1';
const WS = BASE.replace(/^http/, 'ws');
let step = 0;
const ok = (cond, msg, extra) => {
  step++;
  if (!cond) {
    console.error(`✗ ${step}. ${msg}`, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : '');
    process.exit(1);
  }
  console.log(`✓ ${step}. ${msg}`);
};
const call = async (method, path, token, body, headers = {}) => {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, json, code: json?.error?.code };
};
const rnd = () => String(Math.floor(Math.random() * 1e9)).padStart(9, '0');

async function signUp(nickname, illustration) {
  const phone = `+919${rnd()}`;
  let r = await call('POST', '/auth/otp/start', null, { channel: 'phone', phone });
  ok(r.status === 200 && r.json.devCode, `${nickname}: code sent`, r.json);
  r = await call('POST', '/auth/otp/verify', null, { requestId: r.json.requestId, code: r.json.devCode });
  ok(r.status === 200 && r.json.accessToken && r.json.isNew, `${nickname}: signed in as a new account`, r.json);
  const token = r.json.accessToken;
  r = await call('POST', '/onboarding/age', token, { birthDate: '1999-05-20' });
  ok(r.status === 200, `${nickname}: age check passed`, r.json);
  const boot0 = await call('GET', '/bootstrap', token);
  r = await call('POST', '/onboarding/rules', token, { rulesVersion: boot0.json.rulesVersion, privacyConsent: true });
  ok(r.status === 200, `${nickname}: rules accepted`, r.json);
  r = await call('POST', '/onboarding/profile', token, { nickname, gender: 'na', avatar: { kind: 'illustration', key: illustration } });
  ok(r.status === 200, `${nickname}: profile created`, r.json);
  r = await call('POST', '/onboarding/interests', token, { languages: [{ code: 'hi', level: 'fluent' }, { code: 'en', level: 'good' }], state: null, interests: [] });
  ok(r.status === 200, `${nickname}: languages saved, interests skipped`, r.json);
  r = await call('POST', '/onboarding/permissions', token, { notifications: true, microphone: true });
  ok(r.status === 200 && r.json.onboardingStep === 'done', `${nickname}: onboarding done`, r.json);
  const boot = await call('GET', '/bootstrap', token);
  ok(boot.json.me?.nickname === nickname && boot.json.config?.limits, `${nickname}: bootstrap returns profile and config`, boot.json);
  return { token, id: boot.json.me.id, nickname, phone, events: [] };
}

/** Sign in again: a role given by cmd/staff is read at sign-in. */
async function signInAgain(user) {
  let r = await call('POST', '/auth/otp/start', null, { channel: 'phone', phone: user.phone });
  if (r.code === 'resend_too_soon') {
    // A second code for the same number has to wait (about 30 seconds in dev).
    await new Promise((done) => setTimeout(done, Math.max(0, new Date(r.json.error.details.retryAt) - Date.now()) + 500));
    r = await call('POST', '/auth/otp/start', null, { channel: 'phone', phone: user.phone });
  }
  r = await call('POST', '/auth/otp/verify', null, { requestId: r.json.requestId, code: r.json.devCode });
  ok(r.status === 200 && r.json.accessToken && !r.json.isNew, `${user.nickname}: signed in again`, r.json);
  user.token = r.json.accessToken;
}

function makeStaff(user, role) {
  execFileSync('go', ['run', './cmd/staff', user.id, role], { cwd: fileURLToPath(new URL('../backend', import.meta.url)), stdio: 'pipe' });
}

function connect(user) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS}/ws?token=${user.token}`);
    ws.onopen = () => resolve(ws);
    ws.onerror = (e) => reject(new Error('websocket failed: ' + (e.message ?? '')));
    ws.onmessage = (m) => user.events.push(JSON.parse(m.data));
    user.ws = ws;
  });
}
const waitFor = async (user, type, pred = () => true, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = user.events.find((e) => e.type === type && pred(e.data));
    if (hit) return hit.data;
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
};

const health = await call('GET', '/health');
ok(health.status === 200 && health.json.ok, 'API is healthy', health.json);
const meta = await call('GET', '/meta');
ok(meta.json.languages?.length === 13 && meta.json.illustrations?.length > 0, 'meta lists 13 languages and illustrations', meta.json);

const meera = await signUp('Meera', meta.json.illustrations[0]);
const arjun = await signUp('Arjun', meta.json.illustrations[1]);
await connect(meera);
await connect(arjun);

// Topic and feed
let r = await call('POST', '/topics', meera.token, { text: 'Call me on 98765 43210 tonight', language: 'hi', category: 'chat', audience: 'everyone', callsAllowed: true });
ok(r.status === 422 && r.code === 'content_rejected', 'a topic with a phone number is rejected', r.json);
r = await call('POST', '/topics', meera.token, { text: 'Old Hindi songs and chai, anyone? Tell me the one song you never skip.', language: 'hi', category: 'music', audience: 'everyone', callsAllowed: true });
ok(r.status === 200 && r.json.status === 'active', 'Meera posts a topic', r.json);
const topic = r.json;
r = await call('GET', '/feed?tab=new', arjun.token);
ok(r.json.items?.some((t) => t.id === topic.id && t.author.nickname === 'Meera'), "Arjun's feed shows it", r.json);
r = await call('POST', `/topics/${topic.id}/comments`, arjun.token, { text: 'Lag Ja Gale, every single time.' });
ok(r.status === 200 && r.json.author.nickname === 'Arjun', 'Arjun comments', r.json);
r = await call('PUT', `/topics/${topic.id}/like`, arjun.token);
ok(r.json.likeCount === 1 && r.json.likedByMe, 'Arjun likes the topic', r.json);
ok(await waitFor(meera, 'activity.new'), 'Meera is notified in real time');

// Talk request → acceptance → call
r = await call('POST', '/talk-requests', arjun.token, { toUserId: meera.id, topicId: topic.id, note: 'Same here!', source: 'feed' });
ok(r.status === 200 && r.json.status === 'waiting', 'Arjun asks to talk', r.json);
const request = r.json;
const incoming = await waitFor(meera, 'request.incoming', (d) => d.id === request.id);
ok(incoming && incoming.from.nickname === 'Arjun' && incoming.note === 'Same here!', 'Meera sees the request live', incoming);
r = await call('GET', `/calls`, arjun.token);
ok(r.json.items.length === 0, 'no call exists before acceptance');
r = await call('POST', `/talk-requests/${request.id}/accept`, meera.token);
ok(r.status === 200 && r.json.call?.id && r.json.media?.token, 'Meera accepts and gets a media token', r.json);
const callId = r.json.call.id;
const again = await call('POST', `/talk-requests/${request.id}/accept`, meera.token);
ok(again.status === 409, 'accepting twice fails cleanly', again.json);
const accepted = await waitFor(arjun, 'request.updated', (d) => d.id === request.id && d.status === 'accepted');
ok(accepted?.callId === callId, 'Arjun is told it was accepted', accepted);
r = await call('POST', `/calls/${callId}/join`, arjun.token);
ok(r.status === 200 && r.json.media?.token && r.json.media.room, 'Arjun joins with his own media token', r.json);
r = await call('POST', `/calls/${callId}/connected`, arjun.token);
ok(r.status === 200 && r.json.status === 'active', 'call is active', r.json);
r = await call('POST', `/calls/${callId}/chat`, arjun.token, { text: 'Can you hear me?' });
ok(r.status === 204 && (await waitFor(meera, 'call.chat', (d) => d.text === 'Can you hear me?')), 'in-call chat reaches Meera');
r = await call('POST', `/calls/${callId}/end`, meera.token, { reason: 'hangup' });
ok(r.status === 200 && r.json.status === 'ended', 'Meera ends the call', r.json);
ok(await waitFor(arjun, 'call.updated', (d) => d.id === callId && d.status === 'ended'), 'Arjun sees the call end');
r = await call('POST', `/calls/${callId}/rate`, arjun.token, { stars: 5, tags: ['great_listener'] });
ok(r.status === 409 && r.code === 'call_too_short', 'a call under 60 s cannot be rated', r.json);
r = await call('GET', '/calls', arjun.token);
ok(r.json.items[0]?.id === callId && r.json.items[0].peer.nickname === 'Meera', 'call history lists it', r.json);

// Chat (they have called, so the chat opens without a request)
r = await call('POST', '/conversations', arjun.token, { userId: meera.id, text: 'That was fun. Same time tomorrow?' });
ok(r.status === 200 && r.json.id, 'Arjun messages Meera', r.json);
const conv = r.json;
const msg = await waitFor(meera, 'message.new');
ok(msg?.message?.text === 'That was fun. Same time tomorrow?', 'Meera receives it live', msg);
r = await call('GET', '/conversations?tab=chats', meera.token);
ok(r.json.items?.some((c) => c.id === conv.id && c.unread >= 1), "it is unread in Meera's chat list", r.json);

// Coins and a gift
r = await call('POST', '/coins/verify', arjun.token, { platform: 'dev', productId: 'coins_100', receipt: 'e2e-' + rnd() }, { 'Idempotency-Key': 'buy-' + arjun.id });
ok(r.status === 200 && r.json.balance === 100, 'Arjun buys 100 coins (dev store)', r.json);
r = await call('GET', `/gifts?for=${meera.id}`, arjun.token);
const gift = r.json.gifts?.filter((g) => g.coins <= 100).sort((a, b) => b.coins - a.coins)[0];
ok(gift && r.json.receiverAccepts, 'gift catalogue loads', r.json);
const key = 'gift-' + rnd();
r = await call('POST', '/gifts/send', arjun.token, { toUserId: meera.id, giftId: gift.id, note: 'For the song tip', context: { type: 'profile', id: meera.id } }, { 'Idempotency-Key': key });
ok(r.status === 200 && r.json.balance === 100 - gift.coins, `Arjun sends "${gift.name}" (${gift.coins} coins)`, r.json);
const retry = await call('POST', '/gifts/send', arjun.token, { toUserId: meera.id, giftId: gift.id, note: 'For the song tip', context: { type: 'profile', id: meera.id } }, { 'Idempotency-Key': key });
ok(retry.status === 200 && retry.json.balance === 100 - gift.coins, 'a retry with the same key does not charge twice', retry.json);

// Promotion and Plus (Release 3)
const features = (await call('GET', '/bootstrap', arjun.token)).json.config.features;
if (features.money) {
  r = await call('POST', '/topics', arjun.token, { text: 'Night owls who like long walks and longer playlists, say hi.', language: 'hi', category: 'music', audience: 'everyone', callsAllowed: true });
  ok(r.status === 200, 'Arjun posts a topic to promote', r.json);
  const mine = r.json;
  r = await call('POST', '/coins/verify', arjun.token, { platform: 'dev', productId: 'coins_100', receipt: 'e2e-' + rnd() }, { 'Idempotency-Key': 'buy2-' + arjun.id });
  const before = r.json?.balance;
  ok(r.status === 200 && before >= 100, 'Arjun buys 100 more coins', r.json);
  const boot = await call('GET', '/bootstrap', arjun.token);
  const option = boot.json.config.promote.slice().sort((a, b) => a.coins - b.coins)[0];
  r = await call('POST', `/topics/${mine.id}/promote`, arjun.token, { hours: option.hours, design: 'spark' });
  ok(r.status === 422, 'promoting without an idempotency key is refused', r.json);
  const promoKey = 'promo-' + rnd();
  r = await call('POST', `/topics/${mine.id}/promote`, arjun.token, { hours: option.hours, design: 'spark' }, { 'Idempotency-Key': promoKey });
  ok(r.status === 200 && r.json.balance === before - option.coins, `Arjun promotes his topic for ${option.hours}h (${option.coins} coins)`, r.json);
  r = await call('POST', `/topics/${mine.id}/promote`, arjun.token, { hours: option.hours, design: 'spark' }, { 'Idempotency-Key': promoKey });
  ok(r.status === 200 && r.json.balance === before - option.coins, 'a retry with the same key does not charge twice', r.json);
  r = await call('GET', '/coins/history', arjun.token);
  ok(r.json.items?.filter((e) => e.reason === 'promote').length === 1, 'the ledger has one promote entry', r.json);

  r = await call('GET', '/plus', arjun.token);
  const plan = r.json.plans?.[0];
  ok(r.status === 200 && r.json.plan?.tier === 'free' && plan, 'Plus plans load and Arjun is on the free tier', r.json);
  r = await call('POST', '/plus/verify', arjun.token, { platform: 'dev', productId: plan.productId, receipt: 'e2e-plus-' + rnd() }, { 'Idempotency-Key': 'plus-' + arjun.id });
  ok(r.status === 200 && r.json.plan?.tier === 'plus' && r.json.plan.status === 'active', 'Arjun subscribes to Plus (dev store)', r.json);
  r = await call('GET', '/bootstrap', arjun.token);
  ok(r.json.me?.plan?.tier === 'plus', 'bootstrap shows the Plus plan', r.json.me?.plan);
  r = await call('POST', '/admin/refunds', arjun.token, { purchaseId: '00000000-0000-0000-0000-000000000000' });
  ok(r.status === 403, 'refunds are for staff only (the refund itself is covered by the Go tests)', r.json);
}

// Clubs, club chat and a live room (Release 2)
if (features.clubs) {
  const category = meta.json.clubCategories?.[0]?.key;
  r = await call('POST', '/clubs', meera.token, { name: 'Chai Radio ' + rnd().slice(0, 5), description: 'Old songs, new friends.', language: 'hi', category, access: 'public', roomStarters: 'admins', rules: ['Be kind'] });
  if (r.status === 403 && r.code === 'not_eligible' && r.json.error.details?.reason === 'account_age') {
    ok(true, 'a brand-new account cannot create a club yet (start the API with LIMITS_JSON={"clubMinAccountDays":0} to cover clubs and rooms)');
  } else {
    ok(r.status === 200 && r.json.id && r.json.myRole === 'leader', 'Meera creates a club and leads it', r.json);
    const club = r.json;
    r = await call('POST', `/clubs/${club.id}/join`, arjun.token);
    ok(r.status === 200, 'Arjun joins the club', r.json);
    r = await call('POST', `/clubs/${club.id}/messages`, arjun.token, { kind: 'text', text: 'Which song is playing first?' });
    ok(r.status === 200 && r.json.id, 'Arjun writes in the club chat', r.json);
    const said = r.json;
    r = await call('GET', `/clubs/${club.id}/messages`, meera.token);
    ok(r.json.items?.some((m) => m.id === said.id), 'Meera sees his message', r.json);
    r = await call('POST', `/clubs/${club.id}/rooms`, arjun.token, { title: 'Not allowed' });
    ok(r.status === 403, 'a member cannot start a room when only admins may', r.json);

    r = await call('POST', `/clubs/${club.id}/rooms`, meera.token, { title: 'Friday night requests' });
    ok(r.status === 200 && r.json.room?.status === 'live' && r.json.media?.token, 'Meera starts a live room and gets a media token', r.json);
    const room = r.json.room;
    r = await call('POST', `/rooms/${room.id}/join`, arjun.token);
    const asListener = r.json?.room?.listeners?.find((p) => p.user.id === arjun.id);
    ok(r.status === 200 && asListener?.muted === true, 'Arjun joins as a muted listener', r.json);
    r = await call('POST', `/rooms/${room.id}/action`, arjun.token, { action: 'raise_hand' });
    ok(r.status === 200, 'Arjun raises his hand', r.json);
    r = await call('POST', `/rooms/${room.id}/action`, meera.token, { action: 'accept_hand', userId: arjun.id });
    ok(r.status === 200 && r.json.speakers?.some((p) => p.user.id === arjun.id), 'Meera lets him speak', r.json);
    r = await call('POST', `/rooms/${room.id}/action`, arjun.token, { action: 'unmute' });
    ok(r.status === 200, 'Arjun unmutes himself', r.json);
    r = await call('POST', `/rooms/${room.id}/action`, meera.token, { action: 'mute_user', userId: arjun.id });
    ok(r.status === 200, 'Meera mutes him as moderator', r.json);
    r = await call('POST', `/rooms/${room.id}/action`, arjun.token, { action: 'unmute' });
    ok(r.status === 409 && r.code === 'muted_by_moderator', 'he cannot lift a moderator mute himself', r.json);
    r = await call('POST', `/rooms/${room.id}/chat`, arjun.token, { text: 'Play Lag Ja Gale next' });
    ok(r.status === 204, 'Arjun writes in the room chat', r.json);
    arjun.events.length = 0;
    r = await call('POST', `/rooms/${room.id}/action`, meera.token, { action: 'end' });
    ok(r.status === 200 && r.json.status === 'ended', 'Meera ends the room for everyone', r.json);
    ok(await waitFor(arjun, 'room.ended', (d) => d.roomId === room.id), 'Arjun is told the room ended');
    r = await call('POST', `/rooms/${room.id}/join`, arjun.token);
    ok(r.status >= 400, 'an ended room cannot be joined', r.json);
  }
}

// Search (H3)
r = await call('GET', '/search?type=topics&q=' + 'chai', arjun.token);
ok(r.status === 200 && r.json.items.some((t) => t.id === topic.id), "search finds Meera's topic by a word in it", r.json);
r = await call('GET', '/search?type=people&q=Meera', arjun.token);
ok(r.status === 200 && r.json.items.some((u) => u.id === meera.id), 'search finds Meera by nickname', r.json);
ok(!JSON.stringify(r.json).includes('+91'), 'and shows no phone number');
r = await call('GET', '/search/suggest', arjun.token);
ok(r.status === 200 && r.json.recent.includes('Meera'), 'the search is remembered as recent', r.json);
r = await call('PATCH', '/settings/privacy', meera.token, { appearInSearch: false });
ok(r.status === 200 && r.json.appearInSearch === false, 'Meera leaves search', r.json);
r = await call('GET', '/search?type=people&q=Meera', arjun.token);
ok(r.status === 200 && !r.json.items.some((u) => u.id === meera.id), 'and search no longer finds her', r.json);
await call('PATCH', '/settings/privacy', meera.token, { appearInSearch: true });
r = await call('GET', '/search?type=nothing&q=x', arjun.token);
ok(r.status === 422, 'an unknown search type is refused', r.json);

// Carousel (H7)
await call('PUT', '/me/availability', arjun.token, { available: false });
r = await call('GET', '/carousel', arjun.token);
ok(r.status === 409 && r.code === 'switch_off', 'the Carousel needs the available switch', r.json);
r = await call('PUT', '/me/availability', arjun.token, { available: true });
ok(r.status === 200 && r.json.available, 'Arjun turns it on', r.json);
await call('PUT', '/me/availability', meera.token, { available: true });
r = await call('GET', '/carousel', arjun.token);
ok(r.status === 200 && r.json.cards.some((c) => c.id === meera.id), 'the Carousel shows Meera', r.json);
r = await call('POST', '/carousel/skip', arjun.token, { userId: meera.id });
ok(r.status === 204, 'Arjun skips her', r.json);
r = await call('GET', '/carousel', arjun.token);
ok(r.status === 200 && !r.json.cards.some((c) => c.id === meera.id), 'and she is not shown again', r.json);

// Settings (P7, P8)
r = await call('PATCH', '/settings/notifications', meera.token, { quietHours: { enabled: true, start: '25:00', end: '07:00', tz: 'Asia/Kolkata' } });
ok(r.status === 422, 'quiet hours with an impossible time are refused', r.json);
r = await call('PATCH', '/settings/notifications', meera.token, { comments: false, quietHours: { enabled: true, start: '22:30', end: '06:30', tz: 'Asia/Kolkata' } });
ok(r.status === 200 && r.json.comments === false && r.json.quietHours.start === '22:30', 'notification settings are saved', r.json);
r = await call('PATCH', '/settings/app', meera.token, { language: 'hi' });
r = await call('GET', '/settings/app', meera.token);
ok(r.status === 200 && r.json.language === 'hi', 'the app language is saved', r.json);
r = await call('PATCH', '/settings/privacy', meera.token, { whoCanTalk: 'none' });
ok(r.status === 200 && r.json.whoCanTalk === 'none', 'Meera turns talk requests off', r.json);
r = await call('POST', '/talk-requests', arjun.token, { toUserId: meera.id, source: 'profile' });
ok(r.status >= 400 && r.status < 500, 'and Arjun cannot ask her to talk', r.json);
await call('PATCH', '/settings/privacy', meera.token, { whoCanTalk: 'everyone' });

// Reports, moderation and appeal (R1, R3)
const kabir = await signUp('Kabir', meta.json.illustrations[2 % meta.json.illustrations.length]);
await connect(kabir);
r = await call('POST', '/topics', kabir.token, { text: 'Anyone up for a slow chat about old Hindi film songs tonight?', language: 'hi', category: 'music', audience: 'everyone', callsAllowed: true });
ok(r.status === 200, 'Kabir posts a topic', r.json);
const kabirTopic = r.json;
r = await call('POST', '/reports', arjun.token, { target: { type: 'topic', id: kabirTopic.id }, reason: 'harassment', details: 'e2e report' });
ok(r.status === 200 && r.json.id, 'Arjun reports it', r.json);
const reportId = r.json.id;
r = await call('POST', '/reports', kabir.token, { target: { type: 'topic', id: kabirTopic.id }, reason: 'harassment' });
ok(r.status >= 400 && r.status < 500, 'nobody can report their own content', r.json);
r = await call('GET', '/admin/queue', arjun.token);
ok(r.status === 403, 'a member cannot open the moderation queue', r.json);
if (process.env.E2E_STAFF === '1') {
  const mod1 = await signUp('ModOne', meta.json.illustrations[0]);
  const mod2 = await signUp('ModTwo', meta.json.illustrations[0]);
  makeStaff(mod1, 'moderator');
  makeStaff(mod2, 'moderator');
  await signInAgain(mod1);
  await signInAgain(mod2);
  r = await call('GET', '/admin/queue', mod1.token);
  ok(r.status === 200 && r.json.items.some((c) => c.id === reportId), 'a moderator sees the report in the queue', r.json);
  r = await call('POST', `/admin/cases/${reportId}/action`, mod1.token, { action: 'limit', features: ['posting'], days: 3, templateKey: 'harassment', note: 'e2e' });
  ok(r.status === 200, 'the moderator limits posting for 3 days', r.json);
  ok(await waitFor(kabir, 'restriction.applied'), 'Kabir is told in real time');
  r = await call('GET', '/restriction', kabir.token);
  ok(r.status === 200 && r.json?.level === 'limit' && r.json.features.includes('posting'), 'Kabir sees the restriction', r.json);
  const restriction = r.json;
  ok(!JSON.stringify(restriction).includes(arjun.id) && !JSON.stringify(restriction).includes('Arjun'), 'which does not say who reported');
  r = await call('POST', '/topics', kabir.token, { text: 'Trying to post while limited, this should not go through.', language: 'hi', category: 'music', audience: 'everyone', callsAllowed: true });
  ok(r.status === 403 && r.code === 'restricted', 'and cannot post', r.json);
  r = await call('POST', `/restriction/${restriction.id}/appeal`, kabir.token, { text: 'I think this was a mistake: the topic is about film songs.' });
  ok(r.status === 200 || r.status === 204, 'Kabir appeals', r.json);
  r = await call('POST', `/restriction/${restriction.id}/appeal`, kabir.token, { text: 'Once more.' });
  ok(r.status === 409 && r.code === 'already_appealed', 'only one appeal per action', r.json);
  r = await call('GET', '/admin/appeals', mod2.token);
  const appeal = r.json.items?.find((a) => a.restriction?.id === restriction.id || a.restrictionId === restriction.id);
  ok(r.status === 200 && appeal, 'the appeal is in the moderators\' list', r.json);
  r = await call('POST', `/admin/appeals/${appeal.id}`, mod1.token, { decision: 'upheld', reply: 'Same moderator.' });
  ok(r.status === 403 && r.code === 'same_moderator', 'the moderator who acted cannot decide the appeal', r.json);
  r = await call('POST', `/admin/appeals/${appeal.id}`, mod2.token, { decision: 'overturned', reply: 'The topic does not break the rules.' });
  ok(r.status === 200 || r.status === 204, 'a different moderator overturns it', r.json);
  r = await call('GET', '/restriction', kabir.token);
  ok(r.status === 200 && r.json === null, 'Kabir is no longer restricted', r.json);
  makeStaff(mod1, 'user');
  makeStaff(mod2, 'user');
} else {
  ok(true, 'moderation and appeals skipped (set E2E_STAFF=1 to cover them)');
}

// Account deletion (P9)
r = await call('POST', '/account/delete', kabir.token, { reason: 'e2e' });
ok(r.status === 200 && r.json.scheduledFor, 'Kabir schedules his account for deletion', r.json);
r = await call('GET', '/bootstrap', kabir.token);
ok(r.json.deletion?.scheduledFor, 'the app is told a deletion is pending', r.json.deletion);
r = await call('GET', '/feed?tab=new', arjun.token);
ok(!r.json.items.some((t) => t.id === kabirTopic.id), 'his topic leaves the feed meanwhile', r.json);
r = await call('POST', '/account/delete/cancel', kabir.token);
ok(r.status === 204, 'Kabir cancels the deletion', r.json);
r = await call('GET', '/bootstrap', kabir.token);
ok(r.json.deletion === null, 'and nothing is pending any more', r.json.deletion);
kabir.ws.close();

// Privacy and blocking
r = await call('GET', `/users/${meera.id}`, arjun.token);
ok(r.status === 200 && r.json.state === null && r.json.gender === null && !JSON.stringify(r.json).includes('+91'), "Meera's profile hides state, gender and phone", r.json);
r = await call('PUT', `/blocks/${arjun.id}`, meera.token, {});
ok(r.status === 204, 'Meera blocks Arjun', r.json);
r = await call('GET', `/users/${meera.id}`, arjun.token);
ok(r.status === 404, 'Arjun can no longer open her profile', r.json);
r = await call('POST', '/talk-requests', arjun.token, { toUserId: meera.id, source: 'profile' });
ok(r.status >= 400, 'and cannot ask her to talk', r.json);
r = await call('GET', '/feed?tab=new', arjun.token);
ok(!r.json.items.some((t) => t.id === topic.id), 'and her topic is gone from his feed');

meera.ws.close();
arjun.ws.close();
console.log(`\nAll ${step} checks passed.`);
