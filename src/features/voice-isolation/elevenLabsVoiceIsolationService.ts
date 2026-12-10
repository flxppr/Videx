import { ELEVENLABS_API_BASE } from "@/features/tts/elevenLabsTtsService";

export const VOICE_ISOLATION_MAX_BYTES = 500 * 1024 * 1024;
export const VOICE_ISOLATION_MAX_DURATION_SECONDS = 60 * 60;

export interface VoiceIsolationProgress {
  stage: "reading" | "uploading" | "processing" | "complete";
  progress: number;
}

export interface IsolateVoiceOptions {
  apiKey: string;
  sourceBytes: Uint8Array;
  fileName: string;
  mimeType?: string;
  signal?: AbortSignal;
  onProgress?: (progress: VoiceIsolationProgress) => void;
}

export interface IsolatedSpeech {
  bytes: Uint8Array;
  mimeType: string;
  extension: "mp3" | "wav";
}

function requireValue(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${label} is required.`);
  return trimmed;
}

function errorMessageForStatus(status: number): string {
  if (status === 401 || status === 403) return "ElevenLabs rejected the API key. Check the key in the Audio settings.";
  if (status === 413) return "This media is too large for Voice Isolation. Use a file under 500 MB.";
  if (status === 422) return "ElevenLabs could not process this media. Check that it contains a supported audio/video stream.";
  if (status === 429) return "ElevenLabs rate limit reached. Wait a moment and retry.";
  if (status >= 500) return "ElevenLabs is temporarily unavailable. Retry in a moment.";
  return `ElevenLabs could not isolate this voice (HTTP ${status}).`;
}

async function readApiError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: { message?: string } | string; message?: string };
    const detail = body?.detail;
    if (typeof detail === "string") return detail;
    if (detail?.message) return detail.message;
    if (body?.message) return body.message;
  } catch {
    // Fall back to an actionable status-specific message.
  }
  return errorMessageForStatus(response.status);
}

function extensionForResponse(mimeType: string | null): "mp3" | "wav" {
  return mimeType?.toLowerCase().includes("wav") ? "wav" : "mp3";
}

/** Dedicated network adapter for the official ElevenLabs Voice Isolator API. */
export async function isolateVoice({
  apiKey,
  sourceBytes,
  fileName,
  mimeType = "application/octet-stream",
  signal,
  onProgress,
}: IsolateVoiceOptions): Promise<IsolatedSpeech> {
  const key = requireValue(apiKey, "API key");
  const name = requireValue(fileName, "Source file name");
  if (sourceBytes.byteLength === 0) throw new Error("The selected media file is empty.");
  if (sourceBytes.byteLength > VOICE_ISOLATION_MAX_BYTES) {
    throw new Error("This media is too large for Voice Isolation. Use a file under 500 MB.");
  }

  const form = new FormData();
  form.append("audio", new Blob([sourceBytes], { type: mimeType }), name);
  form.append("file_format", "other");

  onProgress?.({ stage: "uploading", progress: 0.2 });
  let response: Response;
  try {
    response = await fetch(`${ELEVENLABS_API_BASE}/v1/audio-isolation`, {
      method: "POST",
      headers: { "xi-api-key": key, Accept: "audio/mpeg" },
      body: form,
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error("Could not reach ElevenLabs. Check your network connection and retry.");
  }

  if (!response.ok) throw new Error(await readApiError(response));
  onProgress?.({ stage: "processing", progress: 0.75 });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error("ElevenLabs returned an empty isolated-audio file.");
  onProgress?.({ stage: "complete", progress: 1 });
  const responseMimeType = response.headers.get("content-type") || "audio/mpeg";
  return { bytes, mimeType: responseMimeType, extension: extensionForResponse(responseMimeType) };
}
