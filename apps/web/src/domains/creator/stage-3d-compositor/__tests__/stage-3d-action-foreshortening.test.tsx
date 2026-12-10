// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Studio3dBgCharacterCompositorPanel } from "../Studio3dBgCharacterCompositorPanel";
import {
  ACTION_FORESHORTENING_PRESETS,
  buildStage3dAutoTaggedPacket,
} from "../stage-3d-action-foreshortening-autotag";
import {
  createInitialStageCompositeState,
  getStageBackgroundSlot,
  getWebtoonCompositeFramingPreset,
  harmonizeStageLightingAndInk,
} from "../stage-3d-bg-character-compositor";

afterEach(cleanup);

describe("3D 액션 신체 원근 과장 · 자동 프롬프트 태깅 · 직군 협업 사인오프", () => {
  it("주먹·다리 원근 과장 프리셋에 따라 실효 화각과 자동 프롬프트 태그를 결정론 생성한다", () => {
    const state = createInitialStageCompositeState("rofan-imperial-arch-chandelier");
    const background = getStageBackgroundSlot(state.backgroundId);
    const framing = getWebtoonCompositeFramingPreset(state.framingId);
    const harmony = harmonizeStageLightingAndInk({
      background,
      characters: state.characters,
      timeOfDay: state.timeOfDay,
      celPresetId: state.celPresetId,
      inkPx: state.inkPx,
      aspectRatio: state.aspectRatio,
    });

    const punchRig = ACTION_FORESHORTENING_PRESETS.find((p) => p.id === "foreground-fist-punch")!.rig;
    const packet = buildStage3dAutoTaggedPacket({
      state,
      background,
      framing,
      harmony,
      rig: punchRig,
      signoff: {
        "story-writer": true,
        "stage-3d-director": true,
        "line-color-artist": false,
        "editorial-pd": false,
      },
    });

    expect(packet.tagsKo.some((tag) => tag.includes("주먹원근강조_1.85x"))).toBe(true);
    expect(packet.tagsEn.some((tag) => tag.includes("exaggerated_foreground_fist_1.85x"))).toBe(true);
    expect(packet.readyForEditorHandoff).toBe(true);
    expect(packet.structuredPromptKo).toContain("[3D 자동 태깅]");
  });

  it("Studio3dBgCharacterCompositorPanel 내부에서 원근 프리셋 전환과 협업 상태 표시가 동작한다", () => {
    render(<Studio3dBgCharacterCompositorPanel />);
    expect(screen.getByTestId("stage-3d-foreshortening-autotag-section")).toBeTruthy();

    fireEvent.click(screen.getByTestId("foreshortening-preset-low-angle-kick-thrust"));
    expect(screen.getByTestId("stage-3d-foreshortening-summary").textContent).toContain("다리 1.75x");
    expect(screen.getByTestId("stage-3d-autotag-chips").textContent).toContain("#다리원근강조_1.75x");
  });
});
