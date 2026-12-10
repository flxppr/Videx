import React, { useRef, useState, useCallback, useEffect } from "react";
import {
  Plus,
  Download,
  Upload,
  Trash2,
  Play,
  AlertCircle,
  Sparkles,
  Settings,
  Type,
  Wand2,
  Check,
  RotateCcw,
  Palette,
  Star,
  ChevronRight,
  LayoutTemplate,
  RefreshCw,
  Scissors,
  GitMerge,
  Eye,
  EyeOff,
  Lock,
  Unlock,
} from "lucide-react";
import { useTimelineStore } from "@/store/timelineStore";
import { useProjectStore } from "@/store/projectStore";
import { useHistoryStore } from "@/store/historyStore";
import { usePlaybackClock, useTransportControls } from "@/hooks/usePlaybackClock";
import { useCaptionStore } from "@/store/captionStore";
import { useUIStore } from "@/store/uiStore";
import { useEffectsStore } from "@/features/text-effects/store/effectsStore";
import { ClypraColorPicker } from "@clypra/ui-color-picker";
import { VidexSlider, VidexProgressBar } from "@/components/ui/primitives";
import { parseSubtitlesAsync } from "@/features/subtitles/parser";
import {
  getUnifiedCaptionTemplates,
  resolveCaptionPreview,
  BUILTIN_CAPTION_TEMPLATES,
} from "@/features/subtitles/captionStyles";
import {
  type CaptionPacingPreset,
} from "@/features/subtitles/segmentation";
import { captionArtifactsForMediaClips, type CaptionArtifact } from "@/features/subtitles/captionWorkflow";
import { LyricsSyncPanel } from "./LyricsSyncPanel";
import {
  type CaptionTrack,
  type CaptionCue,
  CAPTION_MODEL_VERSION,
  DEFAULT_CAPTION_STYLE,
  secondsToTicks,
  ticksToSeconds,
} from "@/types/captions";
import {
  AddCaptionTrackCommand,
  UpdateCaptionTrackCommand,
  CaptionTimelineSnapshotCommand,
} from "@/core/history/commands/CaptionCommands";
import { ApplyCaptionTrackStyleCommand } from "@/core/history/commands/CaptionTrackStyleCommand";
import { TextEffectsApi } from "@/features/text-effects/api/textEffectsApi";
import { useTemplateStore } from "@/features/text-templates/templateStore";
import type { TemplateDefinition } from "@/features/text-templates/types";
import { toast } from "@/lib/toast";
import {
  generateSrt,
  generateVtt,
  generateSrtFromClips,
  generateVttFromClips,
  formatSrtTimestamp,
} from "@/lib/captions/exportSidecar";
import { checkSafeZoneCompliance } from "@/lib/captions/safeZone";
import { countCaptionWordOccurrences, replaceCaptionWord } from "@/lib/captions/captionCorrections";
import { createTextClip } from "@/lib/text/textClip";
import type { TextClip, Clip } from "@/types";
import { invoke } from "@tauri-apps/api/core";
import { platform } from "@/core/platform";
import { generateId } from "@/lib/utils/id";
import type { TabProps } from "../types";


export type CaptionStylingTier = "templates" | "plain";

const FONT_OPTIONS = [
  "Inter Variable",
  "Outfit Variable",
  "Montserrat",
  "Roboto",
  "Impact",
  "Arial",
];


export const CaptionsTab: React.FC<TabProps> = () => {
  const {
    captionTracks,
    activeCaptionTrackId,
    clips,
    tracks,
    setActiveCaptionTrackId,
    ensureTrackForType,
  } = useTimelineStore();
  const { project } = useProjectStore();
  const { execute } = useHistoryStore();
  const { seek } = useTransportControls();
  const { time: playheadTime } = usePlaybackClock();
  const { captionSettings, karaokeOverlayEnabled, karaokeStyle, setKaraokeOverlayEnabled } = useCaptionStore();
  const { toggleSettingsModal } = useUIStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<string | null>(null);

  // Styling Tier state (Unified: Templates & Presets vs Custom Typography)
  const [stylingTier, setStylingTier] = useState<CaptionStylingTier>("templates");
  const [applyToAll, setApplyToAll] = useState(true);
  const [pacingPreset, setPacingPreset] = useState<CaptionPacingPreset>("standard");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [correctionFrom, setCorrectionFrom] = useState("");
  const [correctionTo, setCorrectionTo] = useState("");

  // Cloud Caption Templates state
  const [captionTemplates, setCaptionTemplates] = useState<TemplateDefinition[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);

  // Caption templates strictly from cloud API (empty if none published)
  // Built-ins keep the workflow useful offline. Cloud templates are optional
  // additions and never replace the local caption editor foundation.
  const unifiedTemplates = [
    ...BUILTIN_CAPTION_TEMPLATES,
    ...getUnifiedCaptionTemplates(captionTemplates).filter(
      (template) => !BUILTIN_CAPTION_TEMPLATES.some((builtin) => builtin.id === template.id),
    ),
  ];

  // Plain Text custom properties state
  const [fontFamily, setFontFamily] = useState("Outfit Variable");
  const [fontSize, setFontSize] = useState(34);
  const [fontWeight, setFontWeight] = useState<string | number>(700);
  const [uppercase, setUppercase] = useState(false);
  const [fillColor, setFillColor] = useState("#FFFFFF");
  const [hasStroke, setHasStroke] = useState(true);
  const [strokeColor, setStrokeColor] = useState("#000000");
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [hasShadow, setHasShadow] = useState(true);
  const [shadowColor, setShadowColor] = useState("rgba(0,0,0,0.85)");
  const [shadowBlur, setShadowBlur] = useState(4);
  const [shadowOffsetY, setShadowOffsetY] = useState(2);
  const [hasBackground, setHasBackground] = useState(false);
  const [backgroundColor, setBackgroundColor] = useState("rgba(0,0,0,0.7)");
  const [backgroundPadding, setBackgroundPadding] = useState(8);
  const [backgroundRadius, setBackgroundRadius] = useState(6);
  const [verticalPosition, setVerticalPosition] = useState<"bottom" | "center" | "top">("bottom");
  const [align, setAlign] = useState<"center" | "left" | "right">("center");

  const mediaAssets = project?.mediaAssets || [];
  const canvasWidth = project?.canvasWidth || 1920;
  const canvasHeight = project?.canvasHeight || 1080;

  // Active track resolution (CaptionTrack model)
  const activeTrack =
    captionTracks.find((t) => t.id === activeCaptionTrackId) ||
    captionTracks[0] ||
    null;

  const cues = activeTrack?.cues || [];

  // Find corresponding timeline caption track & timeline clips
  const timelineCaptionTrack = tracks.find(
    (t) => t.name === "Captions" || (t.type === "text" && t.name.toLowerCase().includes("caption")),
  );

  const timelineCaptionClips = (timelineCaptionTrack
    ? clips.filter((c) => c.trackId === timelineCaptionTrack.id && (c.kind === "text" || (c as any).textRole === "caption"))
    : clips.filter((c) => (c as any).textRole === "caption")
  ) as TextClip[];

  // Model status check
  const selectedModel = captionSettings.activeModel || "tiny";
  const isModelDownloaded = captionSettings.models[selectedModel]?.status === "downloaded";

  // Helper to ensure both timeline track and CaptionTrack exist
  const getOrCreateActiveTrack = (): CaptionTrack => {
    if (activeTrack) return activeTrack;

    const newTrack: CaptionTrack = {
      id: generateId("caption-track"),
      captionModelVersion: CAPTION_MODEL_VERSION,
      name: "Captions",
      visible: true,
      locked: false,
      defaultStyle: { ...DEFAULT_CAPTION_STYLE },
      cues: [],
    };

    execute(new AddCaptionTrackCommand(newTrack, captionTracks));
    setActiveCaptionTrackId(newTrack.id);
    return newTrack;
  };

  const getOrCreateTimelineCaptionTrackId = (): string => {
    if (timelineCaptionTrack) return timelineCaptionTrack.id;
    const trackId = ensureTrackForType("text");
    useTimelineStore.setState((state) => ({
      tracks: state.tracks.map((t) => (t.id === trackId ? { ...t, name: "Captions" } : t)),
    }));
    return trackId;
  };

  // Broadcast style updates to all caption clips on the timeline
  const broadcastStyleUpdate = (patch: Partial<TextClip>, label = "Update Caption Style") => {
    const targetTrackId = getOrCreateTimelineCaptionTrackId();
    execute(new ApplyCaptionTrackStyleCommand(targetTrackId, patch, label));

    // Also sync track default style on CaptionTrack if active
    if (activeTrack) {
      const updatedTrack: CaptionTrack = {
        ...activeTrack,
        defaultStyle: {
          ...activeTrack.defaultStyle,
          fontFamily: patch.fontFamily ?? activeTrack.defaultStyle.fontFamily,
          fontSize: patch.fontSize ?? activeTrack.defaultStyle.fontSize,
          color: patch.color ?? activeTrack.defaultStyle.color,
          fontWeight: (patch.fontWeight as any) ?? activeTrack.defaultStyle.fontWeight,
        },
      };
      execute(new UpdateCaptionTrackCommand(activeTrack, updatedTrack, label));
    }
  };

  // Handle Plain Text property changes
  const applyPlainTextCustomization = (override?: Partial<TextClip>) => {
    const patch: Partial<TextClip> = {
      fontFamily,
      fontSize,
      fontWeight,
      textTransform: uppercase ? "uppercase" : "none",
      color: fillColor,
      align,
      valign: verticalPosition === "center" ? "middle" : verticalPosition,
      stroke: hasStroke ? { color: strokeColor, width: strokeWidth } : undefined,
      shadow: hasShadow
        ? { color: shadowColor, blur: shadowBlur, offsetX: 0, offsetY: shadowOffsetY }
        : undefined,
      background: hasBackground
        ? { color: backgroundColor, padding: backgroundPadding, borderRadius: backgroundRadius }
        : undefined,
      styleId: undefined, // Clear effect if reverting to plain text
      styleRevisionId: undefined,
      styleContentHash: undefined,
      styleSnapshot: undefined,
      styleDefinition: undefined,
      templateId: undefined,
      templateDefinition: undefined,
      templateSnapshot: undefined,
      ...override,
    };

    broadcastStyleUpdate(patch, "Customize Caption Typography");
  };

  // Fetch cloud caption templates from Videx API
  const loadCaptionTemplates = useCallback(async (forceRefresh = false) => {
    setIsLoadingTemplates(true);
    try {
      const templates = await TextEffectsApi.getCaptionTemplates({ forceRefresh });
      setCaptionTemplates(templates || []);
    } catch (err: any) {
      console.warn("[CaptionsTab] Cloud caption templates unavailable:", err);
      setCaptionTemplates([]);
    } finally {
      setIsLoadingTemplates(false);
    }
  }, []);

  // Fetch immediately on mount
  useEffect(() => {
    void loadCaptionTemplates();
  }, [loadCaptionTemplates]);

  // Synchronize selected template ID with loaded cloud templates
  useEffect(() => {
    if (!selectedTemplateId || !unifiedTemplates.some((t) => t.id === selectedTemplateId)) {
      setSelectedTemplateId(unifiedTemplates[0]?.id ?? null);
    }
  }, [captionTemplates, selectedTemplateId, unifiedTemplates]);

  // Apply a Caption Template (preset or cloud-published) to all captions on the timeline
  const handleApplyCaptionTemplate = async (template: TemplateDefinition) => {
    setSelectedTemplateId(template.id);
    setIsApplyingTemplate(true);
    try {
      // 1. Fetch full template payload if needed and available from API
      let fullPayload = template.templateData || template.lottieData;
      const revisionId = (template as any).revisionId ?? (template as any).revision?.revisionId;
      if (!fullPayload && (template as any).isCloud) {
        try {
          if ((template as any).isTextEffect) {
            fullPayload = await TextEffectsApi.getFullEffect("caption", template.id, {
              revisionId,
            });
          } else {
            fullPayload = await TextEffectsApi.getTemplateData("caption", template.id, {
              revisionId,
            });
          }
        } catch (e) {
          console.warn("[CaptionsTab] Using local template payload:", e);
        }
      }

      const fullTemplate: TemplateDefinition = {
        ...template,
        templateData: fullPayload || template,
        lottieData: fullPayload || template,
      };

      if ((template as any).isTextEffect && fullPayload) {
        useEffectsStore.setState((state) => ({
          definitions: {
            ...state.definitions,
            [template.id]: fullPayload,
          },
        }));
      }

      // 2. Register into useTemplateStore cache so renderers & bounds calculators resolve it instantly
      useTemplateStore.setState((state) => {
        const exists = state.templates.some((t) => t.id === template.id);
        const updatedTemplates = exists
          ? state.templates.map((t) => (t.id === template.id ? fullTemplate : t))
          : [...state.templates, fullTemplate];
        return {
          templates: updatedTemplates,
        };
      });

      // 3. Build comprehensive style patch covering typography, stroke, shadow, background & template
      const isEffect = !!(template as any).isTextEffect || !!fullPayload?.scene;
      const patch: Partial<TextClip> = {
        ...(template.patch || {}),
        templateId: isEffect ? undefined : template.id,
        templateDefinition: isEffect ? undefined : fullTemplate,
        templateSnapshot: isEffect ? undefined : (fullPayload || fullTemplate),
        styleId: isEffect ? template.id : undefined,
        styleRevisionId: isEffect ? revisionId : undefined,
        styleContentHash: isEffect ? ((template as any).contentHash ?? fullPayload?.contentHash) : undefined,
        styleSnapshot: isEffect ? (fullPayload?.scene ?? (template as any).styleSnapshot) : undefined,
        styleDefinition: isEffect ? (fullPayload ?? (template as any).styleDefinition) : undefined,
      };

      // Sync plain-text controls to match this template for seamless round-trip editing in Custom tab
      if (patch.fontFamily) setFontFamily(patch.fontFamily);
      if (patch.fontSize) setFontSize(patch.fontSize);
      if (patch.fontWeight !== undefined) setFontWeight(patch.fontWeight);
      if (patch.color) setFillColor(patch.color);
      if (patch.textTransform) setUppercase(patch.textTransform === "uppercase");
      if (patch.align) setAlign(patch.align as any);
      if (patch.valign)
        setVerticalPosition(patch.valign === "middle" ? "center" : (patch.valign as any));
      if (patch.stroke) {
        setHasStroke(true);
        setStrokeColor(patch.stroke.color);
        setStrokeWidth(patch.stroke.width);
      } else if (patch.stroke === undefined && "stroke" in patch) {
        setHasStroke(false);
      }
      if (patch.shadow) {
        setHasShadow(true);
        setShadowColor(patch.shadow.color);
        setShadowBlur(patch.shadow.blur);
        setShadowOffsetY(patch.shadow.offsetY ?? 2);
      } else if (patch.shadow === undefined && "shadow" in patch) {
        setHasShadow(false);
      }
      if (patch.background) {
        setHasBackground(true);
        setBackgroundColor(patch.background.color);
        setBackgroundPadding(patch.background.padding ?? 10);
        setBackgroundRadius(patch.background.borderRadius ?? 8);
      } else if (patch.background === undefined && "background" in patch) {
        setHasBackground(false);
      }

      const targetTrackId = getOrCreateTimelineCaptionTrackId();
      execute(
        new ApplyCaptionTrackStyleCommand(
          targetTrackId,
          patch,
          `Apply Caption Template: ${template.name || template.label || template.id}`,
        ),
      );
      toast.success(`Applied template: ${template.name || template.label || "Caption Template"}`);
    } catch (err: any) {
      console.error("[CaptionsTab] Failed to apply caption template:", err);
      toast.error(err.message || "Failed to load template payload");
    } finally {
      setIsApplyingTemplate(false);
    }
  };

  // Reset to Plain Text Default
  const handleResetToDefault = () => {
    setSelectedTemplateId("classic-yellow");
    setFontFamily("Outfit Variable");
    setFontSize(34);
    setFontWeight(700);
    setUppercase(false);
    setFillColor("#FFFFFF");
    setHasStroke(true);
    setStrokeColor("#000000");
    setStrokeWidth(3);
    setHasShadow(true);
    setHasBackground(false);
    setVerticalPosition("bottom");
    setAlign("center");

    applyPlainTextCustomization({
      fontFamily: "Outfit Variable",
      fontSize: 34,
      fontWeight: 700,
      textTransform: "none",
      color: "#FFFFFF",
      stroke: { color: "#000000", width: 3 },
      shadow: { color: "rgba(0,0,0,0.85)", blur: 4, offsetX: 0, offsetY: 2 },
      background: undefined,
      styleId: undefined,
      styleRevisionId: undefined,
      styleContentHash: undefined,
      styleSnapshot: undefined,
      styleDefinition: undefined,
      templateId: undefined,
      templateDefinition: undefined,
      templateSnapshot: undefined,
      valign: "bottom",
      align: "center",
    });
  };

  // Handle subtitle file import (.srt / .vtt)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    try {
      const text = await file.text();
      const format = file.name.toLowerCase().endsWith(".vtt") ? "vtt" : "srt";
      const blocks = await parseSubtitlesAsync(text, format);

      if (blocks.length === 0) {
        throw new Error("No subtitle blocks found. Please ensure the file is valid SRT or WebVTT.");
      }

      const captionTrack = getOrCreateActiveTrack();
      const timelineTrackId = getOrCreateTimelineCaptionTrackId();

      const newCues: CaptionCue[] = blocks.map((block, idx) => ({
        id: generateId(`cue-import-${idx}`),
        startTicks: secondsToTicks(block.startTime),
        endTicks: secondsToTicks(block.endTime),
        text: block.text,
        styleVersion: 1,
      }));

      const activeTemplate =
        unifiedTemplates.find((t) => t.id === selectedTemplateId) ||
        unifiedTemplates[0];
      const isEffect = !!(activeTemplate as any)?.isTextEffect;
      const templatePatch = (activeTemplate?.patch || {}) as Partial<TextClip>;

      // Create native timeline TextClips
      const newClips: TextClip[] = blocks.map((block, idx) =>
        createTextClip({
          trackId: timelineTrackId,
          startTime: block.startTime,
          duration: Math.max(0.1, block.endTime - block.startTime),
          text: block.text,
          canvasWidth,
          canvasHeight,
          fontFamily: templatePatch.fontFamily ?? fontFamily,
          fontSize: templatePatch.fontSize ?? fontSize,
          fontWeight: templatePatch.fontWeight ?? fontWeight,
          color: templatePatch.color ?? fillColor,
          position: (templatePatch.valign === "middle" ? "center" : templatePatch.valign ?? verticalPosition) as any,
          textRole: "caption",
          captionCueId: newCues[idx].id,
          captionKaraokeStyle: karaokeStyle,
          templateId: isEffect ? undefined : activeTemplate?.id,
          templateDefinition: isEffect ? undefined : (activeTemplate as any),
          styleId: isEffect ? activeTemplate?.id : undefined,
          styleRevisionId: isEffect ? (activeTemplate as any)?.revisionId : undefined,
          styleContentHash: isEffect ? (activeTemplate as any)?.contentHash : undefined,
          styleSnapshot: isEffect
            ? (activeTemplate as any)?.styleSnapshot || (activeTemplate as any)?.templateData?.scene
            : undefined,
          styleDefinition: isEffect
            ? (activeTemplate as any)?.styleDefinition || (activeTemplate as any)?.templateData
            : undefined,
          stroke: templatePatch.stroke ?? (hasStroke ? { color: strokeColor, width: strokeWidth } : undefined),
          shadow: templatePatch.shadow ?? (hasShadow ? { color: shadowColor, blur: shadowBlur, offsetX: 0, offsetY: shadowOffsetY } : undefined),
          background: templatePatch.background ?? (hasBackground
            ? { color: backgroundColor, padding: backgroundPadding, borderRadius: backgroundRadius }
            : undefined),
        }),
      );

      const currentTimeline = useTimelineStore.getState();
      const nextTracks = currentTimeline.captionTracks.map((track) =>
        track.id === captionTrack.id
          ? { ...track, cues: [...track.cues, ...newCues] }
          : track,
      );
      execute(
        new CaptionTimelineSnapshotCommand(
          currentTimeline,
          {
            ...currentTimeline,
            captionTracks: nextTracks,
            clips: [...currentTimeline.clips, ...newClips],
          },
          "Import Subtitles",
        ),
      );
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to parse subtitle file.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Export captions as SRT or VTT
  const handleExport = (format: "srt" | "vtt") => {
    const clipsToExport = timelineCaptionClips.length > 0 ? timelineCaptionClips : null;
    let content = "";

    if (clipsToExport && clipsToExport.length > 0) {
      content = format === "vtt" ? generateVttFromClips(clipsToExport) : generateSrtFromClips(clipsToExport);
    } else if (activeTrack && cues.length > 0) {
      content = format === "vtt" ? generateVtt(activeTrack) : generateSrt(activeTrack);
    } else {
      return;
    }

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `captions_${Date.now()}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Add a manual caption cue at the current playhead
  const handleAddManualCaption = () => {
    const duration = 2.0;
    const track = getOrCreateActiveTrack();
    const timelineTrackId = getOrCreateTimelineCaptionTrackId();

    const newCue: CaptionCue = {
      id: generateId("cue-manual"),
      startTicks: secondsToTicks(playheadTime),
      endTicks: secondsToTicks(playheadTime + duration),
      text: "New Caption Text",
      styleVersion: 1,
    };

    const activeTemplate =
      unifiedTemplates.find((t) => t.id === selectedTemplateId) ||
      unifiedTemplates[0];
    const isEffect = !!(activeTemplate as any)?.isTextEffect;
    const templatePatch = (activeTemplate?.patch || {}) as Partial<TextClip>;

    const textClip = createTextClip({
      trackId: timelineTrackId,
      startTime: playheadTime,
      duration,
      text: "New Caption Text",
      canvasWidth,
      canvasHeight,
      fontFamily: templatePatch.fontFamily ?? fontFamily,
      fontSize: templatePatch.fontSize ?? fontSize,
      fontWeight: templatePatch.fontWeight ?? fontWeight,
      color: templatePatch.color ?? fillColor,
      position: (templatePatch.valign === "middle" ? "center" : templatePatch.valign ?? verticalPosition) as any,
      textRole: "caption",
      captionCueId: newCue.id,
      captionKaraokeStyle: karaokeStyle,
      templateId: isEffect ? undefined : activeTemplate?.id,
      templateDefinition: isEffect ? undefined : (activeTemplate as any),
      styleId: isEffect ? activeTemplate?.id : undefined,
      styleRevisionId: isEffect ? (activeTemplate as any)?.revisionId : undefined,
      styleContentHash: isEffect ? (activeTemplate as any)?.contentHash : undefined,
      styleSnapshot: isEffect
        ? (activeTemplate as any)?.styleSnapshot || (activeTemplate as any)?.templateData?.scene
        : undefined,
      styleDefinition: isEffect
        ? (activeTemplate as any)?.styleDefinition || (activeTemplate as any)?.templateData
        : undefined,
      stroke: templatePatch.stroke ?? (hasStroke ? { color: strokeColor, width: strokeWidth } : undefined),
      shadow: templatePatch.shadow ?? (hasShadow
        ? { color: shadowColor, blur: shadowBlur, offsetX: 0, offsetY: shadowOffsetY }
        : undefined),
      background: templatePatch.background ?? (hasBackground
        ? { color: backgroundColor, padding: backgroundPadding, borderRadius: backgroundRadius }
        : undefined),
    });

    const currentTimeline = useTimelineStore.getState();
    execute(
      new CaptionTimelineSnapshotCommand(
        currentTimeline,
        {
          ...currentTimeline,
          captionTracks: currentTimeline.captionTracks.map((item) =>
            item.id === track.id ? { ...item, cues: [...item.cues, newCue] } : item,
          ),
          clips: [...currentTimeline.clips, textClip],
        },
        "Add Caption Cue",
      ),
    );
  };

  /**
   * Replace the active caption track's cues and timeline caption clips with
   * generated artifacts (auto-captions or synced lyrics), styled with the
   * selected default template, as one undoable step.
   */
  const commitCaptionArtifacts = (generatedArtifacts: CaptionArtifact[], label: string) => {
    const captionTrack = getOrCreateActiveTrack();
    const timelineTrackId = getOrCreateTimelineCaptionTrackId();
    const activeTemplate =
      unifiedTemplates.find((t) => t.id === selectedTemplateId) ||
      unifiedTemplates[0];
    const isEffect = !!(activeTemplate as any)?.isTextEffect;
    const templatePatch = (activeTemplate?.patch || {}) as Partial<TextClip>;
    const currentTimeline = useTimelineStore.getState();
    const generatedCues = generatedArtifacts.map(({ cue }) => cue);
    const existingByCueId = new Map(
      timelineCaptionClips
        .filter((clip) => clip.captionCueId)
        .map((clip) => [clip.captionCueId!, clip]),
    );
    const generatedTimelineClips: TextClip[] = generatedArtifacts.map((artifact) => {
      const existing = existingByCueId.get(artifact.cue.id);
      const fresh = createTextClip({
        trackId: timelineTrackId,
        startTime: artifact.startTime,
        duration: artifact.duration,
        text: artifact.cue.text,
        canvasWidth,
        canvasHeight,
        fontFamily: templatePatch.fontFamily ?? fontFamily,
        fontSize: templatePatch.fontSize ?? fontSize,
        fontWeight: templatePatch.fontWeight ?? fontWeight,
        textTransform: templatePatch.textTransform ?? (uppercase ? "uppercase" : "none"),
        color: templatePatch.color ?? fillColor,
        position: (templatePatch.valign === "middle" ? "center" : templatePatch.valign ?? verticalPosition) as any,
        textRole: "caption",
        captionCueId: artifact.cue.id,
        captionKaraokeStyle: karaokeStyle,
        templateId: isEffect ? undefined : activeTemplate?.id,
        templateDefinition: isEffect ? undefined : (activeTemplate as any),
        styleId: isEffect ? activeTemplate?.id : undefined,
        styleRevisionId: isEffect ? (activeTemplate as any)?.revisionId : undefined,
        styleContentHash: isEffect ? (activeTemplate as any)?.contentHash : undefined,
        styleSnapshot: isEffect
          ? (activeTemplate as any)?.styleSnapshot || (activeTemplate as any)?.templateData?.scene
          : undefined,
        styleDefinition: isEffect
          ? (activeTemplate as any)?.styleDefinition || (activeTemplate as any)?.templateData
          : undefined,
        words: artifact.words,
        stroke: templatePatch.stroke ?? (hasStroke ? { color: strokeColor, width: strokeWidth } : undefined),
        shadow: templatePatch.shadow ?? (hasShadow
          ? { color: shadowColor, blur: shadowBlur, offsetX: 0, offsetY: shadowOffsetY }
          : undefined),
        background: templatePatch.background ?? (hasBackground
          ? { color: backgroundColor, padding: backgroundPadding, borderRadius: backgroundRadius }
          : undefined),
      });
      return existing?.visualKeyframes
        ? { ...fresh, visualKeyframes: existing.visualKeyframes }
        : fresh;
    });

    const nextTracks = currentTimeline.captionTracks.map((track) =>
      track.id === captionTrack.id ? { ...track, cues: generatedCues } : track,
    );
    const nextClips = [
      ...currentTimeline.clips.filter((clip) => clip.trackId !== timelineTrackId || (clip as any).textRole !== "caption"),
      ...generatedTimelineClips,
    ];

    execute(
      new CaptionTimelineSnapshotCommand(
        currentTimeline,
        {
          ...currentTimeline,
          captionTracks: nextTracks,
          clips: nextClips,
        },
        label,
      ),
    );
  };

  // Auto-generate captions using local Whisper model + Smart NLE Segmentation
  const handleAutoGenerate = async () => {
    const model = captionSettings.activeModel || "tiny";
    const language = captionSettings.language || "auto";

    const modelState = captionSettings.models[model];
    if (modelState?.status !== "downloaded") {
      setErrorMsg(`Whisper model "${model}" is not downloaded yet. Please download it from Settings → Captions.`);
      toggleSettingsModal();
      return;
    }

    if (platform.isCapacitor()) {
      setErrorMsg("Local auto-captions are only supported on Videx Desktop.");
      return;
    }

    const mediaClips = clips.filter(
      (c) => (c.kind === "video" || c.kind === "audio" || (c as any).mediaId) && c.duration > 0,
    );

    if (mediaClips.length === 0) {
      setErrorMsg("No video or audio clips found on the timeline. Add media first.");
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);
    setGenerationProgress("Extracting timeline audio & running Whisper…");

    try {
      const generatedArtifacts: ReturnType<typeof captionArtifactsForMediaClips> = [];
      const transcribedClips: Array<{
        clip: { id: string; startTime: number; duration: number; trimIn: number };
        segments: any[];
      }> = [];

      for (const mediaClip of mediaClips) {
        const asset = mediaAssets.find((a) => a.id === (mediaClip as any).mediaId);
        if (!asset || !asset.path) continue;

        try {
          // Build a short, readable display name:
          // strip extension → strip trailing bracket IDs like [1120622...] → trim to 22 chars
          const rawName = asset.name || "media";
          const noExt = rawName.replace(/\.[^.]+$/, "");
          const cleaned = noExt.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
          const displayName = cleaned.length > 22 ? `${cleaned.slice(0, 22)}…` : cleaned;
          setGenerationProgress(`Transcribing "${displayName}"…`);
          const rawSegments = await invoke<any[]>("generate_auto_captions", {
            videoPath: asset.path,
            modelSize: model,
            language: language === "auto" ? null : language,
          });

          if (!rawSegments || rawSegments.length === 0) continue;

          transcribedClips.push({
            clip: {
              id: mediaClip.id,
              startTime: mediaClip.startTime,
              duration: mediaClip.duration,
              trimIn: (mediaClip as any).trimIn || 0,
            },
            segments: rawSegments,
          });
        } catch (clipErr: any) {
          console.error(`[CaptionsTab] Transcription error for clip ${mediaClip.id}:`, clipErr);
        }
      }

      setGenerationProgress("Applying captions to the timeline…");
      generatedArtifacts.push(
        ...captionArtifactsForMediaClips(transcribedClips, pacingPreset),
      );

      if (generatedArtifacts.length > 0) {
        commitCaptionArtifacts(generatedArtifacts, "Auto-Generate Captions");

        setErrorMsg(null);
      } else {
        setErrorMsg("No captions were detected in the audio. Please check your timeline speech content.");
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to generate captions.");
    } finally {
      setIsGenerating(false);
      setGenerationProgress(null);
    }
  };

  // Direct cue mutations
  const handleCueTextChange = (cue: CaptionCue, text: string) => {
    if (!activeTrack || activeTrack.locked) return;
    const updatedCue = { ...cue, text };
    const currentTimeline = useTimelineStore.getState();
    const matchingClip = timelineCaptionClips.find(
      (c) => c.captionCueId === cue.id || Math.abs(c.startTime - ticksToSeconds(cue.startTicks)) < 0.1,
    );
    const nextClips = matchingClip
      ? currentTimeline.clips.map((clip) => clip.id === matchingClip.id ? { ...clip, text } : clip)
      : currentTimeline.clips;
    execute(
      new CaptionTimelineSnapshotCommand(
        currentTimeline,
        {
          ...currentTimeline,
          captionTracks: currentTimeline.captionTracks.map((track) =>
            track.id === activeTrack.id
              ? { ...track, cues: track.cues.map((item) => item.id === cue.id ? updatedCue : item) }
              : track,
          ),
          clips: nextClips,
        },
        "Edit Caption Text",
      ),
    );
  };

  const correctionCount = correctionFrom.trim()
    ? captionTracks.reduce((total, track) => total + track.cues.reduce(
      (count, cue) => count + countCaptionWordOccurrences(cue.text, correctionFrom),
      0,
    ), 0)
    : 0;

  const handleReplaceCaptionWord = () => {
    const from = correctionFrom.trim();
    const to = correctionTo.trim();
    if (!from || !to || from.localeCompare(to, undefined, { sensitivity: "accent" }) === 0) return;
    const currentTimeline = useTimelineStore.getState();
    let replacements = 0;
    const nextCaptionTracks = currentTimeline.captionTracks.map((track) => ({
      ...track,
      cues: track.cues.map((cue) => {
        const result = replaceCaptionWord(cue.text, cue.words, from, to);
        replacements += result.replacements;
        return result.replacements > 0 ? { ...cue, text: result.text, words: result.words } : cue;
      }),
    }));
    if (replacements === 0) return;
    const nextClips = currentTimeline.clips.map((clip) => {
      const captionClip = clip as TextClip;
      if (captionClip.textRole !== "caption") return clip;
      const result = replaceCaptionWord(captionClip.text || "", captionClip.words, from, to);
      return result.replacements > 0 ? { ...captionClip, text: result.text, words: result.words } : clip;
    });
    execute(new CaptionTimelineSnapshotCommand(
      currentTimeline,
      { ...currentTimeline, captionTracks: nextCaptionTracks, clips: nextClips },
      `Correct “${from}” → “${to}” in captions`,
    ));
    toast(`Corrected ${replacements} caption ${replacements === 1 ? "word" : "words"}`);
  };

  const handleCueDelete = (cueId: string) => {
    if (!activeTrack || activeTrack.locked) return;
    const currentTimeline = useTimelineStore.getState();
    execute(
      new CaptionTimelineSnapshotCommand(
        currentTimeline,
        {
          ...currentTimeline,
          captionTracks: currentTimeline.captionTracks.map((track) =>
            track.id === activeTrack.id
              ? { ...track, cues: track.cues.filter((cue) => cue.id !== cueId) }
              : track,
          ),
          clips: currentTimeline.clips.filter((clip) => (clip as TextClip).captionCueId !== cueId),
        },
        "Delete Caption Cue",
      ),
    );
  };

  const handleCueTimingChange = (cue: CaptionCue, field: "startTicks" | "endTicks", value: number) => {
    if (!activeTrack || activeTrack.locked || !Number.isFinite(value)) return;
    const nextStart = field === "startTicks" ? Math.max(0, value) : cue.startTicks;
    const nextEnd = field === "endTicks" ? Math.max(nextStart + 1_000, value) : cue.endTicks;
    const updatedCue = { ...cue, startTicks: nextStart, endTicks: nextEnd };
    const currentTimeline = useTimelineStore.getState();
    const matchingClip = timelineCaptionClips.find((clip) => clip.captionCueId === cue.id);
    const nextClips = matchingClip
      ? currentTimeline.clips.map((clip) => clip.id === matchingClip.id
        ? { ...clip, startTime: nextStart / 1_000_000, duration: (nextEnd - nextStart) / 1_000_000, trimOut: (nextEnd - nextStart) / 1_000_000 }
        : clip)
      : currentTimeline.clips;
    execute(new CaptionTimelineSnapshotCommand(
      currentTimeline,
      {
        ...currentTimeline,
        captionTracks: currentTimeline.captionTracks.map((track) =>
          track.id === activeTrack.id ? { ...track, cues: track.cues.map((item) => item.id === cue.id ? updatedCue : item) } : track,
        ),
        clips: nextClips,
      },
      "Retiming Caption Cue",
    ));
  };

  const handleCueSplit = (cue: CaptionCue) => {
    if (!activeTrack || activeTrack.locked) return;
    const splitAt = Math.min(
      Math.max(playheadTime, ticksToSeconds(cue.startTicks) + 0.05),
      ticksToSeconds(cue.endTicks) - 0.05,
    );
    if (splitAt <= ticksToSeconds(cue.startTicks) || splitAt >= ticksToSeconds(cue.endTicks)) return;
    const splitTicks = secondsToTicks(splitAt);
    const leftWords = (cue.words || []).filter((word) => word.start < splitAt - ticksToSeconds(cue.startTicks));
    const rightWords = (cue.words || [])
      .filter((word) => word.end > splitAt - ticksToSeconds(cue.startTicks))
      .map((word) => ({ ...word, start: Math.max(0, word.start - (splitAt - ticksToSeconds(cue.startTicks))), end: Math.max(0, word.end - (splitAt - ticksToSeconds(cue.startTicks))) }));
    const leftId = `${cue.id}-a`;
    const rightId = `${cue.id}-b`;
    const leftText = leftWords.length ? leftWords.map((word) => word.word).join(" ") : cue.text;
    const rightText = rightWords.length ? rightWords.map((word) => word.word).join(" ") : cue.text;
    const nextCues = activeTrack.cues.flatMap((item) => item.id === cue.id
      ? [
          { ...item, id: leftId, endTicks: splitTicks, text: leftText, words: leftWords },
          { ...item, id: rightId, startTicks: splitTicks, text: rightText, words: rightWords },
        ]
      : [item]);
    const currentTimeline = useTimelineStore.getState();
    const original = timelineCaptionClips.find((clip) => clip.captionCueId === cue.id);
    const nextClips = original
      ? currentTimeline.clips.flatMap((clip) => clip.id !== original.id
        ? [clip]
        : [
            { ...clip, id: generateId("caption-clip"), captionCueId: leftId, text: leftText, duration: splitAt - original.startTime, trimOut: splitAt - original.startTime, words: leftWords },
            { ...clip, id: generateId("caption-clip"), captionCueId: rightId, text: rightText, startTime: splitAt, duration: original.startTime + original.duration - splitAt, trimOut: original.startTime + original.duration - splitAt, words: rightWords },
          ])
      : currentTimeline.clips;
    execute(new CaptionTimelineSnapshotCommand(
      currentTimeline,
      {
        ...currentTimeline,
        captionTracks: currentTimeline.captionTracks.map((track) => track.id === activeTrack.id ? { ...track, cues: nextCues } : track),
        clips: nextClips,
      },
      "Split Caption Cue",
    ));
  };

  const handleCueMergeNext = (cue: CaptionCue) => {
    if (!activeTrack || activeTrack.locked) return;
    const index = activeTrack.cues.findIndex((item) => item.id === cue.id);
    const nextCue = index >= 0 ? activeTrack.cues[index + 1] : undefined;
    if (!nextCue) return;
    const gap = Math.max(0, ticksToSeconds(nextCue.startTicks - cue.startTicks));
    const mergedCue: CaptionCue = {
      ...cue,
      endTicks: Math.max(cue.endTicks, nextCue.endTicks),
      text: `${cue.text.trim()} ${nextCue.text.trim()}`.trim(),
      words: [
        ...(cue.words || []),
        ...(nextCue.words || []).map((word) => ({ ...word, start: word.start + gap, end: word.end + gap })),
      ],
    };
    const currentTimeline = useTimelineStore.getState();
    const nextClip = timelineCaptionClips.find((clip) => clip.captionCueId === nextCue.id);
    const mergedClip = timelineCaptionClips.find((clip) => clip.captionCueId === cue.id);
    const nextClips = currentTimeline.clips
      .filter((clip) => clip.id !== nextClip?.id)
      .map((clip) => clip.id === mergedClip?.id
        ? { ...clip, text: mergedCue.text, duration: (mergedCue.endTicks - mergedCue.startTicks) / 1_000_000, trimOut: (mergedCue.endTicks - mergedCue.startTicks) / 1_000_000, words: mergedCue.words }
        : clip);
    execute(new CaptionTimelineSnapshotCommand(
      currentTimeline,
      {
        ...currentTimeline,
        captionTracks: currentTimeline.captionTracks.map((track) => track.id === activeTrack.id ? { ...track, cues: track.cues.filter((item) => item.id !== nextCue.id).map((item) => item.id === cue.id ? mergedCue : item) } : track),
        clips: nextClips,
      },
      "Merge Caption Cues",
    ));
  };

  const handleCaptionTrackMeta = (patch: Partial<CaptionTrack>) => {
    if (!activeTrack || activeTrack.locked && patch.locked === undefined) return;
    const currentTimeline = useTimelineStore.getState();
    const nextTrack = { ...activeTrack, ...patch };
    const nextTimelineTracks = currentTimeline.tracks.map((track) =>
      track.id === timelineCaptionTrack?.id
        ? { ...track, visible: patch.visible ?? track.visible, locked: patch.locked ?? track.locked }
        : track,
    );
    execute(new CaptionTimelineSnapshotCommand(
      currentTimeline,
      {
        ...currentTimeline,
        captionTracks: currentTimeline.captionTracks.map((track) => track.id === activeTrack.id ? nextTrack : track),
        tracks: nextTimelineTracks,
      },
      patch.visible === undefined ? "Lock Caption Track" : "Toggle Caption Track Visibility",
    ));
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background overflow-hidden">
      {/* Hidden file input for SRT/VTT import */}
      <input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".srt,.vtt" className="hidden" />

      {/* ── Scrollable controls area ── */}
      <div className="flex flex-col gap-3 p-3 pb-2 overflow-y-auto scrollbar-thin">

        {/* ── Section: Generator / AI Speech Model ── */}
        <div className="space-y-2 p-2.5 rounded-xl bg-surface-raised/40 border border-white/6">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-text-muted/70 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              Local AI Speech Model
            </span>
            <button
              onClick={toggleSettingsModal}
              className="text-[11px] text-accent hover:underline flex items-center gap-1 font-medium"
            >
              <Settings className="w-3 h-3" />
              {selectedModel} ({captionSettings.language})
            </button>
          </div>

          {/* Model warning if not ready */}
          {!isModelDownloaded && (
            <div className="flex items-start gap-2 p-2 rounded-lg bg-status-warning/8 border border-status-warning/20 text-[11px] text-status-warning">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span>Model "{selectedModel}" needs downloading. </span>
                <button onClick={toggleSettingsModal} className="underline font-semibold">
                  Open Settings
                </button>
              </div>
            </div>
          )}

          {/* Pacing preset selector */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-semibold uppercase text-text-muted/60">
              Pacing & Chunking
            </label>
            <div className="grid grid-cols-3 gap-1 bg-background/50 p-0.5 rounded-lg border border-white/8 text-[11px]">
              <button
                onClick={() => setPacingPreset("standard")}
                className={`py-1 rounded-md font-semibold transition-all ${
                  pacingPreset === "standard" ? "bg-accent text-white shadow-sm" : "text-text-muted hover:text-text-primary"
                }`}
                title="Standard 1-2 line broadcast subtitles (38 chars/line)"
              >
                Standard
              </button>
              <button
                onClick={() => setPacingPreset("kinetic")}
                className={`py-1 rounded-md font-semibold transition-all ${
                  pacingPreset === "kinetic" ? "bg-accent text-white shadow-sm" : "text-text-muted hover:text-text-primary"
                }`}
                title="Shorts/Reels punchy word-pop (1-3 words/clip)"
              >
                Kinetic
              </button>
              <button
                onClick={() => setPacingPreset("phrase")}
                className={`py-1 rounded-md font-semibold transition-all ${
                  pacingPreset === "phrase" ? "bg-accent text-white shadow-sm" : "text-text-muted hover:text-text-primary"
                }`}
                title="Balanced phrase chunks (5-8 words/clip)"
              >
                Phrase
              </button>
            </div>
          </div>

          {/* Default Style Template Guide & Selector */}
          <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-surface/60 border border-white/8">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-semibold uppercase text-text-muted/70 flex items-center gap-1.5">
                <Palette className="w-3 h-3 text-accent" />
                Default Style Template
              </label>
              <span className="text-[10px] text-accent font-medium">
                Applied on generation
              </span>
            </div>

            {/* Quick Horizontal Selector of Caption Templates */}
            {isLoadingTemplates ? (
              <div className="flex items-center gap-2 py-1.5 text-xs text-text-muted">
                <RefreshCw className="w-3 h-3 text-accent animate-spin" />
                <span className="text-[11px]">Loading templates…</span>
              </div>
            ) : unifiedTemplates.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                {unifiedTemplates.map((tmpl) => {
                  const isSelected = selectedTemplateId === tmpl.id;
                  const p = resolveCaptionPreview(tmpl);
                  const displayName = tmpl.name || tmpl.label || tmpl.displayName || tmpl.id;

                  return (
                    <button
                      key={tmpl.id}
                      type="button"
                      onClick={() => handleApplyCaptionTemplate(tmpl)}
                      className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-all ${
                        isSelected
                          ? "border-accent bg-accent/15 text-white shadow-sm ring-1 ring-accent/30"
                          : "border-white/10 bg-black/30 text-text-muted hover:border-white/20 hover:text-white"
                      }`}
                      title={tmpl.description || displayName}
                    >
                      {/* Mini Preview Dot/Pill */}
                      <span
                        className="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0"
                        style={{
                          backgroundColor: p.bgColor || (p.hasPill ? "rgba(0,0,0,0.8)" : "transparent"),
                          color: p.textColor || "#FFFFFF",
                          border: p.strokeColor ? `1px solid ${p.strokeColor}` : undefined,
                          borderRadius: p.bgBorderRadius ? Math.min(p.bgBorderRadius, 8) : 4,
                        }}
                      >
                        Aa
                      </span>
                      <span className="truncate max-w-[95px] font-medium text-[11px]">
                        {displayName}
                      </span>
                      {isSelected && <Check className="w-3 h-3 text-accent shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-black/20 border border-white/6 text-xs text-text-muted">
                <span className="text-[11px]">Custom Typography (no published templates)</span>
                <button
                  type="button"
                  onClick={() => setStylingTier("plain")}
                  className="text-[10px] text-accent hover:underline font-semibold cursor-pointer"
                >
                  Configure
                </button>
              </div>
            )}

            <p className="text-[10px] text-text-muted/60 leading-tight">
              Captions will be generated with this style. You can re-style or customize anytime after generation.
            </p>
          </div>

          {/* Primary Auto-Generate CTA Button & Progress */}
          <div className="space-y-1.5">
            <button
              onClick={handleAutoGenerate}
              disabled={isGenerating}
              className={`w-full h-9 flex items-center justify-center gap-2 rounded-lg text-xs font-bold transition-all shadow-md ${
                isGenerating
                  ? "bg-accent/50 text-white/70 cursor-wait"
                  : "bg-accent hover:bg-accent/85 active:scale-[0.99] text-white"
              }`}
            >
              <Sparkles className={`w-3.5 h-3.5 ${isGenerating ? "animate-spin" : ""}`} />
              {isGenerating ? (generationProgress || "Generating captions…") : "Auto Captions"}
            </button>
            {isGenerating && (
              <VidexProgressBar
                size="xs"
                variant="gradient"
                animated={true}
                className="px-0.5"
              />
            )}
          </div>
        </div>


        {/* ── Section: Lyric Sync (pasted lyrics / LRC → timed karaoke lines) ── */}
        <LyricsSyncPanel
          clips={clips}
          mediaAssets={mediaAssets}
          lyricClips={timelineCaptionClips}
          whisperModel={selectedModel}
          whisperLanguage={captionSettings.language || "auto"}
          whisperReady={isModelDownloaded}
          onOpenSettings={toggleSettingsModal}
          onApply={commitCaptionArtifacts}
        />

        {/* ── Section: Caption Styling ── */}
        <div className="space-y-2 p-2.5 rounded-xl bg-surface-raised/40 border border-white/6">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-widest text-text-muted/70 flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-accent" />
              Caption Style
            </span>
            {/* Apply to all toggle */}
            <button
              onClick={() => setApplyToAll(!applyToAll)}
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all ${
                applyToAll
                  ? "bg-accent/15 text-accent border-accent/40"
                  : "bg-white/5 text-text-muted border-white/10"
              }`}
              title="Broadcast styling changes to all captions on the track"
            >
              <Check className={`w-3 h-3 ${applyToAll ? "opacity-100" : "opacity-30"}`} />
              Apply to All
            </button>
          </div>

          {/* Tier switcher: Templates | Custom */}
          <div className="grid grid-cols-2 gap-1 bg-background/50 p-0.5 rounded-lg border border-white/8 text-[11px]">
            <button
              onClick={() => setStylingTier("templates")}
              className={`flex items-center justify-center gap-1.5 py-1 rounded-md font-semibold transition-all ${
                stylingTier === "templates" ? "bg-accent text-white shadow-sm" : "text-text-muted hover:text-text-primary"
              }`}
            >
              <LayoutTemplate className="w-3 h-3" />
              Templates
            </button>
            <button
              onClick={() => setStylingTier("plain")}
              className={`flex items-center justify-center gap-1.5 py-1 rounded-md font-semibold transition-all ${
                stylingTier === "plain" ? "bg-accent text-white shadow-sm" : "text-text-muted hover:text-text-primary"
              }`}
            >
              <Type className="w-3 h-3" />
              Custom
            </button>
          </div>

          {/* ── UNIFIED TIER 1: Caption Templates Gallery ── */}
          {stylingTier === "templates" && (
            <div className="space-y-2 pt-0.5">
              <div className="flex items-center justify-between">
                <p className="text-[9px] text-text-muted/60 font-medium">
                  Tap a template to apply it to all caption clips instantly.
                </p>
                <button
                  onClick={() => loadCaptionTemplates(true)}
                  disabled={isLoadingTemplates}
                  className="flex items-center gap-1 text-[10px] text-text-muted hover:text-accent transition-colors disabled:opacity-50 cursor-pointer"
                  title="Check for newly published caption templates from Videx"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingTemplates ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>

              {/* Template cards grid or empty state */}
              {isLoadingTemplates ? (
                <div className="flex flex-col items-center justify-center py-8 px-4 rounded-xl border border-white/6 bg-black/20 text-center gap-2">
                  <RefreshCw className="w-5 h-5 text-accent animate-spin" />
                  <p className="text-xs text-text-muted">Loading caption templates…</p>
                </div>
              ) : unifiedTemplates.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {unifiedTemplates.map((template) => {
                    const isSelected = selectedTemplateId === template.id;
                    const isApplyingThis = isApplyingTemplate && selectedTemplateId === template.id;
                    const p = resolveCaptionPreview(template);
                    const previewImg = template.thumbnailUrl || template.previewUrl || template.thumbnail;
                    const displayName = template.name || template.label || template.displayName || template.id;

                    return (
                      <button
                        key={template.id}
                        onClick={() => handleApplyCaptionTemplate(template)}
                        disabled={isApplyingTemplate}
                        title={template.description || displayName}
                        className={`relative flex flex-col rounded-xl overflow-hidden border transition-all duration-150 group ${
                          isSelected
                            ? "border-accent shadow-[0_0_0_1.5px] shadow-accent/40 ring-1 ring-accent/30"
                            : "border-white/10 hover:border-white/25"
                        }`}
                        style={{
                          background: p?.bgColor
                            ? `linear-gradient(135deg, ${p.bgColor}40 0%, rgba(20,20,20,0.95) 100%)`
                            : "linear-gradient(135deg, rgba(30,30,30,0.95) 0%, rgba(18,18,18,0.95) 100%)",
                        }}
                      >
                        {/* Preview area */}
                        <div
                          className="flex items-center justify-center px-2 pt-3 pb-2 w-full overflow-hidden"
                          style={{ minHeight: 52 }}
                        >
                          {previewImg ? (
                            <img
                              src={previewImg}
                              alt={displayName}
                              className="w-full h-full object-cover rounded"
                            />
                          ) : p?.hasPill ? (
                            <span
                              className="text-xs font-semibold px-3 py-1 rounded-full"
                              style={{
                                color: p.textColor,
                                backgroundColor: p.bgColor || "rgba(0,0,0,0.7)",
                                fontWeight: p.fontWeight || 600,
                                fontFamily: p.fontFamily !== "monospace" ? undefined : "monospace",
                                border: p.strokeColor ? `1px solid ${p.strokeColor}` : undefined,
                                borderRadius: p.bgBorderRadius || 9999,
                              }}
                            >
                              Aa
                            </span>
                          ) : (
                            <span
                              className="text-sm font-black tracking-wide uppercase"
                              style={{
                                color: p?.textColor || "#FFFFFF",
                                fontWeight: p?.fontWeight || 700,
                                fontFamily: p?.fontFamily !== "monospace" ? undefined : "monospace",
                                WebkitTextStroke: p?.strokeColor
                                  ? `${p.strokeWidth ?? 2}px ${p.strokeColor}`
                                  : undefined,
                                textShadow: p?.strokeColor
                                  ? `0 0 6px ${p.strokeColor}40`
                                  : "0 1px 4px rgba(0,0,0,0.8)",
                              }}
                            >
                              Aa
                            </span>
                          )}

                          {/* Loading overlay while applying */}
                          {isApplyingThis && (
                            <span className="absolute inset-0 bg-black/60 flex items-center justify-center backdrop-blur-[1px]">
                              <RefreshCw className="w-4 h-4 text-accent animate-spin" />
                            </span>
                          )}
                        </div>

                        {/* Label */}
                        <div className="px-2 pb-2 text-center">
                          <p
                            className={`text-[10px] font-semibold leading-tight truncate transition-colors ${
                              isSelected ? "text-accent" : "text-text-secondary group-hover:text-text-primary"
                            }`}
                          >
                            {displayName}
                          </p>
                        </div>

                        {/* Active check badge */}
                        {isSelected && !isApplyingThis && (
                          <span className="absolute top-1.5 right-1.5 w-4 h-4 flex items-center justify-center rounded-full bg-accent text-white shadow">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8 px-4 rounded-xl border border-dashed border-white/10 bg-black/20 text-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-white/5 flex items-center justify-center text-text-muted">
                    <LayoutTemplate className="w-4 h-4 opacity-50" />
                  </div>
                  <div className="space-y-1 max-w-[240px]">
                    <p className="text-xs font-semibold text-text-primary">No Caption Templates Found</p>
                    <p className="text-[11px] text-text-muted leading-snug">
                      Design and publish caption templates in Videx to see them here.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadCaptionTemplates(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-xs font-medium text-text-primary transition-all cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Refresh Templates
                  </button>
                </div>
              )}

              {/* "Customise further" link */}
              <button
                onClick={() => setStylingTier("plain")}
                className="flex items-center justify-center gap-1.5 w-full py-1.5 rounded-lg border border-dashed border-white/12 text-[10px] text-text-muted hover:text-text-primary hover:border-accent/30 transition-all cursor-pointer"
              >
                <Wand2 className="w-3 h-3" />
                Customise further…
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* ── TIER 2: Custom Typography (Plain Text Designer) ── */}
          {stylingTier === "plain" && (
            <div className="space-y-2.5 pt-1">

              {/* Typography controls */}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[9px] uppercase font-semibold text-text-muted/60">Font Family</label>
                  <select
                    value={fontFamily}
                    onChange={(e) => {
                      setFontFamily(e.target.value);
                      applyPlainTextCustomization({ fontFamily: e.target.value });
                    }}
                    className="h-7 px-2 bg-background border border-white/10 rounded-md text-xs text-text-primary outline-none"
                  >
                    {FONT_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  <VidexSlider
                    label="Font Size"
                    min={18}
                    max={64}
                    step={1}
                    value={fontSize}
                    suffix="px"
                    size="sm"
                    defaultValue={34}
                    onChange={(sz) => {
                      setFontSize(sz);
                      applyPlainTextCustomization({ fontSize: sz });
                    }}
                  />
                </div>
              </div>


              {/* Color & Uppercase */}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between p-1.5 bg-background/50 rounded-lg border border-white/8">
                  <span className="text-[10px] font-semibold text-text-secondary">Text Fill</span>
                  <ClypraColorPicker
                    value={fillColor}
                    onChange={(c: string) => {
                      setFillColor(c);
                      applyPlainTextCustomization({ color: c });
                    }}
                    format="hex"
                    availableModes={["solid", "wheel"]}
                    showAlpha={true}
                    size="sm"
                    triggerClassName="w-7 h-7 min-w-0 shrink-0 bg-surface-raised border-border/60 hover:border-border"
                    popoverClassName="z-[100]"
                  />
                </div>

                <button
                  onClick={() => {
                    const next = !uppercase;
                    setUppercase(next);
                    applyPlainTextCustomization({ textTransform: next ? "uppercase" : "none" });
                  }}
                  className={`flex items-center justify-center gap-1.5 p-1.5 rounded-lg border text-[11px] font-semibold transition-all ${
                    uppercase
                      ? "bg-accent/15 border-accent/40 text-accent"
                      : "bg-background/50 border-white/8 text-text-muted hover:text-text-primary"
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  UPPERCASE
                </button>
              </div>

              {/* Outline / Stroke */}
              <div className="flex flex-col gap-1 p-2 bg-background/40 rounded-lg border border-white/6">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasStroke}
                      onChange={(e) => {
                        setHasStroke(e.target.checked);
                        applyPlainTextCustomization({
                          stroke: e.target.checked ? { color: strokeColor, width: strokeWidth } : undefined,
                        });
                      }}
                      className="accent-accent"
                    />
                    Outline Stroke
                  </label>
                  {hasStroke && (
                    <ClypraColorPicker
                      value={strokeColor}
                      onChange={(c: string) => {
                        setStrokeColor(c);
                        applyPlainTextCustomization({ stroke: { color: c, width: strokeWidth } });
                      }}
                      format="hex"
                      availableModes={["solid", "wheel"]}
                      showAlpha={true}
                      size="sm"
                      triggerClassName="w-7 h-7 min-w-0 shrink-0 bg-surface-raised border-border/60 hover:border-border"
                      popoverClassName="z-[100]"
                    />
                  )}
                </div>
                {hasStroke && (
                  <div className="pt-1.5 border-t border-white/5">
                    <VidexSlider
                      label="Stroke Width"
                      min={1}
                      max={8}
                      step={1}
                      value={strokeWidth}
                      suffix="px"
                      size="sm"
                      compact={true}
                      defaultValue={3}
                      onChange={(w) => {
                        setStrokeWidth(w);
                        applyPlainTextCustomization({ stroke: { color: strokeColor, width: w } });
                      }}
                    />
                  </div>
                )}
              </div>


              {/* Background Box */}
              <div className="flex flex-col gap-1 p-2 bg-background/40 rounded-lg border border-white/6">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasBackground}
                      onChange={(e) => {
                        setHasBackground(e.target.checked);
                        applyPlainTextCustomization({
                          background: e.target.checked
                            ? { color: backgroundColor, padding: backgroundPadding, borderRadius: backgroundRadius }
                            : undefined,
                        });
                      }}
                      className="accent-accent"
                    />
                    Background Box / Pill
                  </label>
                  {hasBackground && (
                    <ClypraColorPicker
                      value={backgroundColor}
                      onChange={(c: string) => {
                        setBackgroundColor(c);
                        applyPlainTextCustomization({
                          background: { color: c, padding: backgroundPadding, borderRadius: backgroundRadius },
                        });
                      }}
                      format="hex"
                      availableModes={["solid", "wheel"]}
                      showAlpha={true}
                      size="sm"
                      triggerClassName="w-7 h-7 min-w-0 shrink-0 bg-surface-raised border-border/60 hover:border-border"
                      popoverClassName="z-[100]"
                    />
                  )}
                </div>
              </div>


              {/* Reset to clean defaults */}
              <button
                onClick={handleResetToDefault}
                className="flex items-center justify-center gap-1.5 py-1 text-[10px] text-text-muted hover:text-text-primary transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Typography Defaults
              </button>
            </div>
          )}
        </div>

        {/* ── Section: Files & Tools ── */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 h-7 px-2 rounded-lg bg-surface-raised border border-white/8 hover:border-accent/40 text-[11px] font-semibold text-text-primary transition-all"
          >
            <Upload className="w-3 h-3 text-accent" />
            Import
          </button>
          <button
            onClick={() => handleExport("srt")}
            disabled={cues.length === 0 && timelineCaptionClips.length === 0}
            className="flex items-center justify-center gap-1.5 h-7 px-2 rounded-lg bg-surface-raised border border-white/8 hover:border-accent/40 text-[11px] font-semibold text-text-primary transition-all disabled:opacity-35 disabled:pointer-events-none"
          >
            <Download className="w-3 h-3 text-accent" />
            Export SRT
          </button>
          <button
            onClick={handleAddManualCaption}
            className="flex items-center justify-center gap-1.5 h-7 px-2 rounded-lg bg-surface-raised border border-white/8 hover:border-accent/40 text-[11px] font-semibold text-text-primary transition-all"
          >
            <Plus className="w-3 h-3 text-accent" />
            Add Cue
          </button>
        </div>

        {/* Error message */}
        {errorMsg && (
          <div className="flex items-start gap-2 p-2 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="flex-1">{errorMsg}</span>
          </div>
        )}
      </div>

      {/* ── Section: Interactive Subtitle Transcript / Cues List ── */}
      <div className="flex-1 flex flex-col min-h-0 border-t border-border/50">
        <div className="flex items-center justify-between px-3 py-2 shrink-0">
          <h4 className="text-[10px] font-semibold uppercase tracking-widest text-text-muted/70">
            Caption Cues
          </h4>
          <div className="flex items-center gap-1.5">
            {activeTrack && (
              <>
                <button
                  onClick={() => handleCaptionTrackMeta({ visible: !activeTrack.visible })}
                  className={`p-1 rounded hover:bg-white/10 ${activeTrack.visible ? "text-text-muted" : "text-status-warning"}`}
                  title={activeTrack.visible ? "Hide caption track" : "Show caption track"}
                >
                  {activeTrack.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                </button>
                <button
                  onClick={() => handleCaptionTrackMeta({ locked: !activeTrack.locked })}
                  className={`p-1 rounded hover:bg-white/10 ${activeTrack.locked ? "text-accent" : "text-text-muted"}`}
                  title={activeTrack.locked ? "Unlock caption track" : "Lock caption track"}
                >
                  {activeTrack.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>
              </>
            )}
            <span className="text-[10px] font-semibold tabular-nums text-text-muted bg-surface-raised px-1.5 py-0.5 rounded-full border border-white/8">
              {cues.length} cues
            </span>
          </div>
        </div>

        <div className="mx-3 mb-2 rounded-lg border border-white/8 bg-background/35 p-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-text-primary">Correct a word everywhere</span>
            {correctionCount > 0 && (
              <span className="text-[9px] tabular-nums text-accent">{correctionCount} match{correctionCount === 1 ? "" : "es"}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              value={correctionFrom}
              onChange={(event) => setCorrectionFrom(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") handleReplaceCaptionWord(); }}
              placeholder="Detected word"
              aria-label="Detected caption word"
              className="min-w-0 flex-1 h-6 rounded-md border border-white/10 bg-background px-1.5 text-[10px] text-text-primary outline-none focus:border-accent/60"
            />
            <span className="text-[10px] text-text-muted">→</span>
            <input
              value={correctionTo}
              onChange={(event) => setCorrectionTo(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") handleReplaceCaptionWord(); }}
              placeholder="Correct word"
              aria-label="Correct caption word"
              className="min-w-0 flex-1 h-6 rounded-md border border-white/10 bg-background px-1.5 text-[10px] text-text-primary outline-none focus:border-accent/60"
            />
            <button
              type="button"
              onClick={handleReplaceCaptionWord}
              disabled={!correctionFrom.trim() || !correctionTo.trim() || correctionCount === 0 || activeTrack?.locked}
              className="h-6 shrink-0 rounded-md border border-accent/30 bg-accent/10 px-2 text-[10px] font-semibold text-accent hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40"
              title="Replace this whole word in every caption cue"
            >
              Replace all
            </button>
          </div>
          <p className="mt-1 text-[9px] leading-tight text-text-muted">Timing and karaoke word timestamps stay unchanged.</p>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin px-3 pb-3 space-y-2">
          {cues.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 rounded-xl border border-dashed border-border/40 text-center">
              <Sparkles className="w-6 h-6 text-accent/60" />
              <p className="text-xs font-semibold text-text-primary">No captions on timeline</p>
              <p className="text-[10px] text-text-muted max-w-[180px]">
                Click Auto-Generate or Import to create your subtitle track.
              </p>
            </div>
          ) : (
            cues.map((cue, index) => {
              const startSec = ticksToSeconds(cue.startTicks);
              const durationSec = ticksToSeconds(cue.endTicks - cue.startTicks);

              // Safe-zone check
              const estimatedWidth = Math.min(1536, cue.text.length * 18);
              const compliance = checkSafeZoneCompliance(
                { x: (canvasWidth - estimatedWidth) / 2, y: canvasHeight * 0.82, width: estimatedWidth, height: 60 },
                canvasWidth,
                canvasHeight,
              );

              return (
                <div
                  key={cue.id}
                  className={`group flex flex-col gap-1.5 p-2 rounded-xl border transition-all ${
                    !compliance.isTitleSafe
                      ? "bg-status-warning/5 border-status-warning/30"
                      : "bg-surface-raised/70 border-white/8 hover:border-white/18"
                  }`}
                >
                  {/* Cue Header */}
                  <div className="flex items-center gap-2 text-[10px] text-text-muted">
                    <span className="w-4 h-4 flex items-center justify-center rounded bg-accent/15 text-accent font-bold text-[9px]">
                      {index + 1}
                    </span>

                    {/* Jump playhead to start */}
                    <button
                      onClick={() => seek(startSec)}
                      className="flex items-center gap-1 font-mono hover:text-accent transition-colors cursor-pointer"
                      title="Seek playhead to cue"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" />
                      {formatSrtTimestamp(cue.startTicks)}
                    </button>
                    <span className="text-text-muted/40">→</span>
                    <span className="font-mono">{formatSrtTimestamp(cue.endTicks)}</span>

                    <div className="hidden group-hover:flex items-center gap-1 ml-1">
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        defaultValue={startSec.toFixed(2)}
                        onBlur={(event) => handleCueTimingChange(cue, "startTicks", secondsToTicks(Number(event.target.value)))}
                        className="w-12 h-5 px-1 rounded bg-background border border-white/10 text-[9px] font-mono text-text-primary"
                        aria-label="Cue start time in seconds"
                      />
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        defaultValue={(startSec + durationSec).toFixed(2)}
                        onBlur={(event) => handleCueTimingChange(cue, "endTicks", secondsToTicks(Number(event.target.value)))}
                        className="w-12 h-5 px-1 rounded bg-background border border-white/10 text-[9px] font-mono text-text-primary"
                        aria-label="Cue end time in seconds"
                      />
                    </div>

                    <span className="flex-1" />

                    {!compliance.isTitleSafe && (
                      <span className="text-[8px] font-bold text-status-warning bg-status-warning/10 px-1 py-0.5 rounded border border-status-warning/20">
                        Safe Zone
                      </span>
                    )}

                    <button
                      onClick={() => handleCueSplit(cue)}
                      className="opacity-0 group-hover:opacity-100 text-text-muted hover:text-accent transition-opacity"
                      title="Split cue at playhead"
                      disabled={playheadTime <= startSec || playheadTime >= startSec + durationSec}
                    >
                      <Scissors className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => handleCueMergeNext(cue)}
                      className="opacity-0 group-hover:opacity-100 text-text-muted hover:text-accent transition-opacity"
                      title="Merge with next cue"
                    >
                      <GitMerge className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => handleCueDelete(cue.id)}
                      className="opacity-0 group-hover:opacity-100 text-text-muted hover:text-destructive transition-opacity"
                      title="Delete cue"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Textarea */}
                  <textarea
                    value={cue.text}
                    onChange={(e) => handleCueTextChange(cue, e.target.value)}
                    className="w-full min-h-[40px] p-1.5 bg-background/50 focus:bg-background/80 border border-white/8 focus:border-accent/60 rounded-md text-xs text-text-primary resize-none outline-none transition-colors"
                    placeholder="Subtitle text…"
                  />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
