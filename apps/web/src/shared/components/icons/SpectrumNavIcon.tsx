import type { LucideIcon } from "lucide-react";
import type { ReactElement } from "react";
import { cx } from "@/shared/lib/cx";
import { resolveSpectrumNavDomain, type SpectrumNavDomain } from "./spectrum-nav-domain";
import "./spectrum-nav-icon.css";

export type { SpectrumNavDomain } from "./spectrum-nav-domain";
export type SpectrumNavScale = "sm" | "md" | "lg";

type TriGlyph = readonly [string, string, string];

const GLYPHS: Readonly<Record<string, TriGlyph>> = {
  home: ["M5 10.5L12 4.5l7 6V20H5Z", "M9.8 14h4.4v6H9.8Z", "M3.5 11.2L12 4l8.5 7.2M5.5 10v9.5h13V10M9.8 19.5V14h4.4v5.5"],
  make: ["M4 6a2 2 0 0 1 2-2h8.5l4 4v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z", "M13.5 10.5l5.2-5.2 2 2-5.2 5.2-2.6.6Z", "M12 4.5H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h11.5a2 2 0 0 0 2-2v-6M18.3 4.7a1.5 1.5 0 0 1 2.1 2.1L13.2 14l-3.1.8.8-3.1Z"],
  studio: ["M12 3.2A8.8 8.8 0 0 0 3.2 12a8.8 8.8 0 0 0 8.8 8.8c1.4 0 2.4-.9 2.4-2.1 0-.6-.2-1.1-.5-1.5-.3-.4-.4-.9-.1-1.3.3-.5.9-.7 1.6-.7h1.4a4 4 0 0 0 4-4A8.2 8.2 0 0 0 12 3.2Z", "M8.2 9.4a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Zm4.2-1.4a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Zm3.8 2.4a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6Z", "M12 3.2A8.8 8.8 0 0 0 3.2 12a8.8 8.8 0 0 0 8.8 8.8c1.4 0 2.4-.9 2.4-2.1 0-.6-.2-1.1-.5-1.5-.3-.4-.4-.9-.1-1.3.3-.5.9-.7 1.6-.7h1.4a4 4 0 0 0 4-4A8.2 8.2 0 0 0 12 3.2ZM7.4 13.8h.01"],
  explore: ["M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z", "M15.8 8.2l-2.1 5.5-5.5 2.1 2.1-5.5Z", "M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Zm3.8 5-2.1 5.5-5.5 2.1 2.1-5.5Z"],
  market: ["M4.5 10.5h15V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19Z", "M3.5 7.5L5.2 4h13.6l1.7 3.5a2.4 2.4 0 0 1-4.3 1.5 2.4 2.4 0 0 1-4.2 0 2.4 2.4 0 0 1-4.2 0 2.4 2.4 0 0 1-4.3-1.5Z", "M3.5 7.5L5.2 4h13.6l1.7 3.5a2.4 2.4 0 0 1-4.3 1.5 2.4 2.4 0 0 1-4.2 0 2.4 2.4 0 0 1-4.2 0 2.4 2.4 0 0 1-4.3-1.5ZM5 10.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-8.5M9.5 20.5V15h5v5.5"],
  community: ["M11.5 4.2a7.5 7.5 0 0 1 7.5 7.3 7.5 7.5 0 0 1-7.5 7.3c-1.2 0-2.4-.3-3.4-.8L4 19.2l1.2-3.6A7.2 7.2 0 0 1 4 11.5a7.5 7.5 0 0 1 7.5-7.3Z", "M8.4 10.7a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm3.6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm3.6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z", "M11.5 4.2a7.5 7.5 0 0 1 7.5 7.3 7.5 7.5 0 0 1-7.5 7.3c-1.2 0-2.4-.3-3.4-.8L4 19.2l1.2-3.6A7.2 7.2 0 0 1 4 11.5a7.5 7.5 0 0 1 7.5-7.3Z"],
  learn: ["M3.5 5.5h5.8a2.7 2.7 0 0 1 2.7 2.7v11.3a2.2 2.2 0 0 0-2.2-2.2H3.5ZM20.5 5.5h-5.8A2.7 2.7 0 0 0 12 8.2v11.3a2.2 2.2 0 0 1 2.2-2.2h6.3Z", "M14.8 5.5h3.2v6.6l-1.6-1.2-1.6 1.2Z", "M12 7.8a2.8 2.8 0 0 0-2.8-2.3H3.5v11.8h6a2.5 2.5 0 0 1 2.5 2.2m0-11.7a2.8 2.8 0 0 1 2.8-2.3h5.7v11.8h-6a2.5 2.5 0 0 0-2.5 2.2m0-11.7v11.7"],
  "virtual-studio": ["M3.5 6.5l5.5-2 6 2 5.5-2v12.8l-5.5 2-6-2-5.5 2Z", "M12 7.2a2.6 2.6 0 0 1 2.6 2.6c0 2-2.6 4.7-2.6 4.7s-2.6-2.7-2.6-4.7A2.6 2.6 0 0 1 12 7.2Z", "M3.5 6.5l5.5-2 6 2 5.5-2v12.8l-5.5 2-6-2-5.5 2Zm5.5-2v12.8m6-10.8v12.8"],
  production: ["M4 4h6v6H4Zm10 10h6v6h-6Z", "M14.5 4.5h5v5h-5Z", "M4 4h6v6H4Zm10 10h6v6h-6ZM10 7h2a2 2 0 0 1 2 2v6a2 2 0 0 0 2 2M7 10v4a3 3 0 0 0 3 3h4"],
  publish: ["M4.2 8.2L12 4l7.8 4.2v7.6L12 20l-7.8-4.2Z", "M12 12l7.8-3.8L12 4 4.2 8.2Z", "M19.8 11.2V8.2L12 4 4.2 8.2v7.6L12 20l2.2-1.2M4.2 8.2L12 12l7.8-3.8M12 12v8m3.4-2.4l1.7 1.7 3.4-3.6"],
  "all-menu": ["M4 4h6.5v6.5H4Zm9.5 9.5H20V20h-6.5Z", "M13.5 4H20v6.5h-6.5ZM4 13.5h6.5V20H4Z", "M4 4h6.5v6.5H4Zm9.5 0H20v6.5h-6.5ZM4 13.5h6.5V20H4Zm9.5 0H20V20h-6.5Z"],
  rest: ["M4.5 10h11.5v4.5a5 5 0 0 1-5 5H9.5a5 5 0 0 1-5-5Z", "M6 12h8.5v2.2a3.3 3.3 0 0 1-3.3 3.3H9.3A3.3 3.3 0 0 1 6 14.2Z", "M4.5 10h11.5v4.5a5 5 0 0 1-5 5H9.5a5 5 0 0 1-5-5Zm11.5 1h1.8a2.5 2.5 0 0 1 0 5H16M7.8 6.8V4.8m4.2 2V4.8"],
  personal: ["M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2Z", "M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2H3.8Z", "M3.8 7.5a2 2 0 0 1 2-2h4.2l2 2.2h6.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2Zm0 2.5h16.4"],
  library: ["M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Z", "M14.5 5.2l3.4-.7 2.3 14.4-3.4.7Z", "M4.5 4.5h3.5v15H4.5Zm5 0h3.5v15H9.5Zm5 .7 3.4-.7 2.3 14.4-3.4.7Z"],
  comic: ["M4 4h7.2v9.2H4Zm7.2 0H20v6.8h-8.8Z", "M11.2 10.8H20V20h-8.8Z", "M4 4h16v16H4Zm7.2 0v16M4 13.2h7.2m0-2.4H20"],
  shaper: ["M10.8 4.2a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2ZM4.5 19.5a6.3 6.3 0 0 1 12.6 0Z", "M15.2 15.8l4.3-4.3 1.7 1.7-4.3 4.3-2.3.5Z", "M10.8 11.4a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2ZM4.5 19.5a6.3 6.3 0 0 1 8.5-5.9m2.2 2.2 4.3-4.3 1.7 1.7-4.3 4.3-2.3.5Z"],
  bg3d: ["M4 7.7L12 12v8.5L4 16.3Zm16 0L12 12v8.5l8-4.2Z", "M12 3.5l8 4.2-8 4.3-8-4.3Z", "M4 7.7L12 3.5l8 4.2v8.6L12 20.5 4 16.3Zm0 0L12 12l8-4.3M12 12v8.5"],
  "studio-assets": ["M3.5 12L12 16.3 20.5 12 12 7.7Z", "M3.5 7.8L12 3.5l8.5 4.3L12 12.1Z", "M3.5 7.8L12 3.5l8.5 4.3L12 12.1Zm0 4.2L12 16.3 20.5 12M3.5 16.2L12 20.5l8.5-4.3"],
  "workspace-team": ["M9 5.6a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2Zm7.5 1a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z", "M3.8 19.4a5.2 5.2 0 0 1 10.4 0Z", "M9 11.8a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2ZM3.8 19.4a5.2 5.2 0 0 1 10.4 0m2.3-7.6a2.6 2.6 0 1 0 0-5.2m3.7 12.8a4.2 4.2 0 0 0-3-4"],
};

const ALIAS: Readonly<Record<string, string>> = {
  "workspace-home": "home", "shortcut-canvas": "make", "shortcut-character": "shaper",
  "shortcut-bg3d": "bg3d", "shortcut-assets": "studio-assets", "shortcut-virtual-studio": "virtual-studio",
  "shortcut-team": "workspace-team", create: "studio", "studio-hub": "studio", "start-create": "studio",
  discover: "explore", "discover-hub": "explore", "discover-inspire": "explore",
  grow: "learn", "learn-prepare": "learn", connect: "workspace-team", "connect-manage": "workspace-team",
  "community-hub": "community", "market-hub": "market", "personal-library-hub": "library",
};

export interface SpectrumNavIconProps {
  readonly id: string;
  readonly fallbackIcon: LucideIcon;
  readonly href?: string;
  readonly domain?: SpectrumNavDomain;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly badge?: boolean;
  readonly bare?: boolean;
  readonly scale?: SpectrumNavScale;
  readonly tone?: "domain" | "on-accent";
  readonly className?: string;
  readonly badgeClassName?: string;
}

export function SpectrumNavIcon({
  id, fallbackIcon: Fallback, href, domain, size = 18, strokeWidth = 1.65,
  badge = false, bare = false, scale = "md", tone = "domain", className, badgeClassName,
}: SpectrumNavIconProps): ReactElement {
  const d = domain ?? resolveSpectrumNavDomain(id, href);
  const key = ALIAS[id] ?? id;
  const g = GLYPHS[key];
  const cls = cx("spectrum-nav-svg", tone === "on-accent" && "spectrum-nav-svg--on-accent", className);
  const domAttr = badge && !bare ? undefined : d;

  const svg = g ? (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"
      data-spectrum-domain={domAttr} data-spectrum-glyph={key} className={cls}>
      <path data-duotone-layer="wash" d={g[0]} stroke="none" />
      <path data-duotone-layer="secondary" d={g[1]} stroke="none" />
      <path data-duotone-layer="primary" d={g[2]} fill="none" />
    </svg>
  ) : (
    <Fallback size={size} strokeWidth={strokeWidth} aria-hidden="true" focusable="false"
      data-spectrum-domain={domAttr} className={cls} />
  );

  if (!badge || bare) return svg;
  return (
    <span className={cx("spectrum-duotone-icon spectrum-nav-badge", badgeClassName)}
      data-spectrum-domain={d} data-icon-scale={scale}
      data-nav-tone={tone === "on-accent" ? "on-accent" : undefined} aria-hidden="true">
      {svg}
    </span>
  );
}
