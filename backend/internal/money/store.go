package money

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/vipullsingh/shy-py-chat-app/backend/internal/core"
	"github.com/vipullsingh/shy-py-chat-app/backend/internal/httpx"
)

// StorePurchase is what a store confirms about a receipt.
type StorePurchase struct {
	ProductID     string    // the product the store says was bought ("" = trust the request)
	TransactionID string    // stable store transaction id ("" = hash the receipt itself)
	ExpiresAt     time.Time // subscription end, zero when the store does not say
}

// StoreVerifier checks a purchase with the App Store or Google Play. The server
// verifies every purchase before adding coins or Plus (PRD S2).
type StoreVerifier interface {
	VerifyApple(ctx context.Context, productID, receipt string) (StorePurchase, error)
	VerifyGoogle(ctx context.Context, productID, receipt string) (StorePurchase, error)
}

var errStoreNotConfigured = httpx.Err(http.StatusServiceUnavailable, "store_not_configured", "Store verification is not configured.")

// unconfiguredStore is the default verifier: it rejects every receipt, so
// nothing is ever granted without a real check.
type unconfiguredStore struct{}

func (unconfiguredStore) VerifyApple(context.Context, string, string) (StorePurchase, error) {
	return StorePurchase{}, errStoreNotConfigured
}
func (unconfiguredStore) VerifyGoogle(context.Context, string, string) (StorePurchase, error) {
	return StorePurchase{}, errStoreNotConfigured
}

var (
	verifierMu sync.RWMutex
	verifier   StoreVerifier = unconfiguredStore{}
)

// SetVerifier installs the real store verifier. Call it before Register.
func SetVerifier(v StoreVerifier) {
	verifierMu.Lock()
	defer verifierMu.Unlock()
	if v != nil {
		verifier = v
	}
}

func currentVerifier() StoreVerifier {
	verifierMu.RLock()
	defer verifierMu.RUnlock()
	return verifier
}

type purchaseReq struct {
	Platform  string `json:"platform"`
	ProductID string `json:"productId"`
	Receipt   string `json:"receipt"`
}

// verified is a purchase the store (or dev mode) has confirmed.
type verified struct {
	Platform    string
	ProductID   string
	ReceiptHash string
	ExpiresAt   time.Time
}

// verify confirms a purchase with the store. platform "dev" is accepted only
// when the server runs with ENV=dev and grants the product without a receipt.
func (s *service) verify(ctx context.Context, userID string, in purchaseReq, idem string) (verified, error) {
	in.Platform = strings.TrimSpace(in.Platform)
	in.ProductID = strings.TrimSpace(in.ProductID)
	var sp StorePurchase
	var err error
	switch in.Platform {
	case "ios", "android":
		if strings.TrimSpace(in.Receipt) == "" {
			return verified{}, httpx.Validation("receipt", "A store receipt is required.")
		}
		if in.Platform == "ios" {
			sp, err = s.store.VerifyApple(ctx, in.ProductID, in.Receipt)
		} else {
			sp, err = s.store.VerifyGoogle(ctx, in.ProductID, in.Receipt)
		}
		if err != nil {
			return verified{}, err
		}
	case "dev":
		if !s.app.Cfg.Dev() {
			return verified{}, httpx.Validation("platform", "Test purchases aren't accepted here.")
		}
	default:
		return verified{}, httpx.Validation("platform", "Unknown platform.")
	}
	v := verified{Platform: in.Platform, ProductID: in.ProductID, ExpiresAt: sp.ExpiresAt}
	if sp.ProductID != "" {
		v.ProductID = sp.ProductID
	}
	ident := in.Receipt
	switch {
	case sp.TransactionID != "":
		ident = "tx:" + sp.TransactionID
	case strings.TrimSpace(ident) == "" && idem != "":
		ident = "idem:" + userID + ":" + idem // dev without a receipt: the retry key identifies the purchase
	case strings.TrimSpace(ident) == "":
		ident = "new:" + uuid.NewString()
	}
	v.ReceiptHash = core.Hash(in.Platform + ":" + ident)
	return v, nil
}

var errReceiptUsed = httpx.Conflict("receipt_used", "This purchase belongs to another account.")

// recordPurchase stores a verified purchase once. fresh is false when this
// receipt (or this Idempotency-Key) was already recorded for the same user, so
// the caller must not grant again. A receipt used by another account is a conflict.
func (s *service) recordPurchase(ctx context.Context, tx pgx.Tx, userID, kind string, v verified, idem string) (id string, fresh bool, err error) {
	var key *string
	if idem != "" {
		key = &idem
	}
	err = tx.QueryRow(ctx, `insert into purchases(user_id, platform, product_id, kind, receipt_hash, idem_key)
		values($1,$2,$3,$4,$5,$6) on conflict do nothing returning id`,
		userID, v.Platform, v.ProductID, kind, v.ReceiptHash, key).Scan(&id)
	if err == nil {
		return id, true, nil
	}
	if !core.IsNoRows(err) {
		return "", false, err
	}
	var owner string
	err = tx.QueryRow(ctx, `select id, user_id from purchases
		where receipt_hash=$1 or (user_id=$2 and idem_key=$3)
		order by (receipt_hash=$1) desc limit 1`, v.ReceiptHash, userID, key).Scan(&id, &owner)
	if err != nil {
		return "", false, err
	}
	if owner != userID {
		return "", false, errReceiptUsed
	}
	return id, false, nil
}

func asHTTP(err error, target **httpx.Error) bool { return errors.As(err, target) }

// isPlatformError reports a request-level problem (bad platform) as opposed to one bad receipt.
func isPlatformError(err error) bool {
	var he *httpx.Error
	if !errors.As(err, &he) {
		return false
	}
	d, _ := he.Details.(map[string]string)
	_, ok := d["platform"]
	return ok
}

// ---------- store refund notices ----------

// RefundNotifier is implemented by a store verifier that can also read the
// store's server notifications (App Store Server Notifications, Google Play
// real-time developer notifications). ParseRefund checks that the notice
// really comes from the store and returns the transaction it refunds;
// refunded is false for every other kind of notice.
type RefundNotifier interface {
	ParseRefund(ctx context.Context, platform string, header http.Header, body []byte) (transactionID string, refunded bool, err error)
}

// noticeMax bounds a store notice body.
const noticeMax = 1 << 20

// storeNotice is the webhook the stores call. A refund takes the coins back
// (or ends Plus) exactly once, the same way an admin's manual refund does.
// Anything that is not a refund of a purchase we know is acknowledged and
// ignored, so the store does not keep retrying it.
func (s *service) storeNotice(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	platform := r.PathValue("platform")
	body, err := io.ReadAll(io.LimitReader(r.Body, noticeMax+1))
	if err != nil || len(body) > noticeMax {
		return httpx.Validation("body", "The notice is too large.")
	}
	var ident string
	switch platform {
	case "ios", "android":
		notifier, ok := s.store.(RefundNotifier)
		if !ok {
			return errStoreNotConfigured
		}
		tx, refunded, err := notifier.ParseRefund(ctx, platform, r.Header, body)
		if err != nil {
			slog.Warn("store notice refused", "platform", platform, "err", err)
			return httpx.ErrUnauthorized
		}
		if !refunded || tx == "" {
			return httpx.NoContent(w)
		}
		ident = "tx:" + tx
	case "dev":
		// Dev servers only: {"receipt": "..."} names a test purchase.
		if !s.app.Cfg.Dev() {
			return httpx.ErrNotFound
		}
		var in struct {
			Receipt string `json:"receipt"`
		}
		if json.Unmarshal(body, &in) != nil || strings.TrimSpace(in.Receipt) == "" {
			return httpx.Validation("receipt", "Name the test purchase.")
		}
		ident = in.Receipt
	default:
		return httpx.ErrNotFound
	}
	var purchaseID string
	err = s.app.DB.QueryRow(ctx, `select id::text from purchases where receipt_hash = $1`, core.Hash(platform+":"+ident)).Scan(&purchaseID)
	if core.IsNoRows(err) {
		slog.Warn("store refund for an unknown purchase", "platform", platform)
		return httpx.NoContent(w)
	}
	if err != nil {
		return err
	}
	if _, err := s.refundPurchase(ctx, purchaseID, nil); err != nil {
		return err
	}
	return httpx.NoContent(w)
}
