// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import { StudioProceduralSvgSourceEditor } from "../StudioProceduralSvgSourceEditor";
import { createDefaultEdProceduralBubbleParams } from "../studio-smart-editor-magic-suite";
import { createSmartEditorCharacterState } from "../studio-smart-character-svg";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
// 기하 결과는 별도 headless Paper 회귀에서 검증한다. 여기서는 실제 controlled UI와 적용 계약을 검증한다.
vi.mock("../studio-procedural-svg-render", () => ({ buildStudioProceduralSvgAsset: async (source: StudioProceduralSvgSource) => ({
  svg: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"100\"/>", width: 100, height: 100,
  label: "preview", proceduralSvg: source,
}) }));
afterEach(cleanup);

const initial: StudioProceduralSvgSource = { version: 1, generatorVersion: 1, kind: "bubble",
  params: createDefaultEdProceduralBubbleParams("SelfTalk") };

function Controlled({ start = initial, apply }: { start?: StudioProceduralSvgSource; apply: (source: StudioProceduralSvgSource) => boolean | Promise<boolean> }) {
  const [source, setSource] = useState(start);
  return <StudioProceduralSvgSourceEditor source={source} onChange={setSource} onApply={apply} targetKey="page:a" />;
}
async function applyButton() {
  const button = screen.getByRole("button", { name: "선택한 요소에 적용" });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  return button;
}

describe("선택한 SVG 생성 원본 편집 패널", () => {
  it("생성 설정을 controlled draft로 조절하고 명시적 적용 전까지 원고 명령을 실행하지 않는다", async () => {
    const apply = vi.fn<(source: StudioProceduralSvgSource) => boolean>(() => true);
    render(<Controlled apply={apply} />);
    fireEvent.change(screen.getByLabelText("가시 길이"), { target: { value: "81" } });
    fireEvent.change(screen.getByLabelText("꼬리 가로 위치"), { target: { value: "-240" } });
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(await applyButton());
    await screen.findByText("선택한 요소의 편집 원본을 적용했어요.");
    expect(apply.mock.calls[0]?.[0]).toMatchObject({ kind: "bubble", params: { normalLength: 81, tailTipOffset: [-240, 92] } });
  });

  it("연결 말풍선의 선택 구성만 편집하고 다른 구성과 모든 변환 행렬을 유지한다", async () => {
    const start: StudioProceduralSvgSource = { version: 1, generatorVersion: 1, kind: "merged-bubble", parts: [
      { params: createDefaultEdProceduralBubbleParams("Ellipse"), matrix: [0, 1, -1, 0, 200, 80] },
      { params: createDefaultEdProceduralBubbleParams("Shout"), matrix: [-2, 0, 0, 1.5, 500, 240] },
    ] };
    const apply = vi.fn<(source: StudioProceduralSvgSource) => boolean>(() => true);
    render(<Controlled start={start} apply={apply} />);
    fireEvent.change(screen.getByLabelText("연결 말풍선 구성 요소"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("반경 편차"), { target: { value: "0.8" } });
    fireEvent.click(await applyButton());
    const submitted = apply.mock.calls[0]?.[0];
    if (!submitted || submitted.kind !== "merged-bubble") throw new Error("연결 말풍선 원본 누락");
    expect(submitted.parts[0]).toEqual(start.parts[0]);
    expect(submitted.parts[1]?.matrix).toEqual(start.parts[1]?.matrix);
    expect(submitted.parts[1]?.params.radiusVariance).toBe(0.8);
  });

  it("기존 캐릭터 설정을 16파트 편집기에 채우고 방향·색을 같은 원본에 적용한다", async () => {
    const apply = vi.fn<(source: StudioProceduralSvgSource) => boolean>(() => true);
    render(<Controlled start={{ version: 1, generatorVersion: 1, kind: "character", state: createSmartEditorCharacterState() }} apply={apply} />);
    fireEvent.click(screen.getByRole("button", { name: "후면" }));
    fireEvent.change(screen.getByLabelText("파트 색상"), { target: { value: "#ed3456" } });
    fireEvent.click(await applyButton());
    expect(apply.mock.calls[0]?.[0]).toMatchObject({ kind: "character", state: { viewDirection: "back",
      partColorsHex: { front_hair: "#ed3456" } } });
  });

  it("적용 거절·잠금에서는 완료를 표시하지 않고 잠긴 모든 입력을 비활성화한다", async () => {
    const apply = vi.fn<(source: StudioProceduralSvgSource) => boolean>(() => false);
    const props = { source: initial, onChange: vi.fn(), onApply: apply, targetKey: "page:a" };
    const { rerender } = render(<StudioProceduralSvgSourceEditor {...props} />);
    fireEvent.click(await applyButton());
    await screen.findByText("원고나 선택이 바뀌어 적용하지 못했어요. 현재 요소를 확인해 주세요.");
    expect(screen.queryByText("선택한 요소의 편집 원본을 적용했어요.")).toBeNull();
    rerender(<StudioProceduralSvgSourceEditor {...props} disabled />);
    expect(screen.getByLabelText("가시 길이").closest("fieldset")?.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "선택한 요소에 적용" }));
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("적용 중 대상이 바뀌면 이전 완료 안내를 새 요소에 보여 주지 않는다", async () => {
    let finish: ((value: boolean) => void) | undefined;
    const apply = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    const props = { source: initial, onChange: vi.fn(), onApply: apply };
    const { rerender } = render(<StudioProceduralSvgSourceEditor {...props} targetKey="page:a" />);
    fireEvent.click(await applyButton());
    expect(screen.getByRole("button", { name: "원본 적용 중…" }).hasAttribute("disabled")).toBe(true);
    rerender(<StudioProceduralSvgSourceEditor {...props} targetKey="page:b" />);
    await act(async () => { finish?.(true); });
    expect(screen.queryByText("선택한 요소의 편집 원본을 적용했어요.")).toBeNull();
    expect((await applyButton()).hasAttribute("disabled")).toBe(false);
  });
});
