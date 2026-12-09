// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { STUDIO_FILTER_EDIT_HISTORY_LIMIT } from "../filter/studio-filter-edit-history";
import { DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";
import { createNormalLightingHistory, updateNormalLightingHistory } from "./studio-normal-lighting-history";
import { useStudioNormalLightingHistory } from "./useStudioNormalLightingHistory";

import type { NormalLightingSettings } from "./studio-normal-lighting";

afterEach(cleanup);
describe("원본별 조명 설정 기록", () => {
  it("광원·주변광·노멀 방향을 복제하고 전체 설정을 실행 취소·다시 실행한다", () => {
    let history = createNormalLightingHistory(["document", "source"], DEFAULT_NORMAL_LIGHTING);
    const next = { ...DEFAULT_NORMAL_LIGHTING, ambient: 0.8, ambientColor: "#334455", convention: "directx" as const,
      lights: DEFAULT_NORMAL_LIGHTING.lights.map((light) => ({ ...light, kind: "spot" as const, intensity: 2, targetX: 75 })) };
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: next });
    const firstLight = next.lights[0];
    if (!firstLight) throw new Error("missing-light");
    firstLight.intensity = 4;
    expect(history.edits.present.lights[0]?.intensity).toBe(2);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "undo" });
    expect(history.edits.present).toEqual(DEFAULT_NORMAL_LIGHTING);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "redo" });
    expect(history.edits.present).toMatchObject({ ambient: 0.8, ambientColor: "#334455", convention: "directx",
      lights: [{ kind: "spot", intensity: 2, targetX: 75 }] });
    expect(DEFAULT_NORMAL_LIGHTING.lights[0]?.intensity).toBe(1);
  });
  it("최대 50단계만 보관하며 오래된 기록을 버리고 다시 실행도 그 범위 안에 둔다", () => {
    let history = createNormalLightingHistory(["source"], DEFAULT_NORMAL_LIGHTING);
    for (let index = 1; index <= 80; index += 1) history = updateNormalLightingHistory(history, {
      generation: history.generation, kind: "change", settings: { ...DEFAULT_NORMAL_LIGHTING, ambient: index / 100 },
    });
    expect(history.edits.past).toHaveLength(STUDIO_FILTER_EDIT_HISTORY_LIMIT);
    for (let index = 0; index < 70; index += 1) history = updateNormalLightingHistory(history, { generation: history.generation, kind: "undo" });
    expect(history.edits.present.ambient).toBe(0.3);
    expect(history.edits.future).toHaveLength(50);
    for (let index = 0; index < 70; index += 1) history = updateNormalLightingHistory(history, { generation: history.generation, kind: "redo" });
    expect(history.edits.present.ambient).toBe(0.8);
    expect(history.edits.past).toHaveLength(50);
    expect(history.edits.future).toHaveLength(0);
  });
  it("같은 값은 기록·다시 실행을 보존하고 새 변경만 이전 분기를 버린다", () => {
    let history = createNormalLightingHistory(["source"], DEFAULT_NORMAL_LIGHTING);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: { ...DEFAULT_NORMAL_LIGHTING, ambient: 0.8 } });
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "undo" });
    const unchanged = updateNormalLightingHistory(history, { generation: history.generation, kind: "change",
      settings: { ...DEFAULT_NORMAL_LIGHTING, lights: DEFAULT_NORMAL_LIGHTING.lights.map((light) => ({ ...light })) } });
    expect(unchanged).toBe(history);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: { ...DEFAULT_NORMAL_LIGHTING, ambient: 0.9 } });
    expect(history.edits.future).toHaveLength(0);
  });
  it("문서·원본 전환은 저장값을 복원하고 A → B → A 이후 예전 콜백을 거절한다", () => {
    const settings = (ambient: number): NormalLightingSettings => ({ ...DEFAULT_NORMAL_LIGHTING, ambient });
    const view = renderHook(({ scope, restored }) => useStudioNormalLightingHistory(scope, restored), {
      initialProps: { scope: ["doc-a", "same-image", "same-src"], restored: settings(0.6) },
    });
    act(() => { view.result.current.change(settings(0.9)); });
    const old = view.result.current;
    view.rerender({ scope: ["doc-b", "same-image", "same-src"], restored: settings(0.2) });
    expect(view.result.current.settings.ambient).toBe(0.2);
    expect(view.result.current.canUndo).toBe(false);
    expect(view.result.current.canRedo).toBe(false);
    act(() => { old.change(settings(1.5)); old.undo(); old.redo(); });
    expect(view.result.current.settings.ambient).toBe(0.2);
    view.rerender({ scope: ["doc-a", "same-image", "same-src"], restored: settings(0.6) });
    act(() => { old.change(settings(1.5)); old.undo(); old.redo(); });
    expect(view.result.current.settings.ambient).toBe(0.6);
    expect(view.result.current.canUndo).toBe(false);
  });
  it("같은 범위의 재렌더는 초안을 유지하고 저장 설정 버전이 바뀌면 기록을 비운다", () => {
    const view = renderHook(({ signature, restored }) => useStudioNormalLightingHistory(["doc", "image", signature], restored), {
      initialProps: { signature: "saved-1", restored: DEFAULT_NORMAL_LIGHTING },
    });
    act(() => { view.result.current.change({ ...DEFAULT_NORMAL_LIGHTING, ambient: 0.8 }); });
    view.rerender({ signature: "saved-1", restored: { ...DEFAULT_NORMAL_LIGHTING } });
    expect(view.result.current.settings.ambient).toBe(0.8);
    view.rerender({ signature: "saved-2", restored: { ...DEFAULT_NORMAL_LIGHTING, ambient: 0.4 } });
    expect(view.result.current.settings.ambient).toBe(0.4);
    expect(view.result.current.canUndo).toBe(false);
  });
  it("후면광·림광만 바뀌어도 기록하고 복제·실행 취소·다시 실행한다", () => {
    let history = createNormalLightingHistory(["doc", "image"], DEFAULT_NORMAL_LIGHTING);
    const next = { ...DEFAULT_NORMAL_LIGHTING, lights: DEFAULT_NORMAL_LIGHTING.lights.map((light) => ({ ...light, backlightStrength: 0.7, rimStrength: 0.9, rimPower: 6, elevation: -35, height: -40 })) };
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: next });
    const first = next.lights[0];
    if (!first) throw new Error("missing light");
    first.rimStrength = 2;
    expect(history.edits.present.lights[0]?.rimStrength).toBe(0.9);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "undo" });
    expect(history.edits.present).toEqual(DEFAULT_NORMAL_LIGHTING);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "redo" });
    expect(history.edits.present.lights[0]).toMatchObject({ backlightStrength: 0.7, rimStrength: 0.9, rimPower: 6, elevation: -35, height: -40 });
    const changedPower = { ...history.edits.present, lights: history.edits.present.lights.map((light) => ({ ...light, rimPower: 9 })) };
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: changedPower });
    expect(history.edits.present.lights[0]?.rimPower).toBe(9);
    expect(history.edits.past).toHaveLength(2);
  });
  it("옛 문서의 누락 효과와 명시 기본값은 같은 설정이라 기록·다시 실행을 보존한다", () => {
    const legacy = { ...DEFAULT_NORMAL_LIGHTING, lights: DEFAULT_NORMAL_LIGHTING.lights.map(({ backlightStrength: _back, rimStrength: _rim, rimPower: _power, ...light }) => light) };
    let history = createNormalLightingHistory(["doc", "image"], legacy);
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: { ...legacy, ambient: 0.8 } });
    history = updateNormalLightingHistory(history, { generation: history.generation, kind: "undo" });
    expect(history.edits.present.lights[0]).not.toHaveProperty("rimStrength");
    expect(updateNormalLightingHistory(history, { generation: history.generation, kind: "change", settings: DEFAULT_NORMAL_LIGHTING })).toBe(history);
    expect(history.edits.future).toHaveLength(1);
  });

});
