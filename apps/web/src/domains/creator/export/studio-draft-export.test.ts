// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { BUILTIN_STUDIO_LAYER_TEMPLATES, buildPageElementsFromInstantiatedTemplate, instantiateLayerTemplate } from "../layer/studio-layer-template";
import { setStudioDestructiveConfirmPresenter, type StudioDestructiveActionRequest, type StudioDestructiveAnswer } from "../workspace/destructive-action-preview";
import {
  countVisibleStudioDrafts,
  exportWithStudioDraftChoice,
  getStudioDraftExportChoice,
  resetStudioDraftExportChoice,
  hideStudioDrafts,
  isExcludingStudioDrafts,
  setStudioDraftExportChoice,
  STUDIO_DRAFT_EXPORT_DISMISSED,
  studioExportedPage,
  visibleStudioDraftIds,
} from "./studio-draft-export";

import type { DrawEl } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

const stroke = (id: string, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 40, 40], stroke: "#111111", strokeWidth: 3, ...extra,
});
const page = {
  id: "page", canvasH: 100, bg: "#ffffff",
  groups: [{ id: "off", name: "꺼 둔 폴더", hidden: true }],
  elements: [stroke("rough", { layerRole: "rough" }), stroke("ink"), stroke("by-hand", { layerRole: "rough", hidden: true }), stroke("in-folder", { layerRole: "rough", groupId: "off" })],
};

/** 물음에 답하고, 무엇을 물었는지 돌려준다. */
function answer(value: StudioDestructiveAnswer) {
  const asked: StudioDestructiveActionRequest[] = [];
  setStudioDestructiveConfirmPresenter((request) => { asked.push(request); return value; });
  return asked;
}

afterEach(() => {
  setStudioDestructiveConfirmPresenter(null);
  setStudioDraftExportChoice("ask");
  useI18n.setState({ lang: "ko" });
});

describe("밑그림을 숨긴 것으로 적은 페이지", () => {
  it("보이는 밑그림만 숨긴 것으로 적고 나머지는 그대로 둔다", () => {
    expect(countVisibleStudioDrafts([page])).toBe(1);
    const next = hideStudioDrafts(page);
    expect(next.elements.map(({ id, hidden }) => [id, hidden === true])).toEqual([["rough", true], ["ink", false], ["by-hand", true], ["in-folder", false]]);
    expect(next.elements[1]).toBe(page.elements[1]);
    expect(page.elements[0]).not.toHaveProperty("hidden");
  });

  it("템플릿을 펼치고 아직 그리지 않은 밑그림 자리는 세지 않고, 그리면 센다", () => {
    const template = BUILTIN_STUDIO_LAYER_TEMPLATES.find(({ id }) => id === "builtin-manga-monochrome")!;
    const made = instantiateLayerTemplate(template);
    const elements = buildPageElementsFromInstantiatedTemplate(made);
    const drafts = elements.filter(({ layerRole }) => layerRole === "rough");
    expect(drafts).toHaveLength(1);
    expect(visibleStudioDraftIds({ elements, groups: made.groups })).toEqual([]);
    const drawn = elements.map((element) => (element.id === drafts[0]!.id ? { ...element, src: "data:image/png;base64,ZHJhd24=" } : element));
    expect(visibleStudioDraftIds({ elements: drawn, groups: made.groups })).toEqual([drafts[0]!.id]);
  });

  it("뺄 것이 없으면 같은 페이지를 돌려준다", () => {
    const inked = { ...page, elements: [page.elements[1]!] };
    expect(hideStudioDrafts(inked)).toBe(inked);
  });
});

describe("내보내기 전에 묻기", () => {
  it("나갈 밑그림이 없으면 묻지 않고 바로 내보낸다", async () => {
    const asked = answer(true);
    const run = vi.fn(async () => studioExportedPage(page));
    await expect(exportWithStudioDraftChoice(0, run)).resolves.toBe(page);
    expect(asked).toHaveLength(0);
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("빼기로 답하면 내보내는 동안만 밑그림을 빼고, 다음부터 묻지 않고 그대로 따른다", async () => {
    const asked = answer(true);
    const run = vi.fn(async () => studioExportedPage(page).elements.map(({ hidden }) => hidden === true));
    await expect(exportWithStudioDraftChoice(1, run)).resolves.toEqual([true, false, true, false]);
    expect(isExcludingStudioDrafts()).toBe(false);
    await expect(exportWithStudioDraftChoice(1, run)).resolves.toEqual([true, false, true, false]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.title).toBe("보이는 밑그림이 1개 있어요");
    expect(studioExportedPage(page)).toBe(page);
  });

  it("함께로 답하면 지금까지와 같은 결과가 나간다", async () => {
    const asked = answer(false);
    await expect(exportWithStudioDraftChoice(1, async () => studioExportedPage(page))).resolves.toBe(page);
    await expect(exportWithStudioDraftChoice(1, async () => studioExportedPage(page))).resolves.toBe(page);
    expect(asked).toHaveLength(1);
    expect(getStudioDraftExportChoice()).toBe("include");
  });

  it("고르지 않고 창을 닫으면 아무것도 내보내지 않고, 다음에 다시 묻는다", async () => {
    const asked = answer("dismissed");
    const run = vi.fn(async () => studioExportedPage(page));
    await expect(exportWithStudioDraftChoice(1, run)).resolves.toBe(STUDIO_DRAFT_EXPORT_DISMISSED);
    await expect(exportWithStudioDraftChoice(1, run, "publish")).resolves.toBe(STUDIO_DRAFT_EXPORT_DISMISSED);
    expect(run).not.toHaveBeenCalled();
    expect(getStudioDraftExportChoice()).toBe("ask");
    expect(asked.map(({ dismissLabel }) => dismissLabel)).toEqual(["내보내지 않기", "게시하지 않기"]);
  });

  it("게시할 때는 앞서 고른 것과 상관없이 매번 묻고, 그 답으로 내보내기의 선택을 바꾸지 않는다", async () => {
    setStudioDraftExportChoice("include");
    const asked = answer(true);
    const run = async () => isExcludingStudioDrafts();
    await expect(exportWithStudioDraftChoice(2, run, "publish")).resolves.toBe(true);
    await expect(exportWithStudioDraftChoice(2, run, "publish")).resolves.toBe(true);
    expect(asked.map(({ confirmLabel }) => confirmLabel)).toEqual(["밑그림 빼고 게시하기", "밑그림 빼고 게시하기"]);
    expect(getStudioDraftExportChoice()).toBe("include");
  });

  it("내보내다 실패하거나 겹쳐 돌아도 끝나면 캔버스의 밑그림이 돌아온다", async () => {
    setStudioDraftExportChoice("exclude");
    let finish: () => void = () => {};
    const long = exportWithStudioDraftChoice(1, () => new Promise<void>((resolve) => { finish = resolve; }));
    await expect(exportWithStudioDraftChoice(1, async () => { throw new Error("실패"); })).rejects.toMatchObject({ name: "AbortError" });
    expect(isExcludingStudioDrafts()).toBe(true);
    finish();
    await long;
    expect(isExcludingStudioDrafts()).toBe(false);
    await expect(exportWithStudioDraftChoice(1, async () => { throw new Error("실패"); })).rejects.toThrow("실패");
    expect(isExcludingStudioDrafts()).toBe(false);
  });

  it("다른 내보내기의 포함 답이 제외 작업의 답을 빌리지 않는다", async () => {
    setStudioDraftExportChoice("exclude");
    let finish!: () => void;
    const long = exportWithStudioDraftChoice(1, async () => {
      await new Promise<void>((resolve) => { finish = resolve; });
      return studioExportedPage(page);
    });
    setStudioDraftExportChoice("include");
    answer(false);
    const also = vi.fn(async () => studioExportedPage(page));
    try {
      await expect(exportWithStudioDraftChoice(1, also, "publish")).rejects.toMatchObject({ name: "AbortError", message: expect.stringContaining("다른 내보내기") });
      expect(also).not.toHaveBeenCalled();
    } finally {
      finish();
      await long;
    }
  });

  it("이전 원고에서 열린 물음에 늦게 답해도 새 원고를 내보내거나 선택을 바꾸지 않는다", async () => {
    let answer!: (value: StudioDestructiveAnswer) => void;
    setStudioDestructiveConfirmPresenter(() => new Promise<StudioDestructiveAnswer>((resolve) => { answer = resolve; }));
    const run = vi.fn(async () => studioExportedPage(page));
    const pending = exportWithStudioDraftChoice(1, run);
    resetStudioDraftExportChoice();
    answer(true);
    await expect(pending).resolves.toBe(STUDIO_DRAFT_EXPORT_DISMISSED);
    expect(run).not.toHaveBeenCalled();
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("인계할 원고에 밑그림이 보이지 않아도 서버 원본 공개 범위를 명시적으로 고른다", async () => {
    const asked = answer(true);
    const run = vi.fn(async (scope: { readonly exclude: boolean }) => scope.exclude);
    await expect(exportWithStudioDraftChoice(0, run, "handoff")).resolves.toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.intro).toContain("공개 리믹스");
    expect(getStudioDraftExportChoice()).toBe("ask");
  });

  it("영어 화면에서 묻는 말에는 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    const asked = answer(false);
    await exportWithStudioDraftChoice(3, async () => {});
    await exportWithStudioDraftChoice(3, async () => {}, "publish");
    expect(asked).toHaveLength(2);
    expect(JSON.stringify(asked)).not.toMatch(/[가-힣]/u);
    expect(asked[0]!.title).toBe("Drafts are visible (3)");
  });
});
