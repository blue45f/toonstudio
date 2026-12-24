// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { extractPalette } from "../../color/color-palette";
import { StudioAiColorizePanel } from "../StudioAiColorizePanel";
import { runReferencePaletteAi } from "./studio-reference-palette-ai-client";

vi.mock("../../color/color-palette", () => ({ extractPalette: vi.fn() }));
vi.mock("./studio-reference-palette-ai-client", () => ({ runReferencePaletteAi: vi.fn() }));
vi.mock("../../workspace/server-ai-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../workspace/server-ai-client")>(),
  useStudioServerFreeImageStatus: () => null,
}));

const RealURL = globalThis.URL;
const revoked = vi.fn();
const created = vi.fn((file: Blob) => "blob:reference/" + (file instanceof File ? file.name : "image"));

function Harness({ onRun = vi.fn(), onPick = vi.fn(), busy = false }: {
  onRun?: (prompt: string) => void; onPick?: (color: string) => void; busy?: boolean;
}) {
  const [prompt, setPrompt] = useState("셀 채색");
  return <StudioAiColorizePanel
    configured prompt={prompt} onPromptChange={setPrompt} busy={busy} error={null}
    onColorize={() => onRun(prompt)} onPickColor={onPick}
  />;
}

function openPanel() {
  fireEvent.click(screen.getByRole("button", { name: "참조 이미지 배색" }));
}
function chooseFile(name = "reference.png", type = "image/png") {
  fireEvent.change(screen.getByLabelText("참조 이미지 선택"), {
    target: { files: [new File(["sample"], name, { type })] },
  });
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("URL", class extends RealURL {
    static createObjectURL = created;
    static revokeObjectURL = revoked;
  });
  vi.mocked(extractPalette).mockResolvedValue(["#112233", "#aabbcc"]);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("선택 이미지 채색의 참조 팔레트", () => {
  it("추출만으로 부위를 추론하지 않고 사용자가 지정·적용한 색이 채색 실행에 전달된다", async () => {
    const onRun = vi.fn();
    const onPick = vi.fn();
    render(<Harness onRun={onRun} onPick={onPick} />);
    openPanel();
    chooseFile();
    const swatch = await screen.findByRole("button", { name: "#112233 색을 선택한 부위에 배정" });
    // 끝 글자가 b·c·d·e인 색도 두 벌 조사 없이 읽힌다.
    expect(screen.getByRole("button", { name: "#aabbcc 색을 선택한 부위에 배정" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "채색 지시에 적용" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(swatch);
    fireEvent.click(screen.getByRole("button", { name: "브러시 색으로" }));
    expect(onPick).toHaveBeenCalledWith("#112233");
    fireEvent.click(screen.getByRole("button", { name: "채색 지시에 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 채색" }));
    expect(onRun).toHaveBeenCalledWith("셀 채색\n\n[Region colors]\nhair=#112233\n[/Region colors]");
    expect(screen.getByText("1개 부위의 색이 채색 지시에 반영됐어요.")).toBeTruthy();
    // 프리셋으로 자유 지시를 바꾸어도 적용한 부위 색은 사라지지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "파스텔" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 채색" }));
    expect(onRun.mock.calls.at(-1)?.[0]).toContain("hair=#112233");
  });

  it("두번째 이미지가 먼저 처리돼도 늦은 첫번째 결과를 버리고 객체 URL을 정리한다", async () => {
    const requests: Array<(colors: string[]) => void> = [];
    vi.mocked(extractPalette).mockImplementation(() => new Promise((resolve) => requests.push(resolve)));
    const view = render(<Harness />);
    openPanel();
    chooseFile("first.png");
    chooseFile("second.png");
    await act(async () => { requests[1]?.(["#00ff00"]); });
    expect(screen.getByRole("button", { name: "#00ff00 색을 선택한 부위에 배정" })).toBeTruthy();
    await act(async () => { requests[0]?.(["#ff0000"]); });
    expect(screen.queryByRole("button", { name: "#ff0000 색을 선택한 부위에 배정" })).toBeNull();
    expect(revoked).toHaveBeenCalledWith("blob:reference/first.png");
    view.unmount();
    expect(revoked).toHaveBeenCalledWith("blob:reference/second.png");
  });

  it("지원하지 않는 파일은 추출하지 않고 읽기 실패는 재시도할 수 있다", async () => {
    render(<Harness />);
    openPanel();
    chooseFile("vector.svg", "image/svg+xml");
    expect(extractPalette).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("PNG");
    vi.mocked(extractPalette).mockRejectedValueOnce(new Error("decode"));
    chooseFile();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("다시 추출"));
    fireEvent.click(screen.getByRole("button", { name: "색 다시 추출" }));
    await screen.findByRole("button", { name: "#112233 색을 선택한 부위에 배정" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("태그 입력은 중복을 지우고 IME Enter를 확정이나 채색으로 처리하지 않는다", () => {
    const onRun = vi.fn();
    render(<Harness onRun={onRun} />);
    openPanel();
    const input = screen.getByRole("textbox", { name: "새 부위 이름" });
    fireEvent.change(input, { target: { value: "hair,신발" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(screen.queryByRole("button", { name: "신발 색상 편집" })).toBeNull();
    fireEvent.keyDown(input, { key: "Enter", isComposing: false });
    expect(screen.getByRole("button", { name: "신발 색상 편집" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "머리카락 색상 편집" })).toHaveLength(1);
    expect(onRun).not.toHaveBeenCalled();
  });

  it("초기화는 적용된 색상 조건만 제거하고 자유 지시는 유지한다", () => {
    const onRun = vi.fn();
    render(<Harness onRun={onRun} />);
    openPanel();
    fireEvent.change(screen.getByLabelText("선택한 부위의 색"), { target: { value: "#112233" } });
    fireEvent.click(screen.getByRole("button", { name: "채색 지시에 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "배색 초기화" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 채색" }));
    expect(onRun).toHaveBeenCalledWith("셀 채색");
  });

  it("외부에서 불러온 배색과 배색 제거를 화면에 동기화하고 참조 이미지는 유지한다", async () => {
    const onPromptChange = vi.fn();
    const panel = (prompt: string) => <StudioAiColorizePanel
      configured prompt={prompt} onPromptChange={onPromptChange} busy={false} error={null} onColorize={vi.fn()}
    />;
    const view = render(panel("셀 채색\n\n[Region colors]\nhair=#112233\n[/Region colors]"));
    openPanel();
    chooseFile();
    await screen.findByRole("button", { name: "#112233 색을 선택한 부위에 배정" });
    view.rerender(panel("다른 채색\n\n[Region colors]\nhair=#aabbcc; 망토=#334455\n[/Region colors]"));
    expect(screen.getByLabelText("선택한 부위의 색")).toHaveProperty("value", "#aabbcc");
    expect(screen.getByRole("button", { name: "망토 색상 편집" }).textContent).toContain("#334455");
    expect(screen.getByText("2개 부위의 색이 채색 지시에 반영됐어요.")).toBeTruthy();
    expect(screen.getByRole("img", { name: "색상 추출용 참조 이미지" }).getAttribute("src")).toBe("blob:reference/reference.png");
    view.rerender(panel("배색 없는 지시"));
    expect(screen.getByLabelText("선택한 부위의 색")).toHaveProperty("value", "#808080");
    expect(screen.queryByRole("button", { name: "망토 색상 편집" })).toBeNull();
    expect(screen.getByRole("button", { name: "채색 지시에 적용" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("img", { name: "색상 추출용 참조 이미지" }).getAttribute("src")).toBe("blob:reference/reference.png");
    expect(revoked).not.toHaveBeenCalled();
  });

  it("일반 지시 편집과 직접 적용은 미적용 색·미지정 사용자 부위·삭제한 기본 부위를 유지한다", () => {
    const onPromptChange = vi.fn();
    const block = "\n\n[Region colors]\nhair=#112233\n[/Region colors]";
    const panel = (prompt: string) => <StudioAiColorizePanel
      configured prompt={prompt} onPromptChange={onPromptChange} busy={false} error={null} onColorize={vi.fn()}
    />;
    const view = render(panel("셀 채색" + block));
    openPanel();
    fireEvent.change(screen.getByLabelText("선택한 부위의 색"), { target: { value: "#ff0000" } });
    fireEvent.change(screen.getByRole("textbox", { name: "새 부위 이름" }), { target: { value: "리본" } });
    fireEvent.click(screen.getByRole("button", { name: "부위 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "배경 부위 삭제" }));
    view.rerender(panel("새 일반 지시" + block));
    expect(screen.getByLabelText("선택한 부위의 색")).toHaveProperty("value", "#ff0000");
    expect(screen.getByRole("button", { name: "리본 색상 편집" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "배경 색상 편집" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "채색 지시에 적용" }));
    const applied = onPromptChange.mock.calls.at(-1)?.[0];
    expect(applied).toBe("새 일반 지시\n\n[Region colors]\nhair=#ff0000\n[/Region colors]");
    view.rerender(panel(applied ?? ""));
    expect(screen.getByRole("button", { name: "리본 색상 편집" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "배경 색상 편집" })).toBeNull();
    expect(screen.getByText("1개 부위의 색이 채색 지시에 반영됐어요.")).toBeTruthy();
  });

  it("명시 AI 읽기는 실제 연결과 현재 부위를 보내고 결과를 초안에만 반영한다", async () => {
    const onRun = vi.fn();
    vi.mocked(runReferencePaletteAi).mockResolvedValueOnce({
      regions: [{ region: "hair", color: "#ff0000" }], model: "실제 테스트 모델",
    });
    render(<Harness onRun={onRun} />);
    openPanel();
    chooseFile();
    await screen.findByRole("button", { name: "#112233 색을 선택한 부위에 배정" });
    fireEvent.change(screen.getByLabelText("이미지를 읽을 AI 연결"), { target: { value: "toonstudio:managed" } });
    fireEvent.click(screen.getByRole("button", { name: "AI로 부위색 읽기" }));
    await screen.findByText("실제 테스트 모델에서 1개 부위색을 읽었어요. 색을 확인한 뒤 채색 지시에 적용하세요.");
    expect(screen.getByLabelText("선택한 부위의 색")).toHaveProperty("value", "#ff0000");
    const request = vi.mocked(runReferencePaletteAi).mock.calls[0]?.[0];
    expect(request?.file.name).toBe("reference.png");
    expect(request?.route.managed).toBe(true);
    expect(request?.regions).toHaveLength(8);
    expect(onRun).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 채색" }));
    expect(onRun).toHaveBeenLastCalledWith("셀 채색");
    fireEvent.click(screen.getByRole("button", { name: "채색 지시에 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 채색" }));
    expect(onRun.mock.calls.at(-1)?.[0]).toContain("hair=#ff0000");
  });

  it("영어 번역과 처리중 입력 잠금이 실제 패널에 적용된다", () => {
    useI18n.setState({ lang: "en" });
    render(<Harness busy />);
    fireEvent.click(screen.getByRole("button", { name: "Reference image colors" }));
    expect(screen.getByText(/Assign regions such as hair and skin yourself/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose reference image" }).closest("fieldset")?.disabled).toBe(true);
  });
});
