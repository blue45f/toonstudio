// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as chunks from "@/shared/lib/route-chunk-preload";
import { installRoutePreloadIntent } from "./route-preload-intent";

const anchor = document.createElement("a");
const icon = document.createElement("span");
const signal = (type = "focusin") => icon.dispatchEvent(new Event(type, { bubbles: true }));
const prepare = vi.fn(() => Promise.resolve());
let detach: (() => void) | undefined;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  prepare.mockReset();
  vi.spyOn(chunks, "preloadRouteChunkForHref").mockReturnValue(true);
  anchor.href = "/discover?from=home#ink";
  anchor.removeAttribute("download");
  anchor.removeAttribute("data-skip-route-preload");
  anchor.replaceChildren(icon);
  document.body.appendChild(anchor);
});
afterEach(() => {
  detach?.();
  detach = undefined;
  anchor.remove();
  window.history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("첫 화면에서 다음 화면 준비하기", () => {
  it.each(["pointerover", "focusin"])("%s가 도착하면 최초 선택에도 검색어 없이 해당 경로를 준비한다", async (type) => {
    detach = installRoutePreloadIntent(document, prepare);
    expect(prepare).not.toHaveBeenCalled();
    signal(type);
    await vi.waitFor(() => expect(chunks.preloadRouteChunkForHref).toHaveBeenCalledWith("/discover"));
    anchor.href = "/pricing";
    signal(type);
    await vi.waitFor(() => expect(chunks.preloadRouteChunkForHref).toHaveBeenCalledWith("/pricing"));
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("현재 화면과 외부 링크, 파일 및 제외한 링크에서는 준비를 시작하지 않는다", () => {
    detach = installRoutePreloadIntent(document, prepare);
    for (const href of ["/", "/?q=this", "#help", "https://example.com", "//example.com", "/\\example.com"]) {
      anchor.setAttribute("href", href);
      signal();
    }
    anchor.href = "/discover";
    anchor.download = "file";
    signal();
    anchor.removeAttribute("download");
    anchor.setAttribute("data-skip-route-preload", "");
    signal("pointerover");
    expect(prepare).not.toHaveBeenCalled();
  });

  it.each([{ saveData: true }, { effectiveType: "slow-2g" }, { effectiveType: "2g" }])("절약·저속 연결 %j에서는 목록도 받지 않는다", (connection) => {
    vi.stubGlobal("navigator", { connection });
    window.history.replaceState(null, "", "/create");
    detach = installRoutePreloadIntent(document, prepare);
    signal();
    expect(prepare).not.toHaveBeenCalled();
  });

  it("새 작품과 작업실에는 기존 준비 순서를 적용한다", () => {
    for (const path of ["/create", "/studio"]) {
      window.history.replaceState(null, "", path);
      detach = installRoutePreloadIntent(document, prepare);
      detach();
    }
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it.each(["/studio/bg3d", "/studio/work/work-1/bg3d", "/studio/remix/source-1/bg3d"])(
    "%s에서 명시적 링크 포커스와 포인터 프리로드를 유지한다",
    async (path) => {
      window.history.replaceState(null, "", path);
      detach = installRoutePreloadIntent(document, prepare);
      expect(prepare).toHaveBeenCalledTimes(1);
      anchor.href = "/create";
      signal("pointerover");
      await vi.waitFor(() => expect(chunks.preloadRouteChunkForHref).toHaveBeenCalledWith("/create"));
      anchor.href = "/pricing";
      signal("focusin");
      await vi.waitFor(() => expect(chunks.preloadRouteChunkForHref).toHaveBeenCalledWith("/pricing"));
      expect(prepare).toHaveBeenCalledTimes(1);
    },
  );

  it("통신이 복구되면 첫 시도가 실패한 뒤에도 다시 준비한다", async () => {
    prepare.mockRejectedValueOnce(new Error("offline"));
    detach = installRoutePreloadIntent(document, prepare);
    signal();
    await Promise.resolve();
    signal();
    await vi.waitFor(() => expect(chunks.preloadRouteChunkForHref).toHaveBeenCalledTimes(1));
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it.each(["remove", "change", "leave"])("목록을 받는 동안 대상이 바뀌면 그만둔다 · %s", async (how) => {
    detach = installRoutePreloadIntent(document, prepare);
    signal();
    if (how === "remove") anchor.remove();
    if (how === "change") anchor.href = "/create";
    if (how === "leave") detach();
    await Promise.resolve();
    await Promise.resolve();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(chunks.preloadRouteChunkForHref).not.toHaveBeenCalled();
  });
});
