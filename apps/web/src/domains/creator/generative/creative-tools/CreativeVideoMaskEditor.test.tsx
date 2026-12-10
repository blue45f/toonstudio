// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreativeVideoMaskEditor } from "./CreativeVideoMaskEditor";
import type { CreativeReference } from "./creative-provider-schema";
import type { CreativeVideoMaskRange } from "./creative-video-mask-plan";

const mocks = vi.hoisted(() => ({
  track: vi.fn<(...args: Parameters<typeof import("./creative-video-mask-tracking").trackMaskPositions>) => Promise<{ positions: { timeUs: number; x: number; y: number }[]; confidence: number }>>(),
  capture: vi.fn<(source: CreativeReference, time: number, signal: AbortSignal) => Promise<CreativeReference>>(),
  create: vi.fn<(source: CreativeReference, area: CreativeReference, range: CreativeVideoMaskRange, signal: AbortSignal, progress: (ratio: number) => void) => Promise<CreativeReference>>(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
vi.mock("./creative-video-mask-export", () => ({ captureCreativeVideoMaskFrame: mocks.capture, createCreativeVideoMask: mocks.create }));
vi.mock("./creative-video-mask-tracking", () => ({
  inspectMaskTravel: async () => ({ minX: -80, maxX: 160, minY: -20, maxY: 100 }), trackMaskPositions: mocks.track,
}));
vi.mock("./CreativeMaskEditor", () => ({ CreativeMaskEditor: ({ source, onMaskChange, disabled, allowRectangle }: { source: CreativeReference; onMaskChange: (mask: CreativeReference | null) => void; disabled: boolean; allowRectangle: boolean }) => <button type="button" disabled={disabled} data-rectangle={String(allowRectangle)} onClick={() => onMaskChange({ ...source, id: "area", role: "mask" })}>영역 그리기</button> }));

const source: CreativeReference = Object.freeze({ id: "source", name: "original.mp4", kind: "video", role: "source", dataUrl: "data:video/mp4;base64,AAAAAGZ0eXBpc29t", width: 1920, height: 1080, durationSec: 4.023456 });
const frame: CreativeReference = { ...source, id: "frame", name: "frame.png", kind: "image", dataUrl: "data:image/png;base64,iVBORw==" };
const output: CreativeReference = { ...source, id: "mask", name: "original-mask.webm", role: "mask", dataUrl: "data:video/webm;base64,GkXfo3dlYm0=" };
function deferred<T>() { let resolve: (value: T) => void = () => undefined; const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve }; }
async function draw() {
  fireEvent.click(screen.getByRole("button", { name: "이 프레임에서 영역 선택" }));
  const button = await screen.findByRole("button", { name: "영역 그리기" });
  expect(button.getAttribute("data-rectangle")).toBe("true"); fireEvent.click(button);
}
beforeEach(() => { mocks.capture.mockReset().mockResolvedValue(frame); mocks.create.mockReset().mockResolvedValue(output); vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("영상 구간·영역 마스크의 입력 연결과 작업 수명", () => {
  it("무늬를 찾지 못하면 직접 위치를 지정하고 위치 변경·삭제는 앞서 만든 마스크를 즉시 무효화한다", async () => {
    const change = vi.fn(); render(<CreativeVideoMaskEditor source={source} onMaskChange={change} />); await draw();
    fireEvent.click(screen.getByRole("button", { name: "영역 이동 설정" }));
    mocks.track.mockRejectedValueOnce(new Error("이동을 확인할 수 없어요."));
    fireEvent.click(await screen.findByRole("button", { name: "이 기기에서 이동 추적" }));
    expect((await screen.findByRole("alert")).textContent).toContain("이동을 확인");
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("영역 선택 기준 시각 (초)"), { target: { value: "1.75" } });
    fireEvent.change(screen.getByLabelText("가로 이동"), { target: { value: "38" } });
    fireEvent.change(screen.getByLabelText("세로 이동"), { target: { value: "-12" } });
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" }));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(output));
    expect(mocks.create.mock.calls[0]?.[2].positions).toEqual([{ timeUs: 0, x: 0, y: 0 }, { timeUs: 1_750_000, x: 38, y: -12 }]);
    fireEvent.click(screen.getByRole("button", { name: "이 위치 삭제" }));
    expect(change).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("link", { name: "영상 마스크 다운로드" })).toBeNull();
    fireEvent.change(screen.getByLabelText("시작 (초)"), { target: { value: "1" } });
    expect(screen.queryByLabelText("가로 이동")).toBeNull();
    expect(screen.queryByRole("button", { name: "영역 이동 설정" })).toBeNull();
  });
  it("추적 취소 뒤 늦게 온 위치가 수동 위치를 덮지 않는다", async () => {
    const pending = deferred<{ positions: { timeUs: number; x: number; y: number }[]; confidence: number }>();
    mocks.track.mockReset().mockReturnValueOnce(pending.promise);
    const change = vi.fn(); render(<CreativeVideoMaskEditor source={source} onMaskChange={change} />); await draw();
    fireEvent.click(screen.getByRole("button", { name: "영역 이동 설정" }));
    fireEvent.click(await screen.findByRole("button", { name: "이 기기에서 이동 추적" }));
    await waitFor(() => expect(mocks.track).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "마스크 만들기 취소" }));
    expect(mocks.track.mock.calls[0]?.[5].aborted).toBe(true);
    fireEvent.change(screen.getByLabelText("가로 이동"), { target: { value: "11" } });
    await act(async () => { pending.resolve({ positions: [{ timeUs: 0, x: 55, y: 0 }], confidence: 0.9 }); await pending.promise; });
    expect(screen.getByLabelText("가로 이동")).toHaveProperty("value", "11");
    expect(screen.queryByText(/최저 일치 점수/)).toBeNull();
    expect(change.mock.calls.every(([value]) => !value)).toBe(true);
  });
  it("기준 프레임과 구간으로 만든 실제 결과만 입력에 붙이며 구간 변경은 이전 결과를 무효화한다", async () => {
    const change = vi.fn(); render(<CreativeVideoMaskEditor source={source} onMaskChange={change} />);
    expect(change).toHaveBeenLastCalledWith(null);
    fireEvent.change(screen.getByLabelText("영역 선택 기준 시각 (초)"), { target: { value: "1.2" } }); await draw();
    expect(mocks.capture).toHaveBeenCalledWith(source, 1.2, expect.any(AbortSignal));
    fireEvent.change(screen.getByLabelText("시작 (초)"), { target: { value: "0.5" } });
    fireEvent.change(screen.getByLabelText("끝 (초)"), { target: { value: "2.5" } });
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" }));
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(output));
    expect(mocks.create).toHaveBeenCalledWith(source, expect.objectContaining({ id: "area", role: "mask" }), { startSec: 0.5, endSec: 2.5 }, expect.any(AbortSignal), expect.any(Function));
    expect(screen.getByRole("link", { name: "영상 마스크 다운로드" }).getAttribute("href")).toBe(output.dataUrl);
    fireEvent.change(screen.getByLabelText("끝 (초)"), { target: { value: "3" } });
    expect(change).toHaveBeenLastCalledWith(null); expect(screen.queryByRole("link", { name: "영상 마스크 다운로드" })).toBeNull();
    expect(source.durationSec).toBe(4.023456); expect(source.dataUrl).toBe("data:video/mp4;base64,AAAAAGZ0eXBpc29t");
  });
  it("취소 뒤 늦게 끝난 인코딩을 입력에 연결하지 않고 다시 만들 수 있다", async () => {
    const delayed = deferred<CreativeReference>(); mocks.create.mockReturnValueOnce(delayed.promise);
    const change = vi.fn(); render(<CreativeVideoMaskEditor source={source} onMaskChange={change} />); await draw();
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" })); await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const signal = mocks.create.mock.calls[0]?.[3]; fireEvent.click(screen.getByRole("button", { name: "마스크 만들기 취소" }));
    await act(async () => { delayed.resolve(output); await delayed.promise; });
    expect(signal?.aborted).toBe(true); expect(change.mock.calls.every(([value]) => value === null)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" })); await waitFor(() => expect(change).toHaveBeenLastCalledWith(output));
  });
  it("원본 교체 시 진행 중인 기준 프레임 읽기를 취소하고 늦은 결과를 버린다", async () => {
    const delayed = deferred<CreativeReference>(); mocks.capture.mockReturnValueOnce(delayed.promise);
    const change = vi.fn(); const view = render(<CreativeVideoMaskEditor source={source} onMaskChange={change} />);
    fireEvent.click(screen.getByRole("button", { name: "이 프레임에서 영역 선택" })); await waitFor(() => expect(mocks.capture).toHaveBeenCalledOnce());
    const signal = mocks.capture.mock.calls[0]?.[2]; view.rerender(<CreativeVideoMaskEditor source={{ ...source, id: "next", durationSec: 2 }} onMaskChange={change} />);
    await act(async () => { delayed.resolve(frame); await delayed.promise; });
    expect(signal?.aborted).toBe(true); expect(screen.queryByRole("button", { name: "영역 그리기" })).toBeNull();
    expect(screen.getByLabelText("끝 (초)").getAttribute("value")).toBe("2");
  });
  it("작업실을 벗어나면 인코딩을 중단하고 이후 callback을 호출하지 않는다", async () => {
    const delayed = deferred<CreativeReference>(); mocks.create.mockReturnValueOnce(delayed.promise);
    const change = vi.fn(); const view = render(<CreativeVideoMaskEditor source={source} onMaskChange={change} />); await draw();
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" })); await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const signal = mocks.create.mock.calls[0]?.[3]; const count = change.mock.calls.length; view.unmount();
    await act(async () => { delayed.resolve(output); await delayed.promise; });
    expect(signal?.aborted).toBe(true); expect(change).toHaveBeenCalledTimes(count);
  });
  it("지원 밖 크기·잘못된 구간·인코더 실패를 생성 완료로 표시하지 않는다", async () => {
    const change = vi.fn(); const view = render(<CreativeVideoMaskEditor source={{ ...source, width: 3840, height: 2160 }} onMaskChange={change} />);
    expect(screen.getByText(/직접 만드는 영상 마스크는 원본 크기/)).toBeTruthy(); expect(screen.queryByRole("button", { name: "이 프레임에서 영역 선택" })).toBeNull();
    view.rerender(<CreativeVideoMaskEditor source={source} onMaskChange={change} />); await draw();
    fireEvent.change(screen.getByLabelText("끝 (초)"), { target: { value: "0" } }); expect(screen.getByRole("alert").textContent).toContain("구간");
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" })); expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("끝 (초)"), { target: { value: "2" } }); mocks.create.mockRejectedValueOnce(new Error("브라우저 코덱을 사용할 수 없어요."));
    fireEvent.click(screen.getByRole("button", { name: "영상 마스크 만들기" })); await screen.findByText("브라우저 코덱을 사용할 수 없어요.");
    expect(change.mock.calls.every(([value]) => value === null)).toBe(true); expect(screen.queryByRole("link", { name: "영상 마스크 다운로드" })).toBeNull();
  });
});
