// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoryLipSyncControls } from "./StoryLipSyncControls";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { IncomingGeneratedVideo } from "../../generative/GeneratedClipEditor";
import type { LipSyncRaster } from "../../animation/lip-sync-model";

const state = vi.hoisted(() => ({ owner: "original-owner", revision: 1, listeners: new Set<() => void>(), callbacks: [] as ((value: IncomingGeneratedVideo) => void)[], images: [] as (LipSyncRaster | null)[] }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => state.owner, getAuthSessionRevision: () => state.revision, listeners: state.listeners }));
vi.mock("../../animation/StudioAudioLipSyncPanel", () => ({ StudioAudioLipSyncPanel: ({ initialImage, onGenerated }: { initialImage: LipSyncRaster | null; onGenerated: (value: IncomingGeneratedVideo) => void }) => {
  state.callbacks.push(onGenerated); state.images.push(initialImage); return <p>{initialImage ? "실제 컷 원본 선택" : "직접 첨부 선택"}</p>;
} }));
vi.mock("../../generative/GeneratedClipEditor", () => ({ GeneratedClipEditor: ({ scope, incoming }: { scope: { ownerId: string; projectId: string }; incoming: IncomingGeneratedVideo }) => <output aria-label="프로젝트 영상 연결">{scope.ownerId}:{scope.projectId}:{incoming.name}</output> }));
beforeEach(() => { state.owner = "original-owner"; state.revision = 1; state.callbacks.length = 0; state.images.length = 0; });
afterEach(() => { cleanup(); state.listeners.clear(); });
const generated = () => ({ id: "verified-original", name: "완료원본.webm", blob: new Blob(["verified-original"], { type: "video/webm" }) });
const callback = () => { const value = state.callbacks.at(-1); if (!value) throw new Error("립싱크 연결 callback이 없습니다."); return value; };
describe("콘티에서 립싱크 편집기로 연결", () => {
  it("초기 첫 컷과 사용자가 선택한 직접 업로드를 구별한다", async () => {
    const document = createPlotrDocumentFromTemplate("lip-sync-project", "rofan"); const cut = document.cuts[0]; if (!cut) throw new Error("fixture");
    const image = { dataUrl: "original", width: 1, height: 1, model: "test", prompt: "test", inputFingerprint: "test", createdAtIso: "2026-12-09T00:00:00.000Z" };
    render(<StoryLipSyncControls document={{ ...document, cuts: [{ ...cut, generatedImage: image }] }} />);
    fireEvent.click(screen.getByRole("button", { name: "2D 립싱크 편집 열기" })); expect(await screen.findByText("실제 컷 원본 선택")).toBeTruthy();
    expect(state.images.at(-1)).toMatchObject({ dataUrl: image.dataUrl, provenance: { schemaVersion: 1, origin: "ai-generated", model: "test" } });
    fireEvent.change(screen.getByLabelText("립싱크 기준 컷"), { target: { value: "" } }); expect(await screen.findByText("직접 첨부 선택")).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>("립싱크 기준 컷").value).toBe("");
    expect(state.images.at(-1)).toBeNull(); expect(image).not.toHaveProperty("provenance");
  });
  it("검증한 완료 원본을 같은 계정·작품의 지속 영상 편집기로 넘긴다", async () => {
    const document = createPlotrDocumentFromTemplate("original-project", "rofan");
    render(<StoryLipSyncControls document={document} />);
    fireEvent.click(screen.getByRole("button", { name: "2D 립싱크 편집 열기" })); await screen.findByText("직접 첨부 선택");
    act(() => callback()(generated()));
    expect((await screen.findByLabelText("프로젝트 영상 연결")).textContent).toBe("original-owner:original-project:완료원본.webm");
  });
  it("프로젝트 전환 뒤 도착한 이전 완료 응답을 새 편집기에 넣지 않는다", async () => {
    const original = createPlotrDocumentFromTemplate("original-project", "rofan");
    const view = render(<StoryLipSyncControls document={original} />);
    fireEvent.click(screen.getByRole("button", { name: "2D 립싱크 편집 열기" })); await screen.findByText("직접 첨부 선택");
    const previous = callback(); view.rerender(<StoryLipSyncControls document={{ ...original, projectId: "other-project" }} />);
    act(() => previous(generated())); expect(screen.queryByLabelText("프로젝트 영상 연결")).toBeNull();
    act(() => callback()(generated()));
    expect((await screen.findByLabelText("프로젝트 영상 연결")).textContent).toBe("original-owner:other-project:완료원본.webm");
  });
  it("렌더 전 계정 변경·같은 계정 재로그인·읽기 전용에서 이전 완료 응답을 거부한다", async () => {
    const document = createPlotrDocumentFromTemplate("original-project", "rofan");
    const view = render(<StoryLipSyncControls document={document} />);
    fireEvent.click(screen.getByRole("button", { name: "2D 립싱크 편집 열기" })); await screen.findByText("직접 첨부 선택");
    const previous = callback(); state.owner = "other-owner"; state.revision++;
    act(() => previous(generated())); expect(screen.queryByLabelText("프로젝트 영상 연결")).toBeNull();
    state.owner = "original-owner"; state.revision++; act(() => { for (const listener of state.listeners) listener(); previous(generated()); });
    expect(screen.queryByLabelText("프로젝트 영상 연결")).toBeNull();
    const beforeReadOnly = callback(); view.rerender(<StoryLipSyncControls document={document} readOnly />);
    act(() => beforeReadOnly(generated())); expect(screen.queryByLabelText("프로젝트 영상 연결")).toBeNull();
  });
});
