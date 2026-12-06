// webhook receives Kavach webhook deliveries with net/http and verifies their signature.
//
//	KAVACH_WEBHOOK_SECRET=whsec_... go run .
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	kavach "github.com/bluehawksai/kavach-ai-sdk/go"
)

func main() {
	secret := os.Getenv("KAVACH_WEBHOOK_SECRET") // returned once by Webhooks.Create / RotateSecret
	if secret == "" {
		log.Fatal("set KAVACH_WEBHOOK_SECRET")
	}
	var mu sync.Mutex
	seen := map[string]bool{} // shortcut: in memory, one process; use your database for real deduplication.

	http.HandleFunc("POST /kavach/webhook", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
			return
		}
		// Zero tolerance and time mean 300 s and the clock.
		if err := kavach.VerifyWebhookSignature(secret, r.Header.Get("X-Kavach-Signature"), body, 0, time.Time{}); err != nil {
			var e *kavach.Error
			if errors.As(err, &e) {
				http.Error(w, e.Code, http.StatusBadRequest)
				return
			}
			http.Error(w, "bad signature", http.StatusBadRequest)
			return
		}
		delivery := r.Header.Get("X-Kavach-Delivery")
		mu.Lock()
		dup := seen[delivery]
		seen[delivery] = true
		mu.Unlock()
		if !dup {
			var event struct {
				Type string          `json:"type"`
				Data json.RawMessage `json:"data"`
			}
			if err := json.Unmarshal(body, &event); err == nil && event.Type == "agent.run.completed" {
				log.Printf("run completed: %s", event.Data)
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`)) // answer 2xx quickly; anything else is retried
	})
	log.Fatal(http.ListenAndServe(":8080", nil))
}
