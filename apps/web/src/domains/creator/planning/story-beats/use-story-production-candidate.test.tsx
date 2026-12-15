// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { emitSession } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { useStoryProductionCandidate } from "./use-story-production-candidate";

describe("제작 후보 비동기 범위", () => {
  it("A→B→A 입력 변경 뒤 첫 A의 늦은 결과를 적용 후보로 부활시키지 않는다", async () => {
    let finish: ((value: string) => void) | undefined; let oldSignal: AbortSignal | undefined;
    const { result, rerender } = renderHook(({ key }) => useStoryProductionCandidate<string>(key), { initialProps: { key: "A" } });
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.run((signal) => { oldSignal = signal; return new Promise((resolve) => { finish = resolve; }); }); });
    rerender({ key: "B" }); rerender({ key: "A" });
    expect(oldSignal?.aborted).toBe(true);
    await act(async () => { finish?.("stale"); await pending; });
    expect(result.current.candidate).toBeNull(); expect(result.current.busy).toBe(false);
  });
  it("취소 후 늦은 성공을 버리고 새 요청의 후보만 표시한다", async () => {
    let finish: ((value: string) => void) | undefined;
    const { result } = renderHook(() => useStoryProductionCandidate<string>("document"));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.run(() => new Promise((resolve) => { finish = resolve; })); });
    act(() => result.current.cancel());
    await act(async () => { await result.current.run(async () => "current"); });
    await act(async () => { finish?.("stale"); await pending; });
    expect(result.current.candidate).toBe("current");
  });
  it("비동기 적용 직전 원고가 바뀌면 저장 guard가 거절한다", async () => {
    const { result, rerender } = renderHook(({ key }) => useStoryProductionCandidate<string>(key), { initialProps: { key: "A" } });
    await act(async () => { await result.current.run(async () => "candidate"); });
    let finish: (() => void) | undefined; let saved = false; let applying = Promise.resolve();
    act(() => { applying = result.current.apply(async (_candidate, guard) => { await new Promise<void>((resolve) => { finish = resolve; }); if (!guard()) return false; saved = true; return true; }); });
    rerender({ key: "B" });
    await act(async () => { finish?.(); await applying; });
    expect(saved).toBe(false); await waitFor(() => expect(result.current.candidate).toBeNull());
  });
  it("취소·입력 ABA 후 이전 렌더에서 캡처한 적용 함수도 폐기한다", async () => {
    const { result, rerender } = renderHook(({ key }) => useStoryProductionCandidate<string>(key), { initialProps: { key: "A" } });
    await act(async () => { await result.current.run(async () => "first"); });
    const oldApply = result.current.apply;
    act(() => result.current.cancel());
    expect(result.current.candidate).toBeNull();
    rerender({ key: "B" }); rerender({ key: "A" });
    await act(async () => { await result.current.run(async () => "second"); });
    let adopted = "";
    await act(async () => { await oldApply((value) => { adopted = value; }); });
    expect(adopted).toBe(""); expect(result.current.candidate).toBe("second");
  });

  it("같은 인증 상태와 같은 연결 설정을 재발행해도 이전 요청과 후보를 무효화한다", async () => {
    const { result } = renderHook(() => useStoryProductionCandidate<string>("same-document"));
    let requestSignal: AbortSignal | undefined;
    let finish: ((value: string) => void) | undefined; let pending = Promise.resolve();
    act(() => {
      pending = result.current.run((signal) => { requestSignal = signal; return new Promise((resolve) => { finish = resolve; }); });
    });
    act(() => { emitSession(null); emitSession(null); });
    expect(requestSignal?.aborted).toBe(true);
    await act(async () => { finish?.("stale"); await pending; });
    expect(result.current.candidate).toBeNull();
    await act(async () => { await result.current.run(async () => "new"); });
    const before = result.current.apply;
    act(() => { setUserAiConfiguration(getUserAiSnapshot().configuration); });
    let adopted = false;
    await act(async () => { await before(() => { adopted = true; }); });
    expect(result.current.candidate).toBeNull(); expect(adopted).toBe(false);
  });
});
