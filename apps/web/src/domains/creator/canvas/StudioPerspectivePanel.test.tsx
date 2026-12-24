// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioPerspectivePanel, type StudioPerspectivePanelProps } from "../drawing/StudioPerspectivePanel";
import { moveVanishingPoint, type VanishingPoint } from "../studio-perspective-guide";

function baseProps(
  overrides: Partial<StudioPerspectivePanelProps> = {}
): StudioPerspectivePanelProps {
  return {
    active: true,
    points: [{ id: "vp-1", x: 100, y: 200 }],
    onToggleActive: vi.fn(),
    onAddPoint: vi.fn(),
    onRemovePoint: vi.fn(),
    onMovePoint: vi.fn(),
    ...overrides,
  };
}

/** 저장된 소실점에 미리보기를 겹쳐 패널에 돌려주는 화면. 편집기처럼 미리보기도 `points`로 온다. */
function EditorScreen({ initial = { id: "vp-1", x: 100, y: 200 }, onPreview, onCommit, disabled = false }: {
  readonly initial?: VanishingPoint;
  readonly onPreview?: (id: string, x: number, y: number) => void;
  readonly onCommit: (id: string, x: number, y: number) => void;
  readonly disabled?: boolean;
}) {
  const [saved, setSaved] = useState<VanishingPoint[]>([initial]);
  const [preview, setPreview] = useState<VanishingPoint[] | null>(null);
  const points = preview ?? saved;
  return (
    <StudioPerspectivePanel
      {...baseProps({
        points,
        disabled,
        onPreviewPoint: (id, x, y) => {
          onPreview?.(id, x, y);
          setPreview(moveVanishingPoint(saved, id, x, y));
        },
        onCommitPoint: (id, x, y) => {
          onCommit(id, x, y);
          setSaved(moveVanishingPoint(points, id, x, y));
          setPreview(null);
        },
        onMovePoint: undefined,
      })}
    />
  );
}
const field = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name });
const fieldNames = () => screen.getAllByRole("textbox").map((input) => input.getAttribute("aria-label"));
/** 칸에 들어가 한 글자씩 적는다. */
function typeInto(input: HTMLInputElement, text: string): void {
  act(() => input.focus());
  for (let length = 1; length <= text.length; length += 1) fireEvent.change(input, { target: { value: text.slice(0, length) } });
}

afterEach(cleanup);

describe("StudioPerspectivePanel", () => {
  it("toggles horizon lock and commits eye-level Y", () => {
    const onToggleLockHorizon = vi.fn();
    const onCommitEyeLevelY = vi.fn();
    const onAlignToEyeLevel = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({
          eyeLevelY: 240,
          lockHorizon: false,
          onToggleLockHorizon,
          onCommitEyeLevelY,
          onAlignToEyeLevel,
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "눈높이 잠금 켜기" }));
    expect(onToggleLockHorizon).toHaveBeenCalledWith(true);
    const eyeInput = screen.getByRole("textbox", { name: "눈높이 Y" });
    fireEvent.focus(eyeInput);
    fireEvent.change(eyeInput, { target: { value: "300" } });
    fireEvent.keyDown(eyeInput, { key: "Enter" });
    expect(onCommitEyeLevelY).toHaveBeenCalledWith(300);
    fireEvent.click(screen.getByRole("button", { name: "맞추기" }));
    expect(onAlignToEyeLevel).toHaveBeenCalledOnce();
  });

  it("아주 먼 소실점은 자리 대신 각도로 보이고 고친다", () => {
    const onPreviewPoint = vi.fn();
    const onCommitPoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({
          points: [{ id: "vp-1", x: 100, y: 200 }, { id: "세로", x: 400, y: 9_000_600 }],
          canvasWidth: 800,
          canvasHeight: 1200,
          lockHorizon: true,
          onPreviewPoint,
          onCommitPoint,
          onMovePoint: undefined,
        })}
      />
    );
    // 눈높이를 잠그면 가까운 소실점은 높이만 고칠 수 없다.
    expect(["소실점 1 X", "소실점 1 Y"].map((name) => screen.getByRole<HTMLInputElement>("textbox", { name }).disabled)).toEqual([false, true]);
    expect(screen.queryByRole("textbox", { name: "소실점 2 X" })).toBeNull();
    const angle = screen.getByRole<HTMLInputElement>("textbox", { name: "소실점 2 각도" });
    expect([angle.value, angle.disabled]).toEqual(["90", false]);
    expect(screen.getAllByText("나란한 선")).toHaveLength(1);
    fireEvent.focus(angle);
    fireEvent.change(angle, { target: { value: "180" } });
    expect(onPreviewPoint).toHaveBeenLastCalledWith("세로", -8_999_600, 600);
    fireEvent.keyDown(angle, { key: "Enter" });
    expect(onCommitPoint).toHaveBeenCalledExactlyOnceWith("세로", -8_999_600, 600);
  });

  it("100만 px가 넘는 자리도 끝까지 적고, 저장한 뒤 칸을 벗어나면 방향으로 보인다", () => {
    const onCommit = vi.fn();
    render(<EditorScreen onCommit={onCommit} />);
    const x = field("소실점 1 X");
    typeInto(x, "1500000");
    expect(document.activeElement).toBe(x);
    expect(x.value).toBe("1500000");
    fireEvent.keyDown(x, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledExactlyOnceWith("vp-1", 1_500_000, 200);
    // 저장해도 칸을 벗어나기 전에는 그대로라, 잘못 적은 자리를 바로 고칠 수 있다.
    expect(document.activeElement).toBe(x);
    act(() => x.blur());
    expect(fieldNames()).toEqual(["소실점 1 각도"]);
    expect(field("소실점 1 각도").value).toBe("179.98");
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it("X를 100만 px 넘게 적고 넘어가도 Y를 이어서 적는다", () => {
    const onCommit = vi.fn();
    render(<EditorScreen onCommit={onCommit} />);
    const [x, y] = [field("소실점 1 X"), field("소실점 1 Y")];
    typeInto(x, "-2000000");
    // 브라우저에서는 X가 초점을 잃고 Y가 얻기 전에 화면을 다시 그린다.
    fireEvent.blur(x, { relatedTarget: y });
    typeInto(y, "3000000");
    expect(document.activeElement).toBe(y);
    const remove = screen.getByRole("button", { name: "소실점 1 삭제" });
    act(() => remove.focus());
    expect(onCommit.mock.calls).toEqual([["vp-1", -2_000_000, 200], ["vp-1", -2_000_000, 3_000_000]]);
    expect(fieldNames()).toEqual(["소실점 1 각도"]);
    expect(document.activeElement).toBe(remove);
  });

  it("100만 px를 넘겨 적다가 물리거나 줄이면 자리 칸으로 남는다", () => {
    const onCommit = vi.fn();
    render(<EditorScreen onCommit={onCommit} />);
    const x = field("소실점 1 X");
    typeInto(x, "1500000");
    fireEvent.keyDown(x, { key: "Escape" });
    act(() => x.blur());
    expect([fieldNames(), x.value]).toEqual([["소실점 1 X", "소실점 1 Y"], "100"]);
    expect(onCommit).not.toHaveBeenCalled();
    typeInto(x, "1500000");
    fireEvent.keyDown(x, { key: "Enter" });
    fireEvent.change(x, { target: { value: "150000" } });
    act(() => x.blur());
    expect([fieldNames(), x.value]).toEqual([["소실점 1 X", "소실점 1 Y"], "150000"]);
    expect(onCommit).toHaveBeenLastCalledWith("vp-1", 150_000, 200);
  });

  it("각도를 적다가 물리면 반올림한 각도로 다시 놓지 않고 저장된 자리로 돌아온다", () => {
    const onPreview = vi.fn();
    const onCommit = vi.fn();
    render(<EditorScreen initial={{ id: "vp-1", x: 1_500_000, y: 200 }} onPreview={onPreview} onCommit={onCommit} />);
    const angle = field("소실점 1 각도");
    typeInto(angle, "45");
    fireEvent.keyDown(angle, { key: "Escape" });
    expect(onPreview).toHaveBeenLastCalledWith("vp-1", 1_500_000, 200);
    expect(angle.value).toBe("179.98");
    // 저장한 뒤에 물리면 저장한 방향으로 돌아온다.
    typeInto(angle, "45");
    fireEvent.keyDown(angle, { key: "Enter" });
    fireEvent.change(angle, { target: { value: "9" } });
    fireEvent.keyDown(angle, { key: "Escape" });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onPreview.mock.lastCall).toEqual(onCommit.mock.lastCall);
  });

  it("칸에 있는 동안 편집이 잠겼다 풀려도 저장된 자리대로 보인다", () => {
    const { rerender } = render(<EditorScreen onCommit={vi.fn()} />);
    const x = field("소실점 1 X");
    typeInto(x, "1500000");
    fireEvent.keyDown(x, { key: "Enter" });
    // 칸이 잠기면 브라우저는 blur 없이 초점을 걷는다.
    rerender(<EditorScreen onCommit={vi.fn()} disabled />);
    rerender(<EditorScreen onCommit={vi.fn()} />);
    expect(fieldNames()).toEqual(["소실점 1 각도"]);
  });

  it("previews valid coordinate text but commits it only once on Enter", () => {
    const onPreviewPoint = vi.fn();
    const onCommitPoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({ onPreviewPoint, onCommitPoint, onMovePoint: undefined })}
      />
    );
    const input = screen.getByRole("textbox", { name: "소실점 1 X" });

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "125" } });

    expect(onPreviewPoint).toHaveBeenLastCalledWith("vp-1", 125, 200);
    expect(onCommitPoint).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommitPoint).toHaveBeenCalledOnce();
    expect(onCommitPoint).toHaveBeenLastCalledWith("vp-1", 125, 200);

    fireEvent.blur(input);
    expect(onCommitPoint).toHaveBeenCalledOnce();
  });

  it("preserves a fractional document coordinate through a focus/blur no-op", () => {
    const onPreviewPoint = vi.fn();
    const onCommitPoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({
          points: [{ id: "vp-1", x: 12.6, y: -4.25 }],
          onPreviewPoint,
          onCommitPoint,
          onMovePoint: undefined,
        })}
      />
    );
    const input = screen.getByRole("textbox", { name: "소실점 1 X" }) as HTMLInputElement;

    expect(input.value).toBe("12.6");
    expect(input.inputMode).toBe("decimal");
    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(input.value).toBe("12.6");
    expect(onPreviewPoint).not.toHaveBeenCalled();
    expect(onCommitPoint).not.toHaveBeenCalled();
  });

  it("commits fractional text once on Enter and does not round or recommit it on blur", () => {
    const onPreviewPoint = vi.fn();
    const onCommitPoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({ onPreviewPoint, onCommitPoint, onMovePoint: undefined })}
      />
    );
    const input = screen.getByRole("textbox", { name: "소실점 1 X" }) as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "125.75" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    expect(input.value).toBe("125.75");
    expect(onPreviewPoint).toHaveBeenLastCalledWith("vp-1", 125.75, 200);
    expect(onCommitPoint).toHaveBeenCalledOnce();
    expect(onCommitPoint).toHaveBeenLastCalledWith("vp-1", 125.75, 200);
  });

  it("commits a changed coordinate once on blur and keeps legacy callback compatibility", () => {
    const onMovePoint = vi.fn();
    render(<StudioPerspectivePanel {...baseProps({ onMovePoint })} />);
    const input = screen.getByRole("textbox", { name: "소실점 1 Y" });

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "240" } });
    expect(onMovePoint).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(onMovePoint).toHaveBeenCalledOnce();
    expect(onMovePoint).toHaveBeenLastCalledWith("vp-1", 100, 240);
  });

  it("Escape restores the edit-start coordinate and its preview without committing", () => {
    const onPreviewPoint = vi.fn();
    const onCommitPoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({ onPreviewPoint, onCommitPoint, onMovePoint: undefined })}
      />
    );
    const input = screen.getByRole("textbox", { name: "소실점 1 X" }) as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "220" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(input.value).toBe("100");
    expect(onPreviewPoint).toHaveBeenNthCalledWith(1, "vp-1", 220, 200);
    expect(onPreviewPoint).toHaveBeenNthCalledWith(2, "vp-1", 100, 200);
    expect(onCommitPoint).not.toHaveBeenCalled();

    fireEvent.blur(input);
    expect(onCommitPoint).not.toHaveBeenCalled();
  });

  it("reverts an unfinished numeric token on blur without creating history", () => {
    const onPreviewPoint = vi.fn();
    const onCommitPoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({ onPreviewPoint, onCommitPoint, onMovePoint: undefined })}
      />
    );
    const input = screen.getByRole("textbox", { name: "소실점 1 X" }) as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "-" } });
    fireEvent.blur(input);

    expect(input.value).toBe("100");
    expect(onPreviewPoint).toHaveBeenLastCalledWith("vp-1", 100, 200);
    expect(onCommitPoint).not.toHaveBeenCalled();
  });

  it("names its toggle unambiguously and disables every mutation control", () => {
    const onToggleActive = vi.fn();
    const onAddPoint = vi.fn();
    const onRemovePoint = vi.fn();
    const onMovePoint = vi.fn();
    render(
      <StudioPerspectivePanel
        {...baseProps({
          disabled: true,
          disabledReason: "검토 잠금",
          onToggleActive,
          onAddPoint,
          onRemovePoint,
          onMovePoint,
        })}
      />
    );

    const toggle = screen.getByRole("button", { name: "원근자 끄기" }) as HTMLButtonElement;
    const coordinate = screen.getByRole("textbox", { name: "소실점 1 X" }) as HTMLInputElement;
    const remove = screen.getByRole("button", { name: "소실점 1 삭제" }) as HTMLButtonElement;
    const add = screen.getByRole("button", { name: "소실점 추가" }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(coordinate.disabled).toBe(true);
    expect(remove.disabled).toBe(true);
    expect(add.disabled).toBe(true);
    expect(coordinate.className).toContain("pointer-coarse:min-h-11");
    expect(remove.className).toContain("pointer-coarse:size-11");
    expect(add.className).toContain("pointer-coarse:min-h-11");

    fireEvent.click(toggle);
    fireEvent.click(remove);
    fireEvent.click(add);
    fireEvent.change(coordinate, { target: { value: "150" } });
    expect(onToggleActive).not.toHaveBeenCalled();
    expect(onRemovePoint).not.toHaveBeenCalled();
    expect(onAddPoint).not.toHaveBeenCalled();
    expect(onMovePoint).not.toHaveBeenCalled();
  });
});
