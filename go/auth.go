package kavach

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// CredentialProvider supplies the bearer token for each request.
// forceRefresh is set once after a 401.
type CredentialProvider interface {
	Token(ctx context.Context, forceRefresh bool) (string, error)
}

// APIKey is the default provider: a fixed API key (bsk_…).
type APIKey string

func (k APIKey) Token(context.Context, bool) (string, error) { return string(k), nil }

// String keeps the key out of logs and %v output.
func (APIKey) String() string { return "APIKey(***)" }

// ClientCredentials is an OAuth 2.0 client-credentials provider (client_secret_post).
// It caches the token and refreshes it RefreshMargin before expiry and after a 401.
// Errors never carry the secret or the token. Safe for concurrent use.
type ClientCredentials struct {
	TokenURL, ClientID, Scope string
	clientSecret              string
	// RefreshMargin defaults to 30s.
	RefreshMargin time.Duration
	// HTTP carries proxy and TLS settings; defaults to http.DefaultClient.
	HTTP *http.Client

	mu        sync.Mutex
	token     string
	expiresAt time.Time
}

func NewClientCredentials(tokenURL, clientID, clientSecret, scope string) *ClientCredentials {
	return &ClientCredentials{TokenURL: tokenURL, ClientID: clientID, clientSecret: clientSecret, Scope: scope, RefreshMargin: 30 * time.Second}
}

func (c *ClientCredentials) String() string {
	return fmt.Sprintf("ClientCredentials(%s, %s)", c.TokenURL, c.ClientID)
}

func (c *ClientCredentials) Token(ctx context.Context, forceRefresh bool) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !forceRefresh && c.token != "" && time.Now().Before(c.expiresAt.Add(-c.RefreshMargin)) {
		return c.token, nil
	}
	form := url.Values{"grant_type": {"client_credentials"}, "client_id": {c.ClientID}, "client_secret": {c.clientSecret}}
	if c.Scope != "" {
		form.Set("scope", c.Scope)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", &Error{Code: "token_request_failed", Message: "invalid token URL"}
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	h := c.HTTP
	if h == nil {
		h = http.DefaultClient
	}
	res, err := h.Do(req)
	if err != nil {
		// The form (with the secret) is in the body, never the URL, so the error is safe.
		return "", &Error{Code: "connection_error", Message: "token request failed: " + err.Error()}
	}
	defer res.Body.Close()
	var body struct {
		AccessToken string  `json:"access_token"`
		ExpiresIn   float64 `json:"expires_in"`
		Error       string  `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	if res.StatusCode >= 300 || body.AccessToken == "" {
		code := body.Error
		if code == "" {
			code = "token_request_failed"
		}
		return "", &Error{Status: res.StatusCode, Code: code, Message: fmt.Sprintf("OAuth token request failed (%d)", res.StatusCode), RequestID: res.Header.Get("X-Request-Id")}
	}
	if body.ExpiresIn == 0 {
		body.ExpiresIn = 3600
	}
	c.token = body.AccessToken
	c.expiresAt = time.Now().Add(time.Duration(body.ExpiresIn * float64(time.Second)))
	return c.token, nil
}

// NewTraceparent returns a fresh W3C traceparent: version 00, random ids, sampled.
func NewTraceparent() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return "00-" + hex.EncodeToString(b[:16]) + "-" + hex.EncodeToString(b[16:]) + "-01"
}

// RequestLog is what the debug hook sees: never headers or bodies.
type RequestLog struct {
	Method, Path string
	Status       int // 0 when no response arrived
	Duration     time.Duration
	Attempt      int
}
