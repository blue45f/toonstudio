import type { StudioToolBeltContentHandlers } from "../studio-cuttoon-editor/studio-tool-belt-content-types";
import type { StoryGalleryEntry } from "../scene-3d/story-image-gallery";
import type { BubbleEl, TextEl } from "../studio-element-model";
import { createStudioTextAt } from "../lettering/studio-pending-text-insert";
import { uid } from "../workspace/studio-id";

export type StudioSourceLayer =
  | { readonly kind: "text" | "bubble"; readonly text: string }
  | { readonly kind: "image"; readonly source: StoryGalleryEntry["source"]; readonly dataUrl: string; readonly width: number; readonly height: number; readonly createdAt: number; readonly name: string };

export type BeginStudioSourceInsert = () => (layer: StudioSourceLayer) => boolean;

interface SourceInsertionContext {
  current: () => boolean;
  color: string;
  center: (size: { width: number; height: number; margin: number }) => [number, number];
  add: (element: BubbleEl | TextEl) => boolean;
  image: StudioToolBeltContentHandlers["addRenderedImage"];
}

/** 보관함을 다시 읽기 전에 받은 편집 권한과 페이지에서 단 한 번만 실행한다. */
export function bindSourceInsertion(context: SourceInsertionContext): ReturnType<BeginStudioSourceInsert> {
  let used = false;
  return (layer) => {
    if (used || !context.current()) return false;
    used = true;
    if (layer.kind === "image") {
      if (!Number.isSafeInteger(layer.width) || !Number.isSafeInteger(layer.height) || layer.width < 1 || layer.height < 1
        || layer.width * layer.height > 64_000_000 || !/^data:image\/(?:png|jpeg|webp);base64,/u.test(layer.dataUrl)) return false;
      return context.image(layer.dataUrl, layer.width, layer.height, layer.source === "generated" ? {
        action: "generated", transport: "server", createdAt: new Date(layer.createdAt).toISOString(),
      } : undefined, false, { name: layer.name });
    }
    const text = layer.text.trim();
    if (!text || text.length > (layer.kind === "bubble" ? 320 : 3000)) return false;
    if (layer.kind === "text") {
      const [x, y] = context.center({ width: 220, height: 48, margin: 8 });
      return context.add({ ...createStudioTextAt(uid(), x, y, context.color), text });
    }
    const width = 240;
    const rows = text.split("\n").reduce((total, line) => total + Math.max(1, Math.ceil(line.length / 12)), 0);
    const height = Math.min(400, Math.max(120, 56 + rows * 25));
    const [x, y] = context.center({ width, height, margin: 8 });
    return context.add({
      id: uid(), type: "bubble", variant: "speech", text, x: x - width / 2, y: y - height / 2,
      width, height, fill: "#ffffff", textFill: "#111111", fontSize: 18, autoShrinkText: true, rotation: 0,
    });
  };
}
