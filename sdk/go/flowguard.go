// FlowGuard Go SDK
// go get github.com/flowguard/go (conceptual — copy this file directly)
//
// Usage:
//   fg := flowguard.New("http://localhost:3800", "my-go-service")
//   defer fg.Recover() // catch panics
//   fg.Info("App started")

package flowguard

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"runtime"
	"runtime/debug"
	"sync/atomic"
	"time"
)

var seq uint64

// Event represents the universal FlowGuard event schema
type Event struct {
	FgVersion string                 `json:"fg_version"`
	SessionID string                 `json:"session_id"`
	Source    string                 `json:"source"`
	Runtime   string                 `json:"runtime"`
	AppID     string                 `json:"app_id"`
	Timestamp int64                  `json:"timestamp"`
	Sequence  uint64                 `json:"sequence"`
	Type      string                 `json:"type"`
	Severity  string                 `json:"severity"`
	Message   string                 `json:"message"`
	Stack     string                 `json:"stack,omitempty"`
	Data      map[string]interface{} `json:"data,omitempty"`
	Tags      []string               `json:"tags,omitempty"`
}

// FlowGuard is the main client struct
type FlowGuard struct {
	hubURL    string
	appID     string
	sessionID string
	client    *http.Client
}

// New creates a new FlowGuard client
func New(hubURL, appID string) *FlowGuard {
	sid := fmt.Sprintf("go-%d-%d", os.Getpid(), time.Now().UnixMilli())
	return &FlowGuard{
		hubURL:    hubURL,
		appID:     appID,
		sessionID: sid,
		client:    &http.Client{Timeout: 3 * time.Second},
	}
}

// Send sends an event to the FlowGuard hub
func (fg *FlowGuard) Send(eventType, severity, message string, data map[string]interface{}, tags []string) {
	event := Event{
		FgVersion: "1.0",
		SessionID: fg.sessionID,
		Source:    "go",
		Runtime:   fmt.Sprintf("Go %s %s/%s", runtime.Version(), runtime.GOOS, runtime.GOARCH),
		AppID:     fg.appID,
		Timestamp: time.Now().UnixMilli(),
		Sequence:  atomic.AddUint64(&seq, 1),
		Type:      eventType,
		Severity:  severity,
		Message:   message,
		Data:      data,
		Tags:      tags,
	}
	go fg.post([]Event{event})
}

func (fg *FlowGuard) post(events []Event) {
	body, err := json.Marshal(events)
	if err != nil { return }
	req, err := http.NewRequest("POST", fg.hubURL+"/ingest", bytes.NewReader(body))
	if err != nil { return }
	req.Header.Set("Content-Type", "application/json")
	resp, err := fg.client.Do(req)
	if err != nil { return }
	resp.Body.Close()
}

// Convenience methods
func (fg *FlowGuard) Error(msg string) { fg.Send("error", "error", msg, nil, []string{"go"}) }
func (fg *FlowGuard) Warn(msg string)  { fg.Send("log", "warn", msg, nil, []string{"go"}) }
func (fg *FlowGuard) Info(msg string)  { fg.Send("log", "info", msg, nil, []string{"go"}) }
func (fg *FlowGuard) Debug(msg string) { fg.Send("log", "debug", msg, nil, []string{"go"}) }

// Recover catches panics and sends them to FlowGuard
func (fg *FlowGuard) Recover() {
	if r := recover(); r != nil {
		stack := string(debug.Stack())
		fg.Send("error", "critical", fmt.Sprintf("PANIC: %v", r), nil, []string{"crash", "panic"})
		_ = stack
		panic(r) // re-panic after sending
	}
}

// Goroutine panic wrapper
func (fg *FlowGuard) Go(fn func()) {
	go func() {
		defer func() {
			if r := recover(); r != nil {
				fg.Send("error", "critical", fmt.Sprintf("Goroutine panic: %v", r), nil, []string{"goroutine", "crash"})
			}
		}()
		fn()
	}()
}

// HTTPMiddleware wraps an http.Handler to capture request/response metrics
func (fg *FlowGuard) HTTPMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t0 := time.Now()
		wrapped := &responseWriter{ResponseWriter: w, status: 200}
		next.ServeHTTP(wrapped, r)
		dur := time.Since(t0).Milliseconds()
		sev := "info"
		if wrapped.status >= 500 { sev = "error" } else if wrapped.status >= 400 { sev = "warn" }
		fg.Send("api", sev, fmt.Sprintf("%s %s → %d", r.Method, r.URL.Path, wrapped.status),
			map[string]interface{}{"api_url": r.URL.Path, "api_method": r.Method, "api_status": wrapped.status, "api_duration_ms": dur},
			[]string{"http-server", "go"})
	})
}

type responseWriter struct {
	http.ResponseWriter
	status int
}
func (rw *responseWriter) WriteHeader(code int) { rw.status = code; rw.ResponseWriter.WriteHeader(code) }
