// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useI18n } from "@/shared/lib/i18n";
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, type StudioBg3dMaterialOverride } from "./studio-bg3d-scene-document";
import { StudioBg3dModelMaterialPanel } from "./StudioBg3dModelMaterialPanel";

vi.mock("./StudioBg3dSurfaceLookBar", () => ({ StudioBg3dSurfaceLookBar: () => null }));
const originalLanguage = useI18n.getState().lang;
afterEach(() => { cleanup(); useI18n.setState({ lang: originalLanguage }); });

function Fixture({ initial, onCommit = () => {}, disabled = false }: { initial?: StudioBg3dMaterialOverride; onCommit?: (atomic?: boolean) => void; disabled?: boolean }) {
  const [override, setOverride] = useState(initial);
  return <><StudioBg3dModelMaterialPanel override={override} disabled={disabled} onChange={(update, atomic) => {
    setOverride(current => update === null ? undefined : typeof update === "function" ? update(current ?? DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE) : update); onCommit(atomic);
  }} /><output data-testid="material">{JSON.stringify(override ?? null)}</output></>;
}

describe("모델 UV·재질 설정 패널", () => {
  it("44px 숫자 입력으로 음수 위치를 편집하고 잘못된 크기를 반영하지 않는다", () => {
    useI18n.setState({ lang: "ko" }); const onCommit = vi.fn(); render(<Fixture onCommit={onCommit} />);
    const offset = screen.getByRole("spinbutton", { name: "UV 위치 X", hidden: true });
    expect(offset.className).toContain("min-h-11"); fireEvent.change(offset, { target: { value: "-0.35" } }); fireEvent.blur(offset);
    expect(JSON.parse(screen.getByTestId("material").textContent ?? "null").uvTransform.offset).toEqual([-0.35, 0]);
    expect(onCommit).toHaveBeenLastCalledWith(true);
    const scale = screen.getByRole("spinbutton", { name: "UV 크기 X", hidden: true });
    fireEvent.change(scale, { target: { value: "-1" } }); fireEvent.blur(scale);
    expect(JSON.parse(screen.getByTestId("material").textContent ?? "null").uvTransform.scale).toEqual([1, 1]);
    fireEvent.click(screen.getByRole("button", { name: "UV 초기화", hidden: true }));
    expect(JSON.parse(screen.getByTestId("material").textContent ?? "null").uvTransform).toBeUndefined();
  });

  it("다른 모델에 재질·UV 설정을 한 명령으로 붙여넣고 원본 슬롯 복사 범위를 안내한다", () => {
    useI18n.setState({ lang: "ko" }); const onCommit = vi.fn();
    const original = { ...DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE, color: "#aabbcc", uvTransform: { scale: [2, 3] as const, offset: [0.2, -0.1] as const, rotationDegrees: 35 } };
    const view = render(<Fixture key="source" initial={original} />);
    const copy = screen.getByRole("button", { name: "재질 설정 복사" }); expect(copy.className).toContain("min-h-11"); fireEvent.click(copy);
    view.rerender(<Fixture key="target" onCommit={onCommit} />);
    fireEvent.click(screen.getByRole("button", { name: "재질 설정 붙여넣기" }));
    expect(JSON.parse(screen.getByTestId("material").textContent ?? "null")).toEqual(original);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(true);
    expect(screen.getByText(/재질 슬롯·이미지와 페인트 획은 옮기지/u)).toBeTruthy();
    view.rerender(<Fixture key="target" disabled onCommit={onCommit} />);
    expect(screen.getByRole("group", { name: "모델 재질 설정" }).hasAttribute("disabled")).toBe(true);
  });
});
