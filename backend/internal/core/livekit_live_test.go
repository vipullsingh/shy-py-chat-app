package core_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
)

// TestAgainstLiveKitServer runs the server's media code against a real LiveKit
// server: the tokens it issues, publish control, ejecting, closing a room and
// the webhook that reports who is connected (issues 012 and 015). It is
// skipped unless a server is named, because CI has none.
//
// Start a LiveKit server whose key and secret are the development defaults and
// whose webhook points at this test, then run it with the LiveKit CLI at hand:
//
//	keys:    {devkey: secret-secret-secret-secret-secret}
//	webhook: {api_key: devkey, urls: [http://127.0.0.1:8099/v1/livekit/webhook]}
//
//	LIVEKIT_LIVE_URL=ws://127.0.0.1:7880 LIVEKIT_LIVE_HOOK=127.0.0.1:8099 LK_BIN=/path/to/lk \
//	  go test ./internal/core -run TestAgainstLiveKitServer -v
//
// The two people in the room are LiveKit CLI processes, not phones: this
// proves the server side, not the app's audio.
func TestAgainstLiveKitServer(t *testing.T) {
	wsURL, hookAddr, lk := os.Getenv("LIVEKIT_LIVE_URL"), os.Getenv("LIVEKIT_LIVE_HOOK"), os.Getenv("LK_BIN")
	if wsURL == "" || hookAddr == "" || lk == "" {
		t.Skip("set LIVEKIT_LIVE_URL, LIVEKIT_LIVE_HOOK and LK_BIN to run against a LiveKit server")
	}
	base := coretest.App()
	cfg := base.Cfg
	cfg.LiveKitURL = wsURL
	// A fresh App has the real CloseRoom and ControlMedia (coretest replaces them with recorders).
	a := core.New(cfg, base.DB)
	httpURL := "http" + strings.TrimPrefix(wsURL, "ws")

	ln, err := net.Listen("tcp", hookAddr)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: a.Mux}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	room := "live-test-" + time.Now().Format("150405")
	const speaker, listener = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	// 1. LiveKit accepts the tokens the API issues, and refuses one signed with another secret.
	validate := func(token string) int {
		res, err := http.Get(httpURL + "/rtc/validate?access_token=" + token)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		return res.StatusCode
	}
	media, err := a.MediaToken(room, speaker, "Speaker", true, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if code := validate(media.Token); code != 200 {
		t.Fatalf("LiveKit refused a media token from the API: status %d", code)
	}
	wrong := core.New(cfg, base.DB)
	wrong.Cfg.LiveKitSec = strings.Repeat("x", 40)
	bad, _ := wrong.MediaToken(room, speaker, "Speaker", true, time.Minute)
	if code := validate(bad.Token); code == 200 {
		t.Fatal("LiveKit accepted a token signed with the wrong secret: the check proves nothing")
	}

	// RoomService calls made by the test itself, to see what the server did.
	twirp := func(method string, payload map[string]any) map[string]any {
		t.Helper()
		tok, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
			"iss": cfg.LiveKitKey, "sub": "test", "exp": time.Now().Add(time.Minute).Unix(),
			"video": map[string]any{"room": room, "roomAdmin": true, "roomList": true},
		}).SignedString([]byte(cfg.LiveKitSec))
		body, _ := json.Marshal(payload)
		req, _ := http.NewRequest(http.MethodPost, httpURL+"/twirp/livekit.RoomService/"+method, bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+tok)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		out := map[string]any{}
		_ = json.Unmarshal(raw, &out)
		out["_status"] = res.StatusCode
		return out
	}
	// person returns one participant as LiveKit lists it, or nil when not in the room.
	person := func(identity string) map[string]any {
		list, _ := twirp("ListParticipants", map[string]any{"room": room})["participants"].([]any)
		for _, p := range list {
			if m := p.(map[string]any); m["identity"] == identity {
				return m
			}
		}
		return nil
	}
	tracks := func(p map[string]any) int { l, _ := p["tracks"].([]any); return len(l) }
	canPublish := func(p map[string]any) bool {
		perm, _ := p["permission"].(map[string]any)
		v, ok := perm["can_publish"].(bool)
		if !ok {
			v, _ = perm["canPublish"].(bool)
		}
		return v
	}
	wait := func(what string, ok func() bool) {
		t.Helper()
		for deadline := time.Now().Add(30 * time.Second); time.Now().Before(deadline); time.Sleep(300 * time.Millisecond) {
			if ok() {
				return
			}
		}
		t.Fatalf("timed out waiting for: %s", what)
	}

	// 2. Two people join; the speaker publishes.
	join := func(identity string, publish bool) {
		args := []string{"room", "join", "--url", httpURL, "--api-key", cfg.LiveKitKey, "--api-secret", cfg.LiveKitSec, "--legacy-auth", "--identity", identity}
		if publish {
			args = append(args, "--publish-demo")
		}
		cmd := exec.CommandContext(ctx, lk, append(args, room)...)
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = cmd.Process.Kill(); _ = cmd.Wait() })
	}
	join(speaker, true)
	join(listener, false)
	wait("both people in the room, the speaker publishing", func() bool {
		return person(listener) != nil && tracks(person(speaker)) > 0
	})

	// 3. The webhook told the API who is connected (signature, format and all).
	wait("participant_joined webhooks for both people", func() bool {
		return a.MediaPresent(room, speaker) && a.MediaPresent(room, listener)
	})

	// The API can ask who is connected (rooms that close by themselves depend on it).
	listed, err := a.ListMedia(ctx, room)
	if err != nil || len(listed) != 2 {
		t.Fatalf("ListMedia = %+v, %v", listed, err)
	}

	// 4. Revoking publish stops the speaker's tracks on the server.
	if err := a.ControlMedia(ctx, room, speaker, false, false); err != nil {
		t.Fatal(err)
	}
	wait("the speaker's tracks to stop and the permission to be revoked", func() bool {
		p := person(speaker)
		return p != nil && tracks(p) == 0 && !canPublish(p)
	})
	if err := a.ControlMedia(ctx, room, speaker, true, false); err != nil {
		t.Fatal(err)
	}
	wait("the permission to be given back", func() bool { return canPublish(person(speaker)) })

	// 5. Ejecting removes the person, and the webhook reports that they left.
	if err := a.ControlMedia(ctx, room, listener, false, true); err != nil {
		t.Fatal(err)
	}
	wait("the ejected person to be gone, on LiveKit and in the API's presence", func() bool {
		return person(listener) == nil && !a.MediaPresent(room, listener)
	})
	if err := a.ControlMedia(ctx, room, listener, false, true); err != nil {
		t.Fatalf("ejecting someone who is not there must count as done: %v", err)
	}

	// 6. Closing the room disconnects whoever is left.
	if err := a.CloseRoom(ctx, room); err != nil {
		t.Fatal(err)
	}
	wait("the room to be gone and the speaker reported as left", func() bool {
		return person(speaker) == nil && !a.MediaPresent(room, speaker)
	})
	if err := a.CloseRoom(ctx, room); err != nil {
		t.Fatalf("closing a room that is gone must count as closed: %v", err)
	}
}
