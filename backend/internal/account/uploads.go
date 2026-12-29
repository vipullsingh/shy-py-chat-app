package account

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// Uploads go to a Storage (storage.go): local disk under DataDir/media, served
// from /v1/media/{key}, or an S3-compatible bucket behind a CDN. The uploads
// table and the URL in it are the same either way.

const (
	maxImageBytes = 10 << 20
	maxVoiceBytes = 12 << 20
)

var (
	imagePurposes = []string{"avatar", "photo", "cover", "chat_photo"}
	imageTypes    = map[string]string{"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}
	voiceTypes    = map[string]string{
		"audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/x-m4a": ".m4a", "audio/aac": ".aac", "audio/ogg": ".ogg",
		"application/ogg": ".ogg", "audio/webm": ".webm", "video/webm": ".webm", "audio/wave": ".wav", "audio/wav": ".wav",
		"audio/x-wav": ".wav", "video/mp4": ".m4a", "audio/3gpp": ".3gp", "audio/amr": ".amr",
	}
	reMediaKey = regexp.MustCompile(`^[a-f0-9]{32}\.[a-z0-9]{2,5}$`)
)

func (s *svc) upload(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	r.Body = http.MaxBytesReader(w, r.Body, maxVoiceBytes+1<<20)
	if err := r.ParseMultipartForm(4 << 20); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return httpx.Err(http.StatusRequestEntityTooLarge, "too_large", "That file is too large.")
		}
		return httpx.Err(http.StatusBadRequest, "bad_request", "Send the file as multipart form data.")
	}
	defer func() { _ = r.MultipartForm.RemoveAll() }()
	purpose := r.FormValue("purpose")
	isImage := slices.Contains(imagePurposes, purpose)
	if !isImage && purpose != "voice" {
		return httpx.Validation("purpose", "Unknown purpose.")
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		return httpx.Validation("file", "Choose a file.")
	}
	defer file.Close()
	limit := int64(maxVoiceBytes)
	if isImage {
		limit = maxImageBytes
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil {
		return err
	}
	if int64(len(data)) > limit {
		return httpx.Err(http.StatusRequestEntityTooLarge, "too_large", "That file is too large.")
	}
	if len(data) == 0 {
		return httpx.Validation("file", "That file is empty.")
	}

	// Trust the bytes, not the client's label: sniff the real type.
	sniffed, _, _ := strings.Cut(http.DetectContentType(data), ";")
	declared, _, _ := strings.Cut(header.Header.Get("Content-Type"), ";")
	contentType, ext := sniffed, ""
	if isImage {
		if ext = imageTypes[sniffed]; ext == "" {
			return httpx.Validation("file", "Use a JPEG, PNG or WebP image.")
		}
	} else {
		ext = voiceTypes[sniffed]
		if ext == "" && (sniffed == "application/octet-stream" || strings.HasPrefix(sniffed, "audio/")) {
			// Some recorder formats (AAC, AMR, M4A variants) have no reliable signature.
			contentType = strings.TrimSpace(declared)
			ext = voiceTypes[contentType]
		}
		if ext == "" {
			return httpx.Validation("file", "Use an audio recording.")
		}
	}
	status := "ok"
	if isImage {
		var reason string
		status, reason = s.app.CheckImage(ctx, data, purpose)
		if status == "rejected" {
			if reason == "" {
				reason = "other"
			}
			return httpx.ErrD(http.StatusUnprocessableEntity, "content_rejected", "This photo breaks our community rules.", map[string]string{"reasonCode": reason})
		}
	}

	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return err
	}
	key := hex.EncodeToString(raw) + ext
	url, err := s.storage().Put(ctx, key, data, contentType)
	if err != nil {
		return err
	}
	var id string
	err = s.app.DB.QueryRow(ctx, `insert into uploads(user_id, purpose, key, url, content_type, size, status)
		values($1,$2,$3,$4,$5,$6,$7) returning id`, uid(r), purpose, key, url, contentType, len(data), status).Scan(&id)
	if err != nil {
		_ = s.storage().Delete(ctx, key)
		return err
	}
	return httpx.OK(w, map[string]string{"uploadId": id, "url": url, "status": status})
}

// media serves a stored file. Keys are unguessable, so the URL is the capability
// (image views cannot send an Authorization header).
func (s *svc) media(w http.ResponseWriter, r *http.Request) error {
	key := r.PathValue("key")
	if !reMediaKey.MatchString(key) {
		return httpx.ErrNotFound
	}
	path := filepath.Join(s.mediaDir, key)
	if st, err := os.Stat(path); err != nil || st.IsDir() {
		return httpx.ErrNotFound
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeFile(w, r, path)
	return nil
}

// ownUpload returns the URL and review status of one of the user's uploads,
// made for one of the given purposes and not rejected.
func (s *svc) ownUpload(ctx context.Context, userID, uploadID string, purposes ...string) (url, status string, err error) {
	if !core.IsUUID(uploadID) {
		return "", "", httpx.Validation("uploadId", "Unknown upload.")
	}
	err = s.app.DB.QueryRow(ctx, `select url, status from uploads where id=$1 and user_id=$2 and purpose = any($3)`, uploadID, userID, purposes).Scan(&url, &status)
	if core.IsNoRows(err) {
		return "", "", httpx.Validation("uploadId", "Unknown upload.")
	}
	if err != nil {
		return "", "", err
	}
	if status == "rejected" {
		return "", "", httpx.ErrD(http.StatusUnprocessableEntity, "content_rejected", "This photo breaks our community rules.", map[string]string{"reasonCode": "other"})
	}
	return url, status, nil
}

// removeMedia deletes stored files by key (account erasure).
func (s *svc) removeMedia(keys []string) {
	for _, k := range keys {
		if reMediaKey.MatchString(k) {
			if err := s.storage().Delete(context.Background(), k); err != nil {
				slog.Error("remove media", "err", err)
			}
		}
	}
}

// storage is where uploads go: the configured store, or local disk.
func (s *svc) storage() Storage {
	if s.store != nil {
		return s.store
	}
	return diskStorage{dir: s.mediaDir, publicURL: s.app.Cfg.PublicURL}
}
