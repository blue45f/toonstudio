// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setStudioDraftExportChoice } from "../export/studio-draft-export";
import StudioColorProofDialog from "./StudioColorProofDialog";

import type { PageState } from "../project/page-state";

const stroke = (id: string, extra: object = {}) => ({ id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 2, ...extra });
const page = (elements: readonly object[]) => ({ id: "page", canvasH: 100, bg: "#ffffff", bgGrad: null, groups: [], elements }) as unknown as PageState;
const open = (source: PageState) => render(
  <StudioColorProofDialog onClose={vi.fn()} host={{ page: source, color: "#ff0000", disabled: false, getCurrentPage: () => source, capture: async () => [], commitProfile: () => true }} />,
);

afterEach(() => {
  cleanup();
  setStudioDraftExportChoice("ask");
});

describe("색상 확인 창의 밑그림", () => {
  it("내려받는 파일에 밑그림이 담기는지 알리고, 내보내기 창에서 빼기로 골랐으면 빠진다고 알린다", () => {
    open(page([stroke("ink"), stroke("sketch", { layerRole: "rough" })]));
    expect(screen.getByText(/보이는 밑그림 1개도 파일에 담겨요/u)).toBeTruthy();
    act(() => setStudioDraftExportChoice("exclude"));
    expect(screen.getByText(/보이는 밑그림 1개는 고른 대로 빼고 보여 주고, 파일에도 담지 않아요/u)).toBeTruthy();
  });

  it("보이는 밑그림이 없으면 알리지 않는다", () => {
    open(page([stroke("ink"), stroke("sketch", { layerRole: "rough", hidden: true })]));
    expect(screen.queryByText(/밑그림/u)).toBeNull();
  });
});
