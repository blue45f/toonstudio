import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { STUDIO_BG3D_CAPTURE_ASPECT_PRESETS } from "./studio-bg3d-capture-frame-geometry";
import { applyStudioBg3dShot, captureStudioBg3dShot, createDefaultStudioBg3dSceneDocument, duplicateStudioBg3dShot, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { editStudioBg3dShotAspect, createStudioBg3dShotAspectCommand } from "./studio-bg3d-shot-aspect-authoring";
import { shotAspectDocument } from "./studio-bg3d-shot-framing.test-fixture";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { resetStudioBg3dCommandHistory, commitStudioBg3dHistoryTransition, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";

function serialized(document: unknown): string {
  const value = serializeStudioBg3dSceneDocument(document);
  if (value === null) throw new Error("정본 직렬화 실패");
  return value;
}

describe("컷별 출력 비율", () => {
  it.each(STUDIO_BG3D_CAPTURE_ASPECT_PRESETS)("$id의 자동/고정 비율을 기록하고 엄격 왕복·복제·복원한다", ({ ratio }) => {
    const base = shotAspectDocument();
    const current = editStudioBg3dShotAspect(base, "current", [], ratio);
    if (!current) throw new Error("현재 비율 적용 실패");
    const captured = captureStudioBg3dShot(current, { id: "saved", name: "저장" });
    if (!captured) throw new Error("컷 기록 실패");
    expect(captured.shots?.find(shot => shot.id === "saved")?.output?.exportAspectRatio).toBe(ratio);
    const parsed = parseStudioBg3dSceneDocument(serialized(captured));
    const duplicated = duplicateStudioBg3dShot(parsed, "saved", { id: "copy", name: "복제" });
    if (!duplicated) throw new Error("컷 복제 실패");
    const edited = { ...duplicated, output: { ...duplicated.output, exportAspectRatio: 4 } };
    expect(applyStudioBg3dShot(edited, "copy")?.output.exportAspectRatio).toBe(ratio ?? undefined);
  });

  it("직접 입력 높이를 적용하고 일괄 적용 시 각 컷의 비율을 보존한다", () => {
    const base = createDefaultStudioBg3dSceneDocument();
    const first = captureStudioBg3dShot(base, { id: "auto-frame", name: "자동" });
    if (!first) throw new Error("첫 컷을 만들지 못했어요.");
    const second = captureStudioBg3dShot({ ...first, output: { ...first.output, exportAspectRatio: 1.5 } },
      { id: "wide-frame", name: "가로" });
    if (!second) throw new Error("둘째 컷을 만들지 못했어요.");
    const next = editStudioBg3dShotAspect(second, "all", [], 1, { height: 900, keepShotRatios: true });
    expect(next?.output).toMatchObject({ exportHeight: 900, exportAspectRatio: 1.5 });
    expect(next?.shots?.map(shot => shot.output)).toEqual([
      expect.objectContaining({ exportHeight: 900, exportAspectRatio: null }),
      expect.objectContaining({ exportHeight: 900, exportAspectRatio: 1.5 }),
    ]);
    expect(editStudioBg3dShotAspect(second, "current", [], 1, { height: 255 })).toBeNull();
  });

  it("이전 컷의 필드 누락은 상속하고 새 null은 자동 비율로 복원한다", () => {
    const old = shotAspectDocument([undefined, null]);
    const bytes = serialized(old), parsed = parseStudioBg3dSceneDocument(bytes);
    expect(serialized(parsed)).toBe(bytes);
    expect(parsed?.shots?.[0]?.output).not.toHaveProperty("exportAspectRatio");
    expect(applyStudioBg3dShot(parsed, "shot-0")?.output.exportAspectRatio).toBe(16 / 9);
    expect(applyStudioBg3dShot(parsed, "shot-1")?.output.exportAspectRatio).toBeUndefined();
    const legacy = readFileSync(new URL("./fixtures/legacy-scene-document-20261023.json", import.meta.url), "utf8").trimEnd();
    expect(serialized(parseStudioBg3dSceneDocument(legacy))).toBe(legacy);
    expect(createHash("sha256").update(legacy).digest("hex")).toBe("df55d009ebe7c37bec88083e5a48df63ad81a1d851e569cf0e422db727d0a8fb");
  });

  it.each([0, -1, 0.1, 5, "1", {}, false])("엄격 읽기는 잘못된 컷 비율 %j을 거부한다", value => {
    const document = shotAspectDocument();
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...document, shots: [{ id: "bad", name: "잘못된 컷", output: { exportAspectRatio: value } }] }))).toBeNull();
  });

  it("선택 범위만 수정하고 유효하지 않은 대상은 전체 변경을 거부한다", () => {
    const before = shotAspectDocument();
    const next = editStudioBg3dShotAspect(before, "selected", ["shot-1"], 4 / 3);
    expect(next?.shots?.map(shot => shot.output?.exportAspectRatio)).toEqual([1, 4 / 3, null]);
    expect(next?.output).toEqual(before.output);
    expect(editStudioBg3dShotAspect(before, "selected", [], 1)).toBeNull();
    expect(editStudioBg3dShotAspect(before, "selected", ["missing"], 1)).toBeNull();
    expect(editStudioBg3dShotAspect(before, "all", [], 0)).toBeNull();
  });

  it("모든 컷 적용을 실제 command history 한 단계로 undo/redo하고 잠긴 문서는 편집하지 않는다", () => {
    const before = shotAspectDocument(); let current: StudioBg3dSceneDocument = before;
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const snapshot = (document: StudioBg3dSceneDocument) => createStudioBg3dHistorySnapshot({ primitives: [], customModels: [], document });
    resetStudioBg3dCommandHistory(refs, snapshot(before));
    const commit = vi.fn((previous: StudioBg3dSceneDocument, next: StudioBg3dSceneDocument) => {
      commitStudioBg3dHistoryTransition(refs, { before: snapshot(previous), after: snapshot(next) }); current = next;
    });
    const command = createStudioBg3dShotAspectCommand({ readDocument: () => current, readSelectedIds: () => ["shot-1"], commit, setError: vi.fn() });
    expect(command("all", 9 / 16)).toBe(true); expect(commit).toHaveBeenCalledTimes(1);
    expect(refs.historyRef.current).toHaveLength(2);
    expect(current.shots?.every(shot => shot.output?.exportAspectRatio === 9 / 16)).toBe(true);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document).toEqual(before);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.document).toEqual(current);
    expect(createStudioBg3dShotAspectCommand({ readDocument: () => null, readSelectedIds: () => [], commit, setError: vi.fn() })("all", 1)).toBe(false);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
