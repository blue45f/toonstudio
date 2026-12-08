// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { useI18n } from "@/shared/lib/i18n";
import { deviceKey, records } from "../planning/__tests__/planning-device-database";
import { layoutScenarioPanels } from "../studio-scenario-layout";
import { planStudioScenarioProductionImport } from "../studio-cuttoon-edit/studio-host-wave2-ai-assist-helpers";
import { computeStudioScenarioDraftRelayout } from "../studio-cuttoon-edit/studio-host-canvas-element-helpers";
import { createStudioAiComicDirectorApiClient } from "./studio-ai-comic-director-api";
import { createStudioAiComicDirectorSession, studioAiComicDirectorStorageKey } from "./studio-ai-comic-director-session";
import { createEmptyStudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import { applyStudioComicCreationContextToScene } from "./studio-comic-creation-context";
import * as deviceDraft from "./studio-director-device-draft";
import { createStudioToonProductionHandoff } from "./studio-toon-production-board";
import { putStudioWorldPlace } from "./studio-world-places";
import { StudioAiComicDirectorPanel, type StudioAiComicDirectorPanelProps } from "./StudioAiComicDirectorPanel";

vi.mock("./studio-ai-comic-director-api", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-ai-comic-director-api")>(),
  createStudioAiComicDirectorApiClient: vi.fn(() => { throw Error("기기 전용 세션에 서버 API를 만들면 안 됩니다."); }),
}));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  useApp.setState({ userId: null });
  history.replaceState({}, "", "/studio/canvas");
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(createStudioAiComicDirectorApiClient).mockClear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function fixture(workId: string | null = null, actorId: string | null = null) {
  const initial = createStudioAiComicDirectorSession({ id: "compose-origin", workId, title: "보존할 제목", storyText: "원본 회차 대본" });
  const visualBible = putStudioWorldPlace(initial.visualBible, { id: "station", name: "별빛역", aliases: [], description: "왼쪽 청록 기둥", contextRules: ["동쪽에 시계"] });
  const scene = layoutScenarioPanels([], 800, 1080, [{ imagePrompt: "별빛역 입구의 하늘", dialogue: "하늘: 원문을 그대로!", sourceScript: { page: 2, panel: 3 } }]).panels[0];
  if (!scene) throw Error("시험용 컷을 만들지 못했습니다.");
  const enriched = applyStudioComicCreationContextToScene(scene, { visualBible });
  const session = { ...initial, visualBible, scenes: [enriched] };
  const key = deviceKey("studio-director-drafts", studioAiComicDirectorStorageKey(session.id));
  records.set(key, JSON.stringify(session));
  const handoff = createStudioToonProductionHandoff({ title: session.title, storyText: session.storyText, characterDescription: "하늘", scenes: session.scenes, deviceSession: { id: session.id, actorId } });
  const plan = planStudioScenarioProductionImport({ handoff, target: "new-page", elements: [], canvasH: 1080 });
  return { session, key, handoff, plan };
}

function panelProps(source: ReturnType<typeof fixture>): StudioAiComicDirectorPanelProps {
  return {
    open: true, onClose: vi.fn(), textConfigured: true, imageConfigured: true, deviceSession: source.plan.deviceSession,
    imageReferenceDocument: createEmptyStudioAiImageReferenceDocument(), imageReferenceAssetOptions: [],
    imageReferencesLoading: false, imageReferenceMissingCount: 0, onImageReferenceDocumentChange: vi.fn(),
    storyText: source.plan.storyText, onStoryTextChange: vi.fn(), sceneCountHint: undefined, onSceneCountHintChange: vi.fn(),
    applyTarget: "new-page", onApplyTargetChange: vi.fn(), busy: false, stageLabel: null, progress: null, error: null,
    preview: source.plan.items, textProvenance: null, onGenerate: vi.fn(), onGenerateImages: vi.fn(), onChangeScene: vi.fn(),
    onRemoveScene: vi.fn(), onRegenerateScene: vi.fn(), regeneratingIndex: null, onCancel: vi.fn(), onApply: vi.fn(() => true), onDiscard: vi.fn(),
  };
}

describe("기기 compose에서 legacy 편집기로 제작 기준 전달", () => {
  it("인계·가져오기·재배치가 세션 포인터와 장소·원본 번호·대사를 보존한다", () => {
    const source = fixture();
    const relayout = { ...source.plan, ...computeStudioScenarioDraftRelayout({ items: source.plan.items, target: "current-page", elements: [], canvasHeight: 1_400 }) };
    expect(source.handoff.deviceSession).toEqual({ id: source.session.id, actorId: null });
    expect(relayout.deviceSession).toBe(source.handoff.deviceSession);
    expect(relayout.items[0]).toMatchObject({ sourceScript: { page: 2, panel: 3 }, dialogue: "하늘: 원문을 그대로!", worldPlaceSnapshot: { placeId: "station" } });
    expect(relayout.items[0]?.imagePrompt).toContain("왼쪽 청록 기둥");
  });

  it("guest 기기 바이블을 복원해 그림 제작·적용을 허용하고 서버 승인은 열지 않는다", async () => {
    const source = fixture();
    const props = panelProps(source);
    render(<StudioAiComicDirectorPanel {...props} />);
    await waitFor(() => expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "사용할 장소" }).disabled).toBe(false));
    expect(screen.getByRole("option", { name: "별빛역" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "선택한 1컷 제작하기" }));
    expect(props.onGenerateImages).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /마감·추가/u }));
    fireEvent.click(screen.getByRole("button", { name: "현재 페이지에 적용" }));
    await waitFor(() => expect(props.onApply).toHaveBeenCalledOnce());
    expect(createStudioAiComicDirectorApiClient).not.toHaveBeenCalled();
    await act(async () => {});
    expect(JSON.parse(records.get(source.key) ?? "{}")).toMatchObject({ title: "보존할 제목", visualBible: { entries: [{ id: "station" }] } });
  });

  it("다른 actor의 포인터는 읽지 않고 장소 권한을 허용하지 않는다", async () => {
    const source = fixture(null, "actor-a");
    useApp.setState({ userId: "actor-b" });
    const read = vi.spyOn(deviceDraft, "readDirectorDeviceDraft");
    const props = panelProps(source);
    render(<StudioAiComicDirectorPanel {...props} />);
    await waitFor(() => expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "사용할 장소" }).disabled).toBe(false));
    expect(read.mock.calls.some(([id]) => id === source.session.id)).toBe(false);
    expect(screen.queryByRole("option", { name: "별빛역" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "선택한 1컷 제작하기" }));
    expect(props.onGenerateImages).not.toHaveBeenCalled();
    expect(createStudioAiComicDirectorApiClient).not.toHaveBeenCalled();
  });

  it("같은 포인터라도 작품 경로가 바뀌면 이전 바이블을 재사용하지 않는다", async () => {
    history.replaceState({}, "", "/studio/work/work-a/canvas");
    useApp.setState({ userId: "actor-a" });
    const source = fixture("work-a", "actor-a");
    const props = panelProps(source);
    const view = render(<StudioAiComicDirectorPanel {...props} />);
    await waitFor(() => expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "사용할 장소" }).disabled).toBe(false));
    expect(screen.getByRole("option", { name: "별빛역" })).toBeTruthy();
    history.replaceState({}, "", "/studio/work/work-b/canvas");
    view.rerender(<StudioAiComicDirectorPanel {...props} />);
    await screen.findByText(/검수 변경을 저장하지 못했어요/u);
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "사용할 장소" }).disabled).toBe(true);
    expect(screen.queryByRole("option", { name: "별빛역" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "선택한 1컷 제작하기" }));
    expect(props.onGenerateImages).not.toHaveBeenCalled();
    expect(JSON.parse(records.get(source.key) ?? "{}")).toMatchObject({ workId: "work-a", title: "보존할 제목" });
  });
});
