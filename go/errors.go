package kavach

import (
	"encoding/json"
	"errors"
	"fmt"
)

// Error is returned for every non-2xx response and every transport failure.
// Use errors.As, or the Is* helpers, to branch on it.
type Error struct {
	Status    int    // 0 for a transport failure
	Code      string // e.g. "not_found", "policy_denied", "approval_required"
	Message   string
	Body      map[string]any
	RequestID string
}

func (e *Error) Error() string {
	if e.Code != "" {
		return fmt.Sprintf("kavach: %d %s: %s", e.Status, e.Code, e.Message)
	}
	return fmt.Sprintf("kavach: %d: %s", e.Status, e.Message)
}

// ApprovalID is set when Status is 423: a person must approve before the call is repeated.
func (e *Error) ApprovalID() string { s, _ := e.Body["approval_id"].(string); return s }

// RuleID names the governance rule that denied a 403 policy_denied.
func (e *Error) RuleID() string { s, _ := e.Body["rule_id"].(string); return s }

func asErr(err error) *Error {
	var e *Error
	if errors.As(err, &e) {
		return e
	}
	return nil
}

func IsNotFound(err error) bool         { e := asErr(err); return e != nil && e.Status == 404 }
func IsAuthentication(err error) bool   { e := asErr(err); return e != nil && e.Status == 401 }
func IsPermissionDenied(err error) bool { e := asErr(err); return e != nil && e.Status == 403 }
func IsConflict(err error) bool         { e := asErr(err); return e != nil && e.Status == 409 }
func IsApprovalRequired(err error) bool { e := asErr(err); return e != nil && e.Status == 423 }
func IsRateLimited(err error) bool      { e := asErr(err); return e != nil && e.Status == 429 }

// errorFrom reads whichever of the server's three error shapes is present.
func errorFrom(status int, raw []byte, requestID string) *Error {
	var b map[string]any
	_ = json.Unmarshal(raw, &b)
	e := &Error{Status: status, Body: b, RequestID: requestID}
	str := func(m map[string]any, k string) string { s, _ := m[k].(string); return s }
	if nested, ok := b["error"].(map[string]any); ok {
		e.Code, e.Message = str(nested, "code"), str(nested, "message")
	} else {
		e.Code = str(b, "error")
	}
	if e.Code == "" {
		e.Code = str(b, "code")
	}
	for _, k := range []string{"message", "detail"} {
		if e.Message == "" {
			e.Message = str(b, k)
		}
	}
	if e.Message == "" {
		e.Message = fmt.Sprintf("HTTP %d", status)
	}
	return e
}
