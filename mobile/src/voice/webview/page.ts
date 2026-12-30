// The page a WebView loads to carry a call where LiveKit's native module is missing (Expo Go).
// It runs LiveKit's browser client, so the call is real: the microphone and camera are captured
// here, and the other person is played and drawn here.
//
// Video: the page is transparent and lies over the call screen. The screen leaves a window for
// each picture and sends its rectangle ('layout'); the page draws the picture exactly there.
// Where the own-picture tile overlaps the other person's picture, a hole is cut so the tile on
// the screen underneath stays visible while the camera is off.
//
// App -> page:  window.__voice({ id, type: 'connect' | 'mute' | 'volume' | 'camera' | 'flip' | 'layout' | 'disconnect', ... })
// Page -> app:  ReactNativeWebView.postMessage(JSON.stringify({ type, data }))
//               'ready' once, 'reply' for every command, and the VoiceSession events.
//
// Plain ES2017 in a string: it runs in the WebView, not in the app, so nothing here can import.
import { LIVEKIT_CLIENT_UMD } from './livekitUmd';

const BRIDGE = `
(function () {
  var LK = window.LivekitClient;
  var room = null;
  var volume = 1;
  var els = { local: document.getElementById('local'), remote: document.getElementById('remote') };
  var shown = { local: null, remote: null };
  var rects = { local: null, remote: null };
  var host = null;

  function post(type, data) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: type, data: data === undefined ? null : data }));
  }
  function text(e) {
    return String((e && (e.message || e.name)) || e);
  }
  function quality(q) {
    var Q = LK.ConnectionQuality;
    return q === Q.Excellent ? 'excellent' : q === Q.Good ? 'good' : q === Q.Lost ? 'lost' : 'poor';
  }
  function ids(list) {
    return list.map(function (p) { return p.identity; });
  }

  // ---- Video ----

  function camera(p) {
    var found = null;
    if (p) p.trackPublications.forEach(function (pub) {
      if (pub.kind === 'video' && pub.track && !pub.isMuted) found = pub.track;
    });
    return found;
  }
  function bind(who, track) {
    if (shown[who] === track) return false;
    if (shown[who]) shown[who].detach(els[who]);
    shown[who] = track;
    if (track) track.attach(els[who]);
    return true;
  }
  function syncVideo() {
    var r = room;
    var a = bind('local', r ? camera(r.localParticipant) : null);
    var b = bind('remote', r ? camera(Array.from(r.remoteParticipants.values())[0]) : null);
    if (a || b) post('video', { local: !!shown.local, remote: !!shown.remote });
    layout();
  }
  // A rounded rectangle as an SVG path, clockwise.
  function rounded(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    return 'M' + (x + r) + ' ' + y + 'h' + (w - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + r + 'v' + (h - 2 * r) + 'a' + r + ' ' + r + ' 0 0 1 ' + (-r) + ' ' + r + 'h' + (-(w - 2 * r)) + 'a' + r + ' ' + r + ' 0 0 1 ' + (-r) + ' ' + (-r) + 'v' + (-(h - 2 * r)) + 'a' + r + ' ' + r + ' 0 0 1 ' + r + ' ' + (-r) + 'z';
  }
  function layout() {
    // Rectangles arrive in the app's units, measured from the top left of the WebView.
    var k = host && host.width ? window.innerWidth / host.width : 1;
    var R = rects.remote, L = rects.local;
    var remote = els.remote.style, local = els.local.style;
    if (R && shown.remote) {
      remote.display = 'block';
      remote.left = R.x * k + 'px';
      remote.top = R.y * k + 'px';
      remote.width = R.width * k + 'px';
      remote.height = R.height * k + 'px';
      remote.borderRadius = R.radius * k + 'px';
      var hole = 'none';
      if (L) {
        var f = L.frame || 0;
        hole = 'path(evenodd, "M0 0h' + R.width * k + 'v' + R.height * k + 'h' + (-R.width * k) + 'z' + rounded((L.x - f - R.x) * k, (L.y - f - R.y) * k, (L.width + 2 * f) * k, (L.height + 2 * f) * k, (L.radius + f) * k) + '")';
      }
      remote.webkitClipPath = hole;
      remote.clipPath = hole;
    } else remote.display = 'none';
    if (L && shown.local) {
      local.display = 'block';
      local.left = L.x * k + 'px';
      local.top = L.y * k + 'px';
      local.width = L.width * k + 'px';
      local.height = L.height * k + 'px';
      local.borderRadius = L.radius * k + 'px';
      local.transform = L.mirror ? 'scaleX(-1)' : 'none';
    } else local.display = 'none';
  }
  window.addEventListener('resize', layout);
  function localCamera() {
    var track = room ? camera(room.localParticipant) : null;
    if (!track) throw new Error('camera is off');
    return track;
  }

  // ---- Call ----

  async function connect(url, token) {
    var E = LK.RoomEvent;
    var r = new LK.Room({ audioCaptureDefaults: { noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
    room = r;
    var people = function () { post('participants', { identities: ids(Array.from(r.remoteParticipants.values())) }); };

    r.on(E.Reconnecting, function () { post('reconnecting'); })
      .on(E.Reconnected, function () { post('connected'); })
      .on(E.Disconnected, function (reason) { post('disconnected', { reason: reason === undefined ? null : String(reason) }); })
      .on(E.ActiveSpeakersChanged, function (speakers) { post('activeSpeakers', { identities: ids(speakers) }); })
      .on(E.ConnectionQualityChanged, function (q, p) { post('quality', { quality: quality(q), local: p.identity === r.localParticipant.identity, identity: p.identity }); })
      .on(E.ParticipantConnected, function () { people(); syncVideo(); })
      .on(E.ParticipantDisconnected, function () { people(); syncVideo(); })
      .on(E.TrackSubscribed, function (track) {
        if (track.kind !== 'audio') return syncVideo();
        var el = track.attach();
        el.volume = volume;
        document.body.appendChild(el);
      })
      .on(E.TrackUnsubscribed, function (track) {
        if (track.kind !== 'audio') return syncVideo();
        track.detach().forEach(function (el) { el.remove(); });
      })
      .on(E.TrackMuted, syncVideo)
      .on(E.TrackUnmuted, syncVideo)
      .on(E.LocalTrackPublished, syncVideo)
      .on(E.LocalTrackUnpublished, syncVideo);

    await r.connect(url, token);
    try { await r.startAudio(); } catch (e) { /* playback starts with the first track */ }

    // Listeners in live rooms may not publish: they join without a microphone. Everyone else
    // must be heard, so a microphone that will not open fails the call instead of faking it.
    var may = r.localParticipant.permissions;
    if (!may || may.canPublish) {
      try {
        await r.localParticipant.setMicrophoneEnabled(true);
      } catch (e) {
        room = null;
        try { await r.disconnect(); } catch (_) { /* already closed */ }
        throw new Error('microphone: ' + text(e));
      }
    }
    post('connected');
    people();
  }

  function run(cmd) {
    if (cmd.type === 'connect') return connect(cmd.url, cmd.token);
    if (cmd.type === 'mute') return room ? room.localParticipant.setMicrophoneEnabled(!cmd.muted) : null;
    if (cmd.type === 'volume') {
      volume = cmd.volume;
      Array.prototype.forEach.call(document.querySelectorAll('audio'), function (el) { el.volume = volume; });
      return null;
    }
    if (cmd.type === 'camera') {
      if (!room) throw new Error('not in a call');
      return room.localParticipant.setCameraEnabled(cmd.on).then(syncVideo);
    }
    if (cmd.type === 'flip') return localCamera().restartTrack({ facingMode: cmd.facing });
    if (cmd.type === 'layout') {
      rects = cmd.rects;
      host = cmd.host;
      layout();
      return null;
    }
    if (cmd.type === 'disconnect') {
      var r = room;
      room = null;
      syncVideo();
      return r ? r.disconnect() : null;
    }
    throw new Error('unknown command');
  }

  window.__voice = function (cmd) {
    var done;
    try { done = Promise.resolve(run(cmd)); } catch (e) { done = Promise.reject(e); }
    done.then(
      function () { post('reply', { id: cmd.id, error: null }); },
      function (e) { post('reply', { id: cmd.id, error: text(e) }); }
    );
  };

  post('ready', {
    client: !!LK,
    media: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    secure: !!window.isSecureContext,
  });
})();
`;

const STYLE = `html, body { margin: 0; height: 100%; overflow: hidden; background: transparent; } video { position: fixed; display: none; object-fit: cover; background: transparent; } #remote { z-index: 1; } #local { z-index: 2; }`;

export const BRIDGE_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"><style>${STYLE}</style></head><body><video id="remote" autoplay playsinline muted></video><video id="local" autoplay playsinline muted></video><script>${LIVEKIT_CLIENT_UMD}</script><script>${BRIDGE}</script></body></html>`;
