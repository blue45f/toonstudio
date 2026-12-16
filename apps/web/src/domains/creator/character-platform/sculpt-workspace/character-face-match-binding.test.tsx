// @vitest-environment jsdom
/**
 * 얼굴 파츠 추천(G05) 적용 = 레시피 커밋 한 번. 기존 바인딩(호스트 이력)과 V3 문서 바인딩 모두에서 여러 슬롯 항목이
 * 기록 한 단계가 되고, 실행 취소 한 번에 모두 되돌아가며, 이 모델에서 못 쓰는 항목은 건너뛰고 이유를 남기는지 본다.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { Group } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterPlatformWorkbench } from "../ui/use-character-platform-workbench";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import { findCharacterSlotEntry } from "./character-sculpt-catalog";
import { useCharacterShaperBinding } from "./useCharacterSculptBinding";

import type { CharacterSlotEntry } from "./character-sculpt-contract";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
}));

function entry(id: string): CharacterSlotEntry {
  const found = findCharacterSlotEntry(id);
  if (!found) throw new Error(`카탈로그 항목 없음: ${id}`);
  return found;
}

function useHost() {
  const [customColors, setCustomColors] = useState<Record<string, string>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const [activeExpressionId, setActiveExpressionId] = useState("");
  const vrm = useMemo(() => ({ scene: new Group() }), []);
  return vrmPoserHostFixture({
    activeModelId: "face-match", status: "ready", vrm, customColors, setCustomColors, avatarForgeState, handleAvatarForgeChange,
    wardrobeMetrics: {}, wardrobeState: {}, setWardrobeState: () => undefined, setExpressionWeights, expressionWeights,
    activeExpressionId, setActiveExpressionId,
  });
}

beforeEach(() => database.rows.clear());
afterEach(cleanup);

describe("얼굴 파츠 추천 적용 — 기존 바인딩", () => {
  it("여러 슬롯 항목을 이력 한 단계로 적용하고 실행 취소 한 번에 되돌린다", () => {
    const hook = renderHook(() => {
      const h = useHost();
      return { h, binding: useCharacterShaperBinding(h) };
    });
    const long = entry("face-shape:long");
    const cat = entry("eyes:cat");
    let result: ReturnType<NonNullable<typeof hook.result.current.binding.commitEntries>> | undefined;
    act(() => {
      result = hook.result.current.binding.commitEntries?.([long, cat], "얼굴 파츠 추천: 얼굴형 긴 얼굴 · 눈 고양이 눈");
    });
    expect(result?.ok).toBe(true);
    expect(result?.applied).toContain("face-shape:long");
    // 셰이프 키 · 조형 메시가 없는 모델이라 눈은 이유와 함께 건너뛴다.
    expect(result?.skipped.map((item) => item.entryId)).toEqual(["eyes:cat"]);
    expect(result?.skipped[0]?.reason).toBeTruthy();
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBeCloseTo(1.12, 5);
    expect(hook.result.current.binding.history.length).toBe(1);
    expect(hook.result.current.binding.history.recentLabels[0]).toContain("얼굴 파츠 추천");
    act(() => hook.result.current.binding.undo());
    expect(hook.result.current.h.avatarForgeState.face.headHeight).toBe(1);
  });

  it("적용할 수 있는 항목이 없으면 이력을 남기지 않는다", () => {
    const hook = renderHook(() => {
      const h = useHost();
      return { h, binding: useCharacterShaperBinding(h) };
    });
    let ok: boolean | undefined;
    act(() => {
      ok = hook.result.current.binding.commitEntries?.([entry("eyes:cat"), entry("nose:high")], "추천")?.ok;
    });
    expect(ok).toBe(false);
    expect(hook.result.current.binding.history.length).toBe(0);
  });
});

describe("얼굴 파츠 추천 적용 — V3 문서 바인딩", () => {
  it("문서 명령 한 번(이력 한 단계)으로 적용하고 실행 취소 한 번에 되돌린다", async () => {
    const hook = renderHook(() => {
      const h = useHost();
      const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
      const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
      return { h, runtime, workbench, binding: workbench.binding };
    });
    await waitFor(() => expect(hook.result.current.workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(hook.result.current.workbench.hostRuntime.pending).toBe(false));
    let result: ReturnType<NonNullable<typeof hook.result.current.binding.commitEntries>> | undefined;
    act(() => {
      result = hook.result.current.binding.commitEntries?.([entry("face-shape:heart"), entry("mouth:wide-grin")], "얼굴 파츠 추천");
    });
    expect(result?.ok).toBe(true);
    expect(result?.applied).toEqual(["face-shape:heart"]);
    expect(result?.skipped.map((item) => item.entryId)).toEqual(["mouth:wide-grin"]);
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.chinLength).toBeCloseTo(0.88, 5));
    expect(hook.result.current.binding.history.length).toBe(1);
    expect(hook.result.current.runtime.history.length).toBe(0);
    act(() => hook.result.current.binding.undo());
    await waitFor(() => expect(hook.result.current.h.avatarForgeState.face.chinLength).toBe(1));
  });
});
