package account

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/config"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/coretest"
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

// With object storage on, a data export lives in the private bucket, never the
// public one, and is served by the API: the link works while the archive is
// live and the file is deleted when it expires (issue 031).
func TestExportArchiveInPrivateBucket(t *testing.T) {
	var mu sync.Mutex
	bucket := map[string][]byte{}
	cached := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		switch r.Method {
		case http.MethodPut:
			b, _ := io.ReadAll(r.Body)
			bucket[r.URL.Path] = b
			cached = cached || r.Header.Get("Cache-Control") != ""
		case http.MethodGet:
			b, ok := bucket[r.URL.Path]
			if !ok {
				http.NotFound(w, r)
				return
			}
			_, _ = w.Write(b)
		case http.MethodDelete:
			delete(bucket, r.URL.Path)
			w.WriteHeader(http.StatusNoContent)
		}
	}))
	defer srv.Close()
	stored := func() (paths []string) {
		mu.Lock()
		defer mu.Unlock()
		for p := range bucket {
			paths = append(paths, p)
		}
		return paths
	}

	sv := Export.(archiveExporter).s
	sv.archives = newPrivateS3(config.Storage{Kind: "s3", Endpoint: srv.URL, Region: "ap-south-1", Bucket: "shypy-media", PrivateBucket: "shypy-private", AccessKey: "AKID", SecretKey: "secret", BaseURL: "https://media.example.com"})
	defer func() { sv.archives = nil }()

	a := coretest.App()
	s, _ := onboard(t, "Archived")
	ok(t, "POST", "/account/export", s.Access, nil)
	a.Wait()
	ready := ok(t, "POST", "/account/export", s.Access, nil)
	if ready["status"] != "ready" {
		t.Fatalf("export = %v", ready)
	}
	paths := stored()
	if len(paths) != 1 || !regexp.MustCompile(`^/shypy-private/[0-9a-f]{48}\.zip$`).MatchString(paths[0]) {
		t.Fatalf("stored = %v, want one archive in the private bucket", paths)
	}
	if cached {
		t.Fatal("a private archive must not be marked cacheable")
	}
	if _, err := os.Stat(sv.exportDir); err == nil {
		if files, _ := os.ReadDir(sv.exportDir); len(files) > 0 {
			for _, f := range files {
				if strings.Contains(paths[0], strings.TrimSuffix(f.Name(), ".zip")) {
					t.Fatal("the archive was also written to local disk")
				}
			}
		}
	}

	path := strings.TrimPrefix(ready["downloadUrl"].(string), a.Cfg.PublicURL+"/v1")
	res := coretest.Must(t, do(t, "GET", path, "", nil), 200)
	if _, err := zip.NewReader(bytes.NewReader(res.Body), int64(len(res.Body))); err != nil {
		t.Fatalf("the download is not the archive: %v", err)
	}

	// Expired: the link stops at once and the sweep deletes the file.
	exec(t, `update exports set expires_at = now() - interval '1 minute' where user_id=$1`, s.ID)
	wantErr(t, do(t, "GET", path, "", nil), 404, "not_found")
	if err := sv.expireExports(context.Background()); err != nil {
		t.Fatal(err)
	}
	if left := stored(); len(left) != 0 {
		t.Fatalf("archive left in the bucket after it expired: %v", left)
	}
}
