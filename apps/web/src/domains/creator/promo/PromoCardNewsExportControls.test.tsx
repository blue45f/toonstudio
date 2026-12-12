// @vitest-environment jsdom
import { createElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromoCardNewsExportControls } from "./PromoCardNewsExportControls";
import { buildPromoCardNewsPack } from "./promo-card-news-bridge";
import { emptyPromoProject } from "./promo-model";
import type { PromoCardNewsPng } from "./promo-card-news-export";

const mocks = vi.hoisted(() => ({ png: vi.fn(), zip: vi.fn(), download: vi.fn(), revision: 0, listeners: new Set<() => void>() }));
// 초기 로케일 경계는 CreatorMediaLocaleBoundary.test.tsx에서 실제 컴포넌트로 검증한다.
vi.mock("../localization/CreatorMediaLocaleBoundary", () => ({ CreatorMediaLocaleBoundary: ({ children }: { readonly children: import("react").ReactNode }) => children }));
vi.mock("@/shared/lib/i18n", () => ({ useT: () => (key: string) => key }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners }));
vi.mock("./promo-card-news-export", async (original) => ({ ...await original<typeof import("./promo-card-news-export")>(),
  renderPromoCardNewsPng: mocks.png, exportPromoCardNewsZip: mocks.zip }));
vi.mock("./promo-media", () => ({ downloadPromoBlob: mocks.download }));

function pending<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; }); return { promise, resolve };
}
function result(): PromoCardNewsPng {
  return { blob: new Blob(["encoder-boundary-fixture"], { type: "image/png" }), filename: "card-01-1080x1920.png",
    slideNumber: 1, width: 1080, height: 1920, sha256: "a".repeat(64), textTruncated: false };
}
const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
beforeEach(() => {
  vi.clearAllMocks(); mocks.revision = 0; mocks.listeners.clear(); mocks.png.mockReset(); mocks.zip.mockReset();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:card-preview") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate); else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke); else Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("카드뉴스 다운로드의 작업 수명", () => {
  it("완성 PNG만 다운로드하고 실제 결과 Blob의 미리보기 URL을 변경 시 해제한다", async () => {
    const pack = buildPromoCardNewsPack(emptyPromoProject()); const output = result(); mocks.png.mockResolvedValue(output);
    const view = render(createElement(PromoCardNewsExportControls, { pack }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.cardNews.png" }));
    await waitFor(() => expect(mocks.download).toHaveBeenCalledWith(output.blob, output.filename));
    expect(URL.createObjectURL).toHaveBeenCalledWith(output.blob);
    expect(screen.getByRole("img").getAttribute("src")).toBe("blob:card-preview");
    view.rerender(createElement(PromoCardNewsExportControls, { pack: buildPromoCardNewsPack({ ...emptyPromoProject(), title: "새 원고" }) }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:card-preview"); expect(screen.queryByRole("img")).toBeNull();
  });

  it.each(["input-aba", "cancel", "auth", "unmount"] as const)("%s 뒤 완료한 이전 PNG는 다운로드하거나 미리보기를 만들지 않는다", async (change) => {
    const request = pending<PromoCardNewsPng>(); mocks.png.mockReturnValue(request.promise);
    const pack = buildPromoCardNewsPack(emptyPromoProject());
    const view = render(createElement(PromoCardNewsExportControls, { pack }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.cardNews.png" }));
    await waitFor(() => expect(mocks.png).toHaveBeenCalledTimes(1));
    const signal: AbortSignal | undefined = mocks.png.mock.calls[0]?.[2];
    if (change === "input-aba") {
      view.rerender(createElement(PromoCardNewsExportControls, { pack: buildPromoCardNewsPack({ ...emptyPromoProject(), title: "B" }) }));
      view.rerender(createElement(PromoCardNewsExportControls, { pack }));
    } else if (change === "cancel") fireEvent.click(screen.getByRole("button", { name: "creatorMedia.cardNews.cancel" }));
    else if (change === "auth") act(() => { mocks.revision += 1; for (const listener of mocks.listeners) listener(); });
    else view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { request.resolve(result()); await request.promise; });
    expect(mocks.download).not.toHaveBeenCalled(); expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("비활성 입력과 ZIP의 중간 진행에서는 저장하지 않는다", async () => {
    const request = pending<{ blob: Blob; filename: string; cards: readonly Omit<PromoCardNewsPng, "blob">[] }>(); mocks.zip.mockReturnValue(request.promise);
    const pack = buildPromoCardNewsPack(emptyPromoProject()); const view = render(createElement(PromoCardNewsExportControls, { pack, disabled: true }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.cardNews.zip" })); expect(mocks.zip).not.toHaveBeenCalled();
    view.rerender(createElement(PromoCardNewsExportControls, { pack }));
    fireEvent.click(screen.getByRole("button", { name: "creatorMedia.cardNews.zip" }));
    await waitFor(() => expect(mocks.zip).toHaveBeenCalledTimes(1)); expect(mocks.download).not.toHaveBeenCalled();
    const archive = new Blob(["zip-boundary-fixture"], { type: "application/zip" });
    await act(async () => { request.resolve({ blob: archive, filename: "cards.zip", cards: [] }); await request.promise; });
    expect(mocks.download).toHaveBeenCalledWith(archive, "cards.zip");
  });
});
