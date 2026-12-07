package main

import (
	"bytes"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type fakeHuawei struct {
	t      *testing.T
	v      *verifier
	certs  []string
	leaf   *ecdsa.PrivateKey
	now    time.Time
	status group
	calls  int
}

func fixture(t *testing.T) *fakeHuawei {
	t.Helper()
	f := &fakeHuawei{t: t, now: time.Now().UTC()}
	makeKey := func() *ecdsa.PrivateKey {
		k, e := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if e != nil {
			t.Fatal(e)
		}
		return k
	}
	f.v = &verifier{product: "pro.monthly", app: "102030", bundle: "org.example", environment: "NORMAL", issuer: "issuer", kid: "issuer-key", key: makeKey()}
	var parent *x509.Certificate
	var issuer *ecdsa.PrivateKey
	for i := 0; i < 3; i++ {
		c := &x509.Certificate{SerialNumber: big.NewInt(int64(i + 1)), Subject: pkix.Name{CommonName: []string{"test root", "test intermediate", "test receipt signer"}[i]}, NotBefore: f.now.Add(-time.Hour), NotAfter: f.now.Add(time.Hour), BasicConstraintsValid: true, IsCA: i < 2, KeyUsage: x509.KeyUsageDigitalSignature}
		if i < 2 {
			c.KeyUsage |= x509.KeyUsageCertSign
		} else {
			c.ExtraExtensions = []pkix.Extension{{Id: signingOID, Value: []byte{5, 0}}}
		}
		k := makeKey()
		if i == 0 {
			issuer = k
			parent = c
		}
		raw, err := x509.CreateCertificate(rand.Reader, c, parent, &k.PublicKey, issuer)
		if err != nil {
			t.Fatal(err)
		}
		parent, err = x509.ParseCertificate(raw)
		if err != nil {
			t.Fatal(err)
		}
		f.certs = append([]string{base64.StdEncoding.EncodeToString(raw)}, f.certs...)
		if i == 0 {
			b := sha256.Sum256(raw)
			f.v.root = hex.EncodeToString(b[:])
		}
		issuer = k
		f.leaf = k
	}
	f.v.client = &http.Client{Transport: f}
	f.status = group{ApplicationID: f.v.app, PackageName: f.v.bundle, Environment: "NORMAL", LastSubscriptionStatus: &subStatus{Status: "1", ExpiresTime: f.now.Add(time.Hour).UnixMilli(), PurchaseToken: "token", LastPurchaseOrder: &order{ProductID: f.v.product, ProductType: "2", Environment: "NORMAL", ApplicationID: f.v.app, PurchaseTime: f.now.Add(-time.Minute).UnixMilli(), PurchaseToken: "token", PurchaseOrderID: "order", NeedFinish: true}}}
	return f
}

func (f *fakeHuawei) signed(g group) string {
	f.t.Helper()
	header, _ := json.Marshal(map[string]any{"alg": "ES256", "typ": "JWT", "x5c": f.certs})
	payload, _ := json.Marshal(g)
	base := base64url.EncodeToString(header) + "." + base64url.EncodeToString(payload)
	sum := sha256.Sum256([]byte(base))
	r, s, e := ecdsa.Sign(rand.Reader, f.leaf, sum[:])
	if e != nil {
		f.t.Fatal(e)
	}
	sig := make([]byte, 64)
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return base + "." + base64url.EncodeToString(sig)
}

func (f *fakeHuawei) RoundTrip(r *http.Request) (*http.Response, error) {
	f.t.Helper()
	f.calls++
	if r.Method != "POST" || r.URL.String() != statusURL {
		f.t.Fatal("unexpected upstream")
	}
	raw, _ := io.ReadAll(r.Body)
	digest := sha256.Sum256(raw)
	parts := strings.Split(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), ".")
	if len(parts) != 3 {
		f.t.Fatal("invalid merchant JWT")
	}
	message := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	sig, _ := base64url.DecodeString(parts[2])
	if len(sig) != 64 || !ecdsa.Verify(&f.v.key.PublicKey, message[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		f.t.Fatal("merchant signature")
	}
	var claims map[string]any
	b, _ := base64url.DecodeString(parts[1])
	_ = json.Unmarshal(b, &claims)
	if claims["digest"] != hex.EncodeToString(digest[:]) || claims["aid"] != f.v.app || claims["iss"] != f.v.issuer || claims["aud"] != "iap-v1" {
		f.t.Fatal("bad merchant claims")
	}
	var id receiptID
	if json.Unmarshal(raw, &id) != nil || id.Token != "token" || id.Order != "order" {
		f.t.Fatal("wrong order queried")
	}
	body, _ := json.Marshal(map[string]string{"responseCode": "0", "jwsSubGroupStatus": f.signed(f.status)})
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
}

func (f *fakeHuawei) request(receipt string) (int, grant) {
	data, _ := json.Marshal(map[string]string{"receipt": receipt})
	req := httptest.NewRequest("POST", "/v1/harmony-iap/verify", bytes.NewReader(data))
	rec := httptest.NewRecorder()
	f.v.handler().ServeHTTP(rec, req)
	var value grant
	if rec.Code == 200 && json.Unmarshal(rec.Body.Bytes(), &value) != nil {
		f.t.Fatal("invalid response")
	}
	return rec.Code, value
}

func TestLatestStateAndOrderDelivery(t *testing.T) {
	f := fixture(t)
	proof := f.signed(f.status)
	for i := 0; i < 2; i++ {
		code, v := f.request(proof)
		if code != 200 || v.Start <= 0 || v.Finish == nil || v.Finish.Order != "order" {
			t.Fatalf("unexpected grant %d %+v", code, v)
		}
	}
	f.status.LastSubscriptionStatus.LastPurchaseOrder.NeedFinish = false
	_, active := f.request(proof)
	if active.Start == 0 || active.Finish != nil {
		t.Fatal("already delivered")
	}
	f.status.LastSubscriptionStatus.Status = "5"
	code, revoked := f.request(proof)
	if code != 200 || revoked.Start != 0 || revoked.Finish != nil {
		t.Fatal("stale revoked proof")
	}
	f.status.LastSubscriptionStatus.Status = "1"
	f.status.LastSubscriptionStatus.ExpiresTime = f.now.Add(-time.Second).UnixMilli()
	_, expired := f.request(proof)
	if expired.Start != 0 {
		t.Fatal("expired grant")
	}
	f.status.LastSubscriptionStatus.ExpiresTime = f.now.Add(time.Hour).UnixMilli()
	f.status.PackageName = "other"
	code, _ = f.request(proof)
	if code != 503 {
		t.Fatal("foreign upstream response")
	}
}

func TestIsolateAppEnvironmentRootAndProduct(t *testing.T) {
	f := fixture(t)
	invalids := []string{fixture(t).signed(f.status), "not-a-jws"}
	g := f.status
	g.PackageName = "com.other"
	invalids = append(invalids, f.signed(g))
	g = f.status
	g.Environment = "SANDBOX"
	invalids = append(invalids, f.signed(g))
	valid := f.signed(f.status)
	parts := strings.Split(valid, ".")
	signature, _ := base64url.DecodeString(parts[2])
	signature[0] ^= 1
	invalids = append(invalids, parts[0]+"."+parts[1]+"."+base64url.EncodeToString(signature))
	for _, s := range invalids {
		code, _ := f.request(s)
		if code != 422 {
			t.Fatal("invalid receipt accepted")
		}
	}
	f.status.LastSubscriptionStatus.LastPurchaseOrder.ProductID = "other.sku"
	code, v := f.request(f.signed(f.status))
	if code != 200 || v.Start != 0 || f.calls != 0 {
		t.Fatal("foreign product")
	}
}
