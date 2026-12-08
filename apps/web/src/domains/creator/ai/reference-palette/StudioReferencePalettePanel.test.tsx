// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { extractPalette } from "../../studio-color-palette";
import { StudioAiColorizePanel } from "../StudioAiColorizePanel";

vi.mock("../../studio-color-palette", () => ({ extractPalette: vi.fn() }));
vi.mock("../../studio-server-ai-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../studio-server-ai-client")>(),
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
    const swatch = await screen.findByRole("button", { name: "#112233을(를) 선택한 부위에 배정" });
    expect(screen.getByRole("button", { name: "채색 지시에 적용" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(swatch);
    fireEvent.click(screen.getByRole("button", { name: "브러시 색으로" }));
    expect(onPick).toHaveBeenCalledWith("#112233");
    fireEvent.click(screen.getByRole("button", { name: "채색 지시에 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "선택 이미지 채색" }));
    expect(onRun).toHaveBeenCalledWith("셀 채색\n\n[Region colors]\nhair=#112233\n[/Region colors]");
    expect(screen.getByText("1개 부위의 색이 채색 지시에 반영됐어요.")).toBeTruthy();
    // 프리셋으로 자유 지시를 바꾸어도 적용한 부위 색은 사라지지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "파스텔", exact: true }));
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
    expect(screen.getByRole("button", { name: "#00ff00을(를) 선택한 부위에 배정" })).toBeTruthy();
    await act(async () => { requests[0]?.(["#ff0000"]); });
    expect(screen.queryByRole("button", { name: "#ff0000을(를) 선택한 부위에 배정" })).toBeNull();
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
    await screen.findByRole("button", { name: "#112233을(를) 선택한 부위에 배정" });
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

  it("영어 번역과 처리중 입력 잠금이 실제 패널에 적용된다", () => {
    useI18n.setState({ lang: "en" });
    render(<Harness busy />);
    fireEvent.click(screen.getByRole("button", { name: "Reference image colors" }));
    expect(screen.getByText(/Assign regions such as hair and skin yourself/u)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Choose reference image" }).closest("fieldset")?.disabled).toBe(true);
  });
});
