import { afterEach, describe, expect, it, vi } from "vitest";
import { acknowledgeModelerImageHandoff, modelerImageHandoffHref, MODELER_IMAGE_HANDOFF_TTL_MS, prepareModelerImageHandoff, readModelerImageHandoff } from "./modeler-image-handoff";

const scope = { ownerId: "owner", projectId: "project", authGeneration: 3, authSessionRevision: 9 };
const input = { prompt: "밤거리의 인물\nAvoid: text", size: "1024x1792" as const };
afterEach(() => vi.useRealTimers());

describe("모델러의 짧은 이미지 입력 전달", () => {
  it("URL에 프롬프트를 넣지 않고 계정·작품·세션에 묶인 한 번의 적용만 확인한다", () => {
    const brief = prepareModelerImageHandoff(input, scope);
    const url = new URL(modelerImageHandoffHref(brief), "https://toonstudio.example");
    expect(url.searchParams.get("modelerBrief")).toBe(brief.id); expect(url.searchParams.get("projectId")).toBe(scope.projectId);
    expect(url.href).not.toContain(encodeURIComponent(input.prompt));
    expect(readModelerImageHandoff(brief.id, scope)).toEqual({ ...brief, ...input });
    expect(acknowledgeModelerImageHandoff(brief, scope)).toBe(true);
    expect(readModelerImageHandoff(brief.id, scope)).toBeNull(); expect(acknowledgeModelerImageHandoff(brief, scope)).toBe(false);
  });
  it.each([{ ownerId: "other" }, { projectId: "other" }, { authGeneration: 4 }, { authSessionRevision: 10 }])("범위가 바뀐 %j 소비자는 내용을 읽거나 확인하지 못한다", (change) => {
    const brief = prepareModelerImageHandoff(input, scope); const other = { ...scope, ...change };
    expect(readModelerImageHandoff(brief.id, other)).toBeNull(); expect(acknowledgeModelerImageHandoff(brief, other)).toBe(false);
    expect(readModelerImageHandoff(brief.id, scope)).toBe(brief);
  });
  it("만료되거나 더 최근 준비물로 교체된 설명을 적용하지 않는다", () => {
    vi.useFakeTimers(); vi.setSystemTime(1_800_000_000_000);
    const old = prepareModelerImageHandoff(input, scope); const newer = prepareModelerImageHandoff({ ...input, prompt: "새 설명" }, scope);
    expect(readModelerImageHandoff(old.id, scope)).toBeNull(); expect(acknowledgeModelerImageHandoff(old, scope)).toBe(false);
    vi.advanceTimersByTime(MODELER_IMAGE_HANDOFF_TTL_MS);
    expect(readModelerImageHandoff(newer.id, scope)).toBeNull();
  });
  it("너무 긴 설명을 조용히 자르지 않고 이전 준비물을 유지한다", () => {
    const brief = prepareModelerImageHandoff(input, scope);
    expect(() => prepareModelerImageHandoff({ ...input, prompt: "가".repeat(4001) }, scope)).toThrow("4000자");
    expect(readModelerImageHandoff(brief.id, scope)).toBe(brief);
  });
});
