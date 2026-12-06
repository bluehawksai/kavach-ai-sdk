// Package kavach is the official Go SDK for the Kavach governed agent platform (preview).
package kavach

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"math"
	mrand "math/rand"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const Version = "0.4.0"
const DefaultBaseURL = "https://api.bluehawks.ai/api/v1"

// M is a JSON object.
type M = map[string]any

// Client talks to the Kavach public API. It is safe for concurrent use.
type Client struct {
	BaseURL    string
	MaxRetries int
	HTTP       *http.Client
	apiKey     string

	credentials    CredentialProvider
	traceparent    func(context.Context) string
	logger         func(RequestLog)
	connectTimeout time.Duration

	Health            *HealthService
	Capabilities      *CapabilitiesService
	Agents            *AgentsService
	ReleasePipelines  *ReleasePipelinesService
	AgentLayers       *AgentLayersService
	AgentCompositions *AgentCompositionsService
	Runs              *RunsService
	Artifacts         *ArtifactsService
	Projects          *ProjectsService
	Governance        *GovernanceService
	OrgMemory         *OrgMemoryService
	Me                *MeService
	MCPServers        *MCPServersService
	A2UI              *A2UIService
	Webhooks          *WebhooksService
	Events            *EventsService
	Workflows         *WorkflowsService
	WorkflowRuns      *WorkflowRunsService
	Departments       *DepartmentsService
	Schedules         *SchedulesService
	Brain             *BrainService
	APIKeys           *APIKeysService
	ServiceGrants     *ServiceGrantsService
	MCP               *MCPService
	Models            *ModelsService
	ModelFactory      *ModelFactoryService
	Creative          *CreativeService
}

type Option func(*Client)

func WithAPIKey(k string) Option           { return func(c *Client) { c.apiKey = k } }
func WithBaseURL(u string) Option          { return func(c *Client) { c.BaseURL = strings.TrimRight(u, "/") } }
func WithHTTPClient(h *http.Client) Option { return func(c *Client) { c.HTTP = h } }
func WithMaxRetries(n int) Option          { return func(c *Client) { c.MaxRetries = n } }

// WithCredentials replaces the API key with a provider, e.g. NewClientCredentials.
func WithCredentials(p CredentialProvider) Option { return func(c *Client) { c.credentials = p } }

// WithTraceparent supplies the W3C traceparent per request (e.g. from your tracer's span in ctx).
// An empty result, or no hook, sends a fresh one.
func WithTraceparent(f func(context.Context) string) Option {
	return func(c *Client) { c.traceparent = f }
}

// WithLogger receives method, path, status and duration of each attempt. Never headers or bodies.
func WithLogger(f func(RequestLog)) Option { return func(c *Client) { c.logger = f } }

// WithTimeout bounds a whole request (default 120s). The HTTP client is copied, never mutated.
func WithTimeout(d time.Duration) Option {
	return func(c *Client) { h := *c.HTTP; h.Timeout = d; c.HTTP = &h }
}

// WithConnectTimeout bounds dialing separately when the HTTP client uses the default transport.
// Proxy and TLS settings belong on a client passed with WithHTTPClient.
func WithConnectTimeout(d time.Duration) Option { return func(c *Client) { c.connectTimeout = d } }

// New builds a client. The key defaults to KAVACH_API_KEY and the base URL to KAVACH_BASE_URL.
func New(opts ...Option) (*Client, error) {
	c := &Client{BaseURL: DefaultBaseURL, MaxRetries: 3, HTTP: &http.Client{Timeout: 120 * time.Second}, apiKey: os.Getenv("KAVACH_API_KEY")}
	if u := os.Getenv("KAVACH_BASE_URL"); u != "" {
		c.BaseURL = strings.TrimRight(u, "/")
	}
	for _, o := range opts {
		o(c)
	}
	if c.credentials == nil {
		if c.apiKey == "" {
			return nil, &Error{Code: "missing_api_key", Message: "no API key: use WithAPIKey or set KAVACH_API_KEY"}
		}
		c.credentials = APIKey(c.apiKey)
	}
	if c.connectTimeout > 0 && c.HTTP.Transport == nil {
		t := http.DefaultTransport.(*http.Transport).Clone()
		t.DialContext = (&net.Dialer{Timeout: c.connectTimeout, KeepAlive: 30 * time.Second}).DialContext
		h := *c.HTTP
		h.Transport = t
		c.HTTP = &h
	}
	c.Health = &HealthService{c}
	c.Capabilities = &CapabilitiesService{c}
	c.Agents = &AgentsService{c}
	c.ReleasePipelines = &ReleasePipelinesService{c}
	c.AgentLayers = &AgentLayersService{c}
	c.AgentCompositions = &AgentCompositionsService{c}
	c.Runs = &RunsService{c}
	c.Artifacts = &ArtifactsService{c}
	c.Projects = &ProjectsService{c}
	c.Governance = &GovernanceService{c, &ApprovalsService{c}}
	c.OrgMemory = &OrgMemoryService{c}
	c.Me = &MeService{&AgentMemoriesService{c}}
	c.MCPServers = &MCPServersService{c}
	c.A2UI = &A2UIService{c}
	c.Webhooks = &WebhooksService{c, &WebhookDeliveriesService{c}}
	c.Events = &EventsService{c}
	c.Workflows = &WorkflowsService{c, &WorkflowVersionsService{c}}
	c.WorkflowRuns = &WorkflowRunsService{c}
	c.Departments = &DepartmentsService{c}
	c.Schedules = &SchedulesService{c}
	c.Brain = &BrainService{c}
	c.APIKeys = &APIKeysService{c}
	c.ServiceGrants = &ServiceGrantsService{c}
	c.MCP = &MCPService{&MCPToolsService{c}}
	c.Models = &ModelsService{c}
	c.ModelFactory = &ModelFactoryService{&AdaptersService{c}, &CanariesService{c}, &TrainingJobsService{c}}
	c.Creative = &CreativeService{&CreativeNodesService{c}, &CreativeGraphsService{c}, &CreativeExecutionsService{c}, &CreativeAssetsService{c}}
	return c, nil
}

// Request calls any endpoint and decodes the JSON response into out (which may be nil).
func (c *Client) Request(ctx context.Context, method, path string, query url.Values, body any, headers map[string]string, out any) error {
	res, err := c.send(ctx, method, path, query, body, headers)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil || out == nil || len(raw) == 0 {
		return err
	}
	return json.Unmarshal(raw, out)
}

func (c *Client) send(ctx context.Context, method, path string, query url.Values, body any, headers map[string]string) (*http.Response, error) {
	var payload []byte
	if body != nil {
		var err error
		if payload, err = json.Marshal(body); err != nil {
			return nil, err
		}
	}
	u := c.BaseURL + path
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	_, hasKey := headers["Idempotency-Key"]
	// Retrying is safe only when a repeat cannot cause a second effect.
	retryable := method == http.MethodGet || hasKey
	tp := ""
	if c.traceparent != nil {
		tp = c.traceparent(ctx)
	}
	if tp == "" {
		tp = NewTraceparent()
	}
	token, err := c.credentials.Token(ctx, false)
	if err != nil {
		return nil, err
	}
	refreshed := false
	for attempt := 0; ; attempt++ {
		req, err := http.NewRequestWithContext(ctx, method, u, bytes.NewReader(payload))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("traceparent", tp)
		req.Header.Set("Accept", "application/json")
		req.Header.Set("User-Agent", "kavach-sdk-go/"+Version)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		started := time.Now()
		res, err := c.HTTP.Do(req)
		if c.logger != nil {
			l := RequestLog{Method: method, Path: path, Duration: time.Since(started), Attempt: attempt}
			if res != nil {
				l.Status = res.StatusCode
			}
			c.logger(l)
		}
		if err != nil {
			if ctx.Err() == nil && retryable && attempt < c.MaxRetries {
				if serr := sleep(ctx, backoff(attempt)); serr != nil {
					return nil, serr
				}
				continue
			}
			return nil, &Error{Code: "connection_error", Message: err.Error()}
		}
		if res.StatusCode < 300 {
			return res, nil
		}
		raw, _ := io.ReadAll(res.Body)
		res.Body.Close()
		// A 401 executed nothing: refresh the credential once and repeat.
		if res.StatusCode == 401 && !refreshed {
			refreshed = true
			fresh, ferr := c.credentials.Token(ctx, true)
			if ferr != nil {
				return nil, ferr
			}
			if fresh != token {
				token = fresh
				attempt--
				continue
			}
		}
		e := errorFrom(res.StatusCode, raw, res.Header.Get("X-Request-Id"))
		inProgress := res.StatusCode == 409 && e.Code == "idempotency_key_in_progress"
		retryStatus := res.StatusCode == 429 || res.StatusCode == 502 || res.StatusCode == 503 || res.StatusCode == 504
		if retryable && attempt < c.MaxRetries && (retryStatus || inProgress) {
			d := backoff(attempt)
			if s, perr := strconv.Atoi(res.Header.Get("Retry-After")); perr == nil {
				d = time.Duration(s) * time.Second
			}
			if serr := sleep(ctx, d); serr != nil {
				return nil, serr
			}
			continue
		}
		return nil, e
	}
}

func (c *Client) get(ctx context.Context, path string, q url.Values) (M, error) {
	var out M
	return out, c.Request(ctx, http.MethodGet, path, q, nil, nil, &out)
}

func (c *Client) post(ctx context.Context, path string, body any, idempotencyKey string) (M, error) {
	var h map[string]string
	if idempotencyKey != "" {
		h = map[string]string{"Idempotency-Key": idempotencyKey}
	}
	var out M
	return out, c.Request(ctx, http.MethodPost, path, nil, body, h, &out)
}

func backoff(attempt int) time.Duration {
	ms := math.Min(8000, 500*math.Pow(2, float64(attempt))) * (0.5 + mrand.Float64()/2)
	return time.Duration(ms) * time.Millisecond
}

func sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

func newUUID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func p(s string) string { return url.PathEscape(s) }

// readSSE calls fn for each event (id, data) until the body ends or fn returns false.
func readSSE(r io.Reader, fn func(id, event, data string) bool) error {
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 4*1024*1024)
	var id, event string
	var data []string
	for sc.Scan() {
		line := strings.TrimSuffix(sc.Text(), "\r")
		if line == "" {
			if len(data) > 0 && !fn(id, event, strings.Join(data, "\n")) {
				return nil
			}
			id, event, data = "", "", nil
			continue
		}
		if strings.HasPrefix(line, ":") {
			continue
		}
		field, val, _ := strings.Cut(line, ":")
		val = strings.TrimPrefix(val, " ")
		switch field {
		case "data":
			data = append(data, val)
		case "id":
			id = val
		case "event":
			event = val
		}
	}
	return sc.Err()
}
