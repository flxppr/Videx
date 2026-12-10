import type { BodySegmentationRuntime, BodySegmentationRuntimeConfig } from "./types";
import { getApiHeaders, getApiBaseUrl } from "@/lib/api";

const API_BASE = getApiBaseUrl();

const DEFAULT_CONFIG: BodySegmentationRuntimeConfig = {
  // Heuristic segmentation is deterministic and fully local. The MediaPipe
  // runtime remains available when a user explicitly configures local model
  // assets or an optional Videx catalog endpoint.
  runtime: "heuristic",
  modelUrl: "",
  runtimeScriptUrl: "",
  wasmBaseUrl: "",
  minConfidence: 0.5,
  requestTimeoutMs: 8000,
  cacheMaxEntries: 128,
};

let configPromise: Promise<BodySegmentationRuntimeConfig> | null = null;

function getEnvValue(key: string): string | undefined {
  return (import.meta.env[key] as string | undefined) || undefined;
}

function normalizeRuntime(value: unknown): BodySegmentationRuntime | null {
  return value === "heuristic" || value === "onnx" || value === "mediapipe" ? value : null;
}

function envOverrides(): Partial<BodySegmentationRuntimeConfig> {
  const runtime = normalizeRuntime(getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_RUNTIME"));

  return {
    ...(runtime ? { runtime } : {}),
    ...(getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_MODEL_URL") ? { modelUrl: getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_MODEL_URL") } : {}),
    ...(getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_RUNTIME_SCRIPT_URL") ? { runtimeScriptUrl: getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_RUNTIME_SCRIPT_URL") } : {}),
    ...(getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_WASM_BASE_URL") ? { wasmBaseUrl: getEnvValue("VITE_VIDEX_BODY_SEGMENTATION_WASM_BASE_URL") } : {}),
  };
}

async function fetchRemoteConfig(): Promise<BodySegmentationRuntimeConfig> {
  if (!API_BASE) return DEFAULT_CONFIG;

  const response = await fetch(`${API_BASE}/body-effects/segmentation-config`, {
    cache: "reload",
    headers: getApiHeaders(),
  });

  if (!response.ok) {
    throw new Error(`Failed to load body segmentation config: ${response.statusText}`);
  }

  const config = (await response.json()) as Partial<BodySegmentationRuntimeConfig>;
  const runtime = normalizeRuntime(config.runtime) || DEFAULT_CONFIG.runtime;

  return {
    runtime,
    modelUrl: config.modelUrl || DEFAULT_CONFIG.modelUrl,
    runtimeScriptUrl: config.runtimeScriptUrl || DEFAULT_CONFIG.runtimeScriptUrl,
    wasmBaseUrl: config.wasmBaseUrl || DEFAULT_CONFIG.wasmBaseUrl,
    minConfidence: config.minConfidence ?? DEFAULT_CONFIG.minConfidence,
    requestTimeoutMs: config.requestTimeoutMs ?? DEFAULT_CONFIG.requestTimeoutMs,
    cacheMaxEntries: config.cacheMaxEntries ?? DEFAULT_CONFIG.cacheMaxEntries,
  };
}

export async function getBodySegmentationConfig(): Promise<BodySegmentationRuntimeConfig> {
  if (!configPromise) {
    configPromise = fetchRemoteConfig()
      .catch((error) => {
        console.warn("[BodySegmentation] Falling back to local heuristic runtime config:", error);
        return DEFAULT_CONFIG;
      })
      .then((remoteConfig) => ({
        ...DEFAULT_CONFIG,
        ...remoteConfig,
        ...envOverrides(),
      }));
  }

  return configPromise;
}
