// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  loadCrossLabsMeasuredTelemetry,
  resetCrossLabsMeasuredTelemetry,
} from "./character-lab-cross-labs-telemetry";
import { StudioCharacterShaper } from "./StudioCharacterSculpt";

import type { StudioVrmPoserProps } from "../../vrm/StudioVrmPoserTypes";

const controllerCalls: unknown[] = [];

// 3D 지원 검사는 전용 가드 시험에서 다룬다. 이 시험은 지원되는 환경의 실제 편집 계약을 확인한다.
vi.mock("./character-sculpt-entry", async (importOriginal) => ({
  ...await importOriginal<typeof import("./character-sculpt-entry")>(),
  probeCharacterShaperWebGl: vi.fn(() => "supported"),
}));

vi.mock("../../vrm/useStudioVrmPoserController", () => ({
  useStudioVrmPoserController: (props: unknown) => {
    controllerCalls.push(props);
    return { status: "empty", dialogRef: { current: null } };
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
