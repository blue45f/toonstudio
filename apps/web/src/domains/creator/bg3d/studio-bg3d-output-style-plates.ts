import type { studioBg3dLtInputFromCapture } from "./studio-bg3d-lt-capture-input";
import type { StudioBg3dLtRasterLayer, StudioBg3dLtRenderSettings } from "./studio-bg3d-lt-render";
import { patchStudioBg3dLtStyle } from "./studio-bg3d-lt-style-edit";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import { renderStudioBg3dLtLayersPooled } from "./studio-bg3d-lt-worker-pool";
import { STUDIO_BG3D_OUTPUT_PREVIEW_EDGE } from "./studio-bg3d-output-preview";
import {
  studioBg3dAssistantLineSettings,
  studioBg3dAssistantOutputSettings,
  studioBg3dSavedOutputStyle,
  type StudioBg3dAssistantOutputStyle,
} from "./studio-bg3d-scene-assistant";

export type StudioBg3dStylePlates = Readonly<Record<StudioBg3dAssistantOutputStyle, readonly StudioBg3dLtRasterLayer[]>>;

/** 카드 한 번으로 생길 수 있는 선·톤 변경만 허용한다. 다른 편집과 섞였거나 건너뛴 이력은 다시 찍는다. */
export function isStudioBg3dPlateSelection(before: StudioBg3dCanonicalDocumentSnapshot, after: StudioBg3dCanonicalDocumentSnapshot) {
  if (before.primitives !== after.primitives || before.customModels !== after.customModels
    || before.document === after.document || after.revision !== before.revision + 1) return false;
  const { line, tone } = after.document.output;
  const style = studioBg3dSavedOutputStyle(line, tone);
  const expected = patchStudioBg3dLtStyle(before.document, {
    line: studioBg3dAssistantLineSettings(style), tone: studioBg3dAssistantOutputSettings(style).tone,
  });
  return JSON.stringify(expected) === JSON.stringify(after.document);
}

/** 일반 컬러와 참고 이미지는 LT 원색을 유지하고 픽셀별 알파만 바꾼다. */
function flatColor(
  { width, height, rgba }: ReturnType<typeof studioBg3dLtInputFromCapture>,
  opacity: number,
): readonly StudioBg3dLtRasterLayer[] {
  const data = new Uint8ClampedArray(rgba);
  let visible = false;
  for (let index = 3; index < data.length; index += 4) {
    const alpha = Math.round(data[index] * opacity);
    if (alpha === 0) {
      data[index - 3] = data[index - 2] = data[index - 1] = 0;
    } else {
      visible = true;
    }
    data[index] = alpha;
  }
  return visible ? [{ role: "color", width, height, data }] : [];
}

/** 같은 촬영 원본과 편집 설정에서 각 스타일을 한 번 선택한 결과를 만든다. */
export async function renderStudioBg3dStylePlates(
  input: ReturnType<typeof studioBg3dLtInputFromCapture>,
  settings: StudioBg3dLtRenderSettings,
  signal: AbortSignal,
): Promise<StudioBg3dStylePlates> {
  signal.throwIfAborted();
  const { width, height } = input;
  if (![width, height].every(size => Number.isSafeInteger(size) && size > 0 && size <= STUDIO_BG3D_OUTPUT_PREVIEW_EDGE)
    || input.rgba.length !== width * height * 4) {
    throw new RangeError("작화 미리보기의 촬영 크기가 올바르지 않아요.");
  }

  async function render(style: StudioBg3dAssistantOutputStyle) {
    signal.throwIfAborted();
    const line = { ...settings.line, ...studioBg3dAssistantLineSettings(style) };
    const tone = { ...settings.tone, ...studioBg3dAssistantOutputSettings(style).tone };
    // 6패스는 컬러를 골라도 별도 밑색·그림자·공기원근을 합성한다.
    if (!settings.sixPassLt && !line.enabled && tone.mode === "flat" && tone.type === "color") {
      return flatColor(input, tone.opacity);
    }
    const result = await renderStudioBg3dLtLayersPooled(input, {
      line, tone, ...(settings.sixPassLt ? { sixPassLt: settings.sixPassLt } : {}),
    }, { signal, timeoutMs: 20_000 });
    signal.throwIfAborted();
    return result.layers;
  }

  // 작은 미리보기 하나가 워커 풀을 독점하지 않도록 순서대로 같은 워커를 재사용한다.
  return {
    color: await render("color"),
    reference: await render("reference"),
    line: await render("line"),
    tone: await render("tone"),
  };
}
