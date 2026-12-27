package account

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
)

// Storage is where uploaded files live. The default writes to local disk and
// serves them from /v1/media/{key}; STORAGE=s3 sends them to an S3-compatible
// bucket whose files are served by a CDN (MEDIA_BASE_URL). Either way the
// uploads table keeps the key and the public URL, so nothing else changes.
type Storage interface {
	// Put stores data under key and returns the public URL of the file.
	Put(ctx context.Context, key string, data []byte, contentType string) (url string, err error)
	// Delete removes the file. Deleting a file that is not there is not an error.
	Delete(ctx context.Context, key string) error
}

// diskStorage keeps files under dir (dev, single node).
type diskStorage struct {
	dir       string
	publicURL string
}

func (d diskStorage) Put(_ context.Context, key string, data []byte, _ string) (string, error) {
	if err := os.MkdirAll(d.dir, 0o755); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(d.dir, key), data, 0o644); err != nil {
		return "", err
	}
	return strings.TrimRight(d.publicURL, "/") + "/v1/media/" + key, nil
}

func (d diskStorage) Delete(_ context.Context, key string) error {
	err := os.Remove(filepath.Join(d.dir, key))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}

// s3Storage talks to an S3-compatible bucket with path-style requests signed
// with AWS Signature Version 4. It needs no SDK: three calls, PUT, GET and DELETE.
type s3Storage struct {
	cfg    config.Storage
	bucket string
	public bool // the media bucket behind the CDN; false for the private bucket
	client *http.Client
	now    func() time.Time
}

// newS3Storage is the public media bucket.
func newS3Storage(cfg config.Storage) *s3Storage {
	return &s3Storage{cfg: cfg, bucket: cfg.Bucket, public: true, client: &http.Client{Timeout: 30 * time.Second}, now: time.Now}
}

// newPrivateS3 is the bucket for files only the API may read (data exports).
func newPrivateS3(cfg config.Storage) *s3Storage {
	return &s3Storage{cfg: cfg, bucket: cfg.PrivateBucket, client: &http.Client{Timeout: 60 * time.Second}, now: time.Now}
}

// Get opens a file. The caller closes it. A missing file is errNoFile.
func (s *s3Storage) Get(ctx context.Context, key string) (io.ReadCloser, error) {
	res, err := s.request(ctx, http.MethodGet, key, nil, "")
	if err != nil {
		return nil, err
	}
	return res.Body, nil
}

var errNoFile = errors.New("storage: no such file")

func (s *s3Storage) Put(ctx context.Context, key string, data []byte, contentType string) (string, error) {
	if err := s.do(ctx, http.MethodPut, key, data, contentType); err != nil {
		return "", err
	}
	return strings.TrimRight(s.cfg.BaseURL, "/") + "/" + key, nil
}

func (s *s3Storage) Delete(ctx context.Context, key string) error {
	return s.do(ctx, http.MethodDelete, key, nil, "")
}

func (s *s3Storage) do(ctx context.Context, method, key string, body []byte, contentType string) error {
	res, err := s.request(ctx, method, key, body, contentType)
	if err != nil {
		if method == http.MethodDelete && errors.Is(err, errNoFile) {
			return nil
		}
		return err
	}
	return res.Body.Close()
}

// request sends one signed request and returns the answer when it succeeded.
func (s *s3Storage) request(ctx context.Context, method, key string, body []byte, contentType string) (*http.Response, error) {
	// Keys are hex names with an extension (reMediaKey, reExportKey), so the path needs no escaping.
	path := "/" + s.bucket + "/" + key
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(s.cfg.Endpoint, "/")+path, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if method == http.MethodPut && s.public {
		// Keys never change content, so a CDN and the app may cache for good.
		req.Header.Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	s.sign(req, path, body)
	res, err := s.client.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		defer res.Body.Close()
		if res.StatusCode == http.StatusNotFound {
			return nil, errNoFile
		}
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 512))
		return nil, fmt.Errorf("storage %s: %s: %s", method, res.Status, strings.TrimSpace(string(msg)))
	}
	return res, nil
}

// sign adds the Signature Version 4 headers. Signed headers: host,
// x-amz-content-sha256 and x-amz-date.
func (s *s3Storage) sign(req *http.Request, path string, body []byte) {
	now := s.now().UTC()
	amzDate, day := now.Format("20060102T150405Z"), now.Format("20060102")
	sum := sha256.Sum256(body)
	payload := hex.EncodeToString(sum[:])
	req.Header.Set("X-Amz-Date", amzDate)
	req.Header.Set("X-Amz-Content-Sha256", payload)

	const signed = "host;x-amz-content-sha256;x-amz-date"
	canonical := strings.Join([]string{
		req.Method, path, "",
		"host:" + req.URL.Host + "\n" + "x-amz-content-sha256:" + payload + "\n" + "x-amz-date:" + amzDate + "\n",
		signed, payload,
	}, "\n")
	scope := day + "/" + s.cfg.Region + "/s3/aws4_request"
	hashed := sha256.Sum256([]byte(canonical))
	toSign := "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + hex.EncodeToString(hashed[:])

	mac := func(key []byte, msg string) []byte {
		h := hmac.New(sha256.New, key)
		h.Write([]byte(msg))
		return h.Sum(nil)
	}
	k := mac(mac(mac(mac([]byte("AWS4"+s.cfg.SecretKey), day), s.cfg.Region), "s3"), "aws4_request")
	req.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+s.cfg.AccessKey+"/"+scope+", SignedHeaders="+signed+", Signature="+hex.EncodeToString(mac(k, toSign)))
}
