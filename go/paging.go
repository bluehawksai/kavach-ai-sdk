package kavach

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// CursorPage selects a page on cursor-paged lists: pass the previous page's NextCursor
// as Cursor. Zero values are omitted.
type CursorPage struct {
	Limit  int
	Cursor string
}

func cursorValues(q url.Values, pg []CursorPage) url.Values {
	if len(pg) == 0 {
		return q
	}
	v := url.Values{}
	for k, x := range q {
		v[k] = x
	}
	if pg[0].Limit > 0 {
		v.Set("limit", strconv.Itoa(pg[0].Limit))
	}
	if pg[0].Cursor != "" {
		v.Set("cursor", pg[0].Cursor)
	}
	return v
}

// Paged is one page of a cursor-paged list.
type Paged[T any] interface {
	PageItems() []T
	NextPage() string
}

func (e *ListEnvelope[T]) PageItems() []T                          { return e.Items }
func (e *ListEnvelope[T]) NextPage() string                        { return deref(e.NextCursor) }
func (w *WorkflowList) PageItems() []Workflow                      { return w.Workflows }
func (w *WorkflowList) NextPage() string                           { return deref(w.NextCursor) }
func (w *WorkflowRunList) PageItems() []WorkflowRunSummary         { return w.Runs }
func (w *WorkflowRunList) NextPage() string                        { return deref(w.NextCursor) }
func (w *WorkflowVersionList) PageItems() []WorkflowVersionSummary { return w.Versions }
func (w *WorkflowVersionList) NextPage() string                    { return w.NextCursor }

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// Paginate reads every item of a cursor-paged list, following next_cursor until it is null.
// An empty page is not the end. The result is an iterator function (iter.Seq2[T, error] from
// Go 1.23: `for p, err := range kavach.Paginate[kavach.Project](ctx, 100, c.Projects.List)`).
// It stops at the first error, which it yields.
func Paginate[T any, P Paged[T]](ctx context.Context, limit int, page func(context.Context, ...CursorPage) (P, error)) func(yield func(T, error) bool) {
	return func(yield func(T, error) bool) {
		cursor := ""
		for {
			pg, err := page(ctx, CursorPage{Limit: limit, Cursor: cursor})
			if err != nil {
				var zero T
				yield(zero, err)
				return
			}
			for _, it := range pg.PageItems() {
				if !yield(it, nil) {
					return
				}
			}
			if cursor = pg.NextPage(); cursor == "" {
				return
			}
		}
	}
}

// VerifyWebhookSignature checks `X-Kavach-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]`:
// HMAC-SHA256 of "<t>." + rawBody under the webhook's secret, compared in constant time;
// any v1 may match. t must be within tolerance (300s when <= 0) of now (the clock when zero).
// Pass the body exactly as received. A failure is an *Error whose Code says why.
func VerifyWebhookSignature(secret, header string, rawBody []byte, tolerance time.Duration, now time.Time) error {
	var t int64 = -1
	var sigs []string
	for _, part := range strings.Split(header, ",") {
		k, v, _ := strings.Cut(strings.TrimSpace(part), "=")
		if k == "t" {
			if n, err := strconv.ParseInt(v, 10, 64); err == nil && n >= 0 {
				t = n
			}
		} else if k == "v1" {
			sigs = append(sigs, v)
		}
	}
	if t < 0 || len(sigs) == 0 {
		return &Error{Code: "invalid_signature_header", Message: "malformed X-Kavach-Signature header"}
	}
	if tolerance <= 0 {
		tolerance = 300 * time.Second
	}
	if now.IsZero() {
		now = time.Now()
	}
	if d := now.Sub(time.Unix(t, 0)); d > tolerance || d < -tolerance {
		return &Error{Code: "timestamp_out_of_tolerance", Message: "webhook timestamp outside the tolerance"}
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(t, 10) + "."))
	mac.Write(rawBody)
	want := mac.Sum(nil)
	for _, s := range sigs {
		if got, err := hex.DecodeString(s); err == nil && hmac.Equal(got, want) {
			return nil
		}
	}
	return &Error{Code: "signature_mismatch", Message: "no webhook signature matched"}
}
