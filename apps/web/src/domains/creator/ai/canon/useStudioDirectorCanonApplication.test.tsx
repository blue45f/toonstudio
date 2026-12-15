// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ScenarioPreviewItem } from "../../workspace/scenario-layout";
import { scenarioImageInputFingerprint } from "../studio-scenario-candidate-workflow";
import { buildCharacterCanonSheet } from "./studio-character-canon";
import { compileCanonScenePrompt } from "./studio-character-canon-prompt";
import { useStudioDirectorCanonApplication } from "./useStudioDirectorCanonApplication";

const sheet = buildCharacterCanonSheet({ name: "유진", appearance: "흑발", outfit: "파란 외투", tags: [],
  referenceImage: null, referenceSource: null, referenceLabel: null,
  writingGuide: { sourceId: "source", label: "차분한 인물", speechEndings: ["~군요"], sampleLines: ["반가워요."], forbiddenLines: ["피할 표현"], visualDirection: "편지를 접는다." } });
const scene = (imagePrompt: string): ScenarioPreviewItem => ({
  imagePrompt, frame: { x: 0, y: 0, width: 640, height: 480 }, bubbles: [], aspect: "landscape",
  beatType: "setup", summary: "도착", dialogue: "유진: 왔어요.", approvedImageCandidateId: "candidate", approvalRevision: 4,
  imageCandidates: [{ id: "candidate", imageDataUrl: "data:image/png;base64,aGVsbG8=", inputFingerprint: "before", createdAt: "2026-12-09T00:00:00.000Z" }],
});
afterEach(cleanup);

describe("캐논 전체 선택의 한도 검사와 승인 해제", () => {
  it.each(["selected", "matched"] as const)("%s 적용은 모든 컷의 한도를 확인하기 전 원고·후보·승인을 바꾸지 않는다", (mode) => {
    const items = [scene("첫 장면"), scene("가".repeat(4_000))];
    const before = JSON.stringify(items);
    const onChangeScene = vi.fn(); const onApplied = vi.fn(); const recordUsage = vi.fn();
    const input = { busy: false, items, selectedIndexes: [0, 1], matchedBindings: [{ panelIndex: 0, sheet }, { panelIndex: 1, sheet }],
      sessionId: "session", sessionTitle: "회차", storyText: "원고", onChangeScene, onApplied, recordUsage };
    const hook = renderHook((props) => useStudioDirectorCanonApplication(props), { initialProps: input });
    act(() => {
      expect(mode === "selected" ? hook.result.current.applyCanonToSelected([sheet]) : hook.result.current.autoBindMatchedCanon()).toBe(false);
    });
    expect(hook.result.current.error).toContain("한도를 넘었어요");
    expect(onChangeScene).not.toHaveBeenCalled(); expect(onApplied).not.toHaveBeenCalled(); expect(recordUsage).not.toHaveBeenCalled();
    expect(JSON.stringify(items)).toBe(before);
    hook.rerender({ ...input, items: [items[0] ?? scene("첫 장면"), scene("수정한 둘째 장면")] });
    act(() => {
      expect(mode === "selected" ? hook.result.current.applyCanonToSelected([sheet]) : hook.result.current.autoBindMatchedCanon()).toBe(true);
    });
    expect(onChangeScene).toHaveBeenCalledTimes(2); expect(onApplied).toHaveBeenCalledOnce();
    expect(hook.result.current.error).toBeNull();
    for (const call of onChangeScene.mock.calls) {
      expect(call[1]).toMatchObject({ approvedImageCandidateId: undefined, approvalRevision: undefined });
      expect(call[1]).not.toHaveProperty("imageCandidates"); expect(call[1]).not.toHaveProperty("dialogue");
    }
  });

  it("가이드 변경은 이미지 입력 hash에 반영되고 동일한 재적용은 승인을 해제하지 않는다", () => {
    const first = scene(compileCanonScenePrompt("편지를 읽는다.", [sheet]));
    const changed = { ...sheet, writingGuide: { ...sheet.writingGuide, sourceId: "source", label: "차분한 인물", speechEndings: ["~입니다"], sampleLines: ["잘 지냈어요?"], forbiddenLines: [], visualDirection: "편지를 접는다." } };
    const second = { ...first, imagePrompt: compileCanonScenePrompt(first.imagePrompt, [changed]) };
    expect(scenarioImageInputFingerprint(second)).not.toBe(scenarioImageInputFingerprint(first));
    const onChangeScene = vi.fn(); const onApplied = vi.fn();
    const { result } = renderHook(() => useStudioDirectorCanonApplication({
      busy: false, items: [first], selectedIndexes: [0], matchedBindings: [], sessionTitle: "", storyText: "",
      onChangeScene, onApplied, recordUsage: vi.fn(),
    }));
    act(() => { expect(result.current.applyCanonToSelected([sheet])).toBe(false); });
    expect(onChangeScene).not.toHaveBeenCalled(); expect(onApplied).not.toHaveBeenCalled();
    expect(first.approvedImageCandidateId).toBe("candidate");
  });
});
