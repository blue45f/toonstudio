// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildCharacterShaperHandoffPayload,
  createCharacterShaperUnifiedState,
} from "../character-platform/silhouette-audit/character-sculpt-unified-engine";
import { readPendingCharacterShaperHandoff } from "./studio-bg3d-character-handoff";

const draft = buildCharacterShaperHandoffPayload(
  createCharacterShaperUnifiedState("seoul-academy"),
  "studio-bg3d-stage",
);
const storageKey = "toonstudio:character-handoff:v1";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.removeItem(storageKey);
});

describe("3D 배경에서 빠른 체형 설정표 확인", () => {
  it("현재 배경에 전달된 빠른 설정표의 실제 이름과 비율만 읽는다", () => {
    expect(readPendingCharacterShaperHandoff({ characterHandoff: draft })).toEqual({
      name: draft.characterName,
      metricHeightMeters: draft.metricHeightMeters,
      headRatio: draft.proportions.headRatio,
    });
  });

  it("다른 원고에서 남은 초안은 현재 라우트에 불러오거나 지우지 않는다", () => {
    const saved = JSON.stringify(draft);
    window.sessionStorage.setItem(storageKey, saved);
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    expect(readPendingCharacterShaperHandoff(null)).toBeNull();
    expect(readPendingCharacterShaperHandoff({})).toBeNull();
    expect(getItem).not.toHaveBeenCalledWith(storageKey);
    expect(window.sessionStorage.getItem(storageKey)).toBe(saved);
  });

  it("캔버스용 설정표를 배경 모델로 소비하지 않는다", () => {
    const canvas = buildCharacterShaperHandoffPayload(createCharacterShaperUnifiedState("rofan-noble"), "studio-canvas-2d");
    expect(readPendingCharacterShaperHandoff({ characterHandoff: canvas })).toBeNull();
  });

  it.each([
    null, [], {}, { ...draft, schema: "" }, { ...draft, source: "" },
    { ...draft, target: "studio-canvas-2d" }, { ...draft, targetRoute: "/studio" },
    { ...draft, targetRoute: "https://outside.invalid/studio/bg3d" },
    { ...draft, characterName: " " }, { ...draft, metricHeightMeters: NaN },
    { ...draft, metricHeightMeters: -5 }, { ...draft, proportions: null },
    { ...draft, proportions: { headRatio: Infinity } }, { ...draft, proportions: { headRatio: 50 } },
  ])("손상된 전달값을 기본 인물로 바꾸지 않는다 (%#)", (characterHandoff) => {
    expect(readPendingCharacterShaperHandoff({ characterHandoff })).toBeNull();
  });
});
