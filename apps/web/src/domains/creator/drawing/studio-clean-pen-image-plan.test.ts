import { describe, expect, it } from "vitest";
import {
  isStudioCleanPenImageBasisCurrent, planStudioCleanPenImageApply, studioCleanPenImageAdmission,
  type StudioCleanPenImageContext,
} from "./studio-clean-pen-image-plan";
import { cleanPenImageContext, CLEAN_PEN_TEST_RESULT } from "./studio-clean-pen-image-test-fixture";

function ready(context: StudioCleanPenImageContext) {
  const result = studioCleanPenImageAdmission(context);
  if (result.status !== "ready") throw new Error(`Fixture refused: ${result.reason}`);
  return result.basis;
}

describe("선 정리 결과의 원자적 원본 보존 계획", () => {
  it("원본의 URI·메타데이터는 보존하고 새 PNG만 낡은 조명 관계에서 분리한다", () => {
    const { context, source } = cleanPenImageContext(); const before = JSON.stringify(context);
    const next = planStudioCleanPenImageApply({ basis: ready(context), context,
      src: CLEAN_PEN_TEST_RESULT, id: "cleaned", name: "Cleaned lines" });
    expect(next?.map(element => element.id)).toEqual(["source", "cleaned", "other"]);
    expect(next?.[0]).toEqual({ ...source, hidden: true });
    const result = next?.[1];
    expect(result).toMatchObject({ id: "cleaned", name: "Cleaned lines", type: "image", src: CLEAN_PEN_TEST_RESULT,
      x: source.x, y: source.y, width: source.width, height: source.height, rotation: 24, opacity: 0.45, layerRole: "lineart" });
    expect(result).not.toHaveProperty("normalLighting");
    expect(result).not.toHaveProperty("normalLightingAttachment");
    expect(result).not.toHaveProperty("autoColorLayerPair");
    expect(next?.[2]).toBe(context.elements[1]);
    expect(JSON.stringify(context)).toBe(before);
  });

  it.each(["locked", "hidden"] as const)("원본 %s 상태에서는 편집을 열지 않는다", field => {
    const { context, source } = cleanPenImageContext(); source[field] = true;
    expect(studioCleanPenImageAdmission(context)).toEqual({ status: "refused", reason: "locked" });
  });
  it("협업/검토 잠금과 중복 ID는 적용을 거부한다", () => {
    const { context, source } = cleanPenImageContext();
    expect(studioCleanPenImageAdmission({ ...context, blocked: true })).toMatchObject({ status: "refused", reason: "locked" });
    expect(studioCleanPenImageAdmission({ ...context, elements: [...context.elements, { ...source }] }))
      .toMatchObject({ status: "refused", reason: "stale" });
  });
  it("그룹 경계를 추정하지 않고 클리핑이 있는 원고를 명시적으로 거부한다", () => {
    const { context, source } = cleanPenImageContext();
    expect(studioCleanPenImageAdmission({ ...context, elements: [{ ...source, clipBelow: true }] }))
      .toMatchObject({ status: "refused", reason: "clipped" });
    const sibling = context.elements[1];
    if (!sibling) throw new Error("Missing sibling.");
    expect(studioCleanPenImageAdmission({ ...context, elements: [source, { ...sibling, clipBelow: true }] }))
      .toMatchObject({ status: "refused", reason: "clipped" });
    expect(studioCleanPenImageAdmission({ ...context,
      elements: [source, { ...sibling, groupId: "another-group", clipBelow: true }] }))
      .toMatchObject({ status: "refused", reason: "clipped" });
    const folded = (clipBelow: boolean) => studioCleanPenImageAdmission({ ...context,
      groups: [...context.groups, { id: "sheet", name: "폴더", compositePath: [{ id: "folder", clipBelow }] }] });
    expect(folded(true)).toMatchObject({ status: "refused", reason: "clipped" });
    expect(folded(false).status).toBe("ready");
  });
  it("애니메이션 표시 또는 GIF 데이터는 단일 PNG 편집으로 바꾸지 않는다", () => {
    const { context, source } = cleanPenImageContext();
    expect(studioCleanPenImageAdmission({ ...context, elements: [{ ...source, isAnimatedGif: true }] }))
      .toMatchObject({ status: "refused", reason: "animated" });
    expect(studioCleanPenImageAdmission({ ...context, elements: [{ ...source, src: "data:image/gif;base64,R0lGODlh" }] }))
      .toMatchObject({ status: "refused", reason: "animated" });
  });
  it("정본 colorizeMaskEnabled의 기본/true는 거부하고 명시적으로 꺼진 마스크는 허용한다", () => {
    const { context, source } = cleanPenImageContext();
    const mask: NonNullable<typeof source.colorizeMask> = {
      hints: [], params: { gapCloseHintPx: 8, edgeDetectionPx: 0, cleanupPercent: 30, limitToLayerBounds: true }, bakedRevision: null,
    };
    const masked = { ...source, colorizeMask: mask };
    expect(studioCleanPenImageAdmission({ ...context, elements: [masked] }))
      .toMatchObject({ status: "refused", reason: "composite" });
    expect(studioCleanPenImageAdmission({ ...context, elements: [{ ...masked, colorizeMaskEnabled: true }] }))
      .toMatchObject({ status: "refused", reason: "composite" });
    expect(studioCleanPenImageAdmission({ ...context, elements: [{ ...masked, colorizeMaskEnabled: false }] }).status).toBe("ready");
  });
  it("같은 객체의 src나 잠금 변경도 이전 basis를 무효화한다", () => {
    const { context, source } = cleanPenImageContext(); const basis = ready(context);
    source.src = CLEAN_PEN_TEST_RESULT;
    expect(isStudioCleanPenImageBasisCurrent(basis, context)).toBe(false);
    source.src = basis.src; source.locked = true;
    expect(isStudioCleanPenImageBasisCurrent(basis, context)).toBe(false);
  });
  it("문서가 달라졌거나 충돌한 ID/비PNG이면 결과 배열을 만들지 않는다", () => {
    const { context } = cleanPenImageContext(); const basis = ready(context);
    const input = { basis, context, src: CLEAN_PEN_TEST_RESULT, id: "result", name: "Cleaned" };
    expect(planStudioCleanPenImageApply({ ...input, context: { ...context, key: "other-document" } })).toBeNull();
    expect(planStudioCleanPenImageApply({ ...input, id: "source" })).toBeNull();
    expect(planStudioCleanPenImageApply({ ...input, src: "blob:unreviewed" })).toBeNull();
  });
});
