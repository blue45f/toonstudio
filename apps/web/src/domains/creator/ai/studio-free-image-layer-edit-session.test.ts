import { afterEach, describe, expect, it } from "vitest";

import {
  cancelStudioFreeLayerEditEntry,
  claimStudioFreeLayerEditAutoApply,
  findStudioFreeLayerEditEntry,
  getStudioFreeLayerEditSessionSnapshot,
  registerStudioFreeLayerEditOpenTarget,
  removeStudioFreeLayerEditEntry,
  resetStudioFreeLayerEditSessionForTest,
  setStudioFreeLayerEditKeepBackup,
  setStudioFreeLayerEditRightsConfirmed,
  settleStudioFreeLayerEditEntry,
  startStudioFreeLayerEditEntry,
  studioFreeLayerEditAiRunning,
  subscribeStudioFreeLayerEditSession,
  type StudioFreeLayerEditRequestRecord,
} from "./studio-free-image-layer-edit-session";

import type { StudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";

const PROVENANCE: StudioAiGeneratedAssetProvenance = {
  action: "edited", provider: "cloudflare", model: "klein", transport: "server", promptVersion: 1, createdAt: "2026-12-01T00:00:00.000Z",
};

function request(targetKey: string): StudioFreeLayerEditRequestRecord {
  return {
    targetKey,
    elementId: targetKey,
    expectedSrc: `data:image/png;base64,${targetKey}`,
    element: { id: targetKey, type: "image", src: `data:image/png;base64,${targetKey}`, x: 0, y: 0, width: 10, height: 10, rotation: 0 },
    mode: "fill",
  };
}

function finish(targetKey: string): number {
  const started = startStudioFreeLayerEditEntry(request(targetKey));
  if (!started) throw new Error("시작하지 못했어요.");
  settleStudioFreeLayerEditEntry(started.entry.id, { result: { src: "data:image/png;base64,ZG9uZQ==", provenance: PROVENANCE } });
  return started.entry.id;
}

afterEach(() => resetStudioFreeLayerEditSessionForTest());

describe("그림 레이어 AI 편집 세션", () => {
  it("AI 요청은 한 번에 하나만 열고, 끝난 결과는 대상 키로 다시 찾는다", () => {
    const started = startStudioFreeLayerEditEntry(request("a"));
    expect(started?.entry.status).toBe("running");
    expect(studioFreeLayerEditAiRunning()).toBe(true);
    expect(startStudioFreeLayerEditEntry(request("b"))).toBeNull();
    if (!started) return;
    settleStudioFreeLayerEditEntry(started.entry.id, { result: { src: "data:image/png;base64,ZG9uZQ==", provenance: PROVENANCE } });
    expect(studioFreeLayerEditAiRunning()).toBe(false);
    expect(findStudioFreeLayerEditEntry("a")).toMatchObject({ status: "ready", autoApply: false, result: { provenance: PROVENANCE } });
  });

  it("결과가 왔을 때 같은 대상의 대화 상자가 열려 있으면 자동 반영 표시를 붙이고, 한 번만 가져가게 한다", () => {
    const close = registerStudioFreeLayerEditOpenTarget("a");
    const id = finish("a");
    expect(findStudioFreeLayerEditEntry("a")?.autoApply).toBe(true);
    expect(claimStudioFreeLayerEditAutoApply(id)?.id).toBe(id);
    expect(claimStudioFreeLayerEditAutoApply(id)).toBeNull();
    close();
    close();
    // 반영하지 않은 결과를 버린 뒤에야 같은 대상의 새 요청을 연다.
    removeStudioFreeLayerEditEntry(id);
    const later = finish("a");
    expect(findStudioFreeLayerEditEntry("a")).toMatchObject({ id: later, autoApply: false });
  });

  it("항목은 최대 3개이고 넘치면 오래된 끝난 항목부터 버린다", () => {
    for (const key of ["a", "b", "c", "d"]) finish(key);
    expect(getStudioFreeLayerEditSessionSnapshot().entries.map((entry) => entry.request.targetKey)).toEqual(["b", "c", "d"]);
  });

  it("같은 대상에 반영하지 않은 결과가 있으면 새 요청을 열지 않고, 버리거나 실패한 뒤에는 그 대상의 항목을 바꾼다", () => {
    const first = finish("c");
    expect(startStudioFreeLayerEditEntry(request("c"))).toBeNull();
    expect(findStudioFreeLayerEditEntry("c")).toMatchObject({ id: first, status: "ready" });
    removeStudioFreeLayerEditEntry(first);
    const failed = startStudioFreeLayerEditEntry(request("c"));
    if (!failed) throw new Error("시작하지 못했어요.");
    settleStudioFreeLayerEditEntry(failed.entry.id, { error: "실패" });
    const retried = startStudioFreeLayerEditEntry(request("c"));
    expect(retried?.entry.status).toBe("running");
    expect(getStudioFreeLayerEditSessionSnapshot().entries.map((entry) => entry.id)).toEqual([retried?.entry.id]);
  });

  it("실패를 적고, 취소는 요청 신호를 끊으며, 지운 항목은 사라진다", () => {
    const started = startStudioFreeLayerEditEntry(request("x"));
    if (!started) throw new Error("시작하지 못했어요.");
    cancelStudioFreeLayerEditEntry(started.entry.id);
    expect(started.signal.aborted).toBe(true);
    settleStudioFreeLayerEditEntry(started.entry.id, { error: "하루 장수를 다 썼어요." });
    expect(findStudioFreeLayerEditEntry("x")).toMatchObject({ status: "failed", error: "하루 장수를 다 썼어요." });
    removeStudioFreeLayerEditEntry(started.entry.id);
    expect(findStudioFreeLayerEditEntry("x")).toBeUndefined();
  });

  it("권리 확인은 기본 꺼짐, 원본 백업은 기본 켜짐이고 바뀌면 구독자에게 알린다", () => {
    let notified = 0;
    const unsubscribe = subscribeStudioFreeLayerEditSession(() => {
      notified += 1;
    });
    expect(getStudioFreeLayerEditSessionSnapshot()).toMatchObject({ rightsConfirmed: false, keepBackup: true });
    setStudioFreeLayerEditRightsConfirmed(true);
    setStudioFreeLayerEditRightsConfirmed(true);
    setStudioFreeLayerEditKeepBackup(false);
    expect(getStudioFreeLayerEditSessionSnapshot()).toMatchObject({ rightsConfirmed: true, keepBackup: false });
    expect(notified).toBe(2);
    unsubscribe();
  });
});
