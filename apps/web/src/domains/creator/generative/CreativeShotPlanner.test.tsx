// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreativeImageResult } from "./creative-image-engine";
import { CreativeShotPlanner } from "./CreativeShotPlanner";
import { creativeShotRepository, emptyShotPlan, makeImageShot, type SavedCreativeShotPlan } from "./creative-shot-plan";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));
const image: CreativeImageResult = {
  id: crypto.randomUUID(), createdAt: 1, dataUrl: "data:image/png;base64,AAAA", width: 1, height: 1,
  prompt: "원본 생성", userPrompt: "문 앞", operation: "generate", model: "fixture",
};
const other = { ...image, id: crypto.randomUUID(), createdAt: 2 };
const send = vi.fn();
const batch = vi.fn();
let stored: SavedCreativeShotPlan;
function page(selected: CreativeImageResult | null = image, images: CreativeImageResult[] = [image, other], ownerId = "author", disabled = false) {
  return <CreativeShotPlanner ownerId={ownerId} projectId="story" selected={selected} images={images} disabled={disabled} onUseForVideo={send} onUseBatch={batch} />;
}
async function expand() {
  const details = screen.getByText("샷 구성").closest("details");
  if (!details) throw new Error("샷 구성 요소 누락");
  details.open = true;
  fireEvent(details, new Event("toggle"));
  await screen.findByRole("button", { name: "선택 이미지로 장면 추가" });
}
function button(name: string) {
  const target = screen.getByRole("button", { name });
  if (!(target instanceof HTMLButtonElement)) throw new Error("버튼 누락");
  return target;
}
function add(action: string) {
  fireEvent.click(button("선택 이미지로 장면 추가"));
  fireEvent.change(screen.getByLabelText("장면 동작"), { target: { value: action } });
}
beforeEach(() => {
  stored = { plan: emptyShotPlan(), revision: null };
  vi.spyOn(creativeShotRepository, "load").mockImplementation(async () => structuredClone(stored));
  vi.spyOn(creativeShotRepository, "save").mockImplementation(async (_scope, value) => {
    stored = { plan: structuredClone(value.plan), revision: crypto.randomUUID() };
    return structuredClone(stored);
  });
  send.mockReset();
  batch.mockReset();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("이미지에서 샷 구성과 영상 입력까지", () => {
  it("펼칠 때만 읽고 저장한 순서·카메라·지시대로 인계하며 다시 열어도 생성 요청이 없다", async () => {
    const view = render(page());
    expect(creativeShotRepository.load).not.toHaveBeenCalled();
    await expand();
    add("문을 열다");
    view.rerender(page(other));
    add("걸어가다");
    fireEvent.change(screen.getByLabelText("카메라 움직임"), { target: { value: "pan-left" } });
    fireEvent.change(screen.getByLabelText("공통 연출 지시"), { target: { value: "황혼" } });
    fireEvent.click(button("장면 앞으로 이동"));
    expect(button("전체 영상 준비").disabled).toBe(true);
    expect(button("이 장면 영상 준비").disabled).toBe(true);
    fireEvent.click(button("샷 구성 저장"));
    await waitFor(() => expect(button("전체 영상 준비").disabled).toBe(false));
    expect(send).not.toHaveBeenCalled();
    expect(batch).not.toHaveBeenCalled();
    fireEvent.click(button("전체 영상 준비"));
    expect(batch).toHaveBeenCalledWith([
      expect.objectContaining({ id: other.id, userPrompt: expect.stringContaining("pan left") }),
      expect.objectContaining({ id: image.id, userPrompt: expect.stringContaining("문을 열다") }),
    ]);
    view.unmount();
    render(page());
    await expand();
    expect(screen.getByDisplayValue("걸어가다")).toBeTruthy();
    expect(batch).toHaveBeenCalledTimes(1);
    fireEvent.click(button("이 장면 영상 준비"));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: other.id, userPrompt: expect.stringContaining("황혼") }));
    expect(image.userPrompt).toBe("문 앞");
  });
  it("보관함의 원본이 사라진 경우 연결을 복구할 때까지 인계하지 않는다", async () => {
    stored = { plan: { ...emptyShotPlan(), shots: [{ ...makeImageShot(image), action: "달린다" }] }, revision: crypto.randomUUID() };
    render(page(other, [other]));
    await expand();
    expect(button("이 장면 영상 준비").disabled).toBe(true);
    fireEvent.click(button("선택한 이미지 연결"));
    expect(button("이 장면 영상 준비").disabled).toBe(true);
    fireEvent.click(button("샷 구성 저장"));
    await waitFor(() => expect(button("이 장면 영상 준비").disabled).toBe(false));
    fireEvent.click(button("이 장면 영상 준비"));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: other.id, userPrompt: expect.stringContaining("달린다") }));
  });
  it("저장 경합, 영상 화면 점유와 다른 계정 전환 시 장면을 임의로 보내지 않는다", async () => {
    vi.mocked(creativeShotRepository.save).mockRejectedValueOnce(new Error("동시 저장 경합"));
    const view = render(page());
    await expand();
    add("하늘을 보다");
    fireEvent.click(button("샷 구성 저장"));
    await screen.findByText("동시 저장 경합");
    expect(screen.getByDisplayValue("하늘을 보다")).toBeTruthy();
    expect(button("이 장면 영상 준비").disabled).toBe(true);
    fireEvent.click(button("샷 구성 저장"));
    await waitFor(() => expect(button("이 장면 영상 준비").disabled).toBe(false));
    send.mockImplementationOnce(() => { throw new Error("영상 화면 사용 중"); });
    fireEvent.click(button("이 장면 영상 준비"));
    expect(screen.getByRole("alert").textContent).toBe("영상 화면 사용 중");
    view.rerender(page(null, [], "other"));
    expect(screen.queryByDisplayValue("하늘을 보다")).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("원본을 공유하는 여러 장면을 순서대로 재생하고 선택한 장면만 구성에서 뺀다", async () => {
    render(page());
    await expand();
    add("첫 장면");
    add("다음 장면");
    vi.useFakeTimers();
    fireEvent.click(button("순서대로 미리보기"));
    expect(screen.getByText(/1 \/ 2 · 첫 장면/)).toBeTruthy();
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByText(/2 \/ 2 · 다음 장면/)).toBeTruthy();
    act(() => vi.advanceTimersByTime(3000));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(button("장면 삭제"));
    expect(screen.getByDisplayValue("첫 장면")).toBeTruthy();
    expect(batch).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
  it("일괄 한도 초과와 미저장 이미지 추가를 차단한다", async () => {
    stored = { plan: { ...emptyShotPlan(), shots: Array.from({ length: 9 }, (_, i) => ({ ...makeImageShot(image), action: String(i) })) }, revision: crypto.randomUUID() };
    render(page(other, [image]));
    await expand();
    expect(button("선택 이미지로 장면 추가").disabled).toBe(true);
    expect(button("전체 영상 준비").disabled).toBe(true);
    expect(button("이 장면 영상 준비").disabled).toBe(false);
  });
});
