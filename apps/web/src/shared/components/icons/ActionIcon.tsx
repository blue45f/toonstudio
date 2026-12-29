import type { LucideIcon, LucideProps } from "lucide-react";

import { IconArtwork, type ArtworkGlyph } from "./IconArtwork";

/** 호출자가 전달한 아이콘만 쓴다. 같은 역할을 맡은 도구와 메뉴의 그림도 맞춘다. */
const GLYPH_BY_ICON: Readonly<Partial<Record<string, ArtworkGlyph>>> = {
  Eye: "preview", Maximize2: "expand", Minimize2: "collapse", Undo2: "undo", Redo2: "redo",
  SlidersHorizontal: "adjustments", Focus: "focus", Copy: "duplicate", Scissors: "scissors",
  FlipHorizontal: "flipX", FlipVertical: "flipY", CaretsToAxisDashedHorizontal: "flipX",
  CaretsToAxisDashedVertical: "flipY", Lock: "lock", LockOpen: "unlock", Wand: "magic", Ruler: "ruler",
  Hand: "hand", Lasso: "lasso", Layers2: "studio-assets", Smartphone: "phone", Cpu: "chip",
  House: "home", Users: "workspace-team", UsersRound: "workspace-team", User: "profile", UserRound: "profile",
  BookOpen: "learn", Library: "library", BookMarked: "manual", GraduationCap: "lecture", Search: "explore",
  PenTool: "make", Brush: "brush", Paintbrush: "brush", PaintbrushVertical: "brush", Palette: "palette",
  Layers: "studio-assets", Eraser: "eraser", PaintBucket: "fill", Pipette: "dropper", Image: "image", Images: "gallery",
  Save: "save", Share: "share", Share2: "share", Settings: "settings", Settings2: "settings",
  Trash: "trash", Archive: "archive", History: "history", FileText: "document", Inbox: "inbox",
  Bell: "bell", Info: "info", CircleQuestionMark: "help", Trophy: "trophy", Camera: "camera",
  Rotate3d: "orbit", Orbit: "orbit", Compass: "compass", ShoppingBag: "market",
};

interface ActionIconProps extends Pick<LucideProps, "size" | "className" | "strokeWidth"> {
  readonly icon: LucideIcon;
  readonly glyph?: ArtworkGlyph;
}

export function ActionIcon({ icon: Icon, size = 20, glyph, className, strokeWidth, ...data }: ActionIconProps) {
  const art = glyph ?? (Icon.displayName && GLYPH_BY_ICON[Icon.displayName]);
  if (!art) return <Icon {...data} size={size} className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
  return (
    <svg {...data} className={`action-icon ${className ?? ""}`.trim()} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <IconArtwork glyph={art} />
      <Icon data-icon-lines="" size={24} strokeWidth={strokeWidth} aria-hidden="true" focusable="false" />
    </svg>
  );
}
