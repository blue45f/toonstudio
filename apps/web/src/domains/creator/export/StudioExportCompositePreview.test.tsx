// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_PAGE_GRADE } from "../project/page-grade";
import { DEFAULT_WATERMARK } from "../publishing/watermark";
import { composeThumbPage } from "../workspace/master-page";
import { StudioExportCompositePreview, type StudioExportCompositePreviewProps } from "./StudioExportCompositePreview";
import { setStudioDraftExportChoice } from "./studio-draft-export";
import { StudioExportedStageContext, type StudioExportedStage } from "./studio-exported-look";

import type { StudioPagePictureSource } from "../reader-preview/page-picture/StudioPagePictureStage";
import type { DrawEl, El } from "../studio-element-model";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";

import { useI18n } from "@/shared/lib/i18n";

const { drawn } = vi.hoisted(() => ({ drawn: [] as { source: StudioPagePictureSource; done: (missingImages?: number) => void; fail: () => void }[] }));
vi.mock("../reader-preview/page-picture/draw-studio-page-picture", () => ({
  drawStudioPagePicture: (source: StudioPagePictureSource, signal: AbortSignal) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
    drawn.push({ source, done: (missingImages = 0) => resolve({ picture: new Blob(["png"]), missingImages }), fail: () => reject(new Error("asset-load")) });
  }),
}));

const near = new Set<() => void>();
/** 그려 둔 그림. 온통 파랗다. */
function BluePicture() {
  const picture = document.createElement("canvas");
  [picture.width, picture.height] = [72, 90];
  const context = picture.getContext("2d")!;
  context.fillStyle = "#0000ff";
  context.fillRect(0, 0, 72, 90);
  return Object.defineProperties(picture, {
    naturalWidth: { value: 72 }, naturalHeight: { value: 90 }, onload: { value: null, writable: true },
    src: { set(this: HTMLImageElement) { queueMicrotask(() => this.onload?.(new Event("load"))); } },
  });
}

beforeEach(() => {
  drawn.length = 0;
  near.clear();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly heard: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() { near.add(() => this.heard([{ isIntersecting: true }])); }
    disconnect() { near.clear(); }
  });
  vi.stubGlobal("Image", BluePicture);
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:picture"), revokeObjectURL: vi.fn() });
});
afterEach(() => {
  cleanup();
  act(() => { setStudioDraftExportChoice("ask"); useI18n.setState({ lang: "ko" }); });
  vi.unstubAllGlobals();
});

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({ id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra });
const MASTER: { elements: El[] } = { elements: [stroke("logo"), stroke("logo-sketch", { layerRole: "rough" })] };
const STAGE: StudioExportedStage = { compose: (page) => composeThumbPage(MASTER, page), theme: "vivid" };
let pageNumber = 0;
const pageOf = (extra: Partial<StudioExportPreviewPageLike> = {}): StudioExportPreviewPageLike =>
  ({ id: `page-${++pageNumber}`, bg: "#ffffff", bgGrad: null, canvasH: 900, elements: [stroke("sketch", { layerRole: "rough" }), stroke("ink")], ...extra }) as StudioExportPreviewPageLike;

const preview = (props: Partial<StudioExportCompositePreviewProps>) => (
  <StudioExportedStageContext.Provider value={STAGE}>
    <StudioExportCompositePreview previewId="preview" page={pageOf()} canvasWidth={720} canvasHeight={900} exportFormat="png" exportScale={1} exportTransparent={false}
      watermark={DEFAULT_WATERMARK} isPaused={false} {...props} />
  </StudioExportedStageContext.Provider>
);
const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
async function open(props: Partial<StudioExportCompositePreviewProps> = {}) {
  const page = pageOf();
  const view = render(preview({ page, ...props }));
  await act(async () => { for (const tell of near) tell(); });
  return { show: (next: Partial<StudioExportCompositePreviewProps>) => view.rerender(preview({ page, ...props, ...next })), page };
}
const until = async (count: number) => { await vi.waitFor(() => { expect(drawn).toHaveLength(count); }); await settle(); };
const finish = async (index: number, missingImages = 0) => { drawn[index]!.done(missingImages); await settle(); };
const picture = () => screen.getByRole("img");
const words = () => screen.getByTestId("studio-export-composite-preview").textContent;
/** 화면에 놓인 그림의 가운데 색. */
const color = () => [...picture().querySelector("canvas")!.getContext("2d")!.getImageData(36, 45, 1, 1).data];

describe("내보내기 창의 «내보낼 모습»", () => {
  it("다 그릴 때까지는 간단한 그림과 그리는 중이라는 말을, 그 뒤에는 캔버스와 똑같이 그린 그림을 보여 준다", async () => {
    await open();
    await until(1);
    expect(picture().querySelector("svg")).not.toBeNull();
    expect(picture().getAttribute("aria-label")).toBe("내보낼 모습을 간단히 그린 그림");
    expect(words()).toContain("내보낼 모습을 그리는 중이에요.");
    await finish(0);
    expect(picture().querySelector("svg")).toBeNull();
    expect(color()).toEqual([0, 0, 255, 255]);
    expect(picture().getAttribute("aria-label")).toBe("숨김 레이어와 안내선을 뺀 실제 내보낼 모습");
    expect(words()).not.toContain("그리는 중");
  });

  it("전체 페이지 공통 요소와 원고에서 고른 컷의 모양, 투명한 배경으로 그린다. JPG는 투명해지지 않는다", async () => {
    const { show, page } = await open({ exportTransparent: true });
    await until(1);
    expect(drawn[0]!.source).toMatchObject({ use: "export", theme: "vivid", isTransparent: true, page: { id: page.id } });
    expect(drawn[0]!.source.masterElements.map(({ id }) => id)).toEqual(["logo", "logo-sketch"]);
    expect(drawn[0]!.source.page.elements.map(({ id }) => id)).toEqual(["sketch", "ink"]);
    await finish(0);
    show({ exportTransparent: true, exportFormat: "jpg" });
    await until(2);
    expect(drawn[1]!.source.isTransparent).toBe(false);
  });

  it("밑그림을 빼기로 고르면 공통 요소의 밑그림까지 숨기고 다시 그린다. 그동안에는 밑그림이 담긴 앞의 그림을 보여주지 않는다", async () => {
    await open();
    await until(1);
    await finish(0);
    act(() => setStudioDraftExportChoice("exclude"));
    await until(2);
    const hidden = (elements: readonly El[]) => elements.filter((element) => element.hidden).map(({ id }) => id);
    expect([hidden(drawn[1]!.source.masterElements), hidden(drawn[1]!.source.page.elements)]).toEqual([["logo-sketch"], ["sketch"]]);
    expect(picture().querySelector("canvas")).toBeNull();
    expect(words()).toContain("내보낼 모습을 그리는 중이에요.");
    await finish(1);
    expect(picture().querySelector("canvas")).not.toBeNull();
  });

  it("색보정과 서명만 바꾸면 다시 그리지 않고 그 위에 입힌다", async () => {
    const { show, page } = await open();
    await until(1);
    await finish(0);
    show({ page: { ...page, grade: { ...DEFAULT_PAGE_GRADE, brightness: 0.5 } } });
    await settle();
    expect(color()[2]).toBeLessThan(140);
    show({ watermark: { ...DEFAULT_WATERMARK, enabled: true, text: "서명서명서명", position: "center", opacity: 1, size: 0.08 } });
    await settle();
    expect(color()).not.toEqual([0, 0, 255, 255]);
    show({});
    await settle();
    expect(color()).toEqual([0, 0, 255, 255]);
    expect(drawn).toHaveLength(1);
  });

  it("접어서 작게 두거나 다시 펼쳐도 그린 그림을 그대로 쓴다", async () => {
    await open();
    await until(1);
    await finish(0);
    const toggle = screen.getByRole("button", { name: /내보낼 모습/u });
    for (const isOpen of [false, true]) {
      fireEvent.click(toggle);
      await settle();
      const canvas = screen.getByTestId("studio-export-preview-canvas").querySelector("canvas")!;
      expect([toggle.contains(canvas), canvas.width]).toEqual([!isOpen, 72]);
    }
    expect(drawn).toHaveLength(1);
  });

  it("그리지 못했거나 그림이 빠졌으면 그렇다고 알린다", async () => {
    await open();
    await until(1);
    drawn[0]!.fail();
    await settle();
    expect(picture().querySelector("svg")).not.toBeNull();
    expect(words()).toContain("똑같이 그리지 못해 간단한 그림으로 보여 드려요.");
    cleanup();
    await open();
    await until(2);
    await finish(1, 2);
    expect(words()).toContain("그림 2개를 받지 못해 빼고 그렸어요. 연결을 확인하고 이 창을 다시 열어 주세요.");
  });

  it("내보내는 동안에는 새로 그리지 않는다", async () => {
    const { show } = await open({ isPaused: true });
    await settle();
    expect(drawn).toHaveLength(0);
    expect(words()).not.toContain("그리는 중");
    show({ isPaused: false });
    await until(1);
  });

  it("영어 화면에는 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    await open();
    await until(1);
    const markup = () => screen.getByTestId("studio-export-composite-preview").outerHTML;
    expect(markup()).not.toMatch(/[가-힣]/u);
    await finish(0, 1);
    expect(markup()).not.toMatch(/[가-힣]/u);
    expect(words()).toContain("Images that couldn't be loaded and were left out: 1.");
  });
});
