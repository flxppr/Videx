# Local diagnostics and network boundaries

Videx keeps the editor's project, media, timeline, preview, and export workflows local. Runtime performance diagnostics are written to the app's local diagnostic directory for development and troubleshooting. Crash and native error diagnostics are logged locally; Videx does not automatically upload them.

The core editor does not send project names, project files, media paths, media contents, thumbnails, captions, user-entered text, editing history, or device identifiers over the network.

## Legitimate network requests

- Optional catalog and asset requests for transitions, filters, stickers, audio, text effects, and templates. These are feature-level requests and require an explicitly configured `VITE_API_BASE_URL`; there is no default catalog endpoint.
- Local Whisper and MediaPipe model downloads, only when the user explicitly starts a model download from Settings or Tracking. The bundled/local pipeline is used after the model is available.
- ElevenLabs text-to-speech and voice-isolation requests, only after the user enters credentials and explicitly starts generation. These services are isolated from the editor's diagnostics and do not receive project telemetry.
- Optional local-device transfer requests for the transfer feature. These use the user's local network and are not cloud telemetry.
- Optional software-update checks when an update source is configured by the distribution. Update traffic is not accompanied by editor telemetry.

Performance and crash diagnostics have no network transport. Configuring catalog or AI service settings cannot enable diagnostic uploads.
