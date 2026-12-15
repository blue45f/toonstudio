// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PersonalInferenceJob } from "../../ai/personal-inference-client";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { StoryDurableImageControls } from "./StoryDurableImageControls";
import { storyDurableClient } from "./story-durable-image-manager";
import type { StoryDurableReceipt } from "./story-durable-image-storage";
import type { StoryDurableResults } from "./story-durable-image-results";

const disk = vi.hoisted(() => new Map<string, string>());
vi.mock("../studio-planning-document-store", () => ({
  withPlanningDocument: async (_namespace: string, key: string, update: (store: { get: (name: string) => Promise<string | null>; set: (name: string, raw: string) => Promise<void> }, raw: string | null) => unknown) => update({
    get: async (name) => disk.get(name) ?? null,
    set: async (name, raw) => { disk.set(name, raw); },
  }, disk.get(key) ?? null),
}));
vi.mock("../../ai/personal-inference-client", async (load) => ({
  ...await load<typeof import("../../ai/personal-inference-client")>(),
  personalInferenceScope: () => "a".repeat(64),
}));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==";
const image: StoryCutImage = { dataUrl: PNG, width: 1, height: 1, model: "test-raster", prompt: "fixture", createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "test" };
function job(state: PersonalInferenceJob["state"]): PersonalInferenceJob {
  return { id: "b".repeat(32), mode: "storyboard-images", state, progress: state === "succeeded" ? 100 : 0, stage: state, error: null, artifacts: [] };
}
function results(receipt: StoryDurableReceipt): StoryDurableResults {
  return { images: new Map(receipt.targets.map((target) => [target.id, { ...image, provider: "personal-runtime", inputFingerprint: receipt.inputKey }])), files: {} };
}
function mount() {
  const renderedDocument = createPlotrDocumentFromTemplate("current-project", "rofan");
  let authoritative = renderedDocument;
  const onChange = vi.fn((next: PlotrDocumentState) => { authoritative = next; return true; });
  render(<StoryDurableImageControls document={renderedDocument} onChange={onChange} readCurrent={() => authoritative} />);
  fireEvent.click(screen.getByText("백그라운드 이미지 생성 · Creator Runtime"));
  return { renderedDocument, onChange, read: () => authoritative, replace: (next: PlotrDocumentState) => { authoritative = next; } };
}
async function submitAndRefresh() {
  const submit = screen.getByRole("button", { name: /빈 컷 .*서버에 맡기기/u });
  await waitFor(() => expect(submit.hasAttribute("disabled")).toBe(false));
  fireEvent.click(submit);
  const refresh = await screen.findByRole("button", { name: "서버 기록 확인" });
  await waitFor(() => expect(refresh.hasAttribute("disabled")).toBe(false));
  fireEvent.click(refresh);
  const apply = await screen.findByRole("button", { name: "검증 후 원고에 반영" });
  await waitFor(() => expect(apply.hasAttribute("disabled")).toBe(false));
  return apply;
}
beforeEach(() => {
  disk.clear(); localStorage.clear(); sessionStorage.clear();
  vi.spyOn(storyDurableClient, "capabilities").mockResolvedValue({ enabled: true, engines: { "storyboard-images": { configured: true, model: "test", validation: "fixture only" } } });
  vi.spyOn(storyDurableClient, "upload").mockResolvedValue("c".repeat(32));
  vi.spyOn(storyDurableClient, "submit").mockResolvedValue(job("queued"));
  vi.spyOn(storyDurableClient, "lookup").mockResolvedValue(job("succeeded"));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("서버 결과 반영과 원고의 최신 권위 값", () => {
  it("권위 원고는 바뀌었지만 React props가 이전인 동안 도착한 결과는 최신 대본을 덮지 않는다", async () => {
    let release: (value: StoryDurableResults) => void = () => {};
    const pending = new Promise<StoryDurableResults>((resolve) => { release = resolve; });
    const resultRequest = vi.spyOn(storyDurableClient, "results").mockReturnValue(pending);
    const fixture = mount();
    fireEvent.click(await submitAndRefresh());
    await waitFor(() => expect(resultRequest).toHaveBeenCalledOnce());
    const latest = { ...fixture.renderedDocument, rawScript: fixture.renderedDocument.rawScript + "\n방금 커밋한 새 대본" };
    fixture.replace(latest); // 제품 commit의 ref 갱신을 재현하고 화면 props는 의도적으로 재렌더하지 않는다.
    await act(async () => { release(results(resultRequest.mock.calls[0][0])); });
    await waitFor(() => expect(screen.getByRole("button", { name: "기기 기록 다시 읽기" }).hasAttribute("disabled")).toBe(false));
    expect(fixture.onChange).not.toHaveBeenCalled();
    expect(fixture.read()).toBe(latest);
    expect(screen.getByRole("alert").textContent).toContain("원고가 바뀌었어요");
    expect(screen.getByRole("button", { name: "결과 원본 ZIP" }).hasAttribute("disabled")).toBe(false);
  });

  it("입력이 같으면 최신 저장 시각과 대본을 보존하고 생성된 이미지만 반영한다", async () => {
    let release: (value: StoryDurableResults) => void = () => {};
    const pending = new Promise<StoryDurableResults>((resolve) => { release = resolve; });
    const resultRequest = vi.spyOn(storyDurableClient, "results").mockReturnValue(pending);
    const fixture = mount();
    fireEvent.click(await submitAndRefresh());
    await waitFor(() => expect(resultRequest).toHaveBeenCalledOnce());
    // 저장 시각은 생성 입력에 포함되지 않지만 최신 원고의 메타데이터로 보존해야 한다.
    const updatedAtIso = fixture.renderedDocument.updatedAtIso === "2026-12-09T10:00:00.000Z" ? "2026-12-09T11:00:00.000Z" : "2026-12-09T10:00:00.000Z";
    fixture.replace({ ...fixture.renderedDocument, updatedAtIso });
    await act(async () => { release(results(resultRequest.mock.calls[0][0])); });
    await waitFor(() => expect(fixture.onChange).toHaveBeenCalledOnce());
    expect(fixture.read().rawScript).toBe(fixture.renderedDocument.rawScript);
    expect(fixture.read().updatedAtIso).toBe(updatedAtIso);
    expect(fixture.read().cuts.every((cut) => cut.generatedImage?.provider === "personal-runtime")).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "기기 기록 다시 읽기" }).hasAttribute("disabled")).toBe(false));
  });

  it("화면 재렌더 전 권위 프로젝트가 바뀌면 늦은 이미지를 다른 원고에 적용하지 않는다", async () => {
    let release: (value: StoryDurableResults) => void = () => {};
    const pending = new Promise<StoryDurableResults>((resolve) => { release = resolve; });
    const resultRequest = vi.spyOn(storyDurableClient, "results").mockReturnValue(pending);
    const fixture = mount();
    fireEvent.click(await submitAndRefresh());
    await waitFor(() => expect(resultRequest).toHaveBeenCalledOnce());
    const nextProject = { ...fixture.renderedDocument, projectId: "other-project", rawScript: "다른 작품의 원고" };
    fixture.replace(nextProject);
    await act(async () => { release(results(resultRequest.mock.calls[0][0])); });
    expect(fixture.onChange).not.toHaveBeenCalled();
    expect(fixture.read()).toBe(nextProject);
  });
});
