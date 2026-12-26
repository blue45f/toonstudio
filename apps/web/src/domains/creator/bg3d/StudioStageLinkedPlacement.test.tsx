// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Group, PerspectiveCamera, Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { StudioStageLinkedPlacement } from "./StudioStageLinkedPlacement";
import { useI18n } from "@/shared/lib/i18n";

const initialLanguage = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("원고 인물의 배치 안내", () => {
  const scene = createStudioVrmSceneDocument();
  const [wind, still] = createStudioShared3dSceneSession([
    { elementId: "lead", label: "윤슬", scene: { ...scene, physics: { ...scene.physics, windStrength: 0.5 } } },
    { elementId: "partner", label: "로하", scene },
  ]).characters;

  it("헤어 물리를 조정한 인물은 단순 연결 대신 설정을 바로잡는 방법을 알려 준다", () => {
    useI18n.setState({ lang: "ko" });
    const commit = vi.fn();
    const h = createHost({
      sharedCharacters: [wind, still], effectiveSelectedSharedCharacter: wind,
      effectiveSelectedSharedCharacterElementId: wind.elementId,
      sharedCharacterStatuses: { [wind.runtimeKey]: "ready", [still.runtimeKey]: "ready" } as const,
      commitSharedCharacterTransform: commit,
      sharedCharacterCaptureElementIds: [],
    });
    const view = render(<StudioStageLinkedPlacement h={h} actor={wind} busy={false} />);
    const text = screen.getByRole("status").textContent;
    expect(text).toContain("윤슬 · 머리카락·의상 물리 미리보기");
    expect(text).toContain("기본값으로");
    expect(text).not.toContain("연결하면");
    for (const button of screen.getAllByRole("button")) {
      expect(button).toHaveProperty("disabled", true);
      fireEvent.click(button);
    }
    expect(commit).not.toHaveBeenCalled();
    const selected = { ...h, effectiveSelectedSharedCharacter: still, effectiveSelectedSharedCharacterElementId: still.elementId };
    view.rerender(<StudioStageLinkedPlacement h={selected} actor={still} busy={false} />);
    expect(screen.getByRole("status").textContent).toContain("참고용 인물");
    expect(screen.queryByText(/윤슬/)).toBeNull();
    view.rerender(<StudioStageLinkedPlacement h={{ ...selected, sharedCharacterCaptureElementIds: [still.elementId] }}
      actor={still} busy={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "가로 +10 cm" })).toHaveProperty("disabled", false);
  });

  it("원고 인물의 이전 배치가 보이는 동안 원점을 중심으로 대신 돌리지 않는다", () => {
    useI18n.setState({ lang: "ko" });
    const camera = new PerspectiveCamera(), body = new Group();
    body.userData.studioShared3dCharacterElementId = still.elementId;
    new Scene().add(camera, body);
    const commit = vi.fn(() => ({ ok: false, code: "stale-source", message: "다시 확인해 주세요." } as const));
    const h = createHost({
      sharedCharacters: [still], effectiveSelectedSharedCharacter: still, effectiveSelectedSharedCharacterElementId: still.elementId,
      sharedCharacterStatuses: { [still.runtimeKey]: "ready" }, sharedCharacterCaptureElementIds: [still.elementId],
      captureRef: { current: { camera } }, commitSharedCharacterTransform: commit,
    });
    const mounted = render(<StudioStageLinkedPlacement h={h} actor={still} busy={false} />);
    const turn = screen.getByRole("button", { name: "회전 +15°" });
    const remove = registerStudioSixPassActor(body, { ...still, placementHash: "sha256:moved" });
    try {
      fireEvent.click(turn);
      expect(screen.getByRole("status").textContent).toContain("배치가 바뀌었어요.");
      expect(commit).not.toHaveBeenCalled();
    } finally { remove?.(); }
    const clear = registerStudioSixPassActor(body, still);
    try {
      mounted.rerender(<StudioStageLinkedPlacement h={{ ...h, sharedStageUpdateBlockedReason: "원고 편집 잠금" }} actor={still} busy={false} />);
      expect(turn).toHaveProperty("disabled", true);
      fireEvent.click(turn);
      expect(commit).not.toHaveBeenCalled();
      mounted.rerender(<StudioStageLinkedPlacement h={h} actor={still} busy={false} />);
      fireEvent.click(turn);
      expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        elementId: still.elementId,
        transform: { position: still.stageTransform.position, rotationY: expect.closeTo(Math.PI / 12) },
      }));
    } finally { clear?.(); }
  });

  it("영어 화면에서도 사용자 이름은 그대로 두고 실제 설정과 해결 방법을 영어로 안내한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioStageLinkedPlacement h={createHost({
      sharedCharacters: [wind], effectiveSelectedSharedCharacter: wind, effectiveSelectedSharedCharacterElementId: wind.elementId,
      sharedCharacterStatuses: { [wind.runtimeKey]: "ready" },
    })}
      actor={wind} busy={false} />);
    const message = screen.getByRole("status").textContent;
    expect(message).toContain("윤슬 · Hair and clothing physics");
    expect(message).toContain("reopen the scene");
    expect(message).not.toContain("머리카락");
  });
});
