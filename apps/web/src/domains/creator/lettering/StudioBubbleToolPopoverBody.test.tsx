import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StudioBubbleToolPopoverBody } from "./StudioBubbleToolPopoverBody";

import type { StudioToolBeltContentProps } from "../StudioToolBeltContent";

function containsNestedButton(html: string): boolean {
  return /<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<button\b/.test(html);
}

function toolBelt(dialogueScript = ""): StudioToolBeltContentProps {
  const activePage: StudioToolBeltContentProps["activePage"] = {
    id: "bubble-library-page", elements: [], bg: "white", bgGrad: null, canvasH: 1200,
  };
  return {
    activePage,
    elements: activePage.elements,
    selected: null,
    activeSurfaceReviewLocked: false,
    pageEditLocked: false,
    collaborationDocumentLocked: false,
    dialogueScript,
    setDialogueBatchOpen: vi.fn(),
    setDialogueScript: vi.fn(),
    setDialogueTranslateOpen: vi.fn(),
    setMenu: vi.fn(),
    stableHandlers: {
      addBubble: vi.fn(),
      addShapedBubble: vi.fn(() => true),
      addCatalogElement: vi.fn(() => true),
      addDialogueBubbles: vi.fn(),
      openFeatureTutorial: vi.fn(),
    },
  } as unknown as StudioToolBeltContentProps;
}

describe("StudioBubbleToolPopoverBody library", () => {
  it("renders a searchable, touch-sized, non-nested bubble catalog", () => {
    const html = renderToStaticMarkup(
      <StudioBubbleToolPopoverBody toolBelt={toolBelt()} />,
    );

    expect(html).toContain('data-studio-bubble-library="true"');
    expect(html).toContain('data-studio-bubble-library-search="true"');
    expect(html).toContain('aria-keyshortcuts="/"');
    expect(html).toContain('data-studio-bubble-favorites-filter="true"');
    expect(html).toContain('role="list"');
    expect(html).not.toContain('role="menu"');
    expect(html.match(/data-studio-bubble-variant=/g)).toHaveLength(16);
    expect(html.match(/data-studio-bubble-favorite=/g)).toHaveLength(16);
    expect(html).toContain('data-studio-parametric-emotion-bubble="true"');
    expect(html).toContain("감정 말풍선 만들기");
    expect(html).toContain("min-h-11");
    expect(containsNestedButton(html)).toBe(false);
  });

  it("surfaces the existing local emotion matcher in the production insertion flow", () => {
    const html = renderToStaticMarkup(
      <StudioBubbleToolPopoverBody
        toolBelt={toolBelt("지영: 쉿, 이건 우리 둘만의 비밀이야...")}
      />,
    );

    expect(html).toContain('data-studio-bubble-recommendation="whisper"');
    expect(html).toContain("기기 안에서 분석");
    expect(html).toContain("추천 넣기");
  });

  it("현재 수정할 수 있는 컷을 골랐을 때만 컷 대사 배치가 표시된다", () => {
    const frame = { id: "two", type: "frame" as const, x: 24, y: 680, width: 600, height: 600 };
    const render = (selected: StudioToolBeltContentProps["selected"], text = "") =>
      renderToStaticMarkup(<StudioBubbleToolPopoverBody toolBelt={{ ...toolBelt(text), selected }} />);
    const action = /<button\b([^>]*?)>선택한 컷에 대사 넣기<\/button>/u;
    expect(render(null)).not.toMatch(action);
    expect(render({ ...frame, locked: true })).not.toMatch(action);
    expect(render({ ...frame, hidden: true })).not.toMatch(action);
    expect(render(frame).match(action)?.[1]).toContain("disabled");
    expect(render(frame, "나: 안녕").match(action)?.[1]).not.toContain('disabled=""');
  });
});
