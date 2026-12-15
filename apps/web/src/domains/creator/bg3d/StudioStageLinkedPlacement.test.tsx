// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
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
    const h = {
      effectiveSelectedSharedCharacterElementId: wind.elementId,
      sharedCharacterStatuses: { [wind.runtimeKey]: "ready", [still.runtimeKey]: "ready" } as const,
      commitSharedCharacterTransform: commit,
      sharedCharacterCaptureElementIds: [],
    };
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
    const selected = { ...h, effectiveSelectedSharedCharacterElementId: still.elementId };
    view.rerender(<StudioStageLinkedPlacement h={selected} actor={still} busy={false} />);
    expect(screen.getByRole("status").textContent).toContain("참고용 인물");
    expect(screen.queryByText(/윤슬/)).toBeNull();
    view.rerender(<StudioStageLinkedPlacement h={{ ...selected, sharedCharacterCaptureElementIds: [still.elementId] }}
      actor={still} busy={false} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "가로 +10 cm" })).toHaveProperty("disabled", false);
  });

  it("영어 화면에서도 사용자 이름은 그대로 두고 실제 설정과 해결 방법을 영어로 안내한다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioStageLinkedPlacement h={{ sharedCharacterStatuses: { [wind.runtimeKey]: "ready" } }}
      actor={wind} busy={false} />);
    const message = screen.getByRole("status").textContent;
    expect(message).toContain("윤슬 · Hair and clothing physics");
    expect(message).toContain("reopen the scene");
    expect(message).not.toContain("머리카락");
  });
});
