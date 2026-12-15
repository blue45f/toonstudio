// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StoryColorAiControls } from "./StoryColorAiControls";
import { StoryColorLayerControls } from "./StoryColorLayerControls";
import { DEFAULT_STORY_COLOR_SETTINGS, type StoryColorSettings } from "./story-color-model";
import { colorTestResult, colorTestSnapshot, COLOR_TEST_STATUS } from "./story-color-test-fixtures";
import ko from "../../../../../public/i18n/studio/imageAdjustments/ko.json";

vi.mock("@/shared/lib/i18n", () => ({ useT: () => (key: string, values?: Readonly<Record<string, string | number>>) => ((ko as Readonly<Record<string, string>>)[key] ?? key).replace(/\{(\w+)\}/gu, (_match, name: string) => String(values?.[name] ?? "{" + name + "}")) }));
afterEach(cleanup);
// DOM 제어 전용 입력이다. 파일·픽셀 해독은 별도 실제 PNG/PSD/CAS 테스트가 검증한다.
function uiResult(aiOutput: "composite" | "base-shadow-highlight") {
  return colorTestResult(colorTestSnapshot({ settings: { ...DEFAULT_STORY_COLOR_SETTINGS, mode: "ai", aiOutput }, marks: [], palettes: [],
    source: { id: "f4c285bf-e28d-4619-a53e-d1513f4916ee", name: "UI 원본", blob: new Blob(["explicit UI-only source"], { type: "image/png" }), sha256: "a".repeat(64), width: 160, height: 80, mime: "image/png" },
  }));
}
describe("AI 텍스트 채색과 실제 편집층 제어", () => {
  it("네 출력 선택과 재확인은 동의 해제를 먼저 수행하며 완료 이미지와 기기 명암을 구분한다", () => {
    const calls: string[] = [], refreshStatus = vi.fn(async () => { calls.push("status"); });
    function Harness() {
      const [settings, setSettings] = useState<StoryColorSettings>({ ...DEFAULT_STORY_COLOR_SETTINGS, mode: "ai" }), [consent, setConsent] = useState(true);
      return <><output data-testid="consent">{String(consent)}</output><StoryColorAiControls id="color" locked={false} ownerId="owner" consent={consent} onConsent={value => { calls.push("consent:" + value); setConsent(value); }} model={{ settings, setSettings, state: { status: COLOR_TEST_STATUS }, manager: { refreshStatus } }} /></>;
    }
    render(<Harness/>); expect(screen.getAllByRole("option").map(option => option.getAttribute("value"))).toEqual(["composite", "base", "base-shadow", "base-shadow-highlight"]);
    fireEvent.change(screen.getByRole("combobox", { name: "AI 채색 출력" }), { target: { value: "base-shadow-highlight" } });
    expect(screen.getByText(/기기 AI가 선택한 명암/u).textContent).toContain("후처리만");
    expect(screen.getByText(/기기가 보고한 메모리/u).textContent).toContain("1.5GiB");
    expect(screen.getByText("전송·기기 처리 안내").closest("details")?.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "AI 채색 연결·조건 확인" }));
    expect(calls).toEqual(["consent:false", "status"]); expect(screen.getByTestId("consent").textContent).toBe("false");
    expect(screen.getByRole("textbox").getAttribute("maxLength")).toBe("800"); expect(screen.getByText(/마킹은 선택/u)).toBeTruthy();
  });
  it("선화·표기는 조절할 수 없고 명암·빛·기본색 표시와 opacity를 명시 적용한다", () => {
    const result = uiResult("base-shadow-highlight");
    const apply = vi.fn(), download = vi.fn(); render(<StoryColorLayerControls result={result} disabled={false} onApply={apply} onDownload={download}/>);
    expect(screen.getAllByRole("checkbox")).toHaveLength(3); expect(screen.getAllByRole("slider")).toHaveLength(3);
    const button = screen.getByRole("button", { name: "표시 조절 적용·저장" }); expect(button.matches(":disabled")).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "하이라이트 표시" })); fireEvent.change(screen.getByRole("slider", { name: /^명암 불투명도/u }), { target: { value: "50" } });
    expect(apply).not.toHaveBeenCalled(); fireEvent.click(button);
    expect(apply.mock.calls[0]?.[0]).toEqual([{ role: "highlight", opacity: 1, visible: false }, { role: "shadow", opacity: .5, visible: true }, { role: "base", opacity: 1, visible: true }]);
    fireEvent.click(screen.getByRole("button", { name: "기본색 개별 PNG + 출처 ZIP" })); expect(download).toHaveBeenCalledWith("base");
    fireEvent.click(screen.getByRole("button", { name: "최초 층 설정 불러오기" })); expect(button.matches(":disabled")).toBe(true); expect(result.view).toBeUndefined();
  });
  it("legacy composite는 하나의 완성 채색 조절만 제공하고 실행 중 입력은 잠근다", () => {
    const result = uiResult("composite");
    render(<StoryColorLayerControls result={result} disabled onApply={vi.fn()} onDownload={vi.fn()}/>);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1); expect(screen.getByRole("checkbox", { name: "완성 채색 표시" }).matches(":disabled")).toBe(true);
    expect(screen.getByRole("slider").matches(":disabled")).toBe(true); expect(screen.queryByRole("checkbox", { name: "기본색 표시" })).toBeNull();
  });
});
