# Videx development progress

## Current phase

Phase 0 — audit and build system; Phase 1 — Windows development build; Phase 2 — controlled Videx rebrand and offline-first cleanup; Phase 3 — Functional Core Editor.

## Audit findings

- The repository already contains a substantial React/TypeScript + Tauri 2 editor rather than a blank shell.
- Existing native systems include wgpu preview/compositing, FFmpeg-backed thumbnail/audio decoding, CPAL audio, export commands, local Whisper caption commands, timeline stores/commands, project persistence/recovery, waveform workers, transitions, text effects, and extensive Vitest/Rust tests.
- The frontend baseline built successfully before feature changes. Vite reported existing large-chunk and dynamic-import warnings.
- The native baseline failed in `ffmpeg-sys-next` because Cargo was configured for `src-tauri/ffmpeg-static`, which did not contain FFmpeg development headers or libraries; the concrete failure was missing `libavutil/avutil.h`.
- Runtime FFmpeg/FFprobe sidecars are a separate, currently verified download path under `src-tauri/bin`.
- Some internal compatibility names remain intentionally Clypra-branded (`@clypra-studio/*`, CSS token names, native core crate names, and legacy `CLYPRA_*` environment contracts); first-party user-visible branding is now Videx.
- Remote catalogs, crash reporting, performance uploads, body-segmentation services, and cloud rendering are opt-in and have no hard-coded Clypra endpoints.

## Completed in this update

- Added a pinned vcpkg manifest for the required static FFmpeg libraries: avcodec, avdevice, avfilter, avformat, avutil, swresample, and swscale.
- Added Windows PowerShell provisioning plus a Node preflight that installs and validates the development headers/libraries under ignored `vcpkg_installed/x64-windows-static-md`; the static-md triplet keeps FFmpeg archives static while using the dynamic MSVC CRT required by prebuilt ONNX Runtime.
- Added a pinned official LLVM/libclang bootstrap for `bindgen`, with SHA-256 verification and Cargo `LIBCLANG_PATH` configuration.
- Kept runtime sidecars separate from development libraries.
- Updated Cargo configuration and Tauri dev/build preflight commands to use the reproducible FFmpeg development setup.
- Updated first-party package, Tauri, MSIX, Capacitor, document, favicon, title, export-extension, and user-facing UI branding from Clypra to Videx.
- Made remote catalogs, crash reporting, performance uploads, segmentation services, and cloud rendering unavailable by default unless explicit Videx environment configuration is supplied.
- Added `src-tauri/tauri.conf.json` updater configuration with an empty key and no endpoints so the local updater plugin initializes without enabling a network source.
- Replaced the disabled launch-screen “Templates / Soon” placeholder with a real local project-template picker backed by the existing `createProjectFromTemplate` flow; the picker supports five built-in presets, custom project names, and starter-track metadata.
- Removed the launch-screen no-op “See all” action rather than leaving a control that has no behavior.
- Connected the launch-screen “Open File” tile to the platform file dialog with a `.videx` filter and the existing project migration/load path; recent-project recovery copies continue to use their separate recovery behavior.
- Unified media-library and timeline file-drop importing through `importMediaPaths`, so both entry points share metadata extraction, poster/artwork generation, stream probing, preview remuxing, duplicate detection, and corrupt-media handling.
- Added explicit supported-extension validation so arbitrary dropped files are reported as unsupported instead of being silently classified as images.
- Fixed multi-file timeline drops to calculate each clip’s placement from the updated timeline end, preventing all dropped clips from overlapping at the first drop timestamp.
- Routed keyboard clip nudges through the existing `MoveClipCommand` and command journal instead of mutating timeline state directly; multi-selection nudges now commit as one undoable transaction and stop at neighboring clips.
- Added collision-aware nudge placement helpers that preserve rigid multi-selection spacing and keep clips within timeline bounds.
- Added a functional core timeline workflow regression covering add, move, trim, split, delete, add, six-level undo/redo, and `.videx` serialization/reopen of the resulting timeline.
- Promoted timeline clips to keyboard-focusable editor targets with explicit shortcut metadata plus clearer hover, selected, and focus-visible affordances.
- Made playback duration derive from the canonical timeline content end across the editor clock, native preview, and audio source sync, so trim/delete edits cannot leave a stale playhead or audio tail.
- Clamped and paused the shared playback clock immediately when a timeline edit shortens content below the current playhead.
- Finalized playhead scrubs with the latest pointer-derived target instead of a throttled, potentially stale clock sample.
- Wired persisted plain-text gradient stops into the existing Clypra text renderer's native linear-gradient configuration while preserving comma-containing CSS colors such as `rgba(...)` as solid fills.
- Added the first complete user-facing visual-keyframe workflow on top of the canonical `visualKeyframes` model: X/Y/width/height/rotation/opacity diamonds, current-playhead active states, update-on-existing-keyframe behavior, current-keyframe deletion, and property edits that update the active keyframe through the existing transform command.
- Improved the existing inline timeline keyframe lanes with active-marker styling, keyboard deletion, snap targets for clip edges/playhead/neighboring markers, and time-based paired-track retiming for position and size lanes.
- Fixed split behavior so visual keyframes remain clip-relative and are partitioned between the two resulting clips with boundary samples when a cut falls between keyframes.
- Added the first keyframe-driven text animation increment: Fade, Slide Up/Down/Left/Right, and Scale selections from the existing Animation tab now compile into editable canonical visual keyframes with clip-relative timing and existing easing behavior.
- Preserved authored non-preset visual tracks when text animation presets are regenerated, and kept legacy text animation clips compatible by skipping their procedural path only when the new keyframe-driven flag is present.
- Completed the first user-facing automatic caption workflow on top of the existing local Whisper command: generated cues now retain Whisper word timestamps on both the canonical caption track and native text clips, with clip-relative timing across trimmed timeline media.
- Made caption regeneration replace the existing caption material instead of appending duplicates, while preserving unrelated timeline clips and existing caption visual keyframes where cue identities match.
- Added a single history-backed caption/timeline snapshot command so generation, import, manual cues, text/timing edits, split, merge, delete, visibility, locking, and undo/redo keep the cue model and preview clips synchronized.
- Added offline caption style choices (Clean, Bold, Karaoke, Highlighted word, Minimal cinematic) using the existing text/template renderer and persisted karaoke colors/current-word evaluation using actual Whisper word timestamps.
- Added caption cue start/end editing, split-at-playhead, merge-with-next, delete, text editing, visibility/lock controls, stable cue-to-clip IDs, and project round-trip coverage for words, styles, overrides, and visual keyframes.
- Added an isolated ElevenLabs voiceover workflow in the existing Audio tab: local API-key/voice/model settings, voice loading, text input, cancellable progress/error states, audio preview, and direct timeline insertion.
- Persisted generated MP3s through the existing platform recording path as ordinary audio `MediaAsset`/`Clip` records, with deterministic duplicate prevention and generated provenance that survives `.videx` serialization/reopen without storing credentials in the project.
- Added `GeneratedAudioCommand` to the existing command journal so generated asset and timeline clip creation undo/redo together; existing timeline deletion and editing behavior remains applicable to the resulting normal audio clip.
- Added ElevenLabs Voice Isolation for selected audio/video clips through a dedicated multipart service using the official `/v1/audio-isolation` endpoint, with local source reads, file-size/duration validation, cancellation, progress, actionable API/network errors, retry, preview, and local generated-file persistence.
- Added non-destructive isolated-audio choices: keep the original and add a clean clip, or replace selected clip audio with a reversible isolated derivative while preserving the original asset and exact undo/redo state.
- Persisted isolated-result provenance (source asset, source clip, trim range, operation fingerprint) through the existing media-asset serializer and prevented repeat API generation for the same source clip/range; API credentials remain local settings and are excluded from `.videx` payloads.
- Added the first Face/Object Tracking milestone on top of the existing native AI and timeline foundations: versioned normalized tracking samples, confidence/lost-target handling, deterministic result fingerprints, native MediaPipe/ONNX face analysis, and local template-correlation analysis for a user-seeded visible object.
- Added a user-facing Tracking properties section with Track Face/Track Object, frame-analysis progress, cancellation, model download recovery, saved-result selection, duplicate prevention, and clear/remove actions. The preview now shows an editor-only tracked-target marker without contaminating export frames.
- Added reversible text attachment through the canonical `visualKeyframes` system. Generated X/Y keys are clip-relative, authored keys win on near-time conflicts, detach removes only generated keys, and a single history command keeps project tracking data plus target keyframes atomic for undo/redo.
- Persisted tracking data and attachment metadata through the existing TypeScript/Rust `.videx` serializer with model/backend version and source clip/asset provenance. The native command accepts compact quantized frame payloads while preserving its legacy float contract.

- Added automatic lyric synchronization (Captions tab → Lyric Sync): paste lyrics or load a `.txt`/`.lrc`, pick the song clip, and Videx listens with the local Whisper model, aligns the creator's own lyric text to the vocals at the character level (robust to Whisper sub-word tokens, misheard words, intro chatter, skipped lines and repeated choruses), and interpolates any unheard words between their neighbours. Section labels such as `[Chorus]` are skipped.
- Timed LRC lyrics (multi-stamp lines, `[offset:]`, enhanced `<mm:ss.xx>` word tags) are placed directly without Whisper; caption/lyric clips can be exported back to LRC (enhanced when word timing exists).
- Synced lines become standard caption cues + styled text clips with per-word timing (karaoke highlight styles work), mapped through the song clip's timeline position and trim, and committed through the same single undoable `CaptionTimelineSnapshotCommand` path as auto-captions (shared `commitCaptionArtifacts` helper).
- `generate_auto_captions` accepts an optional `initialPrompt`; lyric sync passes the first ~120 lyric words to bias Whisper toward the right vocabulary (toggleable). Existing callers are unchanged.
- Updated the stale `Clip.test.tsx` keyboard-nudge test to assert the command-backed `MoveClipCommand` path introduced earlier instead of the removed direct `updateClip` call.

## Tests and build results

- `npm install --ignore-scripts --no-audit --no-fund` — passed.
- `npm run build` — passed; existing Vite large-chunk and dynamic-import warnings remain.
- Baseline `cargo check --manifest-path src-tauri/Cargo.toml` — failed before this fix because FFmpeg headers were missing.
- `npm run setup:ffmpeg` — passed; provisioned the pinned `x64-windows-static-md` FFmpeg development tree and LLVM/libclang.
- `npm run ensure:ffmpeg` and `npm run ensure:sidecars` — passed.
- `cargo check --manifest-path src-tauri/Cargo.toml` — passed; only the existing future-incompatibility warning for `block` remains.
- `cargo build --manifest-path src-tauri/Cargo.toml --no-default-features` — passed, including the final MSVC link.
- `npm test` — passed: 363 test files, 3,163 tests. jsdom media API warnings remain noisy but non-fatal.
- `npm run verify:msix` — passed.
- `npm run tauri dev` — passed smoke launch: Vite started, preflight passed, and a responsive `Videx` window launched. The dev process was then stopped cleanly.
- `npm run typecheck` — passed after the template-picker change.
- Focused template/project tests — passed: 2 files, 9 tests.
- `npm run build` — passed after the launch-screen template and project-file flow changes; existing Vite warnings remain.
- Core media/timeline focused tests — passed: 4 files, 36 tests.
- `npm run typecheck` and `npm run build` — passed after the importer consolidation; existing Vite warnings remain.
- Focused timeline/history tests — passed: 9 files, 73 tests, including nudge placement, drag/drop, split, trim, transition cleanup, and the functional core workflow round-trip.
- `npm run typecheck` — passed after command-backed keyboard nudges and the workflow regression.
- `npm run build` — passed after the Functional Core Editor timeline slice; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after the Functional Core Editor timeline slice.
- Focused timeline interaction tests after the focus/affordance polish — passed: 3 files, 24 tests.
- `npm run typecheck` and `npm run build` — passed after the timeline focus/affordance polish; existing Vite warnings remain.
- `git diff --check` — passed after the timeline focus/affordance polish.
- Focused playback/audio/text regression tests — passed: 10 files, 81 tests, covering clock shrink-at-boundary, transport authority, playhead interaction, browser audio boundary reconciliation, seeking, text evaluation, gradient renderer configuration, and serialization.
- `npm run typecheck` — passed after playback duration and text-gradient changes.
- `npm run build` — passed after playback duration and text-gradient changes; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after playback synchronization and first typography/effects increment.
- `npm run tauri dev` — passed native smoke launch after the preview/audio bridge changes; FFmpeg/sidecar preflight and Rust dev build completed, and the app reached `videx.exe` before the smoke process was stopped cleanly.
- Focused visual-keyframe tests — passed: 4 files, 43 tests, covering create/update/delete, linear and eased interpolation, retiming/snapping, command undo/redo, clip movement, trimming, split partitioning, timeline markers, and save/reopen persistence.
- `npm run typecheck` — passed after the visual-keyframe workflow changes.
- `npm run build` — passed after the visual-keyframe workflow changes; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after the visual-keyframe workflow changes.
- Focused cinematic text tests — passed: 4 files, 27 tests, covering text preset compilation, easing/anchor behavior, authored-track preservation, existing motion preset behavior, preview evaluation without double-applying animation, and generated-track save/reopen persistence.
- `npm run typecheck` — passed after the first keyframe-driven text animation increment.
- `npm run build` — passed after the first keyframe-driven text animation increment; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after the first keyframe-driven text animation increment.
- Caption-focused regression tests — passed: 13 files, 135 tests, covering Whisper artifact mapping, word timestamps, cue/history edits, regeneration replacement, karaoke evaluation, style presets, caption-track persistence, save/reopen, native run payloads, and existing caption renderer behavior.
- `npm run typecheck` — passed after the automatic caption workflow.
- `npm run build` — passed after the automatic caption workflow; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after the automatic caption workflow.
- Focused ElevenLabs/TTS regression tests — passed: 2 files, 6 tests, covering request/error handling, voice loading, generated byte persistence, duplicate prevention, asset/clip command undo/redo, and generated provenance save/reopen round-trip.
- `npm run typecheck` — passed after the ElevenLabs TTS workflow.
- `npm run build` — passed after the ElevenLabs TTS workflow; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after the ElevenLabs TTS workflow.
- Focused ElevenLabs Voice Isolation tests — passed: 2 files, 8 tests, covering multipart request construction, successful isolation bytes, actionable API errors, empty input, generated derivative metadata, duplicate prevention, read/upload/save/probe workflow, non-destructive replacement, undo/redo, persistence, provenance, and credential exclusion.
- `npm run typecheck` — passed after the ElevenLabs Voice Isolation workflow.
- `npm run build` — passed after the ElevenLabs Voice Isolation workflow; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after the ElevenLabs Voice Isolation workflow.
- Focused tracking regression tests — passed: 7 tests covering native request construction, local object analysis, interpolation/lost-target behavior, authored-keyframe conflict policy, attach/detach, duplicate prevention, history undo, and project save/reopen round-trip.
- `npm run typecheck` — passed after the Face/Object Tracking milestone.
- `npm run build` — passed after the Face/Object Tracking milestone; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `cargo check --manifest-path src-tauri/Cargo.toml` — passed after the compact native tracking frame payload and project-schema additions; the existing `block` future-incompatibility warning remains.
- `git diff --check` — passed after the Face/Object Tracking milestone.
- Fixed the Properties Inspector runtime update loop introduced by the tracking UI: selectors now use stable empty tracking arrays when older projects have no tracking data, and the tracking preview overlay uses the same stable fallback.
- Added a focused PropertiesPanel regression covering selected-video mount, effect flushing, repeated selection, zero project/timeline mutations, and zero tracking analysis starts.
- Focused inspector/tracking tests — passed: 3 files, 11 tests.
- `npm run typecheck` — passed after the Properties Inspector loop fix.
- `cargo check --manifest-path src-tauri/Cargo.toml` — passed after the loop fix.
- `git diff --check` — passed after the loop fix.
- Native preview device-loss hardening: wgpu now records adapter/vendor/device/backend metadata, device-loss phase/reason/message, uncaptured errors, and the selected surface format/present/alpha capabilities.
- Native GPU initialization now requests bounded downlevel preview limits, negotiates optional NV12/16-bit features with retries, keeps DX12 first, and performs one session-scoped Vulkan fallback when DX12 device initialization fails.
- Native surface configuration now validates adapter/surface compatibility, checks device state before configuration, catches configuration panics with their original wgpu diagnostic, and guards surface reconfiguration/prewarm after device loss.
- Focused native diagnostic/status tests were added for device-loss phase tracking, failure propagation, adapter identity preservation, and surface panic diagnostics.
- `cargo check --manifest-path src-tauri/Cargo.toml` — passed after native preview device-loss hardening; the existing `block` future-incompatibility warning remains.
- `npm run typecheck` — passed after native preview device-loss hardening.
- `npm run build` — passed after native preview device-loss hardening; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed after native preview device-loss hardening.
- `npm run tauri dev` — native smoke launch reached a responsive `videx.exe` window after the hardening changes. Full surface/playback click-through was unavailable because the desktop automation bridge exposed no native app windows in this environment.
- Added ordered native GPU checkpoints so the next repro distinguishes device-request loss, LUT upload, compositor bind-group/sampler/pipeline creation, text pipeline creation, mask texture creation, native surface creation/capability discovery, and surface configuration. Device-loss callbacks are installed before any resource creation, and the first uncaptured wgpu error is retained with its phase.
- Added adapter driver/driver-info, supported feature/limit, negotiated feature/limit, and checkpoint diagnostics; compositor initialization now stops at the first failed checkpoint instead of continuing against a dead device.
- Added a native adapter smoke test checkpoint immediately after device initialization; `cargo test --lib wgpu_compositor::adapter_selector::tests --no-run` passed. Executing the Windows test binary remains blocked before test startup by the environment's `STATUS_ENTRYPOINT_NOT_FOUND (0xc0000139)` loader failure.
- `npm run typecheck`, `npm run build`, `cargo check --manifest-path src-tauri/Cargo.toml`, and `git diff --check` — passed after the ordered GPU lifecycle diagnostics.
- Playback quality selection now records the requested tier, probe outcome/policy, elapsed time, policy thresholds, computed tier, and downgrade reason in `[preview-diag][quality]` logs.
- Capability-probe decoder lookup/decode failures no longer masquerade as a measured `Proxy` capability and force `Quarter`; they preserve the requested playback tier. A completed slow probe still applies the existing measured downgrade, and probe timeouts retain the existing conservative policy.
- Added focused native quality-selection regression tests for measured downgrades, failed-probe preservation, and timeout behavior. `cargo check --manifest-path src-tauri/Cargo.toml`, `npm run typecheck`, `npm run build`, and `git diff --check` passed. The focused Rust test binary compiled but could not launch in this Windows environment because of `STATUS_ENTRYPOINT_NOT_FOUND (0xc0000139)`.

- Added DXGI interop contract diagnostics without changing sharing flags or import behavior: D3D11 options4/options5, Extended NV12 support, D3D11 shared-resource tier, D3D12 options4 compatibility tier, adapter LUID, complete D3D11 descriptor/flag comparison, NT-handle semantics, and pre/post-OpenSharedHandle device status.
- `cargo check --manifest-path src-tauri/Cargo.toml` and `git diff --check` — passed after the DXGI contract instrumentation. Runtime tier/descriptor values still require the user's DX12 repro log.
- DX12 zero-copy containment: `OpenSharedHandle` now queries `GetDeviceRemovedReason` at the failure boundary and classifies the known driver-removal case as `DeviceLost` before any resource wrapping or later wgpu work.
- A device-removal result now permanently fails DXGI zero-copy for the active session/process, logs that CPU-NV12 is the healthy-context transfer path, aborts the current frame, and guards compositor, upload, surface, asset, and present operations from reuse of the removed device. Playback quality selection and Vulkan behavior were unchanged.
- `cargo check --manifest-path src-tauri/Cargo.toml` — passed after DX12 zero-copy containment; the existing `block` future-incompatibility warning remains.
- `npm run typecheck` — passed.
- `npm run build` — passed; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed.
- A focused Rust `--no-run` test build was attempted, but the existing incremental target artifacts contained mismatched `ffmpeg_next` metadata (`E0460`/`E0463`); this did not affect the passing `cargo check` and no dependency or lockfile changes were made.
- Added a narrow DXGI preflight for the observed D3D11VA shape (`NV12` array + decoder bind + `SHARED_NTHANDLE`): it now rejects before `CreateSharedHandle`, logs the CPU-NV12 route, and leaves single-surface/unrelated shared-array imports eligible.
- Added focused Windows preflight unit tests for the rejected decoder-array shape and retained eligible shapes; `cargo test --lib wgpu_compositor::dxgi_import::tests --no-run` passed.
- `cargo check --manifest-path src-tauri/Cargo.toml`, `npm run typecheck`, `npm run build`, and `git diff --check` — passed after the DX12 array-resource preflight. The build retains existing Vite warnings.
- `npm run tauri dev` reached `videx.exe` on the AMD RX 7600 XT/DX12 path with device initialization and compositor checkpoints passing. Full media click-through was not available because the desktop automation surface exposed no native Videx window; a clip-loaded runtime log still needs manual verification.
- Fixed the playback-quality regression for the known DX12 NV12-array preflight path: hardware decode probes now distinguish DXGI zero-copy transport ineligibility from CPU-NV12 decode capability, so the CPU fallback preserves the requested `Full` tier and source resolution. Measured capability downgrades for other paths and the existing timeout policy remain unchanged.
- Added a focused regression covering `CpuNv12Fallback` preserving `QualityTier::Full` without a proxy/quarter downgrade. `cargo check --manifest-path src-tauri/Cargo.toml`, the focused Rust test binary compilation, `npm run typecheck`, `npm run build`, and `git diff --check` passed. Executing the focused Windows test binary remains blocked by the environment's `STATUS_ENTRYPOINT_NOT_FOUND (0xc0000139)` loader failure.
- Extended the existing canonical visual-keyframe workflow with marker selection on click and a right-click delete action in the inline timeline lane; deletion continues through `TransformClipCommand` so undo/redo remains on the existing history path.
- Added a top-level `#overlay-root` and shared stacking tiers. Context menus, shared modals, bottom sheets, and Radix tooltips now render above preview/canvas stacking contexts through the portal layer.
- Replaced the About/Settings funding card with a direct “Videx on GitHub” project link and removed legacy Clypra sponsorship, Patreon, Buy Me a Coffee, and funding configuration content. The issue-template contact links now point to the Videx repository.
- Focused verification passed: visual-keyframe editing tests and context-menu positioning/portal tests (14 tests), `npm run typecheck`, `npm run build`, and `git diff --check`. Build output retains existing Vite dynamic-import, `eval`, and large-chunk warnings.
- Manual Windows click-through of keyframe markers and menus remains outstanding in this environment because the Computer Use bridge reported that its trusted RPC service is not configured.
- Final overlay audit moved the remaining preview/editor dropdowns, timeline quality menu, scopes/audio picker, and full-screen dialog paths onto the same anchored `#overlay-root` layer; focused coverage now passes 17 tests.
- Core editing polish: timeline clip drag/trim interactions retain the existing RAF-coalesced gesture/history path, while snapping now includes canonical clip-relative keyframes and shows a distinct keyframe snap guide. Media library search/type filters, compact metadata badges, selection semantics, and an explicit local drag-and-drop import overlay were added; Home/End navigation now seeks through the shared transport clock. Focused timeline/media tests (17) passed, along with `npm run typecheck`, `npm run build`, and `git diff --check`.
- Transition editing now uses the existing `UpdateTransitionCommand`/`DeleteTransitionCommand` history path for inspector changes and resize commits, with rapid duration edits coalesced into one undo step. The Transitions browser now has local search and clear readiness/status feedback while preserving the existing placement engine.
- Video effect stacks now support non-destructive enable/disable, order controls, per-effect reset, and filter-intensity reset through the existing clip transform/history flow. The canonical evaluator maps disabled direct effects to zero intensity without removing them, so preview/export state stays derived from the same clip data.
- Audio property editing now preserves the last audible volume when muting/unmuting, adds volume automation at the shared current playhead instead of a midpoint placeholder, prevents duplicate nearby keyframes, and routes playback speed/reverse/freeze edits through the existing PropertiesPanel history handler.

- Privacy audit: removed automatic performance-log uploads, browser upload fallbacks, crash-report network transport, IndexedDB crash spooling, obsolete Rust upload commands, and the unused remote performance client. Session performance and crash diagnostics remain local-only and retain their existing error-handling call sites.
- Removed the obsolete performance-telemetry documentation/script, updated local-first network-boundary documentation, and removed the now-unused direct `flate2` dependency while preserving `reqwest` for explicit model downloads and local-device transfer.
- Remaining network paths are limited to explicit ElevenLabs TTS/Voice Isolation, optional catalog/asset APIs when configured, explicit Whisper/MediaPipe model downloads, optional updates, cloud export, and user-invoked local-device transfer; none receive diagnostics or core editor state automatically.

## Verification for this update

- Editor workflow polish: video-selected Properties now leads with transform and playback controls; caption styling can be broadcast to every caption clip; and the font picker is an overlay menu that previews each family in its own typeface.
- Added theme-aware inline Videx branding in the launch screen, settings, and editor top bar. Existing persisted settings storage continues to save theme/custom-theme choices locally.
- Added explicit top-bar Save and full-timeline Render actions using the existing verified project-save and export pipelines.
- Project reopen reliability: normalized media assets are now synchronized into both the runtime asset store and project metadata, decoder prewarm uses the effective hydrated payload, caption tracks are passed through the app open path, and standalone `.videx` export includes caption tracks and the main video track identity.
- Added a project-store regression covering asset synchronization after project load. Focused persistence/theme tests passed: 6 files, 27 tests.
- Caption styling clarification: the Properties toggle is now an explicit checkmark broadcast mode. When enabled, border/stroke, shadow, background, typography, color, and alignment edits propagate through the existing history transaction to every caption; caption text remains local. When disabled, only the selected caption changes, and the mode resets when switching captions.
- Caption/editor regression tests — passed: 4 files, 44 tests; `npm run typecheck` and `git diff --check` passed.
- Focused effects/editor tests — passed: 4 files, 12 tests covering transition command coalescing, effect stack controls, playhead-relative audio automation, current-volume automation defaults, and disabled-effect scene evaluation.
- Focused privacy diagnostics tests — passed: 3 files, 35 tests covering local crash envelopes/PII scrubbing/no-network behavior, local perf-log lifecycle, and local telemetry event routing.
- `cargo check --manifest-path src-tauri/Cargo.toml` — passed after removing the Rust performance-log upload surface; the existing `block` future-incompatibility warning remains.
- `npm run typecheck` — passed.
- `npm run build` — passed; existing Vite dynamic-import, `eval`, and large-chunk warnings remain.
- `git diff --check` — passed.

- Lyric sync: `src/features/lyrics` alignment/LRC tests (13) and `LyricsSyncPanel` component tests (4) passed; `npm run typecheck`, `npm run build`, and `cargo check --manifest-path src-tauri/Cargo.toml` passed. Repaired an incomplete `node_modules/@adobe/css-tools` install (missing `dist/esm`) that prevented every jsdom test file from loading; the lockfile is unchanged.
- Lyric sync has not yet been click-tested in the native Tauri window against a real song; Whisper accuracy on sung vocals over loud backing tracks is the main practical limit (larger models or voice isolation help).

## Known issues

- The first-party rename is staged rather than a full internal namespace migration; legacy package/CSS/native identifiers remain where changing them would break compatibility contracts.
- A production updater signing key and endpoint are intentionally not configured; release updates remain disabled until Videx release infrastructure is chosen.
- The pinned vcpkg checkout, LLVM tool, and `vcpkg_installed` output are intentionally not committed; provisioning requires network access and installed MSVC/Windows SDK tooling.

## Next logical task

Continue with the next explicitly requested creator feature on top of the verified editor, playback, keyframe, typography, caption, and ElevenLabs voiceover foundations. Unrelated AI integrations remain intentionally out of scope for this increment.

## 2026-12-10 — backlog committed

- The uncommitted backlog was split into 14 commits on branch `videx-backlog` (build toolchain, funding removal, local-only diagnostics, GPU hardening, audio transport fades, motion tracking, ElevenLabs, lyric sync/captions, keyframes, overlay layer, effects/transitions/audio, timeline/media polish, templates/save/reopen, Clypra→Videx rebrand), followed by README and progress-log commits. Files that mixed several features went into the commit of their main change, so only the final state is verified, not each intermediate commit.
- `captions.rs`: the Whisper prompt NUL strip used a raw NUL byte in source; it is now the `'\0'` escape (same behaviour).
- `npm run build` (typecheck + Vite) and `cargo check --manifest-path src-tauri/Cargo.toml` passed on the final state; existing Vite chunk-size and `block` future-incompatibility warnings remain.
- Not committed on purpose: the local 82 MB `ffmpeg`/`ffprobe` Windows sidecar binaries in `src-tauri/bin` (the repo tracks small stub scripts there).
- Known risk: the ElevenLabs API key is persisted in plain text in local app settings (localStorage).
