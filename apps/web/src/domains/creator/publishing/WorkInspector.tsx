import { Layers } from "lucide-react";
import { useState } from "react";

import { STUDIO_RASTER_ASSETS } from "../render/studio-raster-assets";
import { BUBBLE_VARIANTS } from "../studio-assets";
import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const BUBBLE_LABEL_BY_ID: ReadonlyMap<string, string> = new Map(
  BUBBLE_VARIANTS.map((variant) => [variant.id, variant.label] as const),
);
const RASTER_ASSET_LABEL_BY_ID: ReadonlyMap<string, string> = new Map(
  STUDIO_RASTER_ASSETS.map((asset) => [asset.id, asset.label] as const),
);

interface ElNode {
  id: string;
  type: string;
  name: string;
  details?: string;
  opacity?: number;
  hidden?: boolean;
  builtinRasterAssetId?: string;
}

interface StudioElement {
  id: string;
  type: string;
  variant?: string;
  text?: string;
  src?: string;
  points?: number[];
  stroke?: string;
  width?: number;
  height?: number;
  bg?: string;
  bgColor?: string;
  lineCount?: number;
  opacity?: number;
  hidden?: boolean;
  builtinRasterAssetId?: string;
}

interface StudioDoc {
  pagesList?: { elements?: StudioElement[] }[];
  elements?: StudioElement[];
}

function parseLayersFromDoc(doc: unknown): { pageIndex: number; layers: ElNode[] }[] {
  if (!doc || typeof doc !== "object") return [];
  const studioDoc = doc as StudioDoc;
  const pagesList = studioDoc.pagesList;
  if (!pagesList || !Array.isArray(pagesList)) {
    if (studioDoc.elements && Array.isArray(studioDoc.elements)) {
      return [{ pageIndex: 1, layers: mapElementsToNodes(studioDoc.elements) }];
    }
    return [];
  }
  return pagesList.map((page, index: number) => ({
    pageIndex: index + 1,
    layers: mapElementsToNodes(page?.elements ?? []),
  }));
}

function mapElementsToNodes(elements: StudioElement[]): ElNode[] {
  return elements.map((el) => {
    let name = "레이어";
    let details = "";
    if (el.type === "bubble") {
      name = `${BUBBLE_LABEL_BY_ID.get(el.variant ?? "") ?? "대사"} 말풍선`;
      details = el.text ? `"${el.text.slice(0, 30)}${el.text.length > 30 ? "..." : ""}"` : "(비어 있음)";
    } else if (el.type === "text") {
      name = "텍스트 레이어";
      details = el.text ? `"${el.text.slice(0, 30)}${el.text.length > 30 ? "..." : ""}"` : "(비어 있음)";
    } else if (el.type === "image") {
      name = el.builtinRasterAssetId
        ? RASTER_ASSET_LABEL_BY_ID.get(el.builtinRasterAssetId) ?? "번들 장면 소품"
        : el.src && el.src.startsWith("data:")
          ? "3D 캐릭터 렌더"
          : "배경 / 스튜디오 이미지";
      details = el.src && !el.src.startsWith("data:") ? el.src.split("/").pop() || "" : "";
    } else if (el.type === "sticker") {
      name = "소품 / 스티커";
      details = el.text || "";
    } else if (el.type === "draw") {
      name = `자유 드로잉 (${el.points ? Math.floor(el.points.length / 2) : 0} 획)`;
      details = el.stroke || "";
    } else if (el.type === "frame") {
      name = `컷 프레임 (${el.width}x${el.height})`;
      details = el.bg || el.bgColor || "투명";
    } else if (el.type === "focusLines") {
      name = "효과선 (집중선)";
      details = `${el.lineCount}개 선`;
    } else if (el.type === "speedLines") {
      name = "효과선 (속도선)";
      details = `${el.lineCount}개 선`;
    }

    return {
      id: el.id,
      type: el.type,
      name,
      details,
      opacity: el.opacity,
      hidden: el.hidden,
    };
  });
}

export function WorkInspector({ doc }: { doc: unknown }) {
  const [open, setOpen] = useState(false);
  const pages = parseLayersFromDoc(doc);
  const totalLayers = pages.reduce((sum, p) => sum + p.layers.length, 0);

  if (totalLayers === 0) return null;

  return (
    <section className="ux-deferred-section mt-6 rounded-2xl border border-line bg-panel/30 p-4 sm:p-5">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between font-bold text-sm text-fg [word-break:keep-all]"
      >
        <span className="flex items-center gap-1.5">
          <Layers size={15} className="text-accent" />
          {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "개체/레이어 탐색기 (Inspector)")}<span className="numeral tabular-nums text-fg-3">{totalLayers}{translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "개 요소")}</span>
        </span>
        <span className="text-xs text-accent hover:underline">
          {open ? translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "닫기") : translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "레이어 트리 열기")}
        </span>
      </button>

      {open && (
        <div className="mt-4 max-h-96 overflow-y-auto rounded-xl border border-line bg-card/60 p-3 space-y-4 font-mono text-xs leading-relaxed">
          {pages.map((p) => (
            <div key={p.pageIndex} className="space-y-1.5">
              <h4 className="font-semibold text-fg-2 border-b border-line pb-1 mb-2 border-solid">
                {translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "en", "Page ")}{p.pageIndex}
              </h4>
              {p.layers.length === 0 ? (
                <p className="text-fg-3 italic pl-3">{translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "이 페이지에는 개체가 없어요.")}</p>
              ) : (
                <div className="pl-2 space-y-1">
                  {p.layers.map((layer) => (
                    <div
                      key={layer.id}
                      className={cn(
                        "flex items-center justify-between rounded px-2.5 py-1.5 bg-canvas/30 hover:bg-canvas/60 border border-transparent hover:border-line border-solid transition-colors",
                        layer.hidden && "opacity-50",
                      )}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-accent font-bold">[{layer.type.toUpperCase()}]</span>
                        <span className="text-fg font-medium truncate">{layer.name}</span>
                        {layer.details && (
                          <span className="text-fg-3 truncate italic">{layer.details}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 text-fg-3">
                        {layer.opacity !== undefined && <span>op:{Math.round(layer.opacity * 100)}%</span>}
                        {layer.hidden && <span className="text-bad">{translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "[숨김]")}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
