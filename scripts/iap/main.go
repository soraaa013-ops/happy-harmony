// The issuer runs this service behind HTTPS. Its only upstream is Huawei IAP.
package main

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/asn1"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net/http"
	"os"
	"strings"
	"time"
)

const rootSHA256 = "df21a3c09f7954579305f85c64f80cad86f79853ee3a887c1dec95d218df3a37"
const statusURL = "https://iap.cloud.huawei.com/subscription/harmony/v1/application/subscription/status/query"
const maxReceipt = 192 * 1024

var base64url = base64.RawURLEncoding.Strict()
var invalid = errors.New("invalid receipt")
var unavailable = errors.New("upstream unavailable")
var signingOID = asn1.ObjectIdentifier{1, 3, 6, 1, 4, 1, 2011, 2, 415, 1, 1}

type order struct {
	Environment     string
	ApplicationID   string
	ProductID       string
	ProductType     string
	PurchaseOrderID string
	PurchaseToken   string
	PurchaseTime    int64
	RevocationTime  int64
	FinishStatus    string
	NeedFinish      bool
}
type subStatus struct {
	Status            string
	ExpiresTime       int64
	PurchaseToken     string
	LastPurchaseOrder *order
}
type group struct {
	ApplicationID          string
	PackageName            string
	Environment            string
	LastSubscriptionStatus *subStatus
}
type receiptID struct {
	Token string `json:"purchaseToken"`
	Order string `json:"purchaseOrderId"`
}
type grant struct {
	Product string     `json:"product"`
	Checked int64      `json:"checked"`
	Start   int64      `json:"start,omitempty"`
	End     int64      `json:"end,omitempty"`
	Finish  *receiptID `json:"finish,omitempty"`
}
type verifier struct {
	product, app, bundle, environment, issuer, kid, root string
	key                                                  *ecdsa.PrivateKey
	client                                               *http.Client
}

func (v *verifier) decode(raw string, now time.Time) (group, error) {
	var payload group
	parts := strings.Split(raw, ".")
	if len(raw) > maxReceipt || len(parts) != 3 {
		return payload, invalid
	}
	head, err := base64url.DecodeString(parts[0])
	if err != nil {
		return payload, invalid
	}
	var header struct {
		Alg, Typ string
		X5c      []string
		Crit     []string
	}
	if json.Unmarshal(head, &header) != nil || header.Alg != "ES256" || header.Typ != "JWT" || len(header.X5c) != 3 || len(header.Crit) != 0 {
		return payload, invalid
	}
	chain := make([]*x509.Certificate, 0, 3)
	for _, b := range header.X5c {
		der, err := base64.StdEncoding.Strict().DecodeString(b)
		if err != nil {
			return payload, invalid
		}
		c, err := x509.ParseCertificate(der)
		if err != nil {
			return payload, invalid
		}
		chain = append(chain, c)
	}
	digest := sha256.Sum256(chain[2].Raw)
	if hex.EncodeToString(digest[:]) != v.root || chain[0].IsCA || !chain[1].IsCA {
		return payload, invalid
	}
	found := false
	for _, ext := range chain[0].Extensions {
		if ext.Id.Equal(signingOID) {
			found = true
		}
	}
	if !found {
		return payload, invalid
	}
	roots, inter := x509.NewCertPool(), x509.NewCertPool()
	roots.AddCert(chain[2])
	inter.AddCert(chain[1])
	if _, err = chain[0].Verify(x509.VerifyOptions{Roots: roots, Intermediates: inter, CurrentTime: now, KeyUsages: []x509.ExtKeyUsage{x509.ExtKeyUsageAny}}); err != nil {
		return payload, invalid
	}
	if chain[0].KeyUsage != 0 && chain[0].KeyUsage&x509.KeyUsageDigitalSignature == 0 {
		return payload, invalid
	}
	key, ok := chain[0].PublicKey.(*ecdsa.PublicKey)
	signature, err := base64url.DecodeString(parts[2])
	if err != nil || len(signature) != 64 || !ok || key.Curve != elliptic.P256() {
		return payload, invalid
	}
	message := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if !ecdsa.Verify(key, message[:], new(big.Int).SetBytes(signature[:32]), new(big.Int).SetBytes(signature[32:])) {
		return payload, invalid
	}
	body, err := base64url.DecodeString(parts[1])
	if err != nil || json.Unmarshal(body, &payload) != nil || payload.Environment != v.environment || payload.PackageName != v.bundle || payload.ApplicationID != v.app {
		return payload, invalid
	}
	return payload, nil
}

func (v *verifier) authorization(body []byte, now time.Time) (string, error) {
	digest := sha256.Sum256(body)
	head, _ := json.Marshal(map[string]string{"alg": "ES256", "typ": "JWT", "kid": v.kid})
	claims, _ := json.Marshal(map[string]any{"iss": v.issuer, "aud": "iap-v1", "aid": v.app, "iat": now.Unix(), "exp": now.Unix() + 300, "digest": hex.EncodeToString(digest[:])})
	text := base64url.EncodeToString(head) + "." + base64url.EncodeToString(claims)
	hash := sha256.Sum256([]byte(text))
	r, s, err := ecdsa.Sign(rand.Reader, v.key, hash[:])
	if err != nil {
		return "", err
	}
	signature := make([]byte, 64)
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])
	return "Bearer " + text + "." + base64url.EncodeToString(signature), nil
}

func (v *verifier) latest(ctx context.Context, id receiptID, now time.Time) (group, error) {
	body, _ := json.Marshal(id)
	req, err := http.NewRequestWithContext(ctx, "POST", statusURL, bytes.NewReader(body))
	if err != nil {
		return group{}, unavailable
	}
	auth, err := v.authorization(body, now)
	if err != nil {
		return group{}, unavailable
	}
	req.Header.Set("Authorization", auth)
	req.Header.Set("Content-Type", "application/json;charset=UTF-8")
	result, err := v.client.Do(req)
	if err != nil {
		return group{}, unavailable
	}
	defer result.Body.Close()
	var reply struct {
		ResponseCode      string
		JwsSubGroupStatus string
	}
	raw, err := io.ReadAll(io.LimitReader(result.Body, maxReceipt+1))
	if result.StatusCode != 200 || err != nil || len(raw) > maxReceipt || json.Unmarshal(raw, &reply) != nil || reply.ResponseCode != "0" {
		return group{}, unavailable
	}
	g, err := v.decode(reply.JwsSubGroupStatus, now)
	if err != nil {
		return group{}, unavailable
	}
	return g, nil
}
func validOrder(s *subStatus, v *verifier) bool {
	if s == nil || s.LastPurchaseOrder == nil {
		return false
	}
	o := s.LastPurchaseOrder
	return o.ApplicationID == v.app && o.Environment == v.environment &&
		o.ProductType == "2" && o.PurchaseOrderID != "" && len(o.PurchaseOrderID) <= 256 &&
		o.PurchaseToken != "" && len(o.PurchaseToken) <= 256 && o.PurchaseToken == s.PurchaseToken
}
func (v *verifier) verify(ctx context.Context, raw string, now time.Time) (grant, error) {
	result := grant{Product: v.product, Checked: now.UnixMilli()}
	original, err := v.decode(raw, now)
	if err != nil {
		return result, err
	}
	s := original.LastSubscriptionStatus
	if !validOrder(s, v) {
		return result, invalid
	}
	if s.LastPurchaseOrder.ProductID != v.product {
		return result, nil
	}
	id := receiptID{s.PurchaseToken, s.LastPurchaseOrder.PurchaseOrderID}
	current, err := v.latest(ctx, id, now)
	if err != nil {
		return result, err
	}
	active := current.LastSubscriptionStatus
	if active == nil || active.Status != "1" {
		return result, nil
	}
	if !validOrder(active, v) {
		return result, unavailable
	}
	o := active.LastPurchaseOrder
	if o.ProductID != v.product || active.PurchaseToken != id.Token || o.RevocationTime > 0 || active.ExpiresTime <= result.Checked {
		return result, nil
	}
	if o.PurchaseTime <= 0 || o.PurchaseTime > result.Checked {
		return result, unavailable
	}
	result.Start = o.PurchaseTime
	result.End = active.ExpiresTime
	if o.NeedFinish || o.FinishStatus == "2" {
		result.Finish = &receiptID{o.PurchaseToken, o.PurchaseOrderID}
	}
	return result, nil
}

func (v *verifier) handler() http.Handler {
	slots := make(chan struct{}, 16)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		// Native ArkWeb can have an opaque origin. This endpoint has no cookies or ambient authentication.
		w.Header().Set("Access-Control-Allow-Origin", "*")
		if r.URL.Path != "/v1/harmony-iap/verify" && r.URL.Path != "/v1/harmony-iap/catalog" {
			http.NotFound(w, r)
			return
		}
		if r.Method == "OPTIONS" {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.URL.Path == "/v1/harmony-iap/catalog" && r.Method == "GET" {
			json.NewEncoder(w).Encode(map[string]string{"product": v.product, "environment": v.environment})
			return
		}
		if r.URL.Path != "/v1/harmony-iap/verify" || r.Method != "POST" {
			w.WriteHeader(405)
			return
		}
		select {
		case slots <- struct{}{}:
			defer func() { <-slots }()
		default:
			w.WriteHeader(429)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, maxReceipt+128)
		var input struct {
			Receipt string `json:"receipt"`
		}
		d := json.NewDecoder(r.Body)
		d.DisallowUnknownFields()
		if d.Decode(&input) != nil || d.Decode(new(any)) != io.EOF {
			w.WriteHeader(400)
			return
		}
		g, err := v.verify(r.Context(), input.Receipt, time.Now())
		if err != nil {
			if errors.Is(err, invalid) {
				w.WriteHeader(422)
			} else {
				w.WriteHeader(503)
			}
			return
		}
		json.NewEncoder(w).Encode(g)
	})
}

func fromEnv() (*verifier, error) {
	v := &verifier{product: os.Getenv("HAPPY_HARMONY_IAP_PRODUCT_ID"), app: os.Getenv("IAP_APP_ID"), bundle: os.Getenv("IAP_BUNDLE_NAME"), kid: os.Getenv("IAP_KEY_ID"), issuer: os.Getenv("IAP_ISSUER"), environment: os.Getenv("IAP_ENVIRONMENT"), root: rootSHA256}
	if v.environment == "" {
		v.environment = "NORMAL"
	}
	if v.product == "" || v.app == "" || v.bundle == "" || v.issuer == "" || v.kid == "" || (v.environment != "NORMAL" && v.environment != "SANDBOX") {
		return nil, fmt.Errorf("set product, app ID, bundle name, issuer, key ID and environment")
	}
	raw, err := os.ReadFile(os.Getenv("IAP_KEY_FILE"))
	if err != nil {
		return nil, errors.New("cannot read issuer key")
	}
	block, _ := pem.Decode(raw)
	if block == nil {
		return nil, errors.New("expected PKCS8 PEM issuer key")
	}
	key, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, errors.New("invalid PKCS8 issuer key")
	}
	var ok bool
	v.key, ok = key.(*ecdsa.PrivateKey)
	if !ok || v.key.Curve != elliptic.P256() {
		return nil, errors.New("expected P-256 issuer key")
	}
	v.client = &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return v, nil
}
func main() {
	v, err := fromEnv()
	if err != nil {
		log.Fatal(err)
	}
	listen := os.Getenv("IAP_LISTEN")
	if listen == "" {
		listen = "127.0.0.1:8771"
	}
	srv := http.Server{Addr: listen, Handler: v.handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	log.Fatal(srv.ListenAndServe())
}
