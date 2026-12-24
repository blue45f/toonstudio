import { expect, it, vi } from "vitest";
import { TEMPLATES } from "../assets/studio-page-templates";
import { exportPageToSvg } from "../export/studio-svg-export";
import { listStudioCollageLayouts, materializeStudioCollage } from "../workspace/collage";
import { useStudioTemplateLayout, type StudioTemplateBackgroundControllerOptions } from "./studio-template-layout-controller";

it.each([true, false])("페이지 템플릿의 컷·치수·배경을 한 번에 적용하며 저장 거절 시 화면 선택을 유지한다 (%s)", async accepted => {
  let serial = 0;
  const options: StudioTemplateBackgroundControllerOptions = {
    elements: [], canvasH: 1080, canvasW: 720, panelGutter: 12, dialogueScript: "",
    uid: () => String(++serial), setMenu: vi.fn(), setCanvasH: vi.fn(),
    setBg: vi.fn(), setBgGrad: vi.fn(), setCurrentTemplate: vi.fn(),
    commit: vi.fn(() => accepted), undo: vi.fn(), setSelectedId: vi.fn(),
    setError: vi.fn(), announceDrawingShortcut: vi.fn(), comipoActionBusyRef: { current: false },
    captureDeferredComipoAction: vi.fn(), canApplyDeferredComipoAction: () => true,
    markStudioDocumentChanged: () => true,
  };
  const template = TEMPLATES.find(preset => preset.id === "webtoon2")!;
  await useStudioTemplateLayout(options).applyTemplate(template);
  expect(options.commit).toHaveBeenCalledExactlyOnceWith(
    [expect.objectContaining({ type: "frame" }), expect.objectContaining({ type: "frame" })],
    { canvasH: 1280, bg: "#ffffff", bgGrad: null },
  );
  expect(options.setCanvasH).not.toHaveBeenCalled();
  expect(options.setBg).not.toHaveBeenCalled();
  expect(options.setBgGrad).not.toHaveBeenCalled();
  expect(options.setCurrentTemplate).toHaveBeenCalledTimes(accepted ? 1 : 0);
  expect(options.announceDrawingShortcut).toHaveBeenCalledTimes(accepted ? 1 : 0);
});

it("콜라주의 칸 색은 컷의 배경 그림이 아니라 배경색으로 들어간다", async () => {
  let serial = 0;
  const commit = vi.fn<StudioTemplateBackgroundControllerOptions["commit"]>(() => true);
  const options: StudioTemplateBackgroundControllerOptions = {
    elements: [], canvasH: 1080, canvasW: 720, panelGutter: 12, dialogueScript: "",
    uid: () => String(++serial), setMenu: vi.fn(), setCanvasH: vi.fn(),
    setBg: vi.fn(), setBgGrad: vi.fn(), setCurrentTemplate: vi.fn(),
    commit, undo: vi.fn(), setSelectedId: vi.fn(),
    setError: vi.fn(), announceDrawingShortcut: vi.fn(), comipoActionBusyRef: { current: false },
    captureDeferredComipoAction: vi.fn(), canApplyDeferredComipoAction: () => true,
    markStudioDocumentChanged: () => true,
  };
  const { frames, groupId } = materializeStudioCollage(listStudioCollageLayouts("all")[0]!, {
    canvasW: 720, canvasH: 1080, gap: 12, padding: 12, borderWidth: 3, borderColor: "#16100c", cellBg: "#ffe4e6",
  });
  await useStudioTemplateLayout(options).applyCollage({ canvasH: 1080, canvasBg: "#ffffff", frames, groupId, imagePlacements: [], replaceExisting: false });
  const elements = commit.mock.calls[0]![0].filter((element) => element.type === "frame");
  expect(elements).toHaveLength(frames.length);
  for (const { bgColor, bg } of elements) expect({ bgColor, bg }).toEqual({ bgColor: "#ffe4e6", bg: undefined });
  // 색을 그림 주소로 적으면 내보낼 때 «외부 주소라 담기지 않았어요»라고 잘못 알린다.
  const { svg, skipped } = exportPageToSvg({ width: 720, height: 1080, elements, bg: "#ffffff" });
  expect(skipped).toEqual([]);
  expect(svg).not.toContain("<image");
});
