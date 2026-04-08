// FlowGuard — Rust SDK (Conceptual Implementation)
// Include in Cargo.toml: flowguard = { path = "..." }
// Usage: flowguard::init!("http://localhost:3800", "my-rust-app");

/*
[dependencies]
reqwest = { version = "0.11", features = ["blocking", "json"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
uuid = { version = "1", features = ["v4"] }
*/

use std::env;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

static SEQ: AtomicU64 = AtomicU64::new(0);

pub struct FlowGuard {
    hub_url: String,
    app_id: String,
    session_id: String,
}

impl FlowGuard {
    pub fn new(hub_url: &str, app_id: &str) -> Self {
        let session_id = format!("rust-{:x}-{}", rand_hex(), timestamp_ms());
        FlowGuard {
            hub_url: hub_url.to_string(),
            app_id: app_id.to_string(),
            session_id,
        }
    }

    pub fn send(&self, event_type: &str, severity: &str, message: &str) {
        let seq = SEQ.fetch_add(1, Ordering::SeqCst);
        let event = serde_json::json!([{
            "fg_version": "1.0",
            "session_id": self.session_id,
            "source": "rust",
            "runtime": format!("Rust {}", env!("CARGO_PKG_RUST_VERSION", "unknown")),
            "app_id": self.app_id,
            "timestamp": timestamp_ms(),
            "sequence": seq,
            "type": event_type,
            "severity": severity,
            "message": message,
            "tags": ["rust"]
        }]);

        let url = format!("{}/ingest", self.hub_url);
        // Fire and forget in a thread
        let url_clone = url.clone();
        let body = event.to_string();
        std::thread::spawn(move || {
            let client = reqwest::blocking::Client::new();
            let _ = client.post(&url_clone)
                .header("Content-Type", "application/json")
                .body(body)
                .timeout(std::time::Duration::from_secs(3))
                .send();
        });
    }

    pub fn error(&self, message: &str) { self.send("error", "error", message); }
    pub fn warn(&self, message: &str)  { self.send("log", "warn", message); }
    pub fn info(&self, message: &str)  { self.send("log", "info", message); }
    pub fn debug(&self, message: &str) { self.send("log", "debug", message); }
}

pub fn timestamp_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

pub fn rand_hex() -> u64 {
    timestamp_ms() ^ (std::process::id() as u64 * 0x517cc1b727220a95)
}

// Panic hook
pub fn install_panic_hook(fg: std::sync::Arc<FlowGuard>) {
    std::panic::set_hook(Box::new(move |info| {
        let msg = info.to_string();
        fg.error(&format!("PANIC: {}", msg));
        eprintln!("[FlowGuard] Panic captured: {}", msg);
    }));
}

/*
// Usage example:
fn main() {
    let fg = std::sync::Arc::new(FlowGuard::new("http://localhost:3800", "my-rust-app"));
    install_panic_hook(fg.clone());
    
    fg.info("App started");
    
    // Wrap risky code:
    if let Err(e) = risky_operation() {
        fg.error(&format!("Operation failed: {}", e));
    }
}
*/
