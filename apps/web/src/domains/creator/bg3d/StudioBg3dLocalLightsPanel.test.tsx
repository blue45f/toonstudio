// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import { StudioBg3dLocalLightsPanel } from "./StudioBg3dLocalLightsPanel";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as BASE, type StudioBg3dLightingSettings } from "./studio-bg3d-scene-document";

function Harness({ disabled = false, initial = BASE.lighting, commit = () => {} }: { readonly disabled?: boolean; readonly initial?: StudioBg3dLightingSettings; readonly commit?: () => void }) {
  const [lighting, setLighting] = useState(initial);
  return <><StudioBg3dLocalLightsPanel lighting={lighting} disabled={disabled} onUpdateLighting={(patch) => setLighting((value) => ({ ...value, ...patch }))} onCommitLightingHistory={commit} />
    <output data-testid="lighting-json">{JSON.stringify(lighting)}</output></>;
}
afterEach(cleanup);
describe("지역 조명 편집 UI", () => {
  it("세 종류를 추가·편집·삭제하며 숫자 draft는 확정할 때만 저장한다", () => {
    const commit = vi.fn(); render(<Harness commit={commit} />);
    fireEvent.click(screen.getByRole("button", { name: "포인트 +" }));
    expect(commit).toHaveBeenCalledTimes(1);
    const intensity = screen.getByLabelText("조명 세기");
    fireEvent.change(intensity, { target: { value: "100" } }); expect(commit).toHaveBeenCalledTimes(1);
    fireEvent.blur(intensity); expect(commit).toHaveBeenCalledTimes(2); expect(screen.getByTestId("lighting-json").textContent).toContain('"intensity":100');
    fireEvent.click(screen.getByLabelText("지역 조명 그림자")); expect(screen.getByTestId("lighting-json").textContent).toContain('"castsShadow":true');
    fireEvent.click(screen.getByRole("button", { name: "이 조명 삭제" })); expect(screen.getByTestId("lighting-json").textContent).toContain('"localLights":[]');
    fireEvent.click(screen.getByRole("button", { name: "스팟 +" })); expect(screen.getByLabelText("빛 반각(°)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "사각 +" })); expect(screen.getByLabelText("빛 면 너비(m)")).toBeTruthy();
  });
  it("캡처 잠금 중 추가·변경·삭제를 모두 막는다", () => {
    const commit = vi.fn(); render(<Harness disabled initial={{ ...BASE.lighting, localLights: [createStudioBg3dLocalLight("point", "a", "전등")] }} commit={commit} />);
    for (const element of screen.getAllByRole("button")) { expect(element.hasAttribute("disabled")).toBe(true); fireEvent.click(element); }
    expect(screen.getByLabelText("조명 세기").hasAttribute("disabled")).toBe(true); expect(commit).not.toHaveBeenCalled();
  });
  it("다섯 번째 동시 그림자는 오류를 표시하고 정본을 바꾸지 않는다", () => {
    const lights = Array.from({ length: 5 }, (_, index) => ({ ...createStudioBg3dLocalLight("point", `a${index}`, `전등 ${index}`), castsShadow: index < 4 }));
    const commit = vi.fn(); render(<Harness initial={{ ...BASE.lighting, localLights: lights }} commit={commit} />);
    const fifth = screen.getAllByLabelText("지역 조명 그림자")[4]; if (!fifth) throw Error("다섯 번째 조명 누락");
    fireEvent.click(fifth); expect(screen.getByRole("alert").textContent).toContain("4개"); expect(commit).not.toHaveBeenCalled();
  });
});
