// Package realtime is the WebSocket hub: one goroutine pair per connection,
// fan-out to users and to subscription channels, and presence callbacks.
//
// It is in-process (single node). To scale out, put a Redis or NATS pub/sub
// behind Send/Publish; the handler-facing API stays the same.
package realtime

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Frame is the wire format in both directions.
type Frame struct {
	Type string          `json:"type"`
	Data json.RawMessage `json:"data,omitempty"`
}

// Conn is one client connection.
type Conn struct {
	UserID string
	hub    *Hub
	ws     *websocket.Conn
	send   chan []byte
	subs   map[string]struct{} // guarded by hub.mu
	once   sync.Once
	done   chan struct{}
}

// ClientHandler handles one client → server frame type.
type ClientHandler func(c *Conn, data json.RawMessage)

type Hub struct {
	mu       sync.RWMutex
	users    map[string]map[*Conn]struct{}
	channels map[string]map[*Conn]struct{}
	handlers map[string]ClientHandler

	// OnPresence is called (in its own goroutine) when a user's first connection
	// opens (online=true) or last connection closes (online=false).
	OnPresence func(userID string, online bool)
	// CanSubscribe authorises "<kind>.subscribe" frames, e.g. channel "club:<id>". Nil allows all.
	CanSubscribe func(userID, channel string) bool
}

func NewHub() *Hub {
	h := &Hub{users: map[string]map[*Conn]struct{}{}, channels: map[string]map[*Conn]struct{}{}, handlers: map[string]ClientHandler{}}
	h.Handle("ping", func(c *Conn, _ json.RawMessage) { c.Send("pong", struct{}{}) })
	for _, kind := range []string{"club", "topic", "room"} {
		kind := kind
		h.Handle(kind+".subscribe", func(c *Conn, data json.RawMessage) { h.subscribe(c, kind, data, true) })
		h.Handle(kind+".unsubscribe", func(c *Conn, data json.RawMessage) { h.subscribe(c, kind, data, false) })
	}
	return h
}

// Handle registers a handler for a client frame type. Call before serving.
func (h *Hub) Handle(typ string, fn ClientHandler) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.handlers[typ] = fn
}

func (h *Hub) subscribe(c *Conn, kind string, data json.RawMessage, on bool) {
	var ids map[string]string
	if json.Unmarshal(data, &ids) != nil {
		return
	}
	id := ids[kind+"Id"]
	if id == "" {
		return
	}
	ch := kind + ":" + id
	if on && h.CanSubscribe != nil && !h.CanSubscribe(c.UserID, ch) {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if on {
		if h.channels[ch] == nil {
			h.channels[ch] = map[*Conn]struct{}{}
		}
		h.channels[ch][c] = struct{}{}
		c.subs[ch] = struct{}{}
	} else {
		delete(h.channels[ch], c)
		delete(c.subs, ch)
		if len(h.channels[ch]) == 0 {
			delete(h.channels, ch)
		}
	}
}

func encode(typ string, data any) []byte {
	raw, err := json.Marshal(data)
	if err != nil {
		slog.Error("realtime encode", "type", typ, "err", err)
		return nil
	}
	b, _ := json.Marshal(Frame{Type: typ, Data: raw})
	return b
}

// Send queues a frame for this connection; a client that cannot keep up is dropped.
func (c *Conn) Send(typ string, data any) { c.enqueue(encode(typ, data)) }

func (c *Conn) enqueue(b []byte) {
	if b == nil {
		return
	}
	select {
	case c.send <- b:
	case <-c.done:
	default:
		c.close()
	}
}

func (c *Conn) close() {
	c.once.Do(func() {
		close(c.done)
		_ = c.ws.Close(websocket.StatusPolicyViolation, "closed")
	})
}

// Send delivers a frame to every connection of one user.
func (h *Hub) Send(userID, typ string, data any) { h.SendMany([]string{userID}, typ, data) }

// SendMany delivers the same frame to several users (encoded once).
func (h *Hub) SendMany(userIDs []string, typ string, data any) {
	b := encode(typ, data)
	h.mu.RLock()
	defer h.mu.RUnlock()
	for _, id := range userIDs {
		for c := range h.users[id] {
			c.enqueue(b)
		}
	}
}

// Publish delivers a frame to every connection subscribed to channel (e.g. "club:<id>"),
// skipping the users in except.
func (h *Hub) Publish(channel, typ string, data any, except ...string) {
	b := encode(typ, data)
	h.mu.RLock()
	defer h.mu.RUnlock()
next:
	for c := range h.channels[channel] {
		for _, e := range except {
			if c.UserID == e {
				continue next
			}
		}
		c.enqueue(b)
	}
}

// Subscribers lists the distinct user IDs subscribed to a channel.
func (h *Hub) Subscribers(channel string) []string {
	h.mu.RLock()
	defer h.mu.RUnlock()
	seen := map[string]struct{}{}
	for c := range h.channels[channel] {
		seen[c.UserID] = struct{}{}
	}
	out := make([]string, 0, len(seen))
	for id := range seen {
		out = append(out, id)
	}
	return out
}

// Online reports whether the user has at least one open connection.
func (h *Hub) Online(userID string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.users[userID]) > 0
}

// OnlineCount returns the number of connected users.
func (h *Hub) OnlineCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.users)
}

// Kick closes every connection of a user (ban, logout everywhere).
func (h *Hub) Kick(userID string) {
	h.mu.RLock()
	conns := make([]*Conn, 0, len(h.users[userID]))
	for c := range h.users[userID] {
		conns = append(conns, c)
	}
	h.mu.RUnlock()
	for _, c := range conns {
		c.close()
	}
}

// ServeWS upgrades the request and blocks until the connection ends.
// The caller authenticates first and passes the user ID.
func (h *Hub) ServeWS(w http.ResponseWriter, r *http.Request, userID string) {
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return
	}
	ws.SetReadLimit(64 << 10)
	c := &Conn{UserID: userID, hub: h, ws: ws, send: make(chan []byte, 128), subs: map[string]struct{}{}, done: make(chan struct{})}

	h.mu.Lock()
	first := len(h.users[userID]) == 0
	if h.users[userID] == nil {
		h.users[userID] = map[*Conn]struct{}{}
	}
	h.users[userID][c] = struct{}{}
	h.mu.Unlock()
	if first && h.OnPresence != nil {
		go h.OnPresence(userID, true)
	}

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	go c.writeLoop(ctx)
	c.readLoop(ctx)
	c.close()

	h.mu.Lock()
	delete(h.users[userID], c)
	last := len(h.users[userID]) == 0
	if last {
		delete(h.users, userID)
	}
	for ch := range c.subs {
		delete(h.channels[ch], c)
		if len(h.channels[ch]) == 0 {
			delete(h.channels, ch)
		}
	}
	h.mu.Unlock()
	if last && h.OnPresence != nil {
		go h.OnPresence(userID, false)
	}
}

func (c *Conn) writeLoop(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-c.done:
			return
		case b := <-c.send:
			wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := c.ws.Write(wctx, websocket.MessageText, b)
			cancel()
			if err != nil {
				c.close()
				return
			}
		}
	}
}

func (c *Conn) readLoop(ctx context.Context) {
	for {
		// The client pings every 25 s; a silent connection is dropped after 70 s.
		rctx, cancel := context.WithTimeout(ctx, 70*time.Second)
		_, b, err := c.ws.Read(rctx)
		cancel()
		if err != nil {
			return
		}
		var f Frame
		if json.Unmarshal(b, &f) != nil || f.Type == "" {
			continue
		}
		c.hub.mu.RLock()
		fn := c.hub.handlers[f.Type]
		c.hub.mu.RUnlock()
		if fn != nil {
			fn(c, f.Data)
		}
	}
}
