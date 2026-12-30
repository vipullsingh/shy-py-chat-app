// The page a hidden WebView loads to carry a call where LiveKit's native module is missing
// (Expo Go). It runs LiveKit's browser client, so the audio is real: the microphone is captured
// and the other person is played by the WebView. Voice only.
//
// App -> page:  window.__voice({ id, type: 'connect' | 'mute' | 'volume' | 'disconnect', ... })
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
      .on(E.ParticipantConnected, people)
      .on(E.ParticipantDisconnected, people)
      .on(E.TrackSubscribed, function (track) {
        if (track.kind !== 'audio') return;
        var el = track.attach();
        el.volume = volume;
        document.body.appendChild(el);
      })
      .on(E.TrackUnsubscribed, function (track) {
        track.detach().forEach(function (el) { el.remove(); });
      });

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
    if (cmd.type === 'disconnect') {
      var r = room;
      room = null;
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

export const BRIDGE_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><script>${LIVEKIT_CLIENT_UMD}</script><script>${BRIDGE}</script></body></html>`;
