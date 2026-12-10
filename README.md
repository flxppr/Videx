# Videx

Videx is a lightweight, offline-first Windows desktop video editor built with React, TypeScript, Tauri 2, Rust, FFmpeg, and wgpu. It keeps media local and focuses on a precise multitrack timeline, native preview, cinematic typography, and automatic lyric synchronization.

## What already exists

- Native Tauri/Rust media pipeline with FFmpeg-backed metadata, thumbnails, audio decoding, and export.
- Multitrack timeline with clip commands, trimming, splitting, snapping, zooming, undo/redo, and persistence/recovery.
- Native/wgpu preview paths, waveform workers, transitions, text/effect rendering, and local Whisper caption generation.
- Automatic lyric sync: paste lyrics (or load `.lrc`), and Videx aligns them to the song's vocals with local Whisper, producing timed, karaoke-ready lyric lines. LRC import/export included.
- Captions: correction tools, and a broadcast mode that applies a caption's styling to every caption at once.
- Visual keyframes: keyframe markers on the timeline (click to select, right-click to delete) and snapping to keyframes.
- Motion tracking: pick a tracking target in the inspector and see it on the preview.
- Effect stacks with per-effect enable/disable, ordering and reset; transition editing with undo; volume automation at the playhead.
- ElevenLabs voiceover (text-to-speech) and voice isolation, using your own ElevenLabs API key.
- Project templates, Save and Render buttons in the top bar, and a searchable, filterable media library.
- Local project storage and recovery. Remote catalogs are optional and disabled by default.

## Windows development setup

Prerequisites:

- Windows 11 x64
- Visual Studio with the MSVC toolchain and Windows SDK
- Node.js 20+ and npm
- Stable Rust (`x86_64-pc-windows-msvc`)

Install JavaScript dependencies and start the app:

```powershell
npm install
npm run tauri dev
```

The Tauri preflight provisions the pinned static FFmpeg development libraries through vcpkg and a pinned LLVM/libclang runtime for `bindgen`. Runtime `ffmpeg.exe` and `ffprobe.exe` sidecars remain separate from the development libraries.

Useful checks:

```powershell
npm run ensure:ffmpeg
npm run ensure:sidecars
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
npm test
```

## Offline-first behavior

Local import, timeline editing, playback, transcription, and export do not require an account or remote service. Optional remote catalogs can be configured with `VITE_API_BASE_URL`; there is no default endpoint. Performance diagnostics and crash diagnostics are always retained locally and are never uploaded automatically. ElevenLabs voiceover and voice isolation only contact ElevenLabs when you run them; the API key is kept in local app settings, never in `.videx` project files.

## Repository layout

- `src/` — React/TypeScript UI, timeline, stores, workers, rendering, and project logic.
- `src-tauri/` — Tauri commands, native preview/audio/media processing, and export.
- `crates/` — reusable native rendering/core crates.
- `scripts/` — Windows/Unix setup, sidecar validation, packaging, and checks.
- `PROGRESS.md` — current implementation status, test results, blockers, and next work.

## License

Videx is open source under the MIT License. FFmpeg dependencies are licensed according to their upstream licenses, including LGPL components where applicable.
