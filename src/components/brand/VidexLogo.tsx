import React from "react";

/** Theme-aware Videx mark. Inline SVG lets the active UI theme drive the
 * accent and surface colors instead of baking the dark logo into an image. */
export const VidexLogo: React.FC<{ className?: string; title?: string }> = ({
  className = "h-8 w-8",
  title = "Videx",
}) => (
  <svg
    viewBox="0 0 128 128"
    role="img"
    aria-label={title}
    className={className}
  >
    <rect
      width="128"
      height="128"
      rx="28"
      fill="var(--clypra-surface-panel, #101318)"
    />
    <path
      d="M27 31h18l19 46 19-46h18L72 98H56z"
      fill="var(--clypra-interaction-focus, var(--color-accent, #7dd3fc))"
    />
    <path
      d="M27 31h18l19 46 5-12-18-45H27z"
      fill="var(--clypra-text-primary, #e2e8f0)"
      opacity=".9"
    />
  </svg>
);
