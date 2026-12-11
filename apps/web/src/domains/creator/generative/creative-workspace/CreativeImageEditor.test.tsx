// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreativeRaster } from "./creative-raster";
import { CreativeImageEditor } from "./CreativeImageEditor";

const mocks = vi.hoisted(() => ({ read: vi.fn(), paint: vi.fn(), encode: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => {
  const bilingual = (ko: string) => ko;
  return { useBilingual: () => bilingual };
});
vi.mock("./creative-raster", async (importOriginal) => ({
  ...await importOriginal<typeof import("./creative-raster")>(),
  readCreativeRaster: mocks.read, paintCreativeRaster: mocks.paint, encodeCreativeRaster: mocks.encode,
}));

const source = (): CreativeRaster => ({
  width: 2, height: 3,
  data: new Uint8ClampedArray([1, 11, 21, 255, 2, 12, 22, 254, 3, 13, 23, 253, 4, 14, 24, 252, 5, 15, 25, 251, 6, 16, 26, 250]),
});
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
function openFile(name = "source.png") {
  fireEvent.change(screen.getByLabelText("원본 이미지 열기"), { target: { files: [new File(["image"], name, { type: "image/png" })] } });
}
function isDisabled(name: string) {
  const button = screen.getByRole("button", { name });
  return button instanceof HTMLButtonElement && button.disabled;
}
beforeEach(() => {
  mocks.read.mockReset().mockResolvedValue(source()); mocks.paint.mockReset();
  mocks.encode.mockReset().mockImplementation((raster: CreativeRaster) => ({ dataUrl: png, width: raster.width, height: raster.height }));
});
afterEach(cleanup);

describe("로컬 이미지 편집 작업 흐름", () => {
  it("이력을 채운 뒤에는 새 표시를 막고 저장과 되돌리기를 유지한다", async () => {
    render(<CreativeImageEditor onSave={vi.fn()} />); openFile();
    const flip = await screen.findByRole("button", { name: "좌우 반전" });
    for (let i = 0; i < 24; i += 1) fireEvent.click(flip);
    expect(isDisabled("화살표·테두리")).toBe(true);
    expect(screen.getByText(/편집은 24단계까지/u)).toBeTruthy();
    expect(isDisabled("PNG 다운로드")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(isDisabled("화살표·테두리")).toBe(false);
  });
  it("좌표로 입력한 표시를 원본과 구분해 보드에 내보내고 회전과 함께 되돌린다", async () => {
    const onSave = vi.fn(); render(<CreativeImageEditor onSave={onSave} />); openFile();
    const button = (name: string) => screen.getByRole("button", { name });
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    fireEvent.click(button("화살표·테두리"));
    expect(isDisabled("보드에 추가")).toBe(true);
    expect(isDisabled("PNG 다운로드")).toBe(true);
    fireEvent.click(button("직선"));
    fireEvent.change(screen.getByLabelText("끝 X"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("선 색상"), { target: { value: "#ff0077" } });
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source());
    fireEvent.click(button("표시 적용"));
    const marked = source();
    for (let i = 0; i < 3; i += 1) marked.data.set([255, 0, 119, 255], i * 8);
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(marked);
    fireEvent.click(button("90° 회전"));
    fireEvent.click(button("되돌리기"));
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(marked);
    fireEvent.click(button("되돌리기"));
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source());
    fireEvent.click(button("다시 실행"));
    fireEvent.click(button("원본 비교"));
    expect(isDisabled("화살표·테두리")).toBe(true);
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source());
    fireEvent.click(button("보드에 추가"));
    await screen.findByText("편집 결과를 보드에 저장했어요.");
    expect(mocks.encode).toHaveBeenCalledWith(marked);
  });

  it("무효한 사각형과 빈 값은 적용할 수 없고 Escape로 취소해도 이력은 유지된다", async () => {
    render(<CreativeImageEditor />); openFile();
    fireEvent.click(await screen.findByRole("button", { name: "화살표·테두리" }));
    fireEvent.click(screen.getByRole("button", { name: "사각형" }));
    const endX = screen.getByLabelText("끝 X");
    for (const value of ["0", "2", "", "-1", "0.4"]) {
      fireEvent.change(endX, { target: { value } });
      expect(isDisabled("표시 적용")).toBe(true);
    }
    fireEvent.keyDown(endX, { key: "Escape" });
    expect(screen.queryByLabelText("끝 X")).toBeNull();
    expect(isDisabled("PNG 다운로드")).toBe(false);
    expect(isDisabled("되돌리기")).toBe(true);
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source());
  });

  it("포인터 취소는 이전 설정을 보존하고 마지막 좌표를 화면 경계에 맞춘다", async () => {
    render(<CreativeImageEditor />); openFile();
    fireEvent.click(await screen.findByRole("button", { name: "화살표·테두리" }));
    const overlay = screen.getByRole("img", { name: "편집 결과 미리보기" }).nextElementSibling;
    if (!(overlay instanceof SVGSVGElement)) throw new Error("표시 레이어가 없습니다.");
    vi.spyOn(overlay, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 50, 400, 300));
    Object.defineProperty(overlay, "setPointerCapture", { value: vi.fn() });
    const pointer = (type: string, clientX: number, clientY: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX, clientY });
      Object.assign(event, { pointerId: 12, isPrimary: true });
      fireEvent(overlay, event);
    };
    pointer("pointerdown", 325, 275); pointer("pointermove", 175, 160); pointer("pointercancel", 175, 160);
    expect(screen.getByLabelText("시작 X").getAttribute("value")).toBe("0");
    pointer("pointerdown", 325, 275); pointer("pointermove", 265, 160); pointer("pointerup", -150, -50);
    expect(screen.getByLabelText("시작 X").getAttribute("value")).toBe("1");
    expect(screen.getByLabelText("시작 Y").getAttribute("value")).toBe("2");
    expect(screen.getByLabelText("끝 X").getAttribute("value")).toBe("0");
    expect(screen.getByLabelText("끝 Y").getAttribute("value")).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "표시 적용" }));
    expect(mocks.paint.mock.lastCall?.[1].data.slice(0, 4)).toEqual(new Uint8ClampedArray([225, 29, 72, 255]));
  });

  it("입력 전에는 내보내거나 보드에 전달할 결과가 없다", () => {
    const onSave = vi.fn(); render(<CreativeImageEditor onSave={onSave} />);
    expect(screen.queryByRole("button", { name: "PNG 다운로드" })).toBeNull();
    expect(screen.queryByRole("button", { name: "보드에 추가" })).toBeNull();
    expect(mocks.read).not.toHaveBeenCalled(); expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByLabelText("원본 이미지 열기").getAttribute("accept")).toBe("image/png,image/jpeg,image/webp");
  });

  it("회전·되돌리기·다시 실행 후 명시적으로 선택한 결과만 보드에 전달한다", async () => {
    const onSave = vi.fn(); render(<CreativeImageEditor onSave={onSave} />); openFile();
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    expect(isDisabled("되돌리기")).toBe(true); expect(isDisabled("다시 실행")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "90° 회전" }));
    expect(mocks.paint.mock.lastCall?.[1]).toMatchObject({ width: 3, height: 2 });
    expect(isDisabled("되돌리기")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source()); expect(isDisabled("다시 실행")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "다시 실행" }));
    expect(mocks.paint.mock.lastCall?.[1]).toMatchObject({ width: 3, height: 2 }); expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "보드에 추가" }));
    await screen.findByText("편집 결과를 보드에 저장했어요.");
    expect(onSave).toHaveBeenCalledWith({ dataUrl: png, width: 3, height: 2, name: "source-edited.png" });
  });

  it("원본 비교는 표시만 바꾸고 적용된 편집 결과를 보존한다", async () => {
    const onSave = vi.fn(); render(<CreativeImageEditor onSave={onSave} />); openFile();
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    fireEvent.click(screen.getByRole("button", { name: "좌우 반전" }));
    const edited = mocks.paint.mock.lastCall?.[1];
    fireEvent.click(screen.getByRole("button", { name: "원본 비교" }));
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source()); expect(screen.getByRole("img", { name: "원본 이미지" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "보드에 추가" }));
    await screen.findByText("편집 결과를 보드에 저장했어요.");
    expect(mocks.encode).toHaveBeenCalledWith(edited);
    fireEvent.click(screen.getByRole("button", { name: "편집 결과 보기" }));
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(edited);
  });

  it("잘못된 자르기와 후속 파일 실패가 이미 열린 원본을 지우지 않는다", async () => {
    render(<CreativeImageEditor />); openFile();
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    fireEvent.change(screen.getByLabelText("왼쪽 위치"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "선택 영역 자르기" }));
    expect(screen.getByRole("alert").textContent).toContain("현재 이미지 안");
    expect(isDisabled("되돌리기")).toBe(true); expect(mocks.paint.mock.lastCall?.[1]).toEqual(source());
    mocks.read.mockRejectedValueOnce(new Error("손상된 입력")); openFile("broken.png");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("손상된 입력"));
    expect(screen.getByRole("img", { name: "편집 결과 미리보기" })).toBeTruthy();
    expect(mocks.paint.mock.lastCall?.[1]).toEqual(source());
  });

  it("되돌린 상태에서 새 편집을 적용하면 이전의 다시 실행 분기를 버린다", async () => {
    render(<CreativeImageEditor />); openFile();
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    fireEvent.click(screen.getByRole("button", { name: "90° 회전" }));
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    fireEvent.click(screen.getByRole("button", { name: "상하 반전" }));
    expect(isDisabled("다시 실행")).toBe(true);
    const current: CreativeRaster | undefined = mocks.paint.mock.lastCall?.[1];
    expect(current && Array.from(current.data).filter((_, index) => index % 4 === 0)).toEqual([5, 6, 3, 4, 1, 2]);
  });

  it("이전 파일의 늦은 로드가 나중에 고른 파일을 덮어쓰지 않는다", async () => {
    let finishOld: (value: CreativeRaster) => void = () => undefined;
    mocks.read.mockImplementationOnce(() => new Promise<CreativeRaster>((resolve) => { finishOld = resolve; }));
    const onSave = vi.fn(); render(<CreativeImageEditor onSave={onSave} />);
    openFile("old.png"); openFile("latest.png");
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    await act(async () => { finishOld({ width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255]) }); });
    fireEvent.click(screen.getByRole("button", { name: "보드에 추가" }));
    await screen.findByText("편집 결과를 보드에 저장했어요.");
    expect(onSave).toHaveBeenCalledWith({ dataUrl: png, width: 2, height: 3, name: "latest-edited.png" });
  });

  it("비동기 보드 저장이 완료되기 전에는 성공 알림이나 중복 저장이 없다", async () => {
    let finish: () => void = () => undefined;
    const onSave = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<CreativeImageEditor onSave={onSave} />); openFile();
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    fireEvent.click(screen.getByRole("button", { name: "보드에 추가" }));
    expect(isDisabled("보드에 추가")).toBe(true);
    expect(screen.queryByText("편집 결과를 보드에 저장했어요.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "보드에 추가" }));
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); });
    await screen.findByText("편집 결과를 보드에 저장했어요.");
    expect(isDisabled("보드에 추가")).toBe(false);
  });

  it("보드 저장 실패를 성공 알림으로 바꾸지 않는다", async () => {
    render(<CreativeImageEditor onSave={async () => { throw new Error("저장 공간 부족"); }} />); openFile();
    await screen.findByRole("img", { name: "편집 결과 미리보기" });
    fireEvent.click(screen.getByRole("button", { name: "보드에 추가" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("저장 공간 부족"));
    expect(screen.queryByText("편집 결과를 보드에 저장했어요.")).toBeNull();
  });
});

