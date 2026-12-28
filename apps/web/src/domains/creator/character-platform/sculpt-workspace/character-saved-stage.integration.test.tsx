// @vitest-environment jsdom
import { act } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { openStudio } from "../../vrm/studio-vrm-pose-history.test-fixture";
import { createPropInstance, serializeVrmProps } from "../../vrm/studio-vrm-props";
import { DEFAULT_SCENE_PROP_ATTACHMENT, serializeSceneProps } from "../../vrm/studio-vrm-scene-props";
import { characterVariantView, prepareSavedCharacterEdit } from "./character-saved-stage";

import type { FullVrmState } from "../../vrm/studio-vrm-poser-utils";

async function workspace(withDocument: "cards" | true) {
  const { h, authoring, settle, undo, redo } = await openStudio({ withDocument });
  const owner = authoring();
  if (!owner) throw new Error("편집 원고가 필요합니다.");
  const session = owner.authority.documentSession;
  const initial = h().captureFullState();
  const pencil = createPropInstance("pencil", "writing");
  if (!pencil) throw new Error("연필이 필요합니다.");
  const target: FullVrmState = {
    ...initial,
    lightingTone: "sunset", env: "room",
    lighting: { intensity: 1.6, colorTemp: 0.66, directionDeg: -55 },
    materialFx: { ...h().materialFx, rimColor: "#ffaa77", rimIntensity: 0.3 },
    physics: { ...h().vrmPhysics, windStrength: 0.45 },
    sceneProps: serializeSceneProps(["cherry"], { cherry: { ...DEFAULT_SCENE_PROP_ATTACHMENT, offsetX: 0.35 } }),
    props: serializeVrmProps([pencil]),
  };
  const live = { current: characterVariantView(h(), session) };
  const refresh = () => { live.current = characterVariantView(h(), session); };
  const restore = async (state = target) => {
    refresh();
    const edit = prepareSavedCharacterEdit(h(), state, live, session);
    if (!edit) throw new Error("전체 변형을 열 수 없습니다.");
    const raw = owner.exportJson();
    await act(async () => { expect(await owner.importJson(raw, edit)).toBe(true); });
    refresh();
  };
  const check = (expected: FullVrmState) => {
    const current = h().captureFullState();
    for (const field of ["lighting", "lightingTone", "env", "materialFx", "physics", "props", "sceneProps"] as const) {
      expect(current[field], field).toEqual(expected[field]);
    }
  };
  return { h, owner, initial, target, restore, check, live, session, refresh, settle, undo, redo };
}

it("기본 편집의 전체 변형은 손과 조명·배경·장면 소품을 한 번에 되돌리고, 이후의 재질 보정을 보존한다", async () => {
  const { h, owner, initial, target, restore, check, refresh } = await workspace("cards");
  const historyLength = owner.authority.getSnapshot().historyLength;
  await restore();
  check(target);
  expect(owner.authority.getSnapshot().historyLength).toBe(historyLength + 1);
  act(() => { owner.undo(); });
  check(initial);
  refresh();
  act(() => { owner.redo(); });
  check(target);
  const manual = { ...h().materialFx, rimIntensity: 0.8 };
  act(() => h().setMaterialFx(manual));
  refresh();
  act(() => { owner.undo(); });
  check({ ...initial, materialFx: manual });
  refresh();
  const beforeRedo = h().fullStateHistoryRef.current;
  act(() => { owner.redo(); });
  check({ ...target, materialFx: manual });
  expect(h().fullStateHistoryRef.current).toBe(beforeRedo);
}, 40_000);

it("고급 편집에서도 장면을 완성한 뒤 원래 조명과 손을 한 번에 복원한다", async () => {
  const { initial, target, restore, check, settle, undo, redo } = await workspace(true);
  await restore();
  await settle();
  check(target);
  await undo();
  check(initial);
  await redo();
  check(target);
}, 40_000);

it("검증하지 못한 장면과 지난 편집 세션은 인물과 소품을 건드리기 전에 거절한다", async () => {
  const { h, initial, target, check, live, session } = await workspace("cards");
  const invalid = [
    { ...target, lighting: { intensity: 1, colorTemp: 2, directionDeg: 0 } },
    { ...target, sceneProps: { version: 1, active: ["missing"], attachments: {} } },
  ];
  for (const state of invalid) expect(prepareSavedCharacterEdit(h(), state, live, session)).toBe(false);
  expect(prepareSavedCharacterEdit(h(), target, live, {})).toBe(false);
  const edit = prepareSavedCharacterEdit(h(), target, live, session);
  if (!edit) throw new Error("전체 변형을 준비하지 못했습니다.");
  act(() => h().resetFullStateHistory());
  const history = h().fullStateHistoryRef.current;
  act(() => edit.apply());
  expect(h().fullStateHistoryRef.current).toBe(history);
  check(initial);
}, 40_000);

it("전체 변형 직후 자동 기록을 기다리지 않고 실행 취소·다시 실행한다", async () => {
  const { h, initial, target, restore, check, undo, redo } = await workspace(true);
  await restore();
  check(target);
  expect(h().canUndo).toBe(true);
  await undo();
  check(initial);
  await redo();
  check(target);
}, 40_000);

it("자동 기록 전에 연달아 변형을 열어도 직전의 손 소품과 조명을 한 단계씩 되돌리고 다시 실행한다", async () => {
  const { h, initial, target, restore, check, undo, redo } = await workspace(true);
  // 두 번째 변형이 시작 화면과 같아도 중간에 연 변형은 별도 명령이다.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await restore();
    check(target);
    await restore(initial);
    check(initial);
    expect(h().canUndo).toBe(true);
    act(() => h().doUndo());
    check(target);
  } finally {
    vi.useRealTimers();
  }
  await undo();
  check(initial);
  expect(h().canUndo).toBe(false);
  await redo();
  check(target);
  await redo();
  check(initial);
  expect(h().canRedo).toBe(false);
  expect(h().fullStateHistoryRef.current.entries).toHaveLength(3);
}, 40_000);

it("새 장면의 첫 자동 기록 전에 전체 변형을 열면 이전 장면 대신 새 원본과 결과만 이력에 남긴다", async () => {
  const { h, initial, target, restore, check, settle, undo, redo } = await workspace(true);
  const vrm = h().vrm;
  if (!vrm) throw new Error("설치된 모델이 필요합니다.");
  act(() => h().setLighting({ intensity: 2, colorTemp: 0.1, directionDeg: 75 }));
  const incoming = { ...initial, lighting: { intensity: 0.8, colorTemp: 0.3, directionDeg: 15 } };
  act(() => {
    h().resetFullStateHistory();
    expect(h().commitFullStateRestore(incoming, vrm, { installingModel: true })).toBe(true);
  });
  check(incoming);
  expect(h().fullStateHistoryRef.current.entries).toHaveLength(0);
  await restore();
  check(target);
  expect(h().canUndo).toBe(true);
  await settle();
  expect(h().fullStateHistoryRef.current.entries).toHaveLength(2);
  await undo();
  check(incoming);
  expect(h().canUndo).toBe(false);
  await redo();
  check(target);
  expect(h().fullStateHistoryRef.current.entries).toHaveLength(2);
}, 40_000);

it("첫 기록 전 손 소품만 다른 변형도 즉시 되돌리고 다시 실행한다", async () => {
  const { h, initial, target, restore, check, undo, redo } = await workspace(true);
  const handOnly = { ...initial, props: target.props };
  act(() => h().resetFullStateHistory());
  await restore(handOnly);
  check(handOnly);
  expect(h().canUndo).toBe(true);
  await undo();
  check(initial);
  await redo();
  check(handOnly);
  expect(h().fullStateHistoryRef.current.entries).toHaveLength(2);
}, 40_000);
