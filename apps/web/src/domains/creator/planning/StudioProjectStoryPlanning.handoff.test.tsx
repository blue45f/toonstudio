// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as authSession from "@/domains/auth/public/session/auth-session-state";

import { studioAutosaveKey } from "../studio-autosave";
import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { archiveStudioProjectDocument, createStudioProjectDocument, readStudioProjectDocuments } from "../project/project-document-store";
import { readStudioProjectLibrary } from "../project/project-library-store";
import { StudioProjectStoryPlanning } from "./StudioProjectStoryPlanning";
import { ensureStudioProjectPlanning, readStudioProjectPlanning, saveStudioEpisodePlan, studioPlanningStorageKey } from "./studio-planning-store";
import { StudioStorySeedPlanningHandoffBar, type StudioStorySeedPlanningHandoffBarProps } from "./StudioStorySeedPlanningHandoffBar";
import * as plotrDeviceStore from "./story-beats/story-beat-device-store";
import type { PlotrDocumentState } from "./story-beats/story-beat-types";
import { storyImageTrashRepository } from "./story-beats/story-image-trash-storage";
import type { StoryImageTrashListing } from "./story-beats/story-image-trash";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "../editorial-remix/lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "../editorial-remix/lenses/orthogonal-lenses";
import { buildThreeCutStoryboardSeedPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import { buildFreshIdeasStorySeedPayload } from "../editorial-remix/storyboard/story-seed-bridge";

vi.mock("@/platform/use-api-resource", () => ({ useApiResource: () => ({ data: null, loading: false, error: null }) }));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function fixture() {
  const result = createStudioProjectWithInitialDocument(localStorage, {
    title: "같은 원고로 잇는 단편", kind: "webtoon", createdAt: "2026-11-05T00:00:00.000Z",
  });
  const initial = ensureStudioProjectPlanning(localStorage, result.project.id);
  const plan = initial.plans[0];
  if (!plan) throw new Error("첫 회차 기획이 필요합니다.");
  saveStudioEpisodePlan(localStorage, result.project.id, {
    ...plan, synopsis: "저장된 줄거리", turningPoints: ["발견", "이름", "추적", "대면", "수선", "귀가"],
  });
  return { ...result, episodeId: plan.episodeId };
}

function Harness({ projectId }: { projectId: string }) {
  const location = useLocation();
  return <>
    <output aria-label="현재 경로">{location.pathname}{location.search}</output>
    <StudioProjectStoryPlanning projectId={projectId} view="episodes" />
  </>;
}

function open(projectId: string) {
  render(<MemoryRouter initialEntries={[`/studio/p/${projectId}/story?view=episodes`]}><Harness projectId={projectId} /></MemoryRouter>);
}

describe("회차 기획에서 기존 원고로 이어가기", () => {
  it("현재 입력을 저장하고 같은 작품·문서·회차를 열며 원고 복구본을 교체하지 않는다", async () => {
    const { project, document, episodeId } = fixture();
    const recoveryKey = studioAutosaveKey({ userId: "owner", workId: document.id });
    localStorage.setItem(recoveryKey, "기존 여섯 페이지의 복구 데이터");
    const documentsBefore = localStorage.getItem(`toonspectrum:studio-project-documents:v1:${encodeURIComponent(project.id)}`);
    open(project.id);
    await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "이동 직전 수정한 줄거리" } });
    fireEvent.click(screen.getByRole("link", { name: "이 회차 콘티 시작하기" }));
    await waitFor(() => expect(screen.getByLabelText("현재 경로").textContent).toContain(`/studio/p/${project.id}/d/${document.id}?`));
    const href = new URL(screen.getByLabelText("현재 경로").textContent ?? "", "https://example.test");
    expect(href.searchParams.get("episode")).toBe(episodeId);
    expect(href.searchParams.get("workspace")).toBe("comic");
    expect(readStudioProjectPlanning(localStorage, project.id)?.plans[0]?.synopsis).toBe("이동 직전 수정한 줄거리");
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
    expect(readStudioProjectDocuments(localStorage, project.id).documents).toHaveLength(1);
    expect(localStorage.getItem(recoveryKey)).toBe("기존 여섯 페이지의 복구 데이터");
    expect(localStorage.getItem(`toonspectrum:studio-project-documents:v1:${encodeURIComponent(project.id)}`)).toBe(documentsBefore);
  });

  it("기획 저장이 실패하면 이동을 막고 입력과 이전 저장본을 남긴다", async () => {
    const { project } = fixture();
    open(project.id);
    await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    fireEvent.change(screen.getByRole("textbox", { name: "줄거리" }), { target: { value: "아직 저장하지 못한 입력" } });
    const key = studioPlanningStorageKey(project.id);
    const before = localStorage.getItem(key);
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, targetKey: string, value: string) {
      if (targetKey === key) throw new DOMException("가득 참", "QuotaExceededError");
      originalSetItem.call(this, targetKey, value);
    });
    fireEvent.click(screen.getByRole("link", { name: "이 회차 콘티 시작하기" }));
    expect((await screen.findByRole("alert")).textContent).toContain("저장하지 못해 원고를 열지 않았어요");
    expect(screen.getByLabelText("현재 경로").textContent).toBe(`/studio/p/${project.id}/story?view=episodes`);
    expect(screen.getByDisplayValue("아직 저장하지 못한 입력")).toBeTruthy();
    expect(localStorage.getItem(key)).toBe(before);
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
  });

  it("여러 문서는 유효한 최근 원고가 있어도 명시 선택을 요구하고 선택한 원고만 연다", async () => {
    const { project, document } = fixture();
    const second = createStudioProjectDocument(localStorage, project.id, { title: "두 번째 원고", kind: "webtoon" });
    open(project.id);
    await screen.findByRole("combobox", { name: "콘티·작화 대상 원고" });
    expect(screen.queryByRole("link", { name: "이 회차 콘티 시작하기" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "콘티·작화 대상 원고" }), { target: { value: second.id } });
    const link = await screen.findByRole("link", { name: "이 회차 콘티 시작하기" });
    expect(link.getAttribute("href")).toContain(`/studio/p/${project.id}/d/${second.id}?`);
    expect(link.getAttribute("href")).not.toContain(`/d/${document.id}?`);
    fireEvent.click(link);
    await waitFor(() => expect(screen.getByLabelText("현재 경로").textContent).toContain(`/d/${second.id}?`));
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
  });

  it("선택한 원고가 보관되면 남은 단일 원고로 자동 전환하지 않는다", async () => {
    const { project, document } = fixture();
    const second = createStudioProjectDocument(localStorage, project.id, { title: "선택할 원고", kind: "webtoon" });
    open(project.id);
    const picker = await screen.findByRole("combobox", { name: "콘티·작화 대상 원고" });
    fireEvent.change(picker, { target: { value: second.id } });
    expect((await screen.findByRole("link", { name: "이 회차 콘티 시작하기" })).getAttribute("href")).toContain(`/d/${second.id}?`);
    act(() => { archiveStudioProjectDocument(localStorage, project.id, second.id, { target: window }); });
    await waitFor(() => expect(screen.queryByRole("link", { name: "이 회차 콘티 시작하기" })).toBeNull());
    expect(readStudioProjectDocuments(localStorage, project.id).documents.find((entry) => entry.id === document.id)?.status).toBe("active");
    expect(screen.getByLabelText("현재 경로").textContent).toBe(`/studio/p/${project.id}/story?view=episodes`);
  });
});

function handoffGate<Value>() {
  let resolve: (value: Value) => void = () => { throw new Error("인계 대기 fixture가 준비되지 않았어요."); };
  const promise = new Promise<Value>((accept) => { resolve = accept; }); return { promise, resolve };
}

function handoffProps(captureSourceAuthority: StudioStorySeedPlanningHandoffBarProps["captureSourceAuthority"]): StudioStorySeedPlanningHandoffBarProps {
  const projectId = "planning-action-authority";
  const bundle = ingestFreshIdeasSources([{ id: "authority-source", title: "원고 인계", kind: "article", content: "서연이 침수 도서관에서 편지의 진실을 찾는다." }]);
  const lens = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle))[0];
  if (!lens) throw new Error("인계 렌즈 fixture가 필요해요.");
  return { projectId, captureSourceAuthority, targetPlan: ensureStudioProjectPlanning(localStorage, projectId).plans[0],
    bibleCharacters: [], bibleLocations: [], storySeedNotice: buildFreshIdeasStorySeedPayload({ sourceTitle: "원고 인계", lens }),
    storyboardPacketNotice: buildThreeCutStoryboardSeedPacket({ lens, sourceTitle: "원고 인계" }),
    seedAppliedBannerKo: "기존 확인된 응답", activeBindingSource: "empty", activeCutCount: 0,
    onSavePlan: vi.fn(() => true), onReplacePlanningState: vi.fn(), onSetBannerMessage: vi.fn(), onEnqueueLivingSpecBatch: vi.fn(), onPlotrAtelierSynced: vi.fn() };
}

describe("원고 인계 handler의 읽기 권위", () => {
  it.each(["원고 읽기 거부", "렌더 전 계정 변경"])("%s 시 화면 버튼이 활성 상태여도 저장·큐·편집기 인계를 시작하지 않는다", async (boundary) => {
    let ownerId: string | null = null;
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    const capture = vi.fn(() => boundary === "원고 읽기 거부" ? null : () => true); const props = handoffProps(capture);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument"); const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    if (boundary === "렌더 전 계정 변경") ownerId = "another-owner";
    const write = vi.spyOn(Storage.prototype, "setItem");
    for (const id of ["story-planning-apply-fresh-ideas-seed-btn", "story-planning-enqueue-seed-living-spec-btn", "story-planning-send-seed-atelier-btn",
      "story-planning-apply-storyboard-packet-btn", "story-planning-enqueue-packet-living-spec-btn", "story-planning-send-packet-atelier-btn"]) {
      const button = screen.getByTestId<HTMLButtonElement>(id); expect(button.disabled).toBe(false); fireEvent.click(button);
    }
    expect(fireEvent.click(screen.getByTestId("story-planning-open-editor-handoff-link"))).toBe(false);
    expect(fireEvent.click(screen.getByTestId("story-planning-open-packet-editor-link"))).toBe(false);
    await act(async () => { await Promise.resolve(); });
    if (boundary === "원고 읽기 거부") expect(capture).toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled(); expect(save).not.toHaveBeenCalled(); expect(write).not.toHaveBeenCalled();
    for (const callback of [props.onSavePlan, props.onReplacePlanningState, props.onSetBannerMessage, props.onEnqueueLivingSpecBatch, props.onPlotrAtelierSynced]) expect(callback).not.toHaveBeenCalled();
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });

  it("인계 원본을 읽는 await 중 세대가 바뀌면 save를 시작하지 않고 새 명시적 요청만 현재 세대로 저장한다", async () => {
    let generation = 1;
    const props = handoffProps(() => { const expected = generation; return () => expected === generation; });
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate(props.projectId, "rofan");
    const delayed = handoffGate<PlotrDocumentState>();
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockImplementationOnce(() => delayed.promise).mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged").mockImplementation(async (document) => ({ savedToDevice: true, document }));
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(load).toHaveBeenCalledOnce()); generation += 1;
    await act(async () => { delayed.resolve(original); await delayed.promise; });
    expect(save).not.toHaveBeenCalled(); expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(props.onPlotrAtelierSynced).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce(); expect(save.mock.calls[0]?.[0].projectId).toBe(props.projectId);
  });

  it("허용된 저장의 늦은 완료는 재시도 뒤 새 원고 화면이나 성공 안내에 반영되지 않는다", async () => {
    let generation = 1;
    const props = handoffProps(() => { const expected = generation; return () => expected === generation; });
    const original = plotrDeviceStore.createPlotrDocumentFromTemplate(props.projectId, "rofan");
    const delayed = handoffGate<Awaited<ReturnType<typeof plotrDeviceStore.savePlotrDocumentIfUnchanged>>>();
    vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged").mockImplementation(() => delayed.promise);
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-seed-atelier-btn"));
    await waitFor(() => expect(save).toHaveBeenCalledOnce()); generation += 1;
    await act(async () => { delayed.resolve({ savedToDevice: true, document: original }); await delayed.promise; });
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });
});

const HANDOFF_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9kAAAAASUVORK5CYII=";
const ARCHIVED: StoryImageTrashListing = { entries: [], expiredCount: 0, cleanupPending: false };
function handoffOriginal(projectId: string): PlotrDocumentState {
  const document = plotrDeviceStore.createPlotrDocumentFromTemplate(projectId, "rofan");
  const cut = document.cuts[0]; if (!cut) throw new Error("원본 컷 fixture가 필요해요.");
  const image = { dataUrl: HANDOFF_PNG, width: 1, height: 1, model: "original-model", provider: "original-provider",
    prompt: "보존할 사용자의 프롬프트", inputFingerprint: "original-input", createdAtIso: "2026-12-09T00:00:00.000Z" };
  return { ...document, cuts: [{ ...cut, generatedImage: image, sourceImages: [image] }] };
}

describe("Fresh Ideas 원고 대체의 30일 보관 경계", () => {
  it.each(["seed", "packet"])("%s 인계는 실제 owner/project의 원본 보관과 최신 원고 재확인 뒤에만 저장한다", async (source) => {
    vi.spyOn(authSession, "getAuthUserId").mockReturnValue("archive-owner");
    const props = handoffProps(undefined); const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original);
    const archived = handoffGate<StoryImageTrashListing>();
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => archived.promise);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged").mockImplementation(async (document) => ({ savedToDevice: true, document }));
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId(`story-planning-send-${source}-atelier-btn`));
    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    expect(archive.mock.calls[0]?.[0]).toEqual({ ownerId: "archive-owner", projectId: props.projectId });
    expect(archive.mock.calls[0]?.[1]).toBe(original); expect(load).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    await act(async () => { archived.resolve(ARCHIVED); await archived.promise; });
    await waitFor(() => expect(props.onPlotrAtelierSynced).toHaveBeenCalledOnce());
    expect(load).toHaveBeenCalledTimes(2); expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0]?.[0]).toBe(archive.mock.calls[0]?.[2]);
    expect(JSON.stringify(original)).toBe(bytes); expect(props.onSetBannerMessage).toHaveBeenCalledOnce();
  });

  it.each([new DOMException("OPFS quota full", "QuotaExceededError"), { message: "다른 realm의 CAS 읽기 검증 실패" }])("보관 실패 %s는 원문 오류만 표시하고 기존 원고·성공 배너를 보존한다", async (cause) => {
    const props = handoffProps(undefined); const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockRejectedValue(cause);
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    expect((await screen.findByRole("alert")).textContent).toContain(cause.message);
    expect(archive).toHaveBeenCalledOnce(); expect(load).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(JSON.stringify(original)).toBe(bytes);
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });

  it("보관 중 같은 컷 수·원문의 다른 편집이 저장되면 최신 원고를 덮거나 성공을 표시하지 않는다", async () => {
    const props = handoffProps(undefined); const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original);
    let persisted = original; const archived = handoffGate<StoryImageTrashListing>();
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => archived.promise);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockImplementation(async () => persisted);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    persisted = { ...original, title: "보관 중 사용자가 저장한 최신 제목", artStyle: { ...original.artStyle, textureGrain: 0.3 } };
    const latestBytes = JSON.stringify(persisted);
    await act(async () => { archived.resolve(ARCHIVED); await archived.promise; });
    expect((await screen.findByRole("alert")).textContent).toContain("원고가 변경되어 인계를 중단");
    expect(load).toHaveBeenCalledTimes(2); expect(save).not.toHaveBeenCalled();
    expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled(); expect(props.onSetBannerMessage).not.toHaveBeenCalled();
    expect(JSON.stringify(original)).toBe(bytes); expect(JSON.stringify(persisted)).toBe(latestBytes);
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });

  it.each(["원고 재시도", "계정 변경", "동일 계정 재로그인"])("보관 await 중 %s가 일어나면 새 읽기·저장·성공 콜백을 시작하지 않는다", async (boundary) => {
    let ownerId = "original-owner"; let revision = 10; let generation = 1;
    vi.spyOn(authSession, "getAuthUserId").mockImplementation(() => ownerId);
    vi.spyOn(authSession, "getAuthSessionRevision").mockImplementation(() => revision);
    const props = handoffProps(() => { const expected = generation; return () => generation === expected; });
    const original = handoffOriginal(props.projectId); const bytes = JSON.stringify(original); const archived = handoffGate<StoryImageTrashListing>();
    const archive = vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockImplementation(() => archived.promise);
    const load = vi.spyOn(plotrDeviceStore, "loadPlotrDocument").mockResolvedValue(original);
    const save = vi.spyOn(plotrDeviceStore, "savePlotrDocumentIfUnchanged");
    render(<StudioStorySeedPlanningHandoffBar {...props} />);
    fireEvent.click(screen.getByTestId("story-planning-send-packet-atelier-btn"));
    await waitFor(() => expect(archive).toHaveBeenCalledOnce());
    // 인증 publication이나 React rerender보다 먼저 실제 읽기 함수를 바꾼다.
    if (boundary === "원고 재시도") generation += 1;
    else { revision += 1; if (boundary === "계정 변경") ownerId = "next-owner"; }
    await act(async () => { archived.resolve(ARCHIVED); await archived.promise; });
    expect(archive.mock.calls[0]?.[0]).toEqual({ ownerId: "original-owner", projectId: props.projectId });
    expect(load).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled(); expect(props.onPlotrAtelierSynced).not.toHaveBeenCalled();
    expect(props.onSetBannerMessage).not.toHaveBeenCalled(); expect(JSON.stringify(original)).toBe(bytes);
    expect(screen.getByTestId("story-planning-fresh-ideas-apply-notice").textContent).toBe("기존 확인된 응답");
  });
});
