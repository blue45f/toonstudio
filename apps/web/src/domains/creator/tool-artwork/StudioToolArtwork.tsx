import {
  AudioLines, Blend, Box, Boxes, Brush, Circle, CircleDashed, Clapperboard,
  Contrast, Crop, Droplet, Eraser, Focus, FolderOpen, Frame, Grid2x2, Hand, Image, Images, Lasso, LassoSelect, LayoutGrid, LayoutPanelLeft,
  History, House, Layers, Link2, MessageCircle, MousePointer2, PaintBucket, Palette,
  MapPin, Move3d, PenTool, PersonStanding, Pipette, RectangleHorizontal, RotateCw, Save, Scaling, Search, Shapes,
  Spline, SquareDashed, Type, Upload, UserRound, Users, Waves,
  type LucideIcon,
} from "lucide-react";

import { IconArtwork } from "@/shared/components/icons/IconArtwork";

import "./StudioToolArtwork.css";

/** 도구 키마다 고유 선 글리프(lucide)를 보존한다. */
const tools = {
  pen: PenTool, eraser: Eraser, brush: Brush, color: Palette,
  layers: Layers, select: MousePointer2, fill: PaintBucket, frame: LayoutPanelLeft,
  bubble: MessageCircle, bg3d: Box, character: UserRound, mannequin: PersonStanding,
  save: Save, search: Search, history: History, export: Upload,
  share: Link2, team: Users, projects: FolderOpen, tools: LayoutGrid,
  animation: Clapperboard, space: House, model: Boxes, sound: AudioLines,
  transform: Scaling, hand: Hand, pixel: Grid2x2, blend: Blend,
  wetMix: Droplet, lightDark: Contrast, liquify: Waves, lassoFill: LassoSelect,
  dropper: Pipette, selectRect: SquareDashed, selectCircle: CircleDashed, lasso: Lasso,
  crop: Crop, shapes: Shapes, rect: RectangleHorizontal, oval: Circle,
  text: Type, image: Image, pin: MapPin, guides: Spline,
  pose: Move3d, references: Images, fit: Focus, rotate: RotateCw,
  drawingDesk: PenTool, storyboard: Frame, performer: UserRound,
  environment: House, stageProp: Box, manuscript: Upload,
} as const satisfies Record<string, LucideIcon>;

export type StudioArtworkTool = keyof typeof tools;
/** 호출부 호환용. */
export type StudioToolArtworkVariant = "glyph" | "art";

type ToolFamily = "ink" | "erase" | "color" | "select" | "comic" | "spatial" | "utility";
type TriLayerToolGlyph = readonly [wash: string, secondary: string, primary: string];

const TOOL_FAMILY: Readonly<Record<StudioArtworkTool, ToolFamily>> = {
  pen: "ink", brush: "ink", pixel: "ink", drawingDesk: "ink",
  eraser: "erase", blend: "erase", wetMix: "erase", liquify: "erase",
  color: "color", fill: "color", lassoFill: "color", dropper: "color", lightDark: "color",
  select: "select", selectRect: "select", selectCircle: "select", lasso: "select",
  transform: "select", crop: "select", hand: "select", fit: "select", rotate: "select",
  frame: "comic", bubble: "comic", text: "comic", shapes: "comic", rect: "comic",
  oval: "comic", image: "comic", storyboard: "comic", animation: "comic", sound: "comic", guides: "comic",
  bg3d: "spatial", character: "spatial", mannequin: "spatial", pose: "spatial", model: "spatial",
  space: "spatial", performer: "spatial", environment: "spatial", stageProp: "spatial",
  layers: "utility", pin: "utility", tools: "utility", save: "utility", search: "utility",
  history: "utility", export: "utility", share: "utility", team: "utility", projects: "utility",
  references: "utility", manuscript: "utility",
};

/** 핵심 19종 도구 전용 3계층 컬러 듀오톤 SVG (stroke-width="1.75", 도구별 100% 고유 윤곽). */
const CORE_TOOL_GLYPHS: Readonly<Partial<Record<StudioArtworkTool, TriLayerToolGlyph>>> = {
  pen: [
    "M12 19l7-7-3-3-7 7-1.8 4.8Z",
    "M14.2 7.2l2.6 2.6 2.7-2.7-2.6-2.6Z",
    "M12 19l7-7-3-3-7 7-1.8 4.8Zm2-11.5L17 4.5 19.5 7l-3 3M3 20.5l4.2-1.2M11 13l1.2-1.2",
  ],
  eraser: [
    "M7.5 19.5l-4-4a2 2 0 0 1 0-2.8l8.8-8.8a2 2 0 0 1 2.8 0l5.4 5.4a2 2 0 0 1 0 2.8l-7.4 7.4Z",
    "M11.6 4.6l7.8 7.8-3.8 3.8-7.8-7.8Z",
    "M7.5 19.5l-4-4a2 2 0 0 1 0-2.8l8.8-8.8a2 2 0 0 1 2.8 0l5.4 5.4a2 2 0 0 1 0 2.8l-7.4 7.4Zm-1 0h14M10.4 7.2l6.4 6.4",
  ],
  brush: [
    "M19.5 4.5a2.1 2.1 0 0 1 0 3L11.8 15.2l-3-3L16.5 4.5a2.1 2.1 0 0 1 3 0Z",
    "M8.8 12.2c-2.6.4-4 2.1-4.3 4.8-.1 1-.6 1.9-1.5 2.5 2.4.7 5.6.3 7.5-1.5 1.1-1.1 1.5-2.2 1.3-3.4Z",
    "M19.5 4.5a2.1 2.1 0 0 1 0 3L11.8 15.2l-3-3L16.5 4.5a2.1 2.1 0 0 1 3 0ZM8.8 12.2c-2.6.4-4 2.1-4.3 4.8-.1 1-.6 1.9-1.5 2.5 2.4.7 5.6.3 7.5-1.5 1.1-1.1 1.5-2.2 1.3-3.4",
  ],
  color: [
    "M12 3.2A8.8 8.8 0 0 0 3.2 12a8.8 8.8 0 0 0 8.8 8.8c1.4 0 2.4-.9 2.4-2.1 0-.6-.2-1.1-.5-1.5-.3-.4-.4-.9-.1-1.3.3-.5.9-.7 1.6-.7h1.4a4 4 0 0 0 4-4A8.2 8.2 0 0 0 12 3.2Z",
    "M8 9.2a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Zm4.4-1.3a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Zm3.9 2.5a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8Z",
    "M12 3.2A8.8 8.8 0 0 0 3.2 12a8.8 8.8 0 0 0 8.8 8.8c1.4 0 2.4-.9 2.4-2.1 0-.6-.2-1.1-.5-1.5-.3-.4-.4-.9-.1-1.3.3-.5.9-.7 1.6-.7h1.4a4 4 0 0 0 4-4A8.2 8.2 0 0 0 12 3.2ZM7.4 13.8h.01",
  ],
  layers: [
    "M3.5 12L12 16.4 20.5 12 12 7.6Z",
    "M3.5 7.8L12 3.4l8.5 4.4L12 12.2Z",
    "M3.5 7.8L12 3.4l8.5 4.4L12 12.2Zm0 4.2L12 16.4 20.5 12M3.5 16.2L12 20.6l8.5-4.4",
  ],
  select: [
    "M4.8 4l5.4 15.6 2.5-5.6 5.6-2.5Z",
    "M13.5 13.5l5.5 5.5-2 2-5.5-5.5Z",
    "M4.8 4l5.4 15.6 2.5-5.6 5.6-2.5Zm8 9.2l5.8 5.8",
  ],
  fill: [
    "M4.5 11.5l6.8-6.8 7.2 7.2-6.8 6.8a1.8 1.8 0 0 1-2.6 0l-4.6-4.6a1.8 1.8 0 0 1 0-2.6Z",
    "M19 14c1.3 1.7 2 2.9 2 3.9a2 2 0 0 1-4 0c0-1 .7-2.2 2-3.9ZM5.5 11.5h12l-5.8 5.8a1.5 1.5 0 0 1-2.2 0Z",
    "M4.5 11.5l6.8-6.8 7.2 7.2-6.8 6.8a1.8 1.8 0 0 1-2.6 0l-4.6-4.6a1.8 1.8 0 0 1 0-2.6ZM10 3.5l2.5 2.5M4.8 11.8h12.8M19 14c1.3 1.7 2 2.9 2 3.9a2 2 0 0 1-4 0c0-1 .7-2.2 2-3.9Z",
  ],
  frame: [
    "M3.8 4h16.4v16H3.8Z",
    "M12.4 10.6h7.8V20h-7.8Z",
    "M3.8 4h16.4v16H3.8Zm8.4 0v16M3.8 12.4h8.4m0-1.8h8",
  ],
  bubble: [
    "M12 4.2c4.8 0 8.5 3.1 8.5 7s-3.7 7-8.5 7c-1.3 0-2.5-.2-3.6-.7L4 19.6l1.1-3.5A6.7 6.7 0 0 1 3.5 11.2c0-3.9 3.7-7 8.5-7Z",
    "M8 9.8h8v1.8H8Zm0 3.2h5.2v1.8H8Z",
    "M12 4.2c4.8 0 8.5 3.1 8.5 7s-3.7 7-8.5 7c-1.3 0-2.5-.2-3.6-.7L4 19.6l1.1-3.5A6.7 6.7 0 0 1 3.5 11.2c0-3.9 3.7-7 8.5-7Z",
  ],
  bg3d: [
    "M4 7.8L12 12v8.4L4 16.2Zm16 0L12 12v8.4l8-4.2Z",
    "M12 3.6l8 4.2-8 4.2-8-4.2Z",
    "M4 7.8L12 3.6l8 4.2v8.4L12 20.4 4 16.2Zm0 0L12 12l8-4.2M12 12v8.4",
  ],
  character: [
    "M12 4.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6ZM4.8 19.8a7.2 7.2 0 0 1 14.4 0Z",
    "M12 5.4a2.6 2.6 0 0 1 2.4 3.5 3.6 3.6 0 0 1-4.8 0A2.6 2.6 0 0 1 12 5.4Z",
    "M12 11.8a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6ZM4.8 19.8a7.2 7.2 0 0 1 14.4 0",
  ],
  mannequin: [
    "M12 3.5a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2ZM9.4 9.5h5.2l-.9 5.5h-3.4Z",
    "M12 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8ZM6.2 9.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm11.6 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z",
    "M12 7.7a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2ZM5.5 9.8l6.5 1.4 6.5-1.4M12 11.2v4.3m0 0L8.8 20.4M12 15.5l3.2 4.9",
  ],
  pin: [
    "M12 3.5a6.5 6.5 0 0 1 6.5 6.5c0 4.5-6.5 10.5-6.5 10.5S5.5 14.5 5.5 10A6.5 6.5 0 0 1 12 3.5Z",
    "M12 7.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z",
    "M12 3.5a6.5 6.5 0 0 1 6.5 6.5c0 4.5-6.5 10.5-6.5 10.5S5.5 14.5 5.5 10A6.5 6.5 0 0 1 12 3.5Zm0 8.8a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z",
  ],
  tools: [
    "M4 4h6.8v6.8H4Zm9.2 9.2H20V20h-6.8Z",
    "M13.2 4H20v6.8h-6.8ZM4 13.2h6.8V20H4Z",
    "M4 4h6.8v6.8H4Zm9.2 0H20v6.8h-6.8ZM4 13.2h6.8V20H4Zm9.2 0H20V20h-6.8Z",
  ],
  save: [
    "M4.5 5.5a1.5 1.5 0 0 1 1.5-1.5h10.5l3 3V18.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5Z",
    "M8 4h6.5v4.5H8ZM7.8 13.5h8.4V20H7.8Z",
    "M4.5 5.5a1.5 1.5 0 0 1 1.5-1.5h10.5l3 3V18.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5ZM8 4v4.5h6.5V4M7.8 20v-6.5h8.4V20",
  ],
  search: [
    "M10.8 4.4a6.4 6.4 0 1 0 0 12.8 6.4 6.4 0 0 0 0-12.8Z",
    "M13.2 7.8a3.2 3.2 0 0 0-4.2 0 1 1 0 0 0 1.4 1.4 1.3 1.3 0 0 1 1.4 0 1 1 0 0 0 1.4-1.4Z",
    "M10.8 17.2a6.4 6.4 0 1 0 0-12.8 6.4 6.4 0 0 0 0 12.8Zm4.6-1.8 4.6 4.6",
  ],
  history: [
    "M12 4.2a7.8 7.8 0 1 1-7.8 7.8 7.8 7.8 0 0 1 7.8-7.8Z",
    "M12 7.5a4.5 4.5 0 0 1 4.5 4.5H12Z",
    "M4.2 12a7.8 7.8 0 1 0 2.3-5.5L4.2 8.8M4.2 4.8v4h4M12 8v4l2.8 1.8",
  ],
  export: [
    "M4.5 14.5h15v5h-15Z",
    "M12 3.6l4.6 4.6h-3v5.6h-3.2V8.2h-3Z",
    "M4.5 14.8v4.2a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4.2M12 4.2v10M8.2 8 12 4.2 15.8 8",
  ],
  share: [
    "M9.2 15.5a3.8 3.8 0 0 1 0-7.6h2.2v7.6Zm5.6-7.6a3.8 3.8 0 0 1 0 7.6h-2.2V7.9Z",
    "M8.5 10.6h7v2.8h-7Z",
    "M10.2 15.5H8.8a3.8 3.8 0 0 1 0-7.6h1.4m3.6 0h1.4a3.8 3.8 0 0 1 0 7.6h-1.4M8.8 11.7h6.4",
  ],
};

/** 다른 화면과 역할이 같은 도구는 같은 그림을 쓴다. 값이 없으면 도구 이름과 그림 이름이 일치한다. */
const TOOL_PRINT: Readonly<Partial<Record<StudioArtworkTool, string>>> = {
  pen: "make", color: "palette", layers: "studio-assets", frame: "comic",
  character: "shaper", mannequin: "pose", search: "explore", team: "workspace-team",
  projects: "studio", tools: "all-menu", space: "virtual-studio", model: "bg3d",
  sound: "audio", drawingDesk: "write", storyboard: "draft", performer: "profile",
  environment: "scene", manuscript: "document",
};

export function StudioToolArtwork({
  tool,
  className = "",
}: {
  readonly tool: StudioArtworkTool;
  readonly className?: string;
  readonly variant?: StudioToolArtworkVariant;
}) {
  const family = TOOL_FAMILY[tool];
  const triLayer = CORE_TOOL_GLYPHS[tool];
  const Glyph = tools[tool];

  return (
    <span
      className={`studio-tool-art ${className}`.trim()}
      data-studio-tool-art={tool}
      data-studio-tool-art-variant="glyph"
      data-studio-tool-art-layer={triLayer ? "tri" : "chip"}
      data-tool-family={family}
      aria-hidden="true"
    >
      <svg
        className={`studio-tool-art__glyph studio-tool-art__glyph--${tool}`}
        viewBox="0 0 24 24"
        width="24"
        height="24"
        fill="none"
        stroke="var(--tool-primary, currentColor)"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <IconArtwork glyph={TOOL_PRINT[tool] ?? tool} />
        {triLayer ? <>
          <path data-tool-layer="wash" d={triLayer[0]} fill="var(--tool-wash)" stroke="none" />
          <path data-tool-layer="secondary" d={triLayer[1]} fill="var(--tool-secondary)" stroke="none" />
          <path data-tool-layer="primary" d={triLayer[2]} stroke="var(--tool-primary)" fill="none" />
        </> : <Glyph data-icon-lines="" size={24} strokeWidth={1.75} aria-hidden="true" focusable="false" />}
      </svg>
    </span>
  );
}
