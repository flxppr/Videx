/**
 * Persisted motion-tracking domain types.
 *
 * Samples are clip-relative and normalized to the source frame.  Keeping the
 * result independent of a particular preview resolution lets the evaluator
 * reuse it for any project canvas and makes model upgrades migratable.
 */
export const TRACKING_MODEL_VERSION = 1 as const;

export type TrackingMode = "face" | "object";
export type TrackingStatus = "complete" | "partial" | "failed";

export interface TrackingSample {
  /** Seconds relative to the source clip's trimmed start. */
  time: number;
  /** Normalized center point in the source frame. */
  x: number;
  y: number;
  /** Optional normalized bounding-box dimensions. */
  width?: number;
  height?: number;
  confidence: number;
  /** False means the target was lost at this timestamp. */
  valid: boolean;
}

export interface TrackingResult {
  id: string;
  version: typeof TRACKING_MODEL_VERSION;
  mode: TrackingMode;
  sourceClipId: string;
  sourceAssetId: string;
  sourceWidth?: number;
  sourceHeight?: number;
  duration: number;
  samples: TrackingSample[];
  status: TrackingStatus;
  /** Real backend identifier, never a UI/example data marker. */
  backend: "native-mediapipe-face" | "local-template-correlation";
  backendVersion: string;
  createdAt: number;
  /** Stable content fingerprint used to prevent duplicate results. */
  fingerprint: string;
  error?: string;
}

export interface TrackingAttachment {
  trackingId: string;
  sourceClipId: string;
  attachedAt: number;
  /** Authored x/y keyframes win when their time is within the merge epsilon. */
  conflictPolicy: "preserve-authored-keyframes";
  generatedKeyframeIds: string[];
}

