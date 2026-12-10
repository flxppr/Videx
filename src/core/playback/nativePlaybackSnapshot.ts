import type { NativeFrameRequest } from "@/lib/platform/nativeCore";

/**
 * A playback demand may use the retained native worker only after the worker
 * has installed the same structural graph as the demand.  Transform/time
 * changes keep the same key and remain live updates; a different key means
 * the decoder/resource set may have changed and must not be served by the
 * previous session while its replacement is still being installed.
 */
export function isNativePlaybackSnapshotReadyForDemand(
  demandKey: string,
  installedKey: string,
  updateInFlight: boolean,
): boolean {
  return (
    demandKey.length > 0 &&
    demandKey === installedKey &&
    !updateInFlight
  );
}

/**
 * Identity for the retained Rust render graph.
 *
 * The structural key decides "does the native worker need to restart".
 * It captures the hardware video stream decoding configuration, canvas
 * format, project revision, and transition graph.
 *
 * Overlay layers (text, stickers, and dynamic rasters) are composited on
 * top of decoded video frames and are driven dynamically per-frame via
 * NativePlaybackFrameDemand. They must NOT invalidate or restart the
 * persistent playback worker, as doing so purges the lookahead video queue
 * and causes cold decode freezes when clips enter or exit.
 */
export function buildNativePlaybackSnapshotKey(request: NativeFrameRequest): string {
  const project = request.project;

  return JSON.stringify({
    contractVersion: request.contractVersion,
    renderGraphVersion: request.renderGraphVersion,
    outputWidth: request.outputWidth,
    outputHeight: request.outputHeight,
    quality: request.quality,
    colorPolicy: request.colorPolicy,
    project: {
      schemaVersion: project.schemaVersion,
      frameRate: project.frameRate,
      canvasWidth: project.canvasWidth,
      canvasHeight: project.canvasHeight,
      clearColor: project.clearColor,
      videoLayers: project.videoLayers
        .filter((layer) => !layer.layerId?.endsWith(":subject-cutout"))
        .map((layer) => ({
          layerId: layer.layerId,
          assetId: layer.assetId,
          videoPath: layer.videoPath,
        })),
      transition: project.transition
        ? {
            outgoingLayer: project.transition.outgoingLayer,
            incomingLayer: project.transition.incomingLayer,
            transitionType: project.transition.transitionType,
          }
        : null,
    },
  });
}
