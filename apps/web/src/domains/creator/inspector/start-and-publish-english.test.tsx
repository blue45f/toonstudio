// @vitest-environment jsdom

/** 영어 화면에서 아무것도 고르지 않았을 때의 시작 안내, 작품 정보, 페이지 색보정, 레퍼런스 카드에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { DEFAULT_PAGE_GRADE, PAGE_GRADE_PRESETS } from "../project/page-grade";
import {
  STUDIO_WORK_DESCRIPTION_MAX_LENGTH,
  STUDIO_WORK_TAG_MAX_COUNT,
  STUDIO_WORK_TAG_MAX_LENGTH,
  STUDIO_WORK_TITLE_MAX_LENGTH,
} from "../project/work-metadata";
import { StudioPageGradePanel } from "../project/StudioPageGradePanel";
import { StudioInspectorEmptyCoachSection } from "../StudioInspectorEmptyCoachSection";
import {
  StudioInspectorBrushCatalogButton,
  StudioInspectorEmptySelection,
  StudioInspectorPageGradeSurface,
  StudioInspectorPublishPanel,
} from "../StudioInspectorUtilityPanels";
import { StudioReferenceCanvasCard } from "../workspace/StudioReferenceCanvasCard";

import type { ComponentProps } from "react";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

type PublishProps = ComponentProps<typeof StudioInspectorPublishPanel>;

const publish = (values: Partial<PublishProps>) => <StudioInspectorPublishPanel
  active autoFocusTitle={false} description="A quiet story" pendingSaveIntent={null} readOnly={false} saving={false} tags="romance" title="My comic" titleInputRef={createRef()}
  onContinuePendingSave={vi.fn()} onDescriptionChange={vi.fn()} onTagsChange={vi.fn()} onTitleChange={vi.fn()} {...values}
/>;

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 시작 안내와 원고 정보", () => {
  it("시작 안내와 그 단추가 알리는 말이 영어다", () => {
    const announceDrawingShortcut = vi.fn();
    const model = {
      inspectorContentMode: "empty", unselectedImageToolsVisible: false, startDockExpanded: false, inspectorLayout: {}, activateCanvasTool: vi.fn(), setEyedropperActive: vi.fn(),
      announceDrawingShortcut, setUnselectedImageToolsVisible: vi.fn(), changeInspectorLayout: vi.fn(), openFeatureTutorial: vi.fn(),
    } as unknown as StudioInspectorAsideModel;
    const { container } = render(<><StudioInspectorEmptyCoachSection model={model} /><StudioInspectorEmptySelection visible /><StudioInspectorBrushCatalogButton onOpen={vi.fn()} /></>);
    fireEvent.click(screen.getByRole("button", { name: "Draw with the pen" }));
    expect(announceDrawingShortcut).toHaveBeenCalledWith("Pen · draw right on the canvas");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("작품 정보의 길이 안내와 이어서 저장하기가 영어다", () => {
    const long = (length: number) => "a".repeat(length + 1);
    const { container } = render(<>
      {publish({})}
      {publish({ pendingSaveIntent: "draft", title: "" })}
      {publish({ pendingSaveIntent: "published", title: long(STUDIO_WORK_TITLE_MAX_LENGTH), description: long(STUDIO_WORK_DESCRIPTION_MAX_LENGTH), tags: long(STUDIO_WORK_TAG_MAX_LENGTH) })}
      {publish({ tags: Array.from({ length: STUDIO_WORK_TAG_MAX_COUNT + 1 }, (_, i) => `tag${i}`).join(", ") })}
      {publish({ saving: true, pendingSaveIntent: "draft" })}
    </>);
    expect(screen.getByRole("button", { name: "Continue publishing" })).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("페이지 색보정은 접었을 때와 펼쳤을 때 모두 영어다", async () => {
    const grade = { ...DEFAULT_PAGE_GRADE, sepia: 0.4 };
    const surface = (expanded: boolean, gradeActive: boolean) => <StudioInspectorPageGradeSurface
      active expanded={expanded} grade={grade} gradeActive={gradeActive} gate={{ disabled: false } as never} onApplyPreset={vi.fn()} onExpandedChange={vi.fn()} onPatch={vi.fn()} onReset={vi.fn()}
    />;
    const { container } = render(<>{surface(true, true)}{surface(false, true)}{surface(false, false)}<StudioPageGradePanel grade={grade} onPatch={vi.fn()} onApplyPreset={vi.fn()} onReset={vi.fn()} /></>);
    await waitFor(() => expect(screen.getAllByText("Flashback")).toHaveLength(2), { timeout: 10_000 });
    expect(PAGE_GRADE_PRESETS.length).toBeGreaterThan(8);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("레퍼런스 카드는 비었을 때·연결됐을 때·열렸을 때 모두 영어다", () => {
    const { container } = render(<>
      <StudioReferenceCanvasCard />
      <StudioReferenceCanvasCard itemCount={3} onOpenCanvas={vi.fn()} onOpenWindow={vi.fn()} />
      <StudioReferenceCanvasCard open />
    </>);
    expect(screen.getByText("3 linked")).toBeTruthy();
    // 접힌 스탬프 목록은 따로 옮긴다.
    container.querySelectorAll("details > div").forEach((stamps) => stamps.remove());
    expect(hangulOnScreen(container)).toEqual([]);
  });
});
