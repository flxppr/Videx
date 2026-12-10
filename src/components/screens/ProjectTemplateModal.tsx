import React, { useMemo, useState } from "react";
import { Check, Film, LayoutTemplate } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import {
  BUILTIN_PROJECT_TEMPLATES,
  type ProjectTemplate,
} from "@/features/templates/projectTemplates";

interface ProjectTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (template: ProjectTemplate, name: string) => Promise<void> | void;
}

const categoryLabels: Record<ProjectTemplate["category"], string> = {
  social: "Social",
  video: "Video",
  podcast: "Podcast",
  cinematic: "Cinematic",
};

export const ProjectTemplateModal: React.FC<ProjectTemplateModalProps> = ({
  isOpen,
  onClose,
  onCreate,
}) => {
  const [selectedId, setSelectedId] = useState(BUILTIN_PROJECT_TEMPLATES[0]?.id);
  const [projectName, setProjectName] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const selectedTemplate = useMemo(
    () =>
      BUILTIN_PROJECT_TEMPLATES.find((template) => template.id === selectedId) ??
      BUILTIN_PROJECT_TEMPLATES[0],
    [selectedId],
  );

  const handleCreate = async () => {
    if (!selectedTemplate || isCreating) return;
    setIsCreating(true);
    try {
      await onCreate(selectedTemplate, projectName.trim() || selectedTemplate.name);
      onClose();
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isCreating ? () => undefined : onClose}
      title="Start from a template"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isCreating}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={!selectedTemplate || isCreating}>
            {isCreating ? "Creating…" : "Create project"}
          </Button>
        </>
      }
    >
      <div className="p-5 space-y-5">
        <div>
          <p className="text-sm text-text-primary font-medium">
            Choose a local project setup
          </p>
          <p className="text-xs text-text-muted mt-1">
            Templates only configure the canvas, frame rate, and starter tracks. Your media stays local.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {BUILTIN_PROJECT_TEMPLATES.map((template) => {
            const selected = template.id === selectedTemplate?.id;
            return (
              <button
                key={template.id}
                type="button"
                onClick={() => {
                  setSelectedId(template.id);
                  setProjectName("");
                }}
                className={`relative text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                  selected
                    ? "border-accent/70 bg-accent/10"
                    : "border-white/8 bg-surface-raised/40 hover:border-white/20 hover:bg-surface-raised"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center">
                      {template.category === "cinematic" ? (
                        <Film className="w-4 h-4 text-accent" />
                      ) : (
                        <LayoutTemplate className="w-4 h-4 text-accent" />
                      )}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-text-primary">
                        {template.name}
                      </p>
                      <p className="text-[10px] uppercase tracking-wide text-text-muted mt-0.5">
                        {categoryLabels[template.category]} · {template.badge}
                      </p>
                    </div>
                  </div>
                  {selected && <Check className="w-4 h-4 text-accent shrink-0" />}
                </div>
                <p className="text-xs leading-relaxed text-text-muted mt-3">
                  {template.description}
                </p>
                <p className="text-[11px] text-text-muted/70 mt-3">
                  {template.initialTracks.length} starter tracks · {template.resolution} · {template.frameRate} FPS
                </p>
              </button>
            );
          })}
        </div>

        {selectedTemplate && (
          <label className="block">
            <span className="text-xs font-medium text-text-muted">Project name</span>
            <input
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder={selectedTemplate.name}
              maxLength={64}
              autoFocus
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-surface-raised px-3 py-2 text-sm text-text-primary outline-none focus:border-accent/60"
            />
          </label>
        )}
      </div>
    </Modal>
  );
};
