package account

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"testing"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
)

func TestDiskStoragePutAndDelete(t *testing.T) {
	d := diskStorage{dir: t.TempDir(), publicURL: "https://api.example.com/"}
	url, err := d.Put(context.Background(), "abc.jpg", []byte("x"), "image/jpeg")
	if err != nil || url != "https://api.example.com/v1/media/abc.jpg" {
		t.Fatalf("put = %q, %v", url, err)
	}
	if _, err := os.Stat(filepath.Join(d.dir, "abc.jpg")); err != nil {
		t.Fatal(err)
	}
	for range 2 { // deleting twice is fine
		if err := d.Delete(context.Background(), "abc.jpg"); err != nil {
			t.Fatal(err)
		}
	}
}

// The S3 store sends path-style, signed PUT and DELETE requests and returns
// the CDN URL. This checks the shape of the requests against a stand-in
// server; it cannot prove that a real bucket accepts the signature.
func TestS3StorageRequests(t *testing.T) {
	type seen struct{ method, path, auth, sha, date, ctype, body string }
	var got []seen
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got = append(got, seen{r.Method, r.URL.Path, r.Header.Get("Authorization"), r.Header.Get("X-Amz-Content-Sha256"), r.Header.Get("X-Amz-Date"), r.Header.Get("Content-Type"), string(b)})
		if r.Method == http.MethodDelete {
			w.WriteHeader(http.StatusNoContent)
		}
	}))
	defer srv.Close()
	s := newS3Storage(config.Storage{Kind: "s3", Endpoint: srv.URL, Region: "ap-south-1", Bucket: "shypy-media", AccessKey: "AKIDEXAMPLE", SecretKey: "secret", BaseURL: "https://media.example.com/"})

	url, err := s.Put(context.Background(), "0123456789abcdef0123456789abcdef.jpg", []byte("hello"), "image/jpeg")
	if err != nil || url != "https://media.example.com/0123456789abcdef0123456789abcdef.jpg" {
		t.Fatalf("put = %q, %v", url, err)
	}
	if err := s.Delete(context.Background(), "0123456789abcdef0123456789abcdef.jpg"); err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].method != "PUT" || got[1].method != "DELETE" {
		t.Fatalf("requests = %+v", got)
	}
	auth := regexp.MustCompile(`^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/\d{8}/ap-south-1/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$`)
	for _, r := range got {
		if r.path != "/shypy-media/0123456789abcdef0123456789abcdef.jpg" || !auth.MatchString(r.auth) || !regexp.MustCompile(`^\d{8}T\d{6}Z$`).MatchString(r.date) {
			t.Fatalf("request = %+v", r)
		}
	}
	// SHA-256 of "hello" and of the empty body.
	if got[0].sha != "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" || got[1].sha != "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" {
		t.Fatalf("payload hashes = %s, %s", got[0].sha, got[1].sha)
	}
	if got[0].body != "hello" || got[0].ctype != "image/jpeg" {
		t.Fatalf("put = %+v", got[0])
	}

	// A refusal from the bucket is an error, not a silent success.
	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusForbidden) }))
	defer bad.Close()
	s.cfg.Endpoint = bad.URL
	if _, err := s.Put(context.Background(), "0123456789abcdef0123456789abcdef.jpg", []byte("x"), "image/jpeg"); err == nil {
		t.Fatal("a refused upload was reported as stored")
	}
}
