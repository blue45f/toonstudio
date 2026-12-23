// @vitest-environment jsdom
/** 캐릭터마다 가진 표정이 다르다. 모델에 없는 표정이 원고에 들어 있어도 나머지 편집은 계속되어야 한다. */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EXPRESSION_PRESETS } from "../../studio-pose-presets";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { loadBundledCharacter } from "../../vrm/studio-vrm-bundled-character.test-fixture";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import {
  convertChannelsToVrmData, DEFAULT_TRACKING_OPTIONS, NEUTRAL_CHANNELS, type VrmTrackingData,
} from "../../vrm/studio-vrm-webcam-tracking";
import { listCharacterSlotEntries } from "../sculpt-workspace/character-sculpt-catalog";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { useCharacterAuthoringInputs } from "./use-character-authoring-inputs";
import { useCharacterPlatformWorkbench } from "./use-character-platform-workbench";

import type { VRM } from "@pixiv/three-vrm";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const database = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({ asAsyncKeyValueStore: (namespace: string) => ({
    get: async (key: string) => database.rows.get(`${namespace}/${key}`) ?? null,
    set: async (key: string, value: string) => { database.rows.set(`${namespace}/${key}`, value); },
    delete: async (key: string) => { database.rows.delete(`${namespace}/${key}`); },
  }) }),
}));

beforeEach(() => database.rows.clear());
afterEach(cleanup);

function useEditor({ vrm }: { readonly vrm: VRM }) {
  const [activeExpressionId, setActiveExpressionId] = useState("neutral");
  const [expressionWeights, setExpressionWeights] = useState<Record<string, number>>({});
  const [avatarForgeState, handleAvatarForgeChange] = useState(createAvatarForgeState);
  const [customBones, setCustomBones] = useState<StudioVrmPoserHost["customBones"]>({});
  const [customYOffset, setCustomYOffset] = useState(0);
  const [poseTranslations, setPoseTranslations] = useState(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
  const [bodyRotation, setBodyRotation] = useState(0);
  const [webcamActive, setWebcamActive] = useState(false);
  const [trackingDataRef] = useState<{ current: VrmTrackingData | null }>({ current: null });
  const h = poserTestHost({
    activeModelId: "expression-replay", status: "ready", vrm, setJointHandleStatus: vi.fn(),
    avatarForgeState, handleAvatarForgeChange, handleExpressionPresetSelect: vi.fn(),
    activeExpressionId, setActiveExpressionId, expressionWeights, setExpressionWeights,
    customBones, setCustomBones, customYOffset, setCustomYOffset, poseTranslations, setPoseTranslations,
    bodyRotation, setBodyRotation, webcamActive, setWebcamActive, trackingDataRef,
  });
  const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
  const workbench = useCharacterPlatformWorkbench(h, runtime, { documentAuthority: true });
  const input = useCharacterAuthoringInputs(h, workbench.authoring, true);
  return { h, workbench, binding: workbench.binding, input };
}

async function openEditor(file: string) {
  const { result } = renderHook(useEditor, { initialProps: { vrm: await loadBundledCharacter(file) } });
  const now = () => result.current;
  /** 고른 것이 화면까지 간 뒤 편집을 막는 까닭. 막지 않으면 null이다. */
  const lockAfter = async (edit?: () => void): Promise<string | null> => {
    if (edit) act(edit);
    await waitFor(() => expect(now().workbench.authoring.hydrated).toBe(true));
    await waitFor(() => expect(now().workbench.hostRuntime.pending || now().workbench.poseRuntime.pending).toBe(false));
    return now().binding.busyReason;
  };
  expect(await lockAfter()).toBeNull();
  return { now, lockAfter };
}

const cards = listCharacterSlotEntries("expression");
const weightsOf = (label: string) => EXPRESSION_PRESETS.find((preset) => preset.label === label)?.weights;

describe("모델에 없는 표정이 든 원고", () => {
  it("아리시아에 일부 표정만 있는 카드를 골라도 잠기지 않고 다음 편집과 실행 취소가 이어진다", async () => {
    const { now, lockAfter } = await openEditor("AliciaSolid.vrm");
    const partial = cards.filter((card) => now().binding.plan(card).availability.status === "partial");
    expect(partial.map((card) => card.label)).toEqual(["놀람", "경외", "비명", "흥분"]);
    const locks: Record<string, string | null> = {};
    for (const card of partial) {
      locks[card.label] = await lockAfter(() => { now().binding.commit(card); });
      expect(now().h.expressionWeights).toEqual(weightsOf(card.label));
      expect(now().binding.recipe.slots.expression).toBe(card.id);
    }
    expect(locks).toEqual({ 놀람: null, 경외: null, 비명: null, 흥분: null });

    expect(await lockAfter(() => { now().binding.commitFaceParams({ headWidth: 1.06 }, "얼굴 폭"); })).toBeNull();
    expect(now().h.avatarForgeState.face.headWidth).toBe(1.06);
    expect(await lockAfter(() => { now().binding.undo(); })).toBeNull();
    expect(now().h.avatarForgeState.face.headWidth).toBe(1);
    expect(await lockAfter(() => { now().binding.undo(); })).toBeNull();
    expect(now().h.expressionWeights).toEqual(weightsOf("비명"));
  });

  it.each(["sample.vrm", "AliciaSolid.vrm"])("%s: 웹캠에서 본 표정을 고정해도 잠기지 않는다", async (file) => {
    const { now, lockAfter } = await openEditor(file);
    const frame = convertChannelsToVrmData({ ...NEUTRAL_CHANNELS, mouthSmile: 0.7, browInnerUp: 0.4, eyeWide: 0.6 }, {
      ...DEFAULT_TRACKING_OPTIONS, availableExpressions: Object.keys(now().h.vrm?.expressionManager?.expressionMap ?? {}),
    });
    act(() => { now().h.setWebcamActive(true); });
    now().h.trackingDataRef.current = { ...frame, faceDetected: true };
    expect(await lockAfter(() => { expect(now().input.handleCapturePose()).toBe(true); })).toBeNull();
    expect(now().h.expressionWeights.happy).toBe(frame.expressions.happy);
    expect(now().h.expressionWeights).toEqual(now().workbench.authoring.snapshot.document.expression.weights);

    expect(await lockAfter(() => { now().binding.commitFaceParams({ headWidth: 1.06 }, "얼굴 폭"); })).toBeNull();
    expect(now().h.avatarForgeState.face.headWidth).toBe(1.06);
  });
});
