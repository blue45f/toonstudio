import {
  currentStudioVectorReferenceBudgets,
  planStudioAdvancedFillVectorTarget,
  renderStudioAdvancedFillVectorReference,
} from "../drawing/vector-fill-reference";
import {
  collectOverlappingStudioFillReferenceLayers,
  multiplyStudioFillAffine,
  studioFillLayerToTargetMatrix,
  withStudioFillPageReferenceLayers,
  type StudioFillReferenceLayer,
} from "../fill/fill-reference";
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { withStudioRasterSourceProjection } from "../render/studio-raster-source-projection";
import { resolveStudioVectorFillPlanFailure } from "../status-i18n/studio-producer-error-i18n-vector";
import { loadFloodFillSourceImage } from "../workspace/flood-fill";

import type { SvgExportTheme } from "../export/studio-svg-export";
import type { MagicWandTraceSize } from "../studio-magic-wand-browser";
import type { El, ImageEl } from "../studio-element-model";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export interface MagicWandReferenceInput {
  readonly target: ImageEl;
  readonly size: MagicWandTraceSize;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly page: { readonly id: string; readonly width: number; readonly height: number; readonly theme?: SvgExportTheme };
}

const asLayer = (element: ImageEl & El, groups: readonly LayerGroup[]): StudioFillReferenceLayer => ({
  id: element.id, name: element.name ?? "", src: element.src, x: element.x, y: element.y, width: element.width, height: element.height,
  rotation: element.rotation, flipped: element.flipped, flippedY: element.flippedY, opacity: element.opacity,
  hidden: isEffectivelyHidden(element, [...groups]), fillReference: element.fillReference,
});

/**
 * 고른 그림 대신 훑을 경계. 채우기의 «참조 레이어»와 같은 것(참조로 지정한 그림과 보이는 펜 선)을 대상 그림의 자리에
 * 맞춰 훑는 크기로 겹친다. 가는 선이 끊기지 않도록 부드럽게 줄인다.
 */
export async function drawMagicWandReference({ target, size, elements, groups, page }: MagicWandReferenceInput): Promise<Uint8ClampedArray> {
  const vector = { pageId: page.id, width: page.width, height: page.height, elements, groups, theme: page.theme, budgets: currentStudioVectorReferenceBudgets() };
  const plan = planStudioAdvancedFillVectorTarget(vector);
  if (!plan.ok && plan.code !== "no-visible-vector-draw") throw new Error(resolveStudioVectorFillPlanFailure(plan));
  const pageReferences = plan.ok && plan.target.sourceElementCount > 0
    ? [{
        id: `magic-wand-lines-${plan.target.sourceFingerprint}`, name: "", pageWidth: page.width, pageHeight: page.height, fillReference: true,
        src: (await renderStudioAdvancedFillVectorReference(vector, { rasterExecutionBackend: "offscreen-worker" })).dataUrl,
      }]
    : [];
  const images = elements.filter((element): element is ImageEl & El => element.type === "image").map((element) => asLayer(element, groups));
  const layers = withStudioFillPageReferenceLayers(images, pageReferences);
  const references = collectOverlappingStudioFillReferenceLayers(layers, target.id, "reference");
  if (references.length === 0) {
    throw new Error(translateBilingualPair(
      "studio.magicWand",
      "참조할 선화가 없어요. 레이어 목록에서 선화 레이어를 «채우기 참조»로 지정하거나, 마술봉의 «참조 선화 레이어 기준»을 꺼 주세요.",
      "There's no reference line art here. Mark your line art as a fill reference in the layer list, or turn off “Use the reference line art”.",
    ));
  }
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("캔버스를 만들 수 없어요.");
  const toTrace = { a: size.width / size.naturalWidth, b: 0, c: 0, d: size.height / size.naturalHeight, e: 0, f: 0 };
  await withStudioRasterSourceProjection({
    consumer: "studio-magic-wand-reference",
    values: references,
    run: async (readable) => {
      for (const layer of readable) {
        const image = await loadFloodFillSourceImage(layer.src);
        const natural = { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height };
        if (!natural.width || !natural.height) continue;
        const { a, b, c, d, e, f } = multiplyStudioFillAffine(
          toTrace,
          studioFillLayerToTargetMatrix(layer, natural, asLayer(target as ImageEl & El, groups), { width: size.naturalWidth, height: size.naturalHeight }),
        );
        context.globalAlpha = layer.opacity ?? 1;
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        context.setTransform(a, b, c, d, e, f);
        context.drawImage(image, 0, 0);
      }
    },
  });
  return context.getImageData(0, 0, size.width, size.height).data;
}
