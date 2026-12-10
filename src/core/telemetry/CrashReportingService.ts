/**
 * Local-only crash and runtime diagnostic recorder.
 *
 * Diagnostics are sanitized and retained in memory for the current session.
 * They are intentionally never uploaded, queued for upload, or persisted to
 * an external service. The public compatibility methods remain so existing
 * error boundaries can continue to use the same local diagnostic API.
 */

import { generateId } from "@/lib/utils/id";
import { lifecycleMonitor, type LifecycleEvent } from "@/core/monitoring/LifecycleMonitor";

export type CrashType =
  | "RUST_PANIC"
  | "JS_UNCAUGHT"
  | "UNHANDLED_PROMISE"
  | "WEBGL_LOST"
  | "GPU_INIT_FAILURE"
  | "AUDIO_DEVICE_LOST"
  | "EXPORT_FAILURE"
  | "SUBSYSTEM_ERROR";

export interface SystemInfo {
  os: string;
  userAgent: string;
  screenResolution: string;
  devicePixelRatio: number;
  gpuRenderer?: string;
  language: string;
  memory?: {
    jsHeapSizeLimit?: number;
    totalJSHeapSize?: number;
    usedJSHeapSize?: number;
  };
}

export interface CrashErrorPayload {
  name: string;
  message: string;
  stack?: string;
  componentStack?: string;
  code?: string;
}

export interface CrashEnvelope {
  schemaVersion: 1;
  id: string;
  timestamp: string;
  timestampEpochMs: number;
  crashType: CrashType;
  subsystem?: string;
  error: CrashErrorPayload;
  system: SystemInfo;
  app: {
    version: string;
    buildMode: string;
    uptimeSeconds: number;
    activeProjectId?: string;
  };
  breadcrumbs: readonly LifecycleEvent[];
}

const USER_PATH_REGEXES = [
  /([A-Za-z]:\\Users\\[^\\]+)/gi,
  /(\/Users\/[^\/]+)/gi,
  /(\/home\/[^\/]+)/gi,
];

const SECRET_PATTERNS = [
  /((?:api[_-]?key|bearer|token|auth|password|secret)[=:\s]+)([A-Za-z0-9_\-.]{8,})/gi,
];

export function scrubPII(text: string): string {
  if (!text) return "";
  let result = text;

  for (const regex of USER_PATH_REGEXES) {
    result = result.replace(regex, (match) => {
      if (match.startsWith("/")) {
        const parts = match.split("/");
        return `/${parts[1]}/[REDACTED]`;
      }
      const parts = match.split("\\");
      return `${parts[0]}\\${parts[1]}\\[REDACTED]`;
    });
  }

  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, "$1[REDACTED_SECRET]");
  }

  return result;
}

const APP_START_TIME = Date.now();
const DEDUPLICATION_WINDOW_MS = 10_000;
const MAX_RECENT_DIAGNOSTICS = 50;

export class CrashReportingService {
  private readonly recentDiagnostics: CrashEnvelope[] = [];
  private readonly recentErrorHashes = new Map<string, number>();

  /** Local diagnostics are always available; this does not enable networking. */
  public setTelemetryEnabled(_enabled: boolean): void {
    // Kept for source compatibility with older callers. There is no remote
    // telemetry toggle because this service has no remote transport.
  }

  public isTelemetryEnabled(): boolean {
    return true;
  }

  /** Kept for source compatibility; endpoints are never used or stored. */
  public setEndpointOverride(_endpoint: string | null): void {
    // Intentionally ignored: crash diagnostics never leave the device.
  }

  public getRecentDiagnostics(): readonly CrashEnvelope[] {
    return this.recentDiagnostics;
  }

  public getSystemInfo(): SystemInfo {
    if (typeof window === "undefined") {
      return {
        os: "unknown",
        userAgent: "unknown",
        screenResolution: "0x0",
        devicePixelRatio: 1,
        language: "en",
      };
    }

    let gpuRenderer: string | undefined;
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (gl) {
        const debugInfo = (gl as WebGLRenderingContext).getExtension("WEBGL_debug_renderer_info");
        if (debugInfo) {
          gpuRenderer = (gl as WebGLRenderingContext).getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
        }
      }
    } catch {
      // A local GPU probe is best-effort and must not affect error handling.
    }

    let memory: SystemInfo["memory"] | undefined;
    if (typeof performance !== "undefined" && (performance as any).memory) {
      const mem = (performance as any).memory;
      memory = {
        jsHeapSizeLimit: mem.jsHeapSizeLimit,
        totalJSHeapSize: mem.totalJSHeapSize,
        usedJSHeapSize: mem.usedJSHeapSize,
      };
    }

    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
    const osName = ua.includes("Windows")
      ? "windows"
      : ua.includes("Mac")
        ? "macos"
        : ua.includes("Linux")
          ? "linux"
          : "web";

    return {
      os: osName,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
      screenResolution: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
      devicePixelRatio: window.devicePixelRatio || 1,
      language: typeof navigator !== "undefined" ? navigator.language : "en",
      gpuRenderer,
      memory,
    };
  }

  public createEnvelope(params: {
    crashType: CrashType;
    error: Error | string | { name?: string; message: string; stack?: string; code?: string };
    subsystem?: string;
    componentStack?: string;
    activeProjectId?: string;
  }): CrashEnvelope {
    const errorObj =
      typeof params.error === "string"
        ? { name: "Error", message: params.error, stack: undefined, code: undefined }
        : params.error instanceof Error
          ? { name: params.error.name, message: params.error.message, stack: params.error.stack, code: undefined }
          : {
              name: params.error.name || "Error",
              message: params.error.message,
              stack: params.error.stack,
              code: params.error.code,
            };

    const now = Date.now();
    return {
      schemaVersion: 1,
      id: generateId("local-diagnostic"),
      timestamp: new Date(now).toISOString(),
      timestampEpochMs: now,
      crashType: params.crashType,
      subsystem: params.subsystem,
      error: {
        name: scrubPII(errorObj.name),
        message: scrubPII(errorObj.message),
        stack: errorObj.stack ? scrubPII(errorObj.stack) : undefined,
        componentStack: params.componentStack ? scrubPII(params.componentStack) : undefined,
        code: errorObj.code,
      },
      system: this.getSystemInfo(),
      app: {
        version: "1.4.5",
        buildMode: import.meta.env.MODE || "production",
        uptimeSeconds: Math.floor((now - APP_START_TIME) / 1000),
        activeProjectId: params.activeProjectId,
      },
      breadcrumbs: lifecycleMonitor.getLog().slice(-50),
    };
  }

  /** Record a sanitized diagnostic locally. No network or persistent spool is used. */
  public async reportCrash(params: {
    crashType: CrashType;
    error: Error | string | { name?: string; message: string; stack?: string; code?: string };
    subsystem?: string;
    componentStack?: string;
    activeProjectId?: string;
  }): Promise<CrashEnvelope> {
    const envelope = this.createEnvelope(params);
    const dedupKey = `${envelope.crashType}:${envelope.error.message}:${envelope.subsystem || ""}`;
    const now = Date.now();
    const lastSeen = this.recentErrorHashes.get(dedupKey);
    if (lastSeen && now - lastSeen < DEDUPLICATION_WINDOW_MS) {
      return envelope;
    }

    this.recentErrorHashes.set(dedupKey, now);
    this.recentDiagnostics.push(envelope);
    if (this.recentDiagnostics.length > MAX_RECENT_DIAGNOSTICS) {
      this.recentDiagnostics.splice(0, this.recentDiagnostics.length - MAX_RECENT_DIAGNOSTICS);
    }
    console.error("[Videx local diagnostic]", envelope);
    return envelope;
  }

  /** Compatibility method: there is no remote queue to flush. */
  public async flushOfflineQueue(): Promise<number> {
    return 0;
  }
}

export const crashReporter = new CrashReportingService();
