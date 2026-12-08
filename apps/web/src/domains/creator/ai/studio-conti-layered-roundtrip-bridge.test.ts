// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  clearStagedContiForLayeredStage,
  readStagedContiForLayeredStage,
  roundtripStageLabelKo,
  stageContiForLayeredStage,
  subscribeContiForLayeredStage,
  type StudioContiToLayeredStagePacket,
} from "./studio-conti-layered-roundtrip-bridge";

const VALID_PNG_DATA_URL = `data:image/png;base64,${LAYERED_TEST_PNG}`;

beforeEach(() => {
  sessionStorage.clear();
  for (const actor of [null, "creator-a", "creator-b"]) {
    clearStagedContiForLayeredStage(actor);
  }
});

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe("studio-conti-layered-roundtrip-bridge (04 콘티 → 2D 레이어 작화대 양방향 역전송)", () => {
  it("02 선화·03 채색 목표 공정으로 콘티 패킷을 계정별 격리 스테이징하고 구독자에게 즉시 알린다", () => {
    const eventsA: Array<StudioContiToLayeredStagePacket | null> = [];
    const eventsB: Array<StudioContiToLayeredStagePacket | null> = [];
    const unsubA = subscribeContiForLayeredStage("creator-a", (p) =>
      eventsA.push(p)
    );
    const unsubB = subscribeContiForLayeredStage("creator-b", (p) =>
      eventsB.push(p)
    );

    const staged = stageContiForLayeredStage({
      actorId: "creator-a",
      targetStage: "lineart",
      projectTitle: "중앙역 열차",
      sceneNumber: 2,
      cutId: "scene-2-cut-1",
      dataUrl: VALID_PNG_DATA_URL,
    });

    expect(roundtripStageLabelKo("lineart")).toBe("02 선화");
    expect(roundtripStageLabelKo("coloring")).toBe("03 채색");
    expect(staged.labelKo).toBe("중앙역 열차 · 씬 #2 콘티 (02 선화)");
    expect(staged.width).toBe(2);
    expect(staged.height).toBe(2);

    expect(readStagedContiForLayeredStage("creator-a")?.packetId).toBe(
      staged.packetId
    );
    expect(readStagedContiForLayeredStage("creator-b")).toBeNull();
    expect(eventsA).toHaveLength(1);
    expect(eventsB).toHaveLength(0);

    clearStagedContiForLayeredStage("creator-a");
    expect(readStagedContiForLayeredStage("creator-a")).toBeNull();
    expect(eventsA.at(-1)).toBeNull();

    unsubA();
    unsubB();
  });

  it("손상된 Base64와 변조된 sessionStorage 레코드를 차단한다", () => {
    expect(() =>
      stageContiForLayeredStage({
        actorId: "creator-a",
        targetStage: "coloring",
        sceneNumber: 1,
        cutId: "scene-1-cut-1",
        dataUrl: `data:image/png;base64,${btoa("not-a-png")}`,
      })
    ).toThrow();

    sessionStorage.setItem(
      "ts_conti_layered_roundtrip:creator-a",
      JSON.stringify({
        packetId: "tampered",
        actorScope: "creator-a",
        targetStage: "lineart",
        sceneNumber: 1,
        cutId: "scene-1-cut-1",
        labelKo: "변조됨",
        dataUrl: `data:image/png;base64,${btoa("not-a-png")}`,
        createdAtIso: new Date().toISOString(),
      })
    );
    expect(readStagedContiForLayeredStage("creator-a")).toBeNull();
  });
});
