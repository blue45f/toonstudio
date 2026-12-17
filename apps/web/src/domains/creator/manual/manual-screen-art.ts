import {
  Box,
  Brush,
  Camera,
  Download,
  Eraser,
  Eye,
  ImageIcon,
  MousePointer2,
  Move3d,
  PaintBucket,
  Play,
  Rotate3d,
  Scaling,
  SendHorizontal,
  Sparkles,
  Type,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";

import { MANUAL_SURFACES, type ManualSurface } from "./manual-screen-map";

/** 영역 안에 그리는 작은 화면 요소. 모두 장식이며, 뜻은 범례(figcaption)가 전달한다. */
export type RegionArt =
  | { readonly kind: "icons"; readonly icons: readonly LucideIcon[]; readonly direction: "row" | "column" }
  | { readonly kind: "lines"; readonly count: number }
  | { readonly kind: "thumbs"; readonly count: number }
  | { readonly kind: "panels" }
  | { readonly kind: "figure" }
  | { readonly kind: "input" }
  | { readonly kind: "chips"; readonly count: number };

export const REGION_ART: Readonly<Record<string, RegionArt>> = {
  "editor:topbar": { kind: "chips", count: 3 },
  "editor:tools": { kind: "icons", icons: [Brush, Eraser, MousePointer2, PaintBucket, Type], direction: "column" },
  "editor:canvas": { kind: "panels" },
  "editor:panel": { kind: "lines", count: 4 },
  "editor:pages": { kind: "thumbs", count: 6 },
  "three:library": { kind: "lines", count: 4 },
  "three:gizmo": { kind: "icons", icons: [MousePointer2, Move3d, Rotate3d, Scaling, Camera], direction: "column" },
  "three:viewport": { kind: "figure" },
  "three:inspector": { kind: "chips", count: 4 },
  "three:poses": { kind: "thumbs", count: 5 },
  "ai:director": { kind: "icons", icons: [Sparkles], direction: "row" },
  "ai:suggestions": { kind: "lines", count: 4 },
  "ai:request": { kind: "input" },
  "ai:answer": { kind: "lines", count: 2 },
  "music:mode": { kind: "chips", count: 2 },
  "music:presets": { kind: "chips", count: 3 },
  "music:brief": { kind: "lines", count: 3 },
  "music:library": { kind: "icons", icons: [Play, Play, Play], direction: "column" },
  "toolchain:connection": { kind: "input" },
  "toolchain:tools": { kind: "lines", count: 4 },
  "toolchain:queue": { kind: "lines", count: 3 },
  "toolchain:results": { kind: "icons", icons: [Download, Download], direction: "row" },
  "publish:manuscript": { kind: "thumbs", count: 3 },
  "publish:distribution": { kind: "chips", count: 3 },
  "publish:preview": { kind: "icons", icons: [Eye, ImageIcon], direction: "row" },
  "publish:result": { kind: "icons", icons: [SendHorizontal, Box], direction: "row" },
};

export function gridStyle(surface: ManualSurface): CSSProperties {
  const info = MANUAL_SURFACES[surface];
  return {
    gridTemplateAreas: info.areas.map((row) => `"${row}"`).join(" "),
    gridTemplateColumns: info.columns,
    gridTemplateRows: info.rows,
  };
}
