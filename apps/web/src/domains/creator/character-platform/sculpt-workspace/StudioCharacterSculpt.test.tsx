// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadCrossLabsMeasuredTelemetry,
  resetCrossLabsMeasuredTelemetry,
} from "./character-lab-cross-labs-telemetry";
import * as materialSync from "./character-sculpt-material-sync";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";
import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";

const controllerCalls: unknown[] = [];
let appearance: Partial<Pick<StudioVrmPoserHost, "avatarForgeState" | "wardrobeSurfaceReceipts">> = {};

// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../vrm/useStudioVrmPoserController", () => ({
  useStudioVrmPoserController: (props: unknown) => {
    controllerCalls.push(props);
    return { status: "empty", dialogRef: { current: null }, ...appearance };
  },
}));

// Keep the real binding: the thumbnail recorder and workbench consume its complete
// recipe/profile contract even before a model has loaded.

vi.mock("./StudioCharacterSculptDialog", () => ({
  StudioCharacterShaperDialog: ({ onOpenAdvanced }: { onOpenAdvanced?: () => void }) => (
    <div data-testid="shaper-dialog">
      <button type="button" onClick={() => onOpenAdvanced?.()}>
        고급 편집
      </button>
    </div>
  ),
}));

vi.mock("../../vrm/StudioVrmPoserDialog", () => ({
  StudioVrmPoserDialog: () => <div data-testid="legacy-dialog" />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  appearance = {};
  controllerCalls.length = 0;
  resetCrossLabsMeasuredTelemetry();
});

function props(overrides: Partial<StudioVrmPoserProps> = {}): StudioVrmPoserProps {
  return {
    open: true,
    onClose: () => undefined,
    onInsert: () => undefined,
    ...overrides,
  };
}

describe("StudioCharacterShaper", () => {
  it("그라데이션만 움직이면 첫 프레임의 파츠 확인을 유지하고 염색·톤·의상 교체와 재개방 때 다시 동기화한다", () => {
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++id, callback);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (ticket: number) => frames.delete(ticket));
    const sync = vi.spyOn(materialSync, "syncCharacterShaperMaterials");
    const base = createAvatarForgeState();
    const hair = { ...base.hair, style: "bob" as const };
    appearance = { avatarForgeState: { ...base, hair } };
    const editor = props();
    const view = render(<StudioCharacterShaper {...editor} />);
    expect(sync).toHaveBeenCalledOnce();
    const settle = sync.mock.results[0]?.value;
    const show = (changes: Partial<typeof base.hair>) => {
      appearance = { ...appearance, avatarForgeState: { ...base, hair: { ...hair, ...changes } } };
      view.rerender(<StudioCharacterShaper {...editor} />);
    };
    show({ gradientPosition: 0.2 });
    show({ gradientPosition: 0.2, gradientSoftness: 0.6 });
    show({});
    expect(sync).toHaveBeenCalledOnce();
    expect([...frames.values()]).toContain(settle);
    show({ tipColor: "#ff8844", gradientPosition: 0.2 });
    expect(sync).toHaveBeenCalledTimes(2);
    expect([...frames.values()]).not.toContain(settle);
    appearance = { ...appearance, wardrobeSurfaceReceipts: {} };
    show({ tipColor: "#ff8844", gradientPosition: 0.4 });
    expect(sync).toHaveBeenCalledTimes(3);
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(sync).toHaveBeenCalledTimes(4);
    expect(sync.mock.lastCall?.[2].shaderMode).toBe("modeling");
    view.rerender(<StudioCharacterShaper {...editor} open={false} />);
    view.rerender(<StudioCharacterShaper {...editor} />);
    expect(sync).toHaveBeenCalledTimes(5);
    expect(sync.mock.lastCall?.[2].shaderMode).toBe("toon");
  });

  it("renders nothing while closed but still builds the runtime so state survives a reopen", () => {
    const closedProps = props({ open: false });
    const { container } = render(<StudioCharacterShaper {...closedProps} />);
    expect(container.innerHTML).toBe("");
    // 상위 문서 controller의 복원 effect가 재렌더해도 닫힌 호스트 계약은 유지된다.
    expect(controllerCalls[0]).toEqual(closedProps);
    for (const call of controllerCalls) expect(call).toEqual(closedProps);
  });

  it("mounts the workshop shell with the controller host and the binding in one commit", () => {
    render(<StudioCharacterShaper {...props()} />);
    expect(screen.getByTestId("shaper-dialog")).toBeTruthy();
    expect(screen.queryByTestId("legacy-dialog")).toBeNull();
    const measured = loadCrossLabsMeasuredTelemetry().characterLab;
    expect(measured?.source).toBe("character-lab");
    expect(measured?.shaderMode).toBe("toon");
    expect(measured?.outlineWidthMm).toBe(2.3);
    expect(measured?.turnaroundScore100).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" }));
    expect(screen.getByRole("dialog", { name: "캐릭터 세부 편집" })).toBeTruthy();
  });

  it("고급 편집 swaps to the legacy builder over the same host", () => {
    render(<StudioCharacterShaper {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "고급 편집" }));
    expect(screen.getByTestId("legacy-dialog")).toBeTruthy();
    expect(screen.queryByTestId("shaper-dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "캐릭터 세부 편집 열기" })).toBeNull();
  });
});
