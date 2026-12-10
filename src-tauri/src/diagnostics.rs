pub mod crash_handler;
pub mod perf_log;

pub use crash_handler::NativeCrashReport;
pub use perf_log::{
    append_perf_log_entries, close_perf_log_session, open_perf_log_session, purge_perf_logs,
};

use serde::Serialize;
use log::{LevelFilter, Log, Metadata, Record};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const EVENT_NAME: &str = "clypra://native-diagnostic";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDiagnostic {
    pub level: &'static str,
    pub source: &'static str,
    pub code: &'static str,
    pub message: String,
    pub timestamp_epoch_ms: u128,
}

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();

/// Logger used by the desktop development process.
///
/// The native code intentionally uses the `log` facade so it can share the
/// same diagnostics across platforms. Tauri does not install a logger by
/// default, however, which means those records are otherwise discarded. Keep
/// this sink deliberately small and stderr-based: `npm run tauri dev` owns the
/// process console, so the ordered GPU checkpoints remain visible there
/// without changing the rendering or diagnostic event architecture.
struct StderrLogger;

static STDERR_LOGGER: StderrLogger = StderrLogger;

impl Log for StderrLogger {
    fn enabled(&self, metadata: &Metadata<'_>) -> bool {
        log::max_level() >= metadata.level().to_level_filter()
    }

    fn log(&self, record: &Record<'_>) {
        if self.enabled(record.metadata()) && should_emit(record) {
            eprintln!(
                "[{}][{}][{}] {}",
                record.level(),
                record.target(),
                std::process::id(),
                record.args()
            );
        }
    }

    fn flush(&self) {}
}

fn is_gpu_diagnostic(record: &Record<'_>) -> bool {
    let target = record.target();
    target.contains("wgpu_compositor")
        || target.contains("native_surface")
        || target.contains("native_preview")
        || record.args().to_string().contains("[gpu]")
        || record.args().to_string().contains("[native_surface]")
}

fn should_emit(record: &Record<'_>) -> bool {
    let configured = configured_log_level();
    if configured >= record.level().to_level_filter() {
        return true;
    }

    // GPU initialization is an explicit troubleshooting surface. Keep its
    // ordered info checkpoints visible even when the development shell has a
    // broad RUST_LOG=warn setting; unrelated info/debug records still obey the
    // configured filter.
    record.level() == log::Level::Info && is_gpu_diagnostic(record)
}

fn configured_log_level() -> LevelFilter {
    match std::env::var("RUST_LOG")
        .ok()
        .as_deref()
        .map(str::trim)
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("trace") => LevelFilter::Trace,
        Some("debug") => LevelFilter::Debug,
        Some("warn") | Some("warning") => LevelFilter::Warn,
        Some("error") => LevelFilter::Error,
        Some("off") | Some("none") => LevelFilter::Off,
        _ => LevelFilter::Info,
    }
}

/// Install the process logger before asynchronous GPU initialization starts.
/// It is safe to call more than once (for example from a test harness or a
/// hot-reload path); an already-installed logger is intentionally preserved.
pub fn initialize_logging() {
    let level = configured_log_level();
    if log::set_logger(&STDERR_LOGGER).is_ok() {
        // Keep Info enabled at the facade level so `should_emit` can expose
        // GPU diagnostics under a broad RUST_LOG=warn setting.
        let facade_level = match level {
            LevelFilter::Trace => LevelFilter::Trace,
            LevelFilter::Debug => LevelFilter::Debug,
            _ => LevelFilter::Info,
        };
        log::set_max_level(facade_level);
        log::info!(target: "videx::diagnostics", "native stderr logger initialized at level={level:?}");
    } else if log::max_level() == LevelFilter::Off {
        // A logger may have been installed by an embedding host. Do not
        // replace it, but make sure our default does not accidentally leave
        // this process completely silent when the host did not set a level.
        log::set_max_level(level);
    }
}

pub fn initialize(app: &AppHandle) {
    initialize_logging();
    let _ = APP_HANDLE.set(app.clone());
    if let Ok(app_data_dir) = app.path().app_data_dir() {
        crash_handler::install_panic_hook(app_data_dir);
    }
}

pub fn report(
    level: &'static str,
    source: &'static str,
    code: &'static str,
    message: impl Into<String>,
) {
    let Some(app) = APP_HANDLE.get() else {
        return;
    };

    let timestamp_epoch_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let diagnostic = NativeDiagnostic {
        level,
        source,
        code,
        message: message.into(),
        timestamp_epoch_ms,
    };

    // Error delivery is event-driven and non-blocking from the caller's
    // perspective. Never write diagnostics to stderr from a render/audio path.
    let _ = app.emit(EVENT_NAME, diagnostic);
}

pub fn error(source: &'static str, code: &'static str, message: impl Into<String>) {
    report("error", source, code, message);
}

pub fn warning(source: &'static str, code: &'static str, message: impl Into<String>) {
    report("warning", source, code, message);
}

pub use warning as warn;

pub fn info(source: &'static str, code: &'static str, message: impl Into<String>) {
    report("info", source, code, message);
}
