import { afterEach, describe, expect, it } from "vitest";
import { buildStudioPublicDraftProjection, StudioPublicDraftProjectionError } from "@toonstudio/contracts/studio-public-draft-projection";

import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { studioDraftProjectionNotice } from "./studio-draft-projection-notice";

import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

import { useI18n } from "@/shared/lib/i18n";

const layer = (id: string, over: object = {}): El => ({ id, type: "draw", points: [0, 0, 9, 9], stroke: "#111", strokeWidth: 3, ...over }) as El;
const page = (id: string, elements: El[], over: object = {}): PageState => ({ id, elements, bg: "#fff", bgGrad: null, canvasH: 1200, ...over });

/** 저장할 때와 같은 자리에서 거절된 까닭. */
function refusal(pages: PageState[], master: El[] = []): Error {
  try {
    buildStudioPublicDraftProjection({ pagesList: pages, master: { elements: master } }, "exclude");
  } catch (error) {
    if (error instanceof StudioPublicDraftProjectionError) return studioDraftProjectionNotice(error, pages, master);
  }
  throw new Error("거절되지 않았습니다.");
}

afterEach(() => useI18n.setState({ lang: "ko" }));

describe("밑그림만 빼고 공개할 수 없을 때의 안내", () => {
  const clipped = [layer("sketch", { layerRole: "rough" }), layer("shade", { clipBelow: true, name: "피부 톤" })];

  it("밑그림에 클리핑한 레이어의 페이지와 이름을 알린다", () => {
    const pages = [page("a", [layer("line")]), page("b", clipped, { name: "옥상" })];
    expect(refusal(pages).message).toContain("옥상의 «피부 톤» 레이어가 밑그림에 클리핑");
    expect(refusal([page("a", clipped)]).message).toContain("1페이지의 «피부 톤»");
  });

  it("다른 것이 가리키는 밑그림이면 그 밑그림을 알린다", () => {
    const pages = [page("a", [layer("sketch", { layerRole: "rough", name: "인물 콘티" }), layer("words", { type: "bubble", tailAnchorId: "sketch" })])];
    expect(refusal(pages).message).toContain("1페이지의 밑그림 «인물 콘티»");
  });

  it("전체 페이지 공통 요소에 있으면 그렇다고 알린다", () => {
    expect(refusal([page("a", [layer("line")])], clipped).message).toContain("전체 페이지 공통 요소의 «피부 톤»");
  });

  it("영어 화면에서는 영어로 알린다", () => {
    useI18n.setState({ lang: "en" });
    const { message, name } = refusal([page("a", clipped)]);
    expect(message.replace("피부 톤", "")).not.toMatch(/[가-힣]/u);
    expect(message).toContain("“피부 톤” on Page 1");
    expect(name).toBe("StudioPublicDraftProjectionError");
  });
});

describe("밑그림으로 보는 기준", () => {
  const groups = [{ id: "draft", name: "밑그림 (인쇄 제외)" }, { id: "draft-en", name: "Rough (not printed)" }, { id: "ink", name: "선화" }];
  const candidates = [
    layer("role", { layerRole: "rough" }), layer("board", { layerRole: "storyboard" }), layer("ink", { layerRole: "lineart" }),
    layer("folder", { groupId: "draft" }), layer("folder-en", { groupId: "draft-en" }), layer("kept", { groupId: "draft", layerRole: "lineart" }),
    layer("other", { groupId: "ink" }), layer("lost", { groupId: "none" }), layer("pose", { emeresSourceId: "pose-1" }), layer("plain"),
    layer("cut", { type: "frame", layerRole: "rough" }),
  ];

  it("편집기가 밑그림이라고 보는 것과 공개 원고에서 빼는 것이 같다", () => {
    const { pages } = buildStudioPublicDraftProjection({ pagesList: [{ id: "a", elements: candidates, groups }] }, "exclude");
    const drafts = candidates.filter((element) => isStudioDraftElement(element, groups)).map(({ id }) => id).sort();
    expect(drafts.length).toBeGreaterThan(3);
    expect(pages[0]?.excludedElementIds).toEqual(drafts);
  });
});
