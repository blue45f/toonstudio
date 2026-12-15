// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryColorLocaleBoundary } from "./StoryColorLocaleBoundary";
import { loadStudioI18nNamespaces, type StudioI18nLoadReport } from "../../localization/studio-i18n-priority-loader";

const locale = vi.hoisted(() => ({ lang: "ko" }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: (select: (state: { lang: string }) => unknown) => select(locale), useT: () => (key: string) => key }));
vi.mock("../../localization/studio-i18n-priority-loader", () => ({ loadStudioI18nNamespaces: vi.fn() }));
function deferred() { let resolve: (report: StudioI18nLoadReport) => void = () => {}; const promise = new Promise<StudioI18nLoadReport>(done => { resolve = done; }); return { promise, resolve }; }
const report = (lang: string, failed = false): StudioI18nLoadReport => ({ requestedLocale: lang, assetLocale: lang, loadedNamespaces: failed ? [] : ["imageAdjustments"], failedNamespaces: failed ? ["imageAdjustments"] : [] });
const requests = () => vi.mocked(loadStudioI18nNamespaces).mock.calls.map(call => call[1]?.locale);
function Draft({ onMount, onUnmount }: { readonly onMount?: () => void; readonly onUnmount?: () => void }) {
  const [value, setValue] = useState("");
  useEffect(() => { onMount?.(); return () => { onUnmount?.(); }; }, [onMount, onUnmount]);
  return <input aria-label="draft" value={value} onChange={event => setValue(event.target.value)}/>;
}
beforeEach(() => { locale.lang = "ko"; vi.mocked(loadStudioI18nNamespaces).mockReset(); });
afterEach(cleanup);
describe("독립 채색 작업실 정본 로케일 경계", () => {
  it("첫 영어 fallback과 현재 사전이 준비되기 전에는 작업 복원 효과를 실행하지 않는다", async () => {
    const english = deferred(), korean = deferred(), onMount = vi.fn();
    vi.mocked(loadStudioI18nNamespaces).mockReturnValueOnce(english.promise).mockReturnValueOnce(korean.promise);
    render(<StoryColorLocaleBoundary><Draft onMount={onMount}/></StoryColorLocaleBoundary>);
    await waitFor(() => expect(requests()).toEqual(["en"]));
    expect(screen.queryByRole("textbox", { hidden: true })).toBeNull(); expect(onMount).not.toHaveBeenCalled();
    await act(async () => english.resolve(report("en"))); await waitFor(() => expect(requests()).toEqual(["en", "ko"]));
    expect(screen.queryByRole("textbox", { hidden: true })).toBeNull(); expect(onMount).not.toHaveBeenCalled();
    await act(async () => korean.resolve(report("ko"))); expect(screen.getByRole("textbox")).toBeTruthy(); expect(onMount).toHaveBeenCalledTimes(1);
    expect(vi.mocked(loadStudioI18nNamespaces).mock.calls.every(call => call[0].length === 1 && call[0][0] === "imageAdjustments")).toBe(true);
  });
  it("언어 A→B→A의 늦은 응답을 버리며 이미 시작한 작업과 입력을 유지한다", async () => {
    const first = deferred(), second = deferred(), third = deferred(), onMount = vi.fn(), onUnmount = vi.fn(); let koreanRequest = 0;
    vi.mocked(loadStudioI18nNamespaces).mockImplementation((_names, options) => options?.locale === "en" ? Promise.resolve(report("en")) : options?.locale === "fr" ? second.promise : ++koreanRequest === 1 ? first.promise : third.promise);
    const view = () => <StoryColorLocaleBoundary><Draft onMount={onMount} onUnmount={onUnmount}/></StoryColorLocaleBoundary>, mounted = render(view());
    await waitFor(() => expect(requests()).toEqual(["en", "ko"])); await act(async () => first.resolve(report("ko")));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "preserved source settings" } });
    locale.lang = "fr"; mounted.rerender(view()); await waitFor(() => expect(requests()).toEqual(["en", "ko", "en", "fr"]));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("preserved source settings"); expect(screen.getByRole("status")).toBeTruthy(); expect(onUnmount).not.toHaveBeenCalled();
    locale.lang = "ko"; mounted.rerender(view()); await waitFor(() => expect(requests()).toEqual(["en", "ko", "en", "fr", "en", "ko"]));
    expect(vi.mocked(loadStudioI18nNamespaces).mock.calls[3]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => second.resolve(report("fr"))); expect(screen.getByRole("status")).toBeTruthy();
    await act(async () => third.resolve(report("ko"))); expect(screen.queryByRole("status")).toBeNull(); expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("preserved source settings");
    expect(onMount).toHaveBeenCalledTimes(1); expect(onUnmount).not.toHaveBeenCalled();
  });
  it("비 ko/en 첫 진입에도 fallback 실패를 재시도하기 전에는 자식 작업을 시작하지 않는다", async () => {
    locale.lang = "ja"; const japanese = deferred(), onMount = vi.fn();
    vi.mocked(loadStudioI18nNamespaces).mockResolvedValueOnce(report("en", true)).mockResolvedValueOnce(report("en")).mockReturnValueOnce(japanese.promise);
    render(<StoryColorLocaleBoundary><Draft onMount={onMount}/></StoryColorLocaleBoundary>);
    fireEvent.click(await screen.findByRole("button", { name: "common.retry.short" }));
    await waitFor(() => expect(requests()).toEqual(["en", "en", "ja"])); expect(onMount).not.toHaveBeenCalled();
    await act(async () => japanese.resolve(report("ja"))); expect(screen.getByRole("textbox")).toBeTruthy(); expect(onMount).toHaveBeenCalledTimes(1);
  });
  it("첫 사전 읽기 중 unmount하면 요청을 취소하고 다음 언어 읽기나 작업 복원을 시작하지 않는다", async () => {
    const english = deferred(), onMount = vi.fn(); vi.mocked(loadStudioI18nNamespaces).mockReturnValueOnce(english.promise);
    const mounted = render(<StoryColorLocaleBoundary><Draft onMount={onMount}/></StoryColorLocaleBoundary>);
    await waitFor(() => expect(requests()).toEqual(["en"])); const signal = vi.mocked(loadStudioI18nNamespaces).mock.calls[0]?.[1]?.signal;
    mounted.unmount(); expect(signal?.aborted).toBe(true); await act(async () => english.resolve(report("en")));
    expect(requests()).toEqual(["en"]); expect(onMount).not.toHaveBeenCalled();
  });
  it("진행 중 언어 읽기가 실패해도 기존 작업을 해제하지 않고 재시도 후 같은 입력을 표시한다", async () => {
    locale.lang = "en"; const onMount = vi.fn(), onUnmount = vi.fn();
    vi.mocked(loadStudioI18nNamespaces).mockResolvedValueOnce(report("en")).mockResolvedValueOnce(report("en")).mockRejectedValueOnce(new Error("dictionary offline")).mockResolvedValueOnce(report("en")).mockResolvedValueOnce(report("ko"));
    const view = () => <StoryColorLocaleBoundary><Draft onMount={onMount} onUnmount={onUnmount}/></StoryColorLocaleBoundary>, mounted = render(view());
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "running task source" } });
    locale.lang = "ko"; mounted.rerender(view()); const retry = await screen.findByRole("button", { name: "common.retry.short" });
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("running task source"); expect(onUnmount).not.toHaveBeenCalled(); fireEvent.click(retry);
    await waitFor(() => expect(requests()).toEqual(["en", "en", "ko", "en", "ko"]));
    await waitFor(() => { expect(screen.queryByRole("status")).toBeNull(); expect(screen.queryByRole("button", { name: "common.retry.short" })).toBeNull(); });
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("running task source"); expect(onMount).toHaveBeenCalledTimes(1); expect(onUnmount).not.toHaveBeenCalled();
  });
});
