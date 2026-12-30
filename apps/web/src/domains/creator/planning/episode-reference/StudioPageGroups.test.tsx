// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioEpisodeReference } from "./StudioEpisodeReference";

const image = vi.hoisted(() => ({
  load: vi.fn(), raster: vi.fn(), release: vi.fn(), detect: vi.fn(), recognize: vi.fn(), revoke: vi.fn(),
}));

vi.mock("../../panel-detect/panel-source-image", async importOriginal => ({
  ...await importOriginal<typeof import("../../panel-detect/panel-source-image")>(), loadPanelSourceImage: image.load,
}));
vi.mock("../../panel-detect/panel-detect-client", () => ({ detectPanelsInBackground: image.detect }));
vi.mock("../../onnx-comic-ocr/studio-comic-ocr-runtime", () => ({ readStudioComicOcrImage: image.recognize }));

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const main = () => screen.getByRole<HTMLButtonElement>("button", { name: "원고 분석하기" });
const rights = () => screen.getByRole("checkbox", { name: /내가 권리를 가진/u });
const files = (names: string[]) => fireEvent.change(screen.getByLabelText("원고 이미지 선택"), {
  target: { files: names.map(name => new File(["page"], name, { type: "image/png" })) },
});
const ordered = ["8화-01.png", "8화-02.png", "10화-01.png"];
const speech = (text: string) => ({
  width: 100, height: 100, bubbles: 1, skippedEmpty: 0, skippedVertical: 0,
  blocks: [{ kind: "bubble-text", text, confidence: 0.96, textBox: { x1: 15, x2: 80, y1: 10, y2: 45 } }],
});

function open() {
  const preview = vi.fn();
  render(<StudioEpisodeReference title="원본" body="내 대본" start={11} count={3}
    reserved={new Set()} written={[]} direction="clue" ko onPreview={preview} settingsProblem="" problem="" />);
  click("웹툰 이미지");
  files([...ordered].reverse());
  click("파일 이름의 회차대로");
  return preview;
}

beforeEach(() => {
  vi.resetAllMocks();
  image.load.mockResolvedValue({ dispose: image.release, readRaster: image.raster });
  image.raster.mockResolvedValue({ width: 100, height: 100 });
  image.detect.mockResolvedValue({
    width: 100, height: 100, level: "high", undetectable: [],
    panels: [{ x: 0, y: 0, width: 100, height: 98, level: "high", warnings: [], order: 1 }],
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:local";
    static revokeObjectURL = image.revoke;
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("여러 장으로 나눈 웹툰 원고", () => {
  it("읽기 전에 순서와 권한을 확인하고 화마다 컷 번호를 다시 시작해 소품과 화자를 복원한다", async () => {
    const preview = open();
    const order = screen.getByRole("list", { name: "회차별 이미지 순서" });
    const rows = within(order).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("8화-01.png → 8화-02.png");
    expect(rows[1]?.textContent).toContain("10화-01.png");
    expect(main().disabled).toBe(true);
    expect(image.load).not.toHaveBeenCalled();
    change("이미지와 대조할 대본", "paste");
    change("대조할 대본 본문", "8화\n1컷 은우: 나침반.\n2컷 소리: 기다려!\n10화\n1컷 지우: 기다려!");
    fireEvent.click(rights());
    fireEvent.click(screen.getByLabelText("기기에서 말풍선 글자도 읽기"));
    fireEvent.click(screen.getByLabelText("읽은 대사를 컷별 대본으로 정리"));
    fireEvent.click(screen.getByText("내 소품 찾기"));
    change("찾을 소품 이름", "나침반");
    image.recognize.mockResolvedValueOnce(speech("나침반")).mockResolvedValue(speech("기다려"));
    fireEvent.click(main());
    await screen.findByText("분석한 원고 2편", {}, { timeout: 8000 });
    expect(image.load.mock.calls.map(call => call[0].name)).toEqual(ordered);
    expect(image.release).toHaveBeenCalledTimes(3);
    expect(image.revoke).toHaveBeenCalledTimes(3);
    for (let i = 1; i < 3; i++) {
      expect(image.revoke.mock.invocationCallOrder[i - 1]).toBeLessThan(image.load.mock.invocationCallOrder[i] ?? 0);
    }
    expect(screen.getByText("내 소품이 나온 회차와 컷").closest("details")?.textContent).toContain("8화 · 1컷");
    fireEvent.click(screen.getByLabelText("대조한 대본의 화자 이름 붙이기"));
    const expected = "8화\n1컷\n은우: “나침반”\n2컷\n소리: “기다려”\n10화\n1컷\n지우: “기다려”";
    expect(screen.getByLabelText<HTMLTextAreaElement>("컷별로 정리한 대본").value).toBe(expected);
    click("이 분량으로 3편 미리보기");
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ targets: [2, 1, 2] }));
    expect(JSON.stringify(preview.mock.calls)).not.toMatch(/은우|소리|지우|기다려|나침반/u);
    click("복원 대본으로 열기");
    expect(screen.getByLabelText<HTMLTextAreaElement>("복원 대본 본문").value).toBe(expected);
  });

  it("같은 편수여도 번호가 다른 대본은 이미지를 읽기 전에 멈추고 파일 교체 시 이용 동의를 다시 받는다", async () => {
    open();
    change("이미지와 대조할 대본", "paste");
    change("대조할 대본 본문", "8화\n1컷 여름.\n9화\n1컷 가을.");
    fireEvent.click(rights());
    fireEvent.click(main());
    await screen.findByText(/대본도 파일과 같은 회차 순서로/u);
    expect(image.load).not.toHaveBeenCalled();
    files(["8화-1.png", "8화-01.png"]);
    expect(screen.getByText(/쪽 번호가 겹쳐요/u)).toBeTruthy();
    fireEvent.click(rights());
    expect(main().disabled).toBe(true);
    click("파일마다 한 화");
    expect(main().disabled).toBe(false);
    expect(screen.queryByText(/쪽 번호가 겹쳐요/u)).toBeNull();
    files(["다른 원고.png"]);
    expect(main().disabled).toBe(true);
    expect(screen.queryByText("파일 이름의 회차대로")).toBeNull();
    expect(image.load).not.toHaveBeenCalled();
  });

  it("중간 파일이 빠지면 확인을 요청하고, 정렬 후 실패한 파일 이름을 정확히 알린다", async () => {
    const preview = open();
    files(["10화-01.png", "8화-03.png", "8화-01.png"]);
    fireEvent.click(rights());
    expect(screen.getByText(/빠진 쪽 번호가 있어요/u)).toBeTruthy();
    image.load.mockRejectedValueOnce(new Error("no page"));
    fireEvent.click(main());
    await screen.findByText(/8화-01.png · 컷을 찾지 못했어요/u);
    expect(screen.queryByText(/분석한 원고/u)).toBeNull();
    fireEvent.click(main());
    await screen.findByText("분석한 원고 2편");
    const use = screen.getByRole<HTMLButtonElement>("button", { name: "이 분량으로 3편 미리보기" });
    expect(use.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("빠진 쪽 번호와 감지된 컷 수, 경계를 확인했어요."));
    fireEvent.click(use);
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ targets: [2, 1, 2] }));
    click("한 화로 이어서");
    expect(screen.queryByText(/분석한 원고/u)).toBeNull();
  });
});
