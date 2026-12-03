import {
  AudioLines, Blend, Box, Boxes, Brush, Circle, CircleDashed, Clapperboard,
  Contrast, Crop, Droplet, Eraser, Focus, FolderOpen, Frame, Grid2x2, Hand, Image, Images, Lasso, LassoSelect, LayoutGrid, LayoutPanelLeft,
  History, House, Layers, Link2, MessageCircle, MousePointer2, PaintBucket, Palette,
  MapPin, Move3d, PenTool, PersonStanding, Pipette, RectangleHorizontal, RotateCw, Save, Scaling, Search, Shapes,
  Spline, SquareDashed, Type, Upload, UserRound, Users, Waves,
  type LucideIcon,
} from "lucide-react";

import "./StudioToolArtwork.css";

/** 도구 키마다 선 글리프(lucide) 하나. 그림 아틀라스는 쓰지 않는다. */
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
/** 호출부 호환용. 모양은 이제 선 글리프 한 가지다. */
export type StudioToolArtworkVariant = "glyph" | "art";

/**
 * 도구 아이콘. 어느 표면에서든 lucide 선 글리프(굵기 1.75, 글자색)를 그린다.
 * 크기는 `--studio-tool-art-size`로 표면이 정한다. 버튼 이름은 호출자가 준다.
 */
export function StudioToolArtwork({
  tool,
  className = "",
}: {
  readonly tool: StudioArtworkTool;
  readonly className?: string;
  readonly variant?: StudioToolArtworkVariant;
}) {
  const Glyph = tools[tool];
  return (
    <span
      className={`studio-tool-art ${className}`.trim()}
      data-studio-tool-art={tool}
      data-studio-tool-art-variant="glyph"
      aria-hidden="true"
    >
      <Glyph strokeWidth={1.75} aria-hidden="true" focusable="false" />
    </span>
  );
}
