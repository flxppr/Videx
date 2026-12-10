import { invoke } from "@tauri-apps/api/core";
import { decodeFrame, isTauriRuntime } from "@/lib/platform/tauri";
import { generateId } from "@/lib/utils/id";
import type {
  TrackingMode,
  TrackingResult,
  TrackingSample,
  TrackingStatus,
} from "@/types";

export interface TrackingObjectPoint {
  x: number;
  y: number;
}

export interface TrackingAnalysisRequest {
  clipId: string;
  assetId: string;
  mediaPath: string;
  duration: number;
  mode: TrackingMode;
  sourceWidth?: number;
  sourceHeight?: number;
  objectPoint?: TrackingObjectPoint;
}

export interface TrackingAnalysisProgress {
  phase: "decoding" | "analyzing";
  progress: number;
  processedFrames: number;
  totalFrames: number;
}

export interface NativeFaceTrackingResult {
  timestamp_ms?: number;
  timestampMs?: number;
  bounding_box?: {
    x: number;
    y: number;
    width: number;
    height: number;
    confidence: number;
  } | null;
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
    confidence: number;
  } | null;
}

export interface TrackingAnalysisAdapter {
  decodeFrame(
    mediaPath: string,
    timeSecs: number,
    width: number,
    height: number,
  ): Promise<string>;
  runFaceTracking(
    clipId: string,
    modelName: string,
    frames: Array<{
      timestamp_ms: number;
      pixels_u8: number[];
      width: number;
      height: number;
    }>,
  ): Promise<NativeFaceTrackingResult[]>;
  cancelFaceTracking(clipId: string): Promise<void>;
}

const SAMPLE_WIDTH = 256;
const SAMPLE_HEIGHT = 256;
const MAX_FRAMES = 120;
const MIN_CONFIDENCE = 0.35;

const nativeAdapter: TrackingAnalysisAdapter = {
  decodeFrame,
  runFaceTracking: (clipId, modelName, frames) =>
    invoke<NativeFaceTrackingResult[]>("run_face_tracking", {
      clipId,
      modelName,
      frames,
    }),
  cancelFaceTracking: (clipId) =>
    invoke<void>("cancel_face_tracking", { clipId }),
};

function assertRuntime(): void {
  if (!isTauriRuntime()) {
    throw new Error("Tracking analysis is available in the native Videx app only.");
  }
}

function decodeRgbaDataUrl(dataUrl: string): Uint8ClampedArray {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("Native frame decoder returned an invalid image");
  const encoded = dataUrl.slice(comma + 1);
  const binary = atob(encoded);
  const bytes = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (bytes.length !== SAMPLE_WIDTH * SAMPLE_HEIGHT * 4) {
    throw new Error("Native frame decoder returned an unexpected frame size");
  }
  return bytes;
}

function rgbaToNchwBytes(rgba: Uint8ClampedArray): number[] {
  const planeSize = SAMPLE_WIDTH * SAMPLE_HEIGHT;
  const pixels = new Array<number>(planeSize * 3);
  for (let i = 0; i < planeSize; i++) {
    const offset = i * 4;
    pixels[i] = rgba[offset];
    pixels[planeSize + i] = rgba[offset + 1];
    pixels[planeSize * 2 + i] = rgba[offset + 2];
  }
  return pixels;
}

function frameTimes(duration: number): number[] {
  const safeDuration = Math.max(0, duration);
  const count = Math.max(2, Math.min(MAX_FRAMES, Math.ceil(safeDuration * 6) + 1));
  if (safeDuration === 0) return [0];
  return Array.from({ length: count }, (_, index) =>
    Math.min(safeDuration, (safeDuration * index) / (count - 1)),
  );
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function fingerprintSamples(samples: TrackingSample[]): string {
  // FNV-1a is deterministic, fast, and avoids storing a second large copy of
  // the analysis in the project just to deduplicate it.
  const input = samples
    .map((sample) =>
      [sample.time, sample.x, sample.y, sample.width ?? 0, sample.height ?? 0, sample.confidence, sample.valid ? 1 : 0]
        .map((value) => value.toFixed(5))
        .join(","),
    )
    .join(";");
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function buildResult(
  request: TrackingAnalysisRequest,
  samples: TrackingSample[],
  backend: TrackingResult["backend"],
  backendVersion: string,
  error?: string,
): TrackingResult {
  const validCount = samples.filter((sample) => sample.valid).length;
  const status: TrackingStatus =
    validCount === 0 ? "failed" : validCount === samples.length ? "complete" : "partial";
  return {
    id: generateId("tracking"),
    version: 1,
    mode: request.mode,
    sourceClipId: request.clipId,
    sourceAssetId: request.assetId,
    sourceWidth: request.sourceWidth,
    sourceHeight: request.sourceHeight,
    duration: Math.max(0, request.duration),
    samples,
    status,
    backend,
    backendVersion,
    createdAt: Date.now(),
    fingerprint: fingerprintSamples(samples),
    ...(error ? { error } : {}),
  };
}

function nativeResultsToSamples(
  times: number[],
  results: NativeFaceTrackingResult[],
): TrackingSample[] {
  const byTimestamp = new Map<number, NativeFaceTrackingResult>();
  for (const result of results) {
    const timestamp = result.timestamp_ms ?? result.timestampMs ?? 0;
    byTimestamp.set(Math.round(timestamp), result);
  }
  return times.map((time) => {
    const result = byTimestamp.get(Math.round(time * 1000));
    const box = result?.bounding_box ?? result?.boundingBox;
    if (!box || box.confidence < MIN_CONFIDENCE) {
      return { time, x: 0, y: 0, confidence: 0, valid: false };
    }
    return {
      time,
      x: clamp01(box.x + box.width / 2),
      y: clamp01(box.y + box.height / 2),
      width: clamp01(box.width),
      height: clamp01(box.height),
      confidence: clamp01(box.confidence),
      valid: true,
    };
  });
}

function grayAt(frame: Uint8ClampedArray, x: number, y: number): number {
  const offset = (y * SAMPLE_WIDTH + x) * 4;
  return frame[offset] * 0.299 + frame[offset + 1] * 0.587 + frame[offset + 2] * 0.114;
}

function patchDifference(
  template: number[],
  frame: Uint8ClampedArray,
  centerX: number,
  centerY: number,
  halfSize: number,
): number | null {
  let total = 0;
  let count = 0;
  let index = 0;
  for (let y = -halfSize; y <= halfSize; y += 2) {
    for (let x = -halfSize; x <= halfSize; x += 2) {
      const px = Math.round(centerX + x);
      const py = Math.round(centerY + y);
      if (px < 0 || py < 0 || px >= SAMPLE_WIDTH || py >= SAMPLE_HEIGHT) return null;
      total += Math.abs(template[index++] - grayAt(frame, px, py));
      count++;
    }
  }
  return count ? total / count : null;
}

function extractPatch(frame: Uint8ClampedArray, centerX: number, centerY: number, halfSize: number): number[] {
  const values: number[] = [];
  for (let y = -halfSize; y <= halfSize; y += 2) {
    for (let x = -halfSize; x <= halfSize; x += 2) {
      values.push(grayAt(frame, Math.round(centerX + x), Math.round(centerY + y)));
    }
  }
  return values;
}

/** Deterministic local template tracker for a user-specified visible object. */
function trackTemplate(
  times: number[],
  frames: Uint8ClampedArray[],
  point: TrackingObjectPoint,
): TrackingSample[] {
  const halfSize = 16;
  let centerX = Math.max(halfSize, Math.min(SAMPLE_WIDTH - halfSize - 1, clamp01(point.x) * (SAMPLE_WIDTH - 1)));
  let centerY = Math.max(halfSize, Math.min(SAMPLE_HEIGHT - halfSize - 1, clamp01(point.y) * (SAMPLE_HEIGHT - 1)));
  const first = frames[0];
  if (!first) return times.map((time) => ({ time, x: 0, y: 0, confidence: 0, valid: false }));
  const template = extractPatch(first, centerX, centerY, halfSize);
  return times.map((time, index) => {
    const frame = frames[index];
    if (!frame) return { time, x: 0, y: 0, confidence: 0, valid: false };
    let bestDifference = Number.POSITIVE_INFINITY;
    let bestX = centerX;
    let bestY = centerY;
    for (let y = Math.max(halfSize, centerY - 48); y <= Math.min(SAMPLE_HEIGHT - halfSize - 1, centerY + 48); y += 4) {
      for (let x = Math.max(halfSize, centerX - 48); x <= Math.min(SAMPLE_WIDTH - halfSize - 1, centerX + 48); x += 4) {
        const difference = patchDifference(template, frame, x, y, halfSize);
        if (difference !== null && difference < bestDifference) {
          bestDifference = difference;
          bestX = x;
          bestY = y;
        }
      }
    }
    const confidence = clamp01(1 - bestDifference / 96);
    const valid = Number.isFinite(bestDifference) && confidence >= 0.45;
    if (valid) {
      centerX = bestX;
      centerY = bestY;
    }
    return {
      time,
      x: centerX / (SAMPLE_WIDTH - 1),
      y: centerY / (SAMPLE_HEIGHT - 1),
      width: (halfSize * 2) / SAMPLE_WIDTH,
      height: (halfSize * 2) / SAMPLE_HEIGHT,
      confidence,
      valid,
    };
  });
}

export async function analyzeTracking(
  request: TrackingAnalysisRequest,
  options: {
    adapter?: TrackingAnalysisAdapter;
    signal?: AbortSignal;
    onProgress?: (progress: TrackingAnalysisProgress) => void;
  } = {},
): Promise<TrackingResult> {
  const adapter = options.adapter ?? nativeAdapter;
  if (!options.adapter) assertRuntime();
  const times = frameTimes(request.duration);
  const frames: Uint8ClampedArray[] = [];
  const nativeFrames: Array<{ timestamp_ms: number; pixels_u8: number[]; width: number; height: number }> = [];
  const abort = () => {
    void adapter.cancelFaceTracking(request.clipId).catch(() => undefined);
  };
  options.signal?.addEventListener("abort", abort, { once: true });
  try {
    for (let index = 0; index < times.length; index++) {
      if (options.signal?.aborted) throw new DOMException("Tracking cancelled", "AbortError");
      const dataUrl = await adapter.decodeFrame(request.mediaPath, times[index], SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const rgba = decodeRgbaDataUrl(dataUrl);
      frames.push(rgba);
      if (request.mode === "face") {
        nativeFrames.push({
          timestamp_ms: Math.round(times[index] * 1000),
          pixels_u8: rgbaToNchwBytes(rgba),
          width: SAMPLE_WIDTH,
          height: SAMPLE_HEIGHT,
        });
      }
      options.onProgress?.({ phase: "decoding", progress: ((index + 1) / times.length) * 0.65, processedFrames: index + 1, totalFrames: times.length });
    }
    if (request.mode === "face") {
      options.onProgress?.({ phase: "analyzing", progress: 0.7, processedFrames: 0, totalFrames: times.length });
      const results = await adapter.runFaceTracking(request.clipId, "face-detector-full-range", nativeFrames);
      options.onProgress?.({ phase: "analyzing", progress: 1, processedFrames: times.length, totalFrames: times.length });
      return buildResult(request, nativeResultsToSamples(times, results), "native-mediapipe-face", "mediapipe-onnx-v1");
    }
    const samples = trackTemplate(times, frames, request.objectPoint ?? { x: 0.5, y: 0.5 });
    options.onProgress?.({ phase: "analyzing", progress: 1, processedFrames: times.length, totalFrames: times.length });
    return buildResult(request, samples, "local-template-correlation", "template-correlation-v1");
  } finally {
    options.signal?.removeEventListener("abort", abort);
  }
}
