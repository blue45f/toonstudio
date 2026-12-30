// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createGeneratedVideoProviderRepository, type GeneratedVideoProviderRepository } from "../generative/generated-video-provider-store";
import { generatedVideoProviderInput, type GeneratedVideoProviderInput } from "../generative/generated-video-provider";
import ComicMedia from "./ComicMedia";

const client = vi.hoisted(() => ({
  apiKey: "fixture-key-only", authCurrent: true,
  repository: vi.fn<() => GeneratedVideoProviderRepository>(),
  submit: vi.fn<(input: GeneratedVideoProviderInput) => Promise<string>>(),
  poll: vi.fn(), cancel: vi.fn(), download: vi.fn(),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("../ai/studio-comic-auth-scope", () => ({
  captureStudioComicAuthScope: () => ({ userId: "writer" }),
  studioComicAuthScopeIsCurrent: () => client.authCurrent,
}));
vi.mock("../ai/studio-lora-fal", () => ({
  loadStudioFalApiKey: () => client.apiKey, STUDIO_FAL_KEY_CHANGED_EVENT: "fixture-key-change",
}));
vi.mock("../generative/creative-tools/CreativeJobHistory", () => ({ CreativeJobHistory: () => null }));
vi.mock("../generative/creative-tools/CreativeToolComposer", () => ({
  CreativeToolComposer: ({ initialReference }: { initialReference?: { role: string } }) => <p>{initialReference?.role}</p>,
}));
vi.mock("../generative/creative-tools/creative-job-manager", () => ({
  createCreativeJobManager: () => null,
}));
vi.mock("../generative/generated-video-provider", async (importOriginal) => ({
  ...await importOriginal<typeof import("../generative/generated-video-provider")>(),
  submitGeneratedVideoProvider: client.submit, pollGeneratedVideoProvider: client.poll,
  cancelGeneratedVideoProvider: client.cancel, downloadGeneratedVideoProvider: client.download,
}));
async function unlocked<T>(_key: string, task: () => Promise<T>) { return task(); }
vi.mock("../generative/generated-video-provider-manager", async (importOriginal) => {
  const real = await importOriginal<typeof import("../generative/generated-video-provider-manager")>();
  return {
    ...real,
    createGeneratedVideoProviderManager: (options: Parameters<typeof real.createGeneratedVideoProviderManager>[0]) =>
      real.createGeneratedVideoProviderManager({
        ...options, repository: client.repository(), withSubmissionLock: unlocked,
        probe: async () => ({ durationSec: 5, width: 320, height: 180, mimeType: "video/webm" as const }),
      }),
  };
});

const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const source = { id: "cut", dataUrl: image, width: 180, height: 320 };
const entries = new Map<string, string>();
const generate = () => screen.getByRole("button", { name: "5초 영상 생성" });
const consent = () => screen.getByRole("checkbox", { name: /fal에 전송/ });
const getButton = (name: string) => screen.getByRole("button", { name });
function panel(projectId = "manuscript", picture: typeof source | null = source, disabled = false) {
  return <StrictMode><Suspense fallback="불러오는 중">
    <ComicMedia mode="video" ownerId="writer" projectId={projectId} source={picture} disabled={disabled} onImage={() => undefined} />
  </Suspense></StrictMode>;
}

beforeEach(() => {
  entries.clear();
  window.localStorage.clear();
  const kv = {
    get: async (key: string) => entries.get(key) ?? null,
    set: async (key: string, value: string) => { entries.set(key, value); },
    delete: async (key: string) => { entries.delete(key); },
  };
  const assets = createStudioOpfsAssetStore({ fs: createStudioOpfsMemoryFileSystem() });
  client.repository.mockReturnValue(createGeneratedVideoProviderRepository({
    acquireMetadata: async () => kv, acquireAssets: async () => assets,
  }));
  client.apiKey = "fixture-key-only"; client.authCurrent = true;
  client.submit.mockReset().mockResolvedValue("request-one");
  client.poll.mockReset().mockResolvedValue("queued");
  client.cancel.mockReset().mockResolvedValue("cancelled");
  client.download.mockReset().mockResolvedValue(new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4])], { type: "video/webm" }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("한 컷으로 5초 영상 만들기", () => {
  it("입력과 비용을 확인한 클릭 한 번만 접수하며 기존 시작·끝 프레임 모드를 유지한다", async () => {
    render(panel());
    await screen.findByText("저장된 영상이 없습니다.");
    expect(generate().hasAttribute("disabled")).toBe(true);
    fireEvent.click(consent());
    fireEvent.click(getButton("시네마틱"));
    expect(generate().hasAttribute("disabled")).toBe(true);
    fireEvent.click(consent());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "seedance" } });
    expect(generate().hasAttribute("disabled")).toBe(true);
    fireEvent.click(consent());
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "천천히 이동" } });
    expect(generate().hasAttribute("disabled")).toBe(true);
    fireEvent.click(consent());
    expect(client.submit).not.toHaveBeenCalled();
    fireEvent.click(generate()); fireEvent.click(generate());
    await screen.findByText(/request-one/);
    expect(client.submit).toHaveBeenCalledTimes(1);
    const input = client.submit.mock.calls[0]?.[0];
    if (!input) throw new Error("입력 누락");
    expect(generatedVideoProviderInput(input)).toEqual({
      prompt: "천천히 이동", image_url: image, duration: "5", aspect_ratio: "9:16",
      resolution: "720p", codec: "H264", bitrate_mode: "standard", generate_audio: false,
    });
    expect([...entries.values()].join("")).not.toContain(client.apiKey);
    fireEvent.click(getButton("시작·끝 프레임 또는 참조"));
    expect(screen.getByText("first-frame")).toBeTruthy();
    fireEvent.click(getButton("한 컷으로 5초 영상"));
    await screen.findByText(/request-one/);
    expect(consent().hasAttribute("disabled")).toBe(true);
    fireEvent.click(getButton("공급자에 취소 요청"));
    await screen.findByText(/취소 완료/);
    expect(client.cancel).toHaveBeenCalledTimes(1);
    expect(client.submit).toHaveBeenCalledTimes(1);
  });

  it("접수 응답을 잃어도 재접수 없이 ID로 복구하고 원본 재생·다운로드와 중복 방지를 제공한다", async () => {
    const revoke = vi.fn();
    class PreviewURL extends URL {
      static override createObjectURL() { return "blob:comic-preview"; }
      static override revokeObjectURL = revoke;
    }
    vi.stubGlobal("URL", PreviewURL);
    client.submit.mockRejectedValueOnce(new Error("응답 유실"));
    const view = render(panel());
    await screen.findByText("저장된 영상이 없습니다.");
    fireEvent.click(consent()); fireEvent.click(generate());
    await screen.findByText(/접수 확인 필요/);
    const input = client.submit.mock.calls[0]?.[0];
    if (!input) throw new Error("입력 누락");
    expect(generatedVideoProviderInput(input)).toMatchObject({ start_image_url: image, duration: "5", generate_audio: false });
    view.rerender(panel("other"));
    await screen.findByText("저장된 영상이 없습니다.");
    expect(screen.queryByText(/접수 확인 필요/)).toBeNull();
    view.rerender(panel());
    const recovery = await screen.findByLabelText("복구할 요청 ID");
    fireEvent.change(recovery, { target: { value: "restored" } });
    fireEvent.click(getButton("요청 ID로 복구"));
    await screen.findByText(/restored/);
    client.poll.mockResolvedValue("completed");
    fireEvent.click(getButton("상태 조회"));
    fireEvent.click(await screen.findByRole("button", { name: "영상을 보고 내려받기" }));
    const link = await screen.findByRole("link", { name: "영상 원본 다운로드" });
    expect(link.getAttribute("href")).toBe("blob:comic-preview");
    expect(link.getAttribute("download")).toMatch(/\.webm$/u);
    expect(screen.getByLabelText("생성한 영상").getAttribute("src")).toBe("blob:comic-preview");
    fireEvent.click(consent()); fireEvent.click(generate());
    await screen.findByText(/같은 입력의 영상 작업/);
    expect(client.submit).toHaveBeenCalledTimes(1);
    client.apiKey = "other-fixture-key";
    view.rerender(panel());
    await screen.findByText("저장된 영상이 없습니다.");
    expect(revoke).toHaveBeenCalledWith("blob:comic-preview");
  });

  it("검증한 영상에서만 대표를 바꾸며 별도 클릭으로 원본 파일만 공유하고 다른 계정은 차단한다", async () => {
    class PreviewURL extends URL {
      static override createObjectURL() { return "blob:comic-preview"; }
      static override revokeObjectURL = vi.fn();
    }
    vi.stubGlobal("URL", PreviewURL);
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockRejectedValueOnce(new DOMException("", "AbortError"));
    const canShare = vi.fn(() => true);
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { share, canShare }));
    const view = render(panel());
    await screen.findByText("저장된 영상이 없습니다.");
    client.poll.mockResolvedValue("completed");
    fireEvent.click(consent()); fireEvent.click(generate());
    fireEvent.click(await screen.findByRole("button", { name: "상태 조회" }));
    fireEvent.click(await screen.findByRole("button", { name: "영상을 보고 내려받기" }));
    fireEvent.click(await screen.findByRole("button", { name: "이 그림의 대표 영상으로 선택" }));
    expect(share).not.toHaveBeenCalled();
    expect(JSON.stringify(window.localStorage)).not.toContain(client.apiKey);
    view.rerender(panel("other"));
    await screen.findByText("저장된 영상이 없습니다.");
    expect(screen.queryByText("대표 영상")).toBeNull();
    view.rerender(panel());
    await screen.findByText("대표 영상");
    fireEvent.click(getButton("영상을 보고 내려받기"));
    const send = await screen.findByRole("button", { name: "영상 파일 공유" });
    client.authCurrent = false;
    fireEvent.click(send);
    expect(share).not.toHaveBeenCalled();
    client.authCurrent = true;
    fireEvent.click(send);
    await screen.findByText("공유를 취소했어요.");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0]?.[0]).toEqual({ files: [expect.objectContaining({
      name: "comic-panel.webm", type: "video/webm", size: 8,
    })] });
    fireEvent.click(getButton("대표 영상 해제"));
    expect(screen.queryByText("대표 영상")).toBeNull();
    expect(screen.queryByText("영상 파일 공유")).toBeNull();
    canShare.mockReturnValue(false);
    fireEvent.click(getButton("이 그림의 대표 영상으로 선택"));
    expect(screen.queryByText("영상 파일 공유")).toBeNull();
    expect(screen.getByRole("link", { name: "영상 원본 다운로드" })).toBeTruthy();
    expect(client.submit).toHaveBeenCalledTimes(1);
  });

  it("원본 누락·편집 잠금·계정 변경·연결 해제 시 유료 요청을 보내지 않는다", async () => {
    const view = render(panel("draft", null));
    await screen.findByText("저장된 영상이 없습니다.");
    expect(consent().hasAttribute("disabled")).toBe(true);
    view.rerender(panel("draft", source, true));
    await screen.findByText("저장된 영상이 없습니다.");
    expect(consent().hasAttribute("disabled")).toBe(true);
    view.rerender(panel("draft"));
    fireEvent.click(consent());
    view.rerender(panel("draft", { ...source, dataUrl: "" }));
    expect(generate().hasAttribute("disabled")).toBe(true);
    view.rerender(panel("draft", { ...source, id: "other-cut" }));
    await screen.findByText("저장된 영상이 없습니다.");
    expect(generate().hasAttribute("disabled")).toBe(true);
    fireEvent.click(consent());
    client.authCurrent = false;
    fireEvent.click(generate());
    client.apiKey = "";
    view.rerender(panel("draft"));
    expect(await screen.findByRole("link", { name: "개인 fal 키 연결하기" })).toBeTruthy();
    expect(consent().hasAttribute("disabled")).toBe(true);
    expect(client.submit).not.toHaveBeenCalled();
    expect(entries.size).toBe(0);
  });
});
