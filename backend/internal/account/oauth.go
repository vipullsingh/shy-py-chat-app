package account

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// TokenVerifier checks a Google or Apple ID token and returns the stable
// subject ("sub") that identifies the person at that provider.
type TokenVerifier interface {
	Verify(ctx context.Context, provider, idToken string) (subject string, err error)
}

type oauthProvider struct {
	keysURL   string
	issuers   []string
	audiences []string // our client IDs; empty = provider not configured
}

// jwksVerifier verifies RS256 ID tokens against the provider's published keys.
type jwksVerifier struct {
	providers map[string]oauthProvider
	client    *http.Client

	mu      sync.Mutex
	keys    map[string]map[string]*rsa.PublicKey // provider → key id → key
	fetched map[string]time.Time
}

const (
	jwksMaxAge   = time.Hour
	jwksMinRetry = time.Minute
)

func splitEnv(key string) []string {
	var out []string
	for v := range strings.SplitSeq(os.Getenv(key), ",") {
		if v = strings.TrimSpace(v); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func newDefaultVerifier() *jwksVerifier {
	return &jwksVerifier{
		providers: map[string]oauthProvider{
			"google": {"https://www.googleapis.com/oauth2/v3/certs", []string{"https://accounts.google.com", "accounts.google.com"}, splitEnv("GOOGLE_CLIENT_IDS")},
			"apple":  {"https://appleid.apple.com/auth/keys", []string{"https://appleid.apple.com"}, splitEnv("APPLE_CLIENT_IDS")},
		},
		client:  &http.Client{Timeout: 5 * time.Second},
		keys:    map[string]map[string]*rsa.PublicKey{},
		fetched: map[string]time.Time{},
	}
}

func (v *jwksVerifier) Verify(ctx context.Context, provider, idToken string) (string, error) {
	p, ok := v.providers[provider]
	if !ok {
		return "", errors.New("unknown provider")
	}
	if len(p.audiences) == 0 {
		return "", fmt.Errorf("%s sign-in is not configured (set %s_CLIENT_IDS)", provider, strings.ToUpper(provider))
	}
	var claims jwt.RegisteredClaims
	_, err := jwt.ParseWithClaims(idToken, &claims, func(t *jwt.Token) (any, error) {
		kid, _ := t.Header["kid"].(string)
		return v.key(ctx, provider, p, kid)
	}, jwt.WithValidMethods([]string{"RS256"}), jwt.WithExpirationRequired(), jwt.WithLeeway(30*time.Second))
	if err != nil {
		return "", err
	}
	if !slices.Contains(p.issuers, claims.Issuer) {
		return "", errors.New("wrong issuer")
	}
	if !slices.ContainsFunc(claims.Audience, func(a string) bool { return slices.Contains(p.audiences, a) }) {
		return "", errors.New("wrong audience")
	}
	if claims.Subject == "" {
		return "", errors.New("missing subject")
	}
	return claims.Subject, nil
}

// key returns the provider's signing key, refetching the key set when it is
// stale or the key ID is unknown (providers rotate keys).
func (v *jwksVerifier) key(ctx context.Context, provider string, p oauthProvider, kid string) (*rsa.PublicKey, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	age := time.Since(v.fetched[provider])
	if k, ok := v.keys[provider][kid]; ok && age < jwksMaxAge {
		return k, nil
	}
	if age > jwksMinRetry {
		keys, err := v.fetch(ctx, p.keysURL)
		if err != nil {
			return nil, err
		}
		v.keys[provider], v.fetched[provider] = keys, time.Now()
	}
	if k, ok := v.keys[provider][kid]; ok {
		return k, nil
	}
	return nil, errors.New("unknown signing key")
}

func (v *jwksVerifier) fetch(ctx context.Context, url string) (map[string]*rsa.PublicKey, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := v.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("key set: status %d", res.StatusCode)
	}
	var set struct {
		Keys []struct {
			Kty string `json:"kty"`
			Kid string `json:"kid"`
			N   string `json:"n"`
			E   string `json:"e"`
		} `json:"keys"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, res.Body, 1<<20)).Decode(&set); err != nil {
		return nil, err
	}
	out := map[string]*rsa.PublicKey{}
	for _, k := range set.Keys {
		if k.Kty != "RSA" {
			continue
		}
		n, err1 := base64.RawURLEncoding.DecodeString(k.N)
		e, err2 := base64.RawURLEncoding.DecodeString(k.E)
		if err1 != nil || err2 != nil || len(e) == 0 || len(e) > 4 {
			continue
		}
		out[k.Kid] = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(e).Int64())}
	}
	return out, nil
}
