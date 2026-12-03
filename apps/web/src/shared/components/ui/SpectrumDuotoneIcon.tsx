import type { LucideIcon } from "lucide-react";
import type { CSSProperties, ReactElement } from "react";
import type { SpectrumDomainKind } from "./spectrum-duotone-domain";

export interface SpectrumDuotoneIconProps {
  domain?: SpectrumDomainKind;
  icon?: LucideIcon;
  size?: number | "sm" | "md" | "lg";
  strokeWidth?: number;
  variant?: "wash" | "bare";
  label?: string;
  className?: string;
}

const G: Record<SpectrumDomainKind, [string, string]> = {
  draw: ["M5 18l5-5 2 2-7 3Z", "M14 6l4 4-8 8-4 1 1-4z"],
  "3d": ["M12 4l7 4-7 4-7-4Z", "M12 4v16m7-12-7 4-7-4m0 0v8l7 4 7-4V8"],
  character: ["M12 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z", "M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-6 8c0-3 3-5 6-5s6 2 6 5"],
  market: ["M5 9h14l-1 10H6Z", "M5 9h14l-1 10H6zm4 0V7a3 3 0 0 1 6 0v2"],
  collab: ["M16 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z", "M10 14.5A4.5 4.5 0 1 1 14 8m-2 7.5a3.5 3.5 0 1 0 7 0 3.5 3.5 0 0 0-7 0Z"],
};

export function SpectrumDuotoneIcon({
  domain = "draw", icon: Icon, size = "md", strokeWidth = 1.5, variant = "wash", label, className,
}: SpectrumDuotoneIconProps): ReactElement {
  const n = typeof size === "number" ? size : 0;
  const [s, p] = G[domain];
  return (
    <span
      data-spectrum-domain={domain} data-duotone-icon={domain} data-icon-scale={n ? undefined : size}
      style={n ? ({ "--spectrum-duotone-box": `${Math.max(16, Math.round(n * 1.45))}px` } as CSSProperties) : undefined}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={!label || undefined}
      className={`spectrum-duotone-icon${variant === "bare" ? " spectrum-duotone-icon--bare" : ""}${className ? ` ${className}` : ""}`}
    >
      {Icon ? <Icon size={n || 18} strokeWidth={strokeWidth} aria-hidden /> : (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect data-duotone-layer="wash" x={2.5} y={2.5} width={19} height={19} rx={5.5} />
          <path data-duotone-layer="secondary" fillOpacity={0.28} strokeWidth={1.25} d={s} />
          <path data-duotone-layer="primary" d={p} />
        </svg>
      )}
    </span>
  );
}
