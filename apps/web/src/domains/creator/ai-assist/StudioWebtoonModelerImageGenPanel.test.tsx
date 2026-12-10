// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "@/shared/lib/copy-text";
import { StudioWebtoonModelerImageGenPanel, type StudioWebtoonModelerImageGenPanelProps } from "./StudioWebtoonModelerImageGenPanel";
import type { ModelerImageActionReceipt } from "./modeler-image-handoff";

vi.mock("@/shared/lib/copy-text", () => ({ copyText: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
type ModelerCallback = NonNullable<StudioWebtoonModelerImageGenPanelProps["onGenerateCutImage"]>;
const prepared: ModelerImageActionReceipt = { stage: "prompt-prepared", receiptId: "brief-confirmed" };
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const prepare = () => screen.getByRole("button", { name: "컷 프롬프트 준비" });

describe("웹툰 모델러의 확인된 준비 상태", () => {
  it("연결이 없으면 전송 성공을 표시하지 않고 복사 경로를 안내한다", () => {
    render(<StudioWebtoonModelerImageGenPanel />);
    expect(prepare().hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(/이미지 생성 화면 연결이 없어요/u)).toBeTruthy();
    expect(screen.queryByText(/전송됨|생성 요청 1건/u)).toBeNull();
  });
  it("기존 void callback은 호환하되 확인 영수증 없이 성공으로 집계하지 않는다", async () => {
    const callback = vi.fn<ModelerCallback>(); render(<StudioWebtoonModelerImageGenPanel onGenerateCutImage={callback} />);
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 추가" })); fireEvent.click(prepare());
    await screen.findByRole("alert");
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0]?.[0]?.characterConsistencyTokens).toHaveLength(2);
    expect(callback.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(screen.getByRole("alert").textContent).toContain("처리 결과를 확인하지 못했어요");
    expect(screen.queryByText(/전송됨|컷 프롬프트를 준비했어요/u)).toBeNull();
  });
  it("비동기 확인이 끝나기 전에는 대기하고 명시적 준비 영수증 뒤에만 준비 완료를 표시한다", async () => {
    const job = deferred<ModelerImageActionReceipt>(); const callback = vi.fn<ModelerCallback>(() => job.promise);
    render(<StudioWebtoonModelerImageGenPanel onGenerateCutImage={callback} />); fireEvent.click(prepare());
    expect(screen.getByRole("button", { name: "프롬프트 준비 중…" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByText(/컷 프롬프트를 준비했어요/u)).toBeNull();
    await act(async () => { job.resolve(prepared); await job.promise; });
    expect(screen.getByRole("status").textContent).toContain("컷 프롬프트를 준비했어요");
    expect(screen.queryByText(/전송됨/u)).toBeNull();
  });
  it("callback 거절을 오류로 표시하고 다시 준비할 수 있다", async () => {
    const callback = vi.fn<ModelerCallback>().mockRejectedValue(new Error("준비 저장 실패"));
    render(<StudioWebtoonModelerImageGenPanel onGenerateCutImage={callback} />); fireEvent.click(prepare());
    expect((await screen.findByRole("alert")).textContent).toBe("준비 저장 실패");
    expect(prepare().hasAttribute("disabled")).toBe(false);
  });
  it("계정·작품·로그인 세션이 바뀌면 이전 callback을 취소하고 늦은 확인을 버린다", async () => {
    const job = deferred<ModelerImageActionReceipt>(); const callback = vi.fn<ModelerCallback>(() => job.promise);
    const view = render(<StudioWebtoonModelerImageGenPanel contextKey="owner:project:session-1" onGenerateCutImage={callback} />);
    fireEvent.click(prepare()); const signal = callback.mock.calls[0]?.[1]?.signal;
    view.rerender(<StudioWebtoonModelerImageGenPanel contextKey="owner:project:session-2" onGenerateCutImage={callback} />);
    expect(signal?.aborted).toBe(true);
    await act(async () => { job.resolve(prepared); await job.promise; });
    expect(screen.queryByText(/컷 프롬프트를 준비했어요/u)).toBeNull();
    expect(prepare().hasAttribute("disabled")).toBe(false);
  });
  it("취소한 callback의 늦은 성공과 수정 전 프롬프트의 확인을 재사용하지 않는다", async () => {
    const first = deferred<ModelerImageActionReceipt>(); const second = deferred<ModelerImageActionReceipt>();
    const callback = vi.fn<ModelerCallback>().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<StudioWebtoonModelerImageGenPanel onGenerateCutImage={callback} />); fireEvent.click(prepare());
    fireEvent.click(screen.getByRole("button", { name: "준비 취소" })); fireEvent.click(prepare());
    await act(async () => { first.resolve(prepared); await first.promise; });
    expect(screen.queryByText(/컷 프롬프트를 준비했어요/u)).toBeNull();
    fireEvent.change(screen.getByLabelText("배경 연출 프롬프트"), { target: { value: "바뀐 배경" } });
    await act(async () => { second.resolve(prepared); await second.promise; });
    expect(screen.queryByText(/컷 프롬프트를 준비했어요/u)).toBeNull();
  });
  it("클립보드가 실제로 실패하면 복사됨을 표시하지 않는다", async () => {
    vi.mocked(copyText).mockResolvedValueOnce(false);
    render(<StudioWebtoonModelerImageGenPanel />); fireEvent.click(screen.getByRole("button", { name: "프롬프트 복사" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("복사하지 못했어요"));
    expect(screen.queryByText("프롬프트 복사됨")).toBeNull();
  });
  it("컷 프리뷰를 선언적 SVG로 렌더링하고 비정상 select 값으로 DOM XSS를 주입할 수 없다", () => {
    const { container } = render(<StudioWebtoonModelerImageGenPanel />);
    const preview = screen.getByRole("img", { name: "웹툰 모델러 컷 프리뷰" });
    expect(preview.querySelector("svg")).not.toBeNull();
    expect(preview.querySelector("script")).toBeNull();

    const ratioSelect = screen.getByLabelText("컷 비율") as HTMLSelectElement;
    fireEvent.change(ratioSelect, { target: { value: '16:9"><script>alert(1)</script>' } });
    expect(ratioSelect.value).toBe("9:16");
    expect(preview.querySelector("script")).toBeNull();
    expect(container.querySelector("script")).toBeNull();

    fireEvent.change(ratioSelect, { target: { value: "16:9" } });
    expect(preview.textContent).toContain("16:9");
  });
});
