// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryProductionLocaleBoundary } from "./StoryProductionLocaleBoundary";
import { loadAppI18nLocale, type AppI18nLocaleStatus } from "@/shared/lib/i18n-asset-loader";

const locale = vi.hoisted(() => ({ lang: "ko" }));
vi.mock("@/shared/lib/i18n", () => ({ useI18n: (select: (state: { lang: string }) => unknown) => select(locale), useT: () => (key: string) => key }));
vi.mock("@/shared/lib/i18n-asset-loader", () => ({ loadAppI18nLocale: vi.fn() }));
function deferred() { let resolve: (report: AppI18nLocaleStatus) => void = () => {}; const promise = new Promise<AppI18nLocaleStatus>(done => { resolve = done; }); return { promise, resolve }; }
const report = (lang: string, failed = false): AppI18nLocaleStatus => ({ requested: lang, served: lang, state: failed ? "failed" : ["ko", "en"].includes(lang) ? "builtin" : "loaded", chain: [lang, "en", "ko"] });
const requests = () => vi.mocked(loadAppI18nLocale).mock.calls.map(call => call[0]);
function Draft({ onMount, onUnmount }: { readonly onMount?: () => void; readonly onUnmount?: () => void }) {
  const [value, setValue] = useState("");
  useEffect(() => { onMount?.(); return () => { onUnmount?.(); }; }, [onMount, onUnmount]);
  return <input aria-label="draft" value={value} onChange={event => setValue(event.target.value)}/>;
}
beforeEach(() => { locale.lang = "ko"; vi.mocked(loadAppI18nLocale).mockReset(); });
afterEach(cleanup);
describe("제작 도구의 앱 정본 로케일 경계", () => {
  it("첫 영어 fallback과 현재 사전이 준비되기 전에는 작업 복원 효과를 실행하지 않는다", async () => {
    const english = deferred(), korean = deferred(), onMount = vi.fn();
    vi.mocked(loadAppI18nLocale).mockReturnValueOnce(english.promise).mockReturnValueOnce(korean.promise);
    render(<StoryProductionLocaleBoundary><Draft onMount={onMount}/></StoryProductionLocaleBoundary>);
    await waitFor(() => expect(requests()).toEqual(["en"]));
    expect(screen.queryByRole("textbox", { hidden: true })).toBeNull(); expect(onMount).not.toHaveBeenCalled();
    await act(async () => english.resolve(report("en"))); await waitFor(() => expect(requests()).toEqual(["en", "ko"]));
    expect(screen.queryByRole("textbox", { hidden: true })).toBeNull(); expect(onMount).not.toHaveBeenCalled();
    await act(async () => korean.resolve(report("ko"))); expect(screen.getByRole("textbox")).toBeTruthy(); expect(onMount).toHaveBeenCalledTimes(1);
  });
  it("언어 A→B→A의 늦은 응답을 버리며 이미 시작한 작업과 입력을 유지한다", async () => {
    const first = deferred(), second = deferred(), third = deferred(), onMount = vi.fn(), onUnmount = vi.fn(); let koreanRequest = 0;
    vi.mocked(loadAppI18nLocale).mockImplementation((lang) => lang === "en" ? Promise.resolve(report("en")) : lang === "fr" ? second.promise : ++koreanRequest === 1 ? first.promise : third.promise);
    const view = () => <StoryProductionLocaleBoundary><Draft onMount={onMount} onUnmount={onUnmount}/></StoryProductionLocaleBoundary>, mounted = render(view());
    await waitFor(() => expect(requests()).toEqual(["en", "ko"])); await act(async () => first.resolve(report("ko")));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "preserved source settings" } });
    locale.lang = "fr"; mounted.rerender(view()); await waitFor(() => expect(requests()).toEqual(["en", "ko", "en", "fr"]));
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("preserved source settings"); expect(screen.getByRole("status")).toBeTruthy(); expect(onUnmount).not.toHaveBeenCalled();
    locale.lang = "ko"; mounted.rerender(view()); await waitFor(() => expect(requests()).toEqual(["en", "ko", "en", "fr", "en", "ko"]));
    await act(async () => second.resolve(report("fr"))); expect(screen.getByRole("status")).toBeTruthy();
    await act(async () => third.resolve(report("ko"))); expect(screen.queryByRole("status")).toBeNull(); expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("preserved source settings");
    expect(onMount).toHaveBeenCalledTimes(1); expect(onUnmount).not.toHaveBeenCalled();
  });
  it("비 ko/en 첫 진입에도 fallback 실패를 재시도하기 전에는 자식 작업을 시작하지 않는다", async () => {
    locale.lang = "ja"; const japanese = deferred(), onMount = vi.fn();
    vi.mocked(loadAppI18nLocale).mockResolvedValueOnce(report("en", true)).mockResolvedValueOnce(report("en")).mockReturnValueOnce(japanese.promise);
    render(<StoryProductionLocaleBoundary><Draft onMount={onMount}/></StoryProductionLocaleBoundary>);
    fireEvent.click(await screen.findByRole("button", { name: "common.retry.short" }));
    await waitFor(() => expect(requests()).toEqual(["en", "en", "ja"])); expect(onMount).not.toHaveBeenCalled();
    await act(async () => japanese.resolve(report("ja"))); expect(screen.getByRole("textbox")).toBeTruthy(); expect(onMount).toHaveBeenCalledTimes(1);
  });
  it("첫 사전 읽기 중 unmount하면 공유 요청은 보존하고 다음 언어 읽기나 작업 복원을 시작하지 않는다", async () => {
    const english = deferred(), onMount = vi.fn(); vi.mocked(loadAppI18nLocale).mockReturnValueOnce(english.promise);
    const mounted = render(<StoryProductionLocaleBoundary><Draft onMount={onMount}/></StoryProductionLocaleBoundary>);
    await waitFor(() => expect(requests()).toEqual(["en"]));
    mounted.unmount(); await act(async () => english.resolve(report("en")));
    expect(requests()).toEqual(["en"]); expect(onMount).not.toHaveBeenCalled();
  });
  it("진행 중 언어 읽기가 실패해도 기존 작업을 해제하지 않고 재시도 후 같은 입력을 표시한다", async () => {
    locale.lang = "en"; const onMount = vi.fn(), onUnmount = vi.fn();
    vi.mocked(loadAppI18nLocale).mockResolvedValueOnce(report("en")).mockResolvedValueOnce(report("en")).mockRejectedValueOnce(new Error("dictionary offline")).mockResolvedValueOnce(report("en")).mockResolvedValueOnce(report("ko"));
    const view = () => <StoryProductionLocaleBoundary><Draft onMount={onMount} onUnmount={onUnmount}/></StoryProductionLocaleBoundary>, mounted = render(view());
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "running task source" } });
    locale.lang = "ko"; mounted.rerender(view()); const retry = await screen.findByRole("button", { name: "common.retry.short" });
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("running task source"); expect(onUnmount).not.toHaveBeenCalled(); fireEvent.click(retry);
    await waitFor(() => expect(requests()).toEqual(["en", "en", "ko", "en", "ko"]));
    await waitFor(() => { expect(screen.queryByRole("status")).toBeNull(); expect(screen.queryByRole("button", { name: "common.retry.short" })).toBeNull(); });
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("running task source"); expect(onMount).toHaveBeenCalledTimes(1); expect(onUnmount).not.toHaveBeenCalled();
  });
  it("배포되지 않은 언어는 앱이 명시한 영어 정본 폴백으로 연다", async () => {
    locale.lang = "xx";
    const unavailable = deferred(), onMount = vi.fn();
    vi.mocked(loadAppI18nLocale).mockResolvedValueOnce(report("en")).mockReturnValueOnce(unavailable.promise);
    render(<StoryProductionLocaleBoundary><Draft onMount={onMount}/></StoryProductionLocaleBoundary>);

    await waitFor(() => expect(requests()).toEqual(["en", "xx"]));
    expect(screen.queryByRole("textbox", { hidden: true })).toBeNull();
    expect(onMount).not.toHaveBeenCalled();

    await act(async () => unavailable.resolve({
      requested: "xx", served: null, state: "unavailable", chain: ["xx", "en", "ko"],
    }));
    expect(screen.getByRole("textbox")).toBeTruthy();
    expect(onMount).toHaveBeenCalledOnce();
    expect(requests()).toEqual(["en", "xx"]);
  });

});
