export const ELEVENLABS_API_BASE = "https://api.elevenlabs.io";
export const DEFAULT_ELEVENLABS_MODEL = "eleven_multilingual_v2";

export interface ElevenLabsVoice {
  voice_id: string;
  name: string;
  category?: string;
  labels?: Record<string, string>;
}

export interface TtsProgress {
  stage: "requesting" | "receiving" | "complete";
  progress: number;
}

export interface SynthesizeSpeechOptions {
  apiKey: string;
  voiceId: string;
  text: string;
  modelId?: string;
  signal?: AbortSignal;
  onProgress?: (progress: TtsProgress) => void;
}

export interface SynthesizedSpeech {
  bytes: Uint8Array;
  mimeType: "audio/mpeg";
  extension: "mp3";
}

function requireValue(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${label} is required.`);
  return trimmed;
}

async function readApiError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: { message?: string } | string };
    const detail = body?.detail;
    if (typeof detail === "string") return detail;
    if (detail?.message) return detail.message;
  } catch {
    // Some API/network failures return non-JSON bodies.
  }
  return `ElevenLabs request failed (${response.status}).`;
}

/** Network-only ElevenLabs adapter. File persistence and timeline commits live elsewhere. */
export async function synthesizeSpeech({
  apiKey,
  voiceId,
  text,
  modelId = DEFAULT_ELEVENLABS_MODEL,
  signal,
  onProgress,
}: SynthesizeSpeechOptions): Promise<SynthesizedSpeech> {
  const key = requireValue(apiKey, "API key");
  const voice = requireValue(voiceId, "Voice ID");
  const content = requireValue(text, "Text");
  const model = requireValue(modelId, "Model");

  onProgress?.({ stage: "requesting", progress: 0.1 });
  const response = await fetch(
    `${ELEVENLABS_API_BASE}/v1/text-to-speech/${encodeURIComponent(voice)}`,
    {
      method: "POST",
      headers: {
        "xi-api-key": key,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({ text: content, model_id: model }),
      signal,
    },
  );

  if (!response.ok) throw new Error(await readApiError(response));
  onProgress?.({ stage: "receiving", progress: 0.75 });
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error("ElevenLabs returned an empty audio file.");
  onProgress?.({ stage: "complete", progress: 1 });
  return { bytes, mimeType: "audio/mpeg", extension: "mp3" };
}

export async function listElevenLabsVoices(apiKey: string): Promise<ElevenLabsVoice[]> {
  const key = requireValue(apiKey, "API key");
  const response = await fetch(`${ELEVENLABS_API_BASE}/v2/voices`, {
    headers: { "xi-api-key": key, Accept: "application/json" },
  });
  if (!response.ok) throw new Error(await readApiError(response));
  const payload = (await response.json()) as { voices?: ElevenLabsVoice[] };
  return Array.isArray(payload.voices) ? payload.voices : [];
}
