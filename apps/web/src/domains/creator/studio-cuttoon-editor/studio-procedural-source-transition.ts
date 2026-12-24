import { assertStudioAuthoringDocument } from "@toonstudio/contracts/studio-authoring-reader";
import { parseStudioProceduralSvgSource, studioProceduralSvgRenderUri } from "@toonstudio/contracts/studio-procedural-svg";
import { followStudioTextEdit } from "../lettering/studio-text-edit-follow";
import type { El, FrameEl } from "../studio-element-model";
import type { PageState } from "../project/page-state";

function frameShapeIsAffine(before: FrameEl, after: FrameEl): boolean {
  if (!before.points || !after.points || before.points.length !== after.points.length
    || before.width <= 0 || before.height <= 0 || after.width <= 0 || after.height <= 0) return false;
  const scaleX = after.width / before.width, scaleY = after.height / before.height;
  return before.points.every((value, index) => {
    const expected = value * (index % 2 === 0 ? scaleX : scaleY);
    const actual = after.points?.[index];
    return actual !== undefined && Number.isFinite(expected) && Math.abs(actual - expected) <= 0.0001 * Math.max(1, Math.abs(expected));
  });
}

/**
 * 기록하기 직전에 앞 상태와 견줘 어긋난 것을 바로잡는다.
 * 래스터 편집 결과로 바뀐 요소는 이전 SVG 원본과의 연결을 끊고, 글이 바뀐 대사는 루비와 구간 서식을 제 글자로 옮긴다.
 */
export function normalizeStudioProceduralSourceTransition(previous: readonly El[], next: El[]): El[] {
  const byId = new Map(previous.map((element) => [element.id, element]));
  let changed = false;
  const normalized = next.map((element) => {
    const before = byId.get(element.id);
    if ((element.type === "text" || element.type === "bubble") && (before?.type === "text" || before?.type === "bubble")) {
      const followed = followStudioTextEdit(before, element);
      if (followed !== element) changed = true;
      return followed;
    }
    if (element.type === "frame" && before?.type === "frame" && element.editableFrame && before.editableFrame
      && JSON.stringify(element.editableFrame) === JSON.stringify(before.editableFrame)
      && JSON.stringify(element.points) !== JSON.stringify(before.points) && !frameShapeIsAffine(before, element)) {
      const { editableFrame: _source, ...frame } = element;
      changed = true;
      return frame;
    }
    if (element.type !== "image" || !Object.hasOwn(element, "proceduralSvg")) return element;
    if (before?.type !== "image" || !before.proceduralSvg || before.src === element.src) return element;
    const source = parseStudioProceduralSvgSource(element.proceduralSvg);
    if (source && element.src === studioProceduralSvgRenderUri(source)) return element;
    // 손상된 예약 주소는 삭제로 숨기지 않고 다음 admission에서 거절한다.
    if (element.src.startsWith("procedural-svg:")) return element;
    const { proceduralSvg: _source, ...raster } = element;
    changed = true;
    return raster;
  });
  return changed ? normalized : next;
}

export function normalizeStudioProceduralDocumentTransition(previous: readonly PageState[], next: PageState[]): PageState[] {
  const previousElements = previous.flatMap((page) => page.elements);
  let changed = false;
  const normalized = next.map((page) => {
    const elements = normalizeStudioProceduralSourceTransition(previousElements, page.elements);
    if (elements === page.elements) return page;
    changed = true;
    return { ...page, elements };
  });
  return changed ? normalized : next;
}

export function studioAuthoringDocumentError(document: unknown): string | null {
  try { assertStudioAuthoringDocument(document); return null; }
  catch (error) { return error instanceof Error ? error.message : "벡터 원본과 대지 정보를 확인해 주세요."; }
}
