import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CrashReportingService,
  scrubPII,
} from "../CrashReportingService";
import { lifecycleMonitor } from "@/core/monitoring/LifecycleMonitor";

describe("CrashReportingService local diagnostics", () => {
  let service: CrashReportingService;

  beforeEach(() => {
    service = new CrashReportingService();
    vi.restoreAllMocks();
  });

  describe("PII and Secret Redaction (scrubPII)", () => {
    it("redacts Windows user directory paths", () => {
      const input = "Error in C:\\Users\\JohnDoe\\AppData\\Local\\Videx\\logs\\app.log";
      const scrubbed = scrubPII(input);
      expect(scrubbed).not.toContain("JohnDoe");
      expect(scrubbed).toContain("C:\\Users\\[REDACTED]\\AppData\\Local\\Videx\\logs\\app.log");
    });

    it("redacts macOS user directory paths", () => {
      const input = "Failed to load /Users/alice/Movies/Project1/raw.mp4";
      const scrubbed = scrubPII(input);
      expect(scrubbed).not.toContain("alice");
      expect(scrubbed).toContain("/Users/[REDACTED]/Movies/Project1/raw.mp4");
    });

    it("redacts Linux user directory paths", () => {
      const input = "File not found: /home/bob/.config/clypra/state.json";
      const scrubbed = scrubPII(input);
      expect(scrubbed).not.toContain("bob");
      expect(scrubbed).toContain("/home/[REDACTED]/.config/clypra/state.json");
    });

    it("redacts API keys and authorization tokens", () => {
      const input = "Failed with api_key=secret_123456789 and Bearer abcdef123456";
      const scrubbed = scrubPII(input);
      expect(scrubbed).not.toContain("secret_123456789");
      expect(scrubbed).not.toContain("abcdef123456");
      expect(scrubbed).toContain("[REDACTED_SECRET]");
    });
  });

  describe("Crash Envelope Creation", () => {
    it("creates a standardized local envelope with system specs, breadcrumbs, and sanitized error", () => {
      lifecycleMonitor.record("APP_STARTUP");
      lifecycleMonitor.record("PROJECT_LOAD_START", { projectId: "proj-1" });

      const rawError = new Error("Direct3D 12 Device Lost at C:\\Users\\Developer\\src\\render.ts:50");
      const envelope = service.createEnvelope({
        crashType: "WEBGL_LOST",
        error: rawError,
        subsystem: "Preview Engine",
        activeProjectId: "proj-1",
      });

      expect(envelope.schemaVersion).toBe(1);
      expect(envelope.id).toMatch(/^local-diagnostic-/);
      expect(envelope.crashType).toBe("WEBGL_LOST");
      expect(envelope.subsystem).toBe("Preview Engine");
      expect(envelope.error.name).toBe("Error");
      expect(envelope.error.message).not.toContain("Developer");
      expect(envelope.error.message).toContain("C:\\Users\\[REDACTED]");
      expect(envelope.system).toBeDefined();
      expect(envelope.system.os).toBeDefined();
      expect(envelope.breadcrumbs.length).toBeGreaterThanOrEqual(2);
      expect(envelope.app.activeProjectId).toBe("proj-1");
    });
  });

  describe("Local diagnostics and deduplication", () => {
    it("records locally and never sends an envelope over the network", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;
      service.setTelemetryEnabled(true);
      service.setEndpointOverride("https://example.invalid/ignored");

      const envelope = await service.reportCrash({
        crashType: "JS_UNCAUGHT",
        error: "Uncaught ReferenceError: window is not defined",
      });

      expect(envelope).toBeDefined();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(service.getRecentDiagnostics()).toContain(envelope);
      expect(service.isTelemetryEnabled()).toBe(true);
    });

    it("deduplicates identical errors occurring within deduplication window", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;

      await service.reportCrash({
        crashType: "JS_UNCAUGHT",
        error: "Repeated error message",
      });

      // Second immediate call with same error should be deduplicated
      await service.reportCrash({
        crashType: "JS_UNCAUGHT",
        error: "Repeated error message",
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(service.getRecentDiagnostics()).toHaveLength(1);
    });

    it("keeps local diagnostics available when the legacy toggle is disabled", async () => {
      const fetchMock = vi.fn();
      globalThis.fetch = fetchMock;

      service.setTelemetryEnabled(false);
      const result = await service.reportCrash({
        crashType: "SUBSYSTEM_ERROR",
        error: "Should remain local",
      });

      expect(result).toBeDefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("does not expose a remote upload queue", async () => {
      await expect(service.flushOfflineQueue()).resolves.toBe(0);
    });
  });
});
