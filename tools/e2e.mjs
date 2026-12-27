// End-to-end smoke test against a running dev API (npm run api):
//   node tools/e2e.mjs [http://localhost:8080]
// Two people sign up, one posts a topic, the other asks to talk, the first accepts,
// they connect, hang up, chat, send a gift, promote a topic, subscribe to Plus, run a club with a live
// room, and finally one blocks the other. Clubs need accounts a week old: to cover them, start the API
// with LIMITS_JSON={"clubMinAccountDays":0}.
// Exits non-zero on the first failed expectation.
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
  return { token, id: boot.json.me.id, nickname, events: [] };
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
