import React, { useCallback } from "react";
import { Sparkles, SlidersHorizontal, Trash2, Filter, Eye, EyeOff, RotateCcw, ChevronUp, ChevronDown } from "lucide-react";
import type { Clip } from "@/types";
import { PropertySlider } from "./primitives/PropertySlider";
import { PropertySection } from "./primitives/PropertySection";

interface EffectsFiltersSectionProps {
  selectedClip: Clip;
  handleUpdate: (key: string, value: any) => void;
}

export const EffectsFiltersSection: React.FC<EffectsFiltersSectionProps> = ({
  selectedClip,
  handleUpdate,
}) => {
  const appliedFilter = selectedClip.filter;
  const appliedEffects = selectedClip.effects || [];

  const handleFilterIntensityChange = useCallback(
    (value: number) => {
      if (!appliedFilter) return;
      handleUpdate("filter", {
        ...appliedFilter,
        intensity: value / 100,
      });
    },
    [appliedFilter, handleUpdate]
  );

  const removeFilter = useCallback(() => {
    handleUpdate("filter", undefined);
  }, [handleUpdate]);

  const handleEffectIntensityChange = useCallback(
    (effectId: string, value: number) => {
      const updated = appliedEffects.map((fx) =>
        fx.id === effectId ? { ...fx, intensity: value / 100 } : fx
      );
      handleUpdate("effects", updated);
    },
    [appliedEffects, handleUpdate]
  );

  const removeEffect = useCallback(
    (effectId: string) => {
      const updated = appliedEffects.filter((fx) => fx.id !== effectId);
      handleUpdate("effects", updated.length > 0 ? updated : undefined);
    },
    [appliedEffects, handleUpdate]
  );

  const toggleEffect = useCallback(
    (effectId: string) => {
      handleUpdate(
        "effects",
        appliedEffects.map((effect) =>
          effect.id === effectId ? { ...effect, enabled: effect.enabled === false } : effect,
        ),
      );
    },
    [appliedEffects, handleUpdate],
  );

  const moveEffect = useCallback(
    (effectId: string, direction: -1 | 1) => {
      const index = appliedEffects.findIndex((effect) => effect.id === effectId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= appliedEffects.length) return;
      const next = [...appliedEffects];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      handleUpdate("effects", next);
    },
    [appliedEffects, handleUpdate],
  );

  const hasFilter = !!appliedFilter;
  const hasEffects = appliedEffects.length > 0;

  if (!hasFilter && !hasEffects) {
    return null;
  }

  return (
    <div className="space-y-3">
      {/* Filters Section */}
      {hasFilter && (
        <PropertySection title="Applied Filter" icon={<Filter className="w-3.5 h-3.5 text-accent-soft" />}>
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-surface-raised/40 border border-border/30 rounded-lg p-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-text-primary truncate">
                  {appliedFilter.name}
                </p>
                <p className="text-[10px] text-text-muted mt-0.5">Color Filter</p>
              </div>
              <button
                onClick={removeFilter}
                className="w-7 h-7 rounded-md bg-surface-raised hover:bg-red-500/10 text-text-muted hover:text-red-400 flex items-center justify-center transition-all cursor-pointer border border-transparent hover:border-red-500/20"
                title="Remove Filter"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <PropertySlider
              label="Intensity"
              value={Math.round(appliedFilter.intensity * 100)}
              min={0}
              max={100}
              step={1}
              suffix="%"
              onChange={handleFilterIntensityChange}
              compact
            />
            <button
              type="button"
              onClick={() => handleUpdate("filter", { ...appliedFilter, intensity: 1 })}
              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
            >
              <RotateCcw className="h-3 w-3" /> Reset intensity
            </button>
          </div>
        </PropertySection>
      )}

      {/* Effects Section */}
      {hasEffects && (
        <PropertySection title="Video Effects" icon={<Sparkles className="w-3.5 h-3.5 text-accent-soft" />}>
          <div className="space-y-4">
            {appliedEffects.map((effect, index) => (
              <div
                key={effect.id}
                className="space-y-2 border-b border-border/30 pb-3 last:border-0 last:pb-0"
              >
                <div className="flex items-center justify-between bg-surface-raised/40 border border-border/30 rounded-lg p-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-text-primary truncate">
                      {effect.name}
                    </p>
                    <p className="text-[10px] text-text-muted mt-0.5">Render Effect</p>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => toggleEffect(effect.id)}
                      className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${effect.enabled === false ? "bg-surface-raised text-text-muted" : "bg-accent/10 text-accent"}`}
                      title={effect.enabled === false ? "Enable effect" : "Disable effect"}
                      aria-label={effect.enabled === false ? `Enable ${effect.name || "effect"}` : `Disable ${effect.name || "effect"}`}
                    >
                      {effect.enabled === false ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <button type="button" onClick={() => moveEffect(effect.id, -1)} disabled={index === 0} className="rounded p-1 text-text-muted hover:bg-surface-raised hover:text-text-primary disabled:opacity-30" title="Move effect up" aria-label="Move effect up"><ChevronUp className="h-3 w-3" /></button>
                    <button type="button" onClick={() => moveEffect(effect.id, 1)} disabled={index === appliedEffects.length - 1} className="rounded p-1 text-text-muted hover:bg-surface-raised hover:text-text-primary disabled:opacity-30" title="Move effect down" aria-label="Move effect down"><ChevronDown className="h-3 w-3" /></button>
                    <button
                      type="button"
                      onClick={() => removeEffect(effect.id)}
                      className="flex h-7 w-7 items-center justify-center rounded-md bg-surface-raised text-text-muted transition-all hover:border-red-500/20 hover:bg-red-500/10 hover:text-red-400"
                      title="Remove effect"
                      aria-label={`Remove ${effect.name || "effect"}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <PropertySlider
                  label="Intensity"
                  value={Math.round(effect.intensity * 100)}
                  min={0}
                  max={100}
                  step={1}
                  suffix="%"
                  onChange={(val) => handleEffectIntensityChange(effect.id, val)}
                  compact
                />
                <button
                  type="button"
                  onClick={() => handleUpdate("effects", appliedEffects.map((item) => item.id === effect.id ? { ...item, intensity: 1, enabled: true, keyframes: undefined } : item))}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-text-muted transition-colors hover:bg-surface-raised hover:text-text-primary"
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              </div>
            ))}
          </div>
        </PropertySection>
      )}
    </div>
  );
};
