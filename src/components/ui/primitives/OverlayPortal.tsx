import React, { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * The one application-level layer for UI that must sit above editor surfaces.
 *
 * Keeping the target outside #root is important in the desktop editor: preview
 * canvases, transforms, filters, and native-backed surfaces can each create a
 * stacking context that cannot be escaped by a child z-index.
 */
export const VIDEX_OVERLAY_ROOT_ID = "overlay-root";

export const OverlayPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === "undefined") return null;

  const root = document.getElementById(VIDEX_OVERLAY_ROOT_ID) ?? document.body;
  return createPortal(children, root);
};

type OverlayPopoverPlacement = "top-start" | "top-end" | "bottom-start" | "bottom-end";

interface OverlayPopoverProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "style" | "className"> {
  anchorRef: React.RefObject<HTMLElement | null>;
  panelRef?: React.RefObject<HTMLDivElement | null>;
  placement: OverlayPopoverPlacement;
  className?: string;
}

/**
 * Positions a dropdown relative to an editor control while keeping the panel
 * in the application overlay layer. The panel is remeasured on resize/scroll
 * so it does not become detached from its trigger while the workspace moves.
 */
export const OverlayPopover: React.FC<OverlayPopoverProps> = ({
  anchorRef,
  panelRef,
  placement,
  className = "",
  children,
  ...rest
}) => {
  const internalPanelRef = React.useRef<HTMLDivElement>(null);
  const resolvedPanelRef = panelRef ?? internalPanelRef;
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: "hidden" });

  useLayoutEffect(() => {
    const updatePosition = () => {
      const anchor = anchorRef.current;
      const panel = resolvedPanelRef.current;
      if (!anchor || !panel) return;

      const anchorRect = anchor.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      const gap = 6;
      const padding = 8;
      const opensAbove = placement.startsWith("top");
      const alignsEnd = placement.endsWith("end");

      let left = alignsEnd
        ? anchorRect.right - panelRect.width
        : anchorRect.left;
      let top = opensAbove
        ? anchorRect.top - panelRect.height - gap
        : anchorRect.bottom + gap;

      left = Math.max(padding, Math.min(left, window.innerWidth - panelRect.width - padding));
      top = Math.max(padding, Math.min(top, window.innerHeight - panelRect.height - padding));

      setStyle({ left, top, visibility: "visible" });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, placement, resolvedPanelRef]);

  return (
    <OverlayPortal>
      <div ref={resolvedPanelRef} className={`videx-popover fixed ${className}`} style={style} {...rest}>
        {children}
      </div>
    </OverlayPortal>
  );
};
