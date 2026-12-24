// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { composeThumbPage } from "../workspace/master-page";
import { setStudioDraftExportChoice } from "./studio-draft-export";
import { StudioExportedStageContext, useStudioExportedLook, type StudioExportedStage } from "./studio-exported-look";

import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { DrawEl, El } from "../studio-element-model";
import type { ReactNode } from "react";

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({ id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra });
const PAGE = { id: "page", bg: "#ffffff", bgGrad: null, canvasH: 900, elements: [stroke("sketch", { layerRole: "rough" }), stroke("ink")] } as StudioExportPreviewPageLike;
const MASTER: { elements: El[] } = { elements: [stroke("logo"), stroke("logo-sketch", { layerRole: "rough" })] };
const STAGE: StudioExportedStage = { compose: (page) => composeThumbPage(MASTER, page), theme: "vivid" };

const lookOf = (page: StudioExportPreviewPageLike, stage: StudioExportedStage | null = STAGE) => renderHook(() => useStudioExportedLook(page), {
  wrapper: ({ children }: { readonly children: ReactNode }) => <StudioExportedStageContext.Provider value={stage}>{children}</StudioExportedStageContext.Provider>,
}).result;
const shown = ({ page }: { readonly page: StudioExportPreviewPageLike }) => page.elements.filter(({ hidden }) => !hidden).map(({ id }) => id);

afterEach(() => {
  cleanup();
  act(() => setStudioDraftExportChoice("ask"));
});

describe("지금 내보내면 나갈 모습", () => {
  it("전체 페이지 공통 요소를 앞에 붙이고, 페이지 자신의 요소 수와 컷의 모양을 함께 준다", () => {
    const look = lookOf(PAGE);
    expect(shown(look.current)).toEqual(["logo", "logo-sketch", "sketch", "ink"]);
    expect(look.current).toMatchObject({ ownElementCount: 2, theme: "vivid" });
  });

  it("공통 요소를 끈 페이지에는 붙이지 않는다", () => {
    expect(shown(lookOf({ ...PAGE, hideMaster: true }).current)).toEqual(["sketch", "ink"]);
  });

  it("밑그림을 빼기로 고르면 공통 요소의 밑그림까지 빠지고, 함께로 바꾸면 돌아온다", () => {
    const look = lookOf(PAGE);
    act(() => setStudioDraftExportChoice("exclude"));
    expect(shown(look.current)).toEqual(["logo", "ink"]);
    // 요소를 지우지 않고 숨기므로 어디까지가 공통 요소인지는 그대로다.
    expect(look.current.page.elements).toHaveLength(4);
    act(() => setStudioDraftExportChoice("include"));
    expect(shown(look.current)).toEqual(["logo", "logo-sketch", "sketch", "ink"]);
  });

  it("편집기 밖이면 받은 페이지 그대로다", () => {
    const look = lookOf(PAGE, null);
    expect(look.current).toEqual({ page: PAGE, ownElementCount: 2, theme: "soft" });
  });
});
