// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  resetStudioFreeLayerEditSessionForTest,
  settleStudioFreeLayerEditEntry,
  startStudioFreeLayerEditEntry,
} from "./studio-free-image-layer-edit-session";
import { StudioFreeImageLayerEditDialog } from "./StudioFreeImageLayerEditDialog";
import { studioFreeLayerEditTargetKey } from "./useStudioFreeImageLayerEdit";

import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

const runtime = vi.hoisted(() => ({
  snapshot: vi.fn(),
  rasterize: vi.fn(),
  erase: vi.fn(),
  edit: vi.fn(),
  expand: vi.fn(),
  relight: vi.fn(),
}));
vi.mock("./studio-free-image-layer-edit", () => ({
  snapshotStudioFreeLayerSource: runtime.snapshot,
  rasterizeStudioFreeLayerSelectionMask: runtime.rasterize,
  eraseStudioFreeLayerOnDevice: runtime.erase,
  editStudioFreeLayerWithFreeImage: runtime.edit,
  expandStudioFreeLayerWithFreeImage: runtime.expand,
}));

vi.mock("./studio-free-image-relight", () => ({ relightStudioFreeLayerWithFreeImage: runtime.relight }));

const server = vi.hoisted(() => ({ status: null as unknown, quota: null as unknown }));
vi.mock("../studio-server-ai-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../studio-server-ai-client")>()),
  useStudioServerFreeImageStatus: () => server.status,
  useStudioServerFreeImageQuota: () => server.quota,
  getStudioServerAiStatus: async () => undefined,
}));

const personal = vi.hoisted(() => ({ imageRoute: false }));
vi.mock("./studio-ai-personal-image-route", () => ({ useStudioPersonalImageRoute: () => personal.imageRoute }));

const auth = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => (auth.signedIn
    ? { status: "authenticated", ready: true, data: { user: { id: "artist-1" } } }
    : { status: "unauthenticated", ready: true, data: null }),
}));

/** 캔버스가 없는 jsdom용 마스크 편집기: 칠한 마스크를 커밋 중에 바로 알린다(편집기가 보이면 마스크도 들어 있다). */
vi.mock("./StudioDirectorMaskEditor", () => ({
  StudioDirectorMaskEditor: ({ onChange, initialMaskDataUrl, maskLabel }: { onChange: (value: string) => void; initialMaskDataUrl?: string; maskLabel?: string }) => {
    useLayoutEffect(() => onChange("data:image/png;base64,bWFzaw=="), [onChange]);
    return <canvas data-testid="fake-mask-editor" aria-label={maskLabel} data-initial={initialMaskDataUrl ?? ""} />;
  },
}));

type ImageLayer = Extract<El, { type: "image" }>;
const IMAGE: ImageLayer = { id: "art", type: "image", src: "data:image/png;base64,b3JpZ2luYWw=", x: 0, y: 0, width: 400, height: 300, rotation: 0 };
const READY_STATUS = {
  configured: true, model: "schnell", width: 1024, height: 1024, userDailyLimit: 10, dataUsage: "unconfirmed", dataTermsLabel: "약관 확인 필요",
  references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 },
};
const TODAY = new Date().toISOString().slice(0, 10);

function model(overrides: Record<string, unknown> = {}): StudioInspectorAsideModel {
  return {
    selected: IMAGE,
    selectedReadableImageSource: IMAGE.src,
    elements: [IMAGE],
    groups: [],
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    collaborationDocumentLocked: false,
    currentPageId: "page-1",
    pixelSel: null,
    selectedImageHasActiveFilters: false,
    commit: vi.fn(() => true),
    resetPixelSelectionState: vi.fn(),
    setSelectedId: vi.fn(),
    undoDocument: vi.fn(),
    canUndoDocument: true,
    ...overrides,
  } as unknown as StudioInspectorAsideModel;
}

async function openDialog(initialMode: "remove" | "fill" | "expand" = "remove", overrides: Record<string, unknown> = {}) {
  const onClose = vi.fn();
  render(<StudioFreeImageLayerEditDialog model={model(overrides)} initialMode={initialMode} onClose={onClose} />);
  await screen.findByTestId("fake-mask-editor");
  return { onClose };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  server.status = READY_STATUS;
  server.quota = null;
  personal.imageRoute = false;
  auth.signedIn = true;
  runtime.snapshot.mockImplementation(async (src: string) => ({ ok: true, dataUrl: src, width: 800, height: 600 }));
  runtime.rasterize.mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  resetStudioFreeLayerEditSessionForTest();
  vi.clearAllMocks();
});

describe("그림 레이어 AI 편집 대화 상자", () => {
  it("모달로 열리고 작업을 바꾸면 aria-pressed와 화면이 바뀌며 Esc로 닫힌다", async () => {
    const { onClose } = await openDialog();
    const dialog = screen.getByRole("dialog", { name: "AI 그림 편집" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByRole("button", { name: "지우기" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "기기에서 지우기" })).toBeTruthy();
    expect(screen.getByText("주변 무늬로 메워요. 무료·무제한이고 그림이 기기를 떠나지 않아요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "채우기" }));
    expect(screen.getByRole("button", { name: "채우기" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByLabelText("칠한 곳에 그릴 것")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "기기에서 지우기" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "넓히기" }));
    expect(screen.getByRole("group", { name: "넓힐 방향" })).toBeTruthy();
    expect(screen.getByTestId("free-layer-expand-summary").textContent).toBe("넓힐 방향을 골라 주세요.");
    fireEvent.click(screen.getByRole("button", { name: "아래" }));
    expect(screen.getByTestId("free-layer-expand-summary").textContent).toBe("넓힌 크기 800×900px");

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("전송 고지·제공자 약관·장수를 보이고, 권리를 확인해야 AI 버튼이 켜진다", async () => {
    server.quota = { userRemaining: 7, userDailyLimit: 10, utcDate: TODAY };
    personal.imageRoute = true;
    await openDialog();
    const notice = screen.getByTestId("free-layer-ai-notice").textContent ?? "";
    expect(notice).toContain("칠한 영역 주변 그림이 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요.");
    expect(notice).toContain("하루 무료 장수(10장) 중 1장을 써요.");
    expect(notice).toContain("약관 확인 필요");
    expect(screen.getByText("개인 이미지 키가 있어도 이 도구는 ToonStudio 무료 이미지 AI를 써요.")).toBeTruthy();
    expect(screen.getByTestId("free-layer-quota").textContent).toBe("오늘 남은 무료 장수 7장");

    const ai = screen.getByRole("button", { name: "AI로 지우기" });
    expect(ai.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("AI로 보내기 전에 권리를 확인해 주세요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /이 그림을 AI로 고칠 권리가 있어요/u }));
    expect(ai.hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "채우기" }));
    expect(screen.getByTestId("free-layer-ai-notice").textContent).toContain("한국어 지시는 먼저 AI 설정의 텍스트 경로");
  });

  it("오늘 장수를 다 쓰면 AI 버튼을 잠그고 기기에서 지우기를 안내한다", async () => {
    server.quota = { userRemaining: 0, userDailyLimit: 10, utcDate: TODAY };
    await openDialog();
    fireEvent.click(screen.getByRole("checkbox", { name: /이 그림을 AI로 고칠 권리가 있어요/u }));
    expect(screen.getByTestId("free-layer-quota").textContent).toBe("오늘 무료 장수를 모두 썼어요. 기기에서 지우기는 계속 쓸 수 있어요.");
    expect(screen.getByRole("button", { name: "AI로 지우기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "기기에서 지우기" }).hasAttribute("disabled")).toBe(false);
  });

  it("상태에 하루 장수가 없으면 장수 문장을 빼고 0장으로 보이지 않는다", async () => {
    server.status = { ...READY_STATUS, userDailyLimit: undefined };
    await openDialog();
    const notice = screen.getByTestId("free-layer-ai-notice").textContent ?? "";
    expect(notice).toContain("칠한 영역 주변 그림이 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요.");
    expect(notice).not.toContain("장수");
    expect(notice).not.toContain("0장");
  });

  it("로그인하지 않았으면 AI 버튼을 잠그고 로그인 안내를 보이지만 기기에서 지우기는 켜 둔다", async () => {
    auth.signedIn = false;
    await openDialog();
    fireEvent.click(screen.getByRole("checkbox", { name: /이 그림을 AI로 고칠 권리가 있어요/u }));
    expect(screen.getByTestId("free-layer-quota").textContent).toBe("무료 이미지 AI는 로그인하면 쓸 수 있어요. 기기에서 지우기는 로그인 없이 돼요.");
    expect(screen.getByRole("button", { name: "AI로 지우기" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "기기에서 지우기" }).hasAttribute("disabled")).toBe(false);
  });

  it("반영하지 않은 AI 결과가 있으면 AI 버튼을 잠그고 먼저 적용하거나 버리라고 알린다", async () => {
    const opened = model();
    const key = studioFreeLayerEditTargetKey(opened);
    if (!key) throw new Error("대상 키가 없어요.");
    const started = startStudioFreeLayerEditEntry({ targetKey: key, elementId: IMAGE.id, expectedSrc: IMAGE.src, element: IMAGE, mode: "remove" });
    if (!started) throw new Error("시작하지 못했어요.");
    const provenance = { action: "edited", provider: "cloudflare", model: "klein", transport: "server", promptVersion: 1, createdAt: "2026-12-01T00:00:00.000Z" } as const;
    settleStudioFreeLayerEditEntry(started.entry.id, { result: { src: "data:image/png;base64,cmVzdWx0", provenance } });
    render(<StudioFreeImageLayerEditDialog model={opened} initialMode="remove" onClose={vi.fn()} />);
    await screen.findByTestId("fake-mask-editor");
    fireEvent.click(screen.getByRole("checkbox", { name: /이 그림을 AI로 고칠 권리가 있어요/u }));
    expect(screen.getByTestId("free-layer-pending").textContent).toContain("AI 결과가 준비됐어요.");
    expect(screen.getByTestId("free-layer-quota").textContent).toBe("준비된 AI 결과를 먼저 적용하거나 버려 주세요.");
    expect(screen.getByRole("button", { name: "AI로 지우기" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "버리기" }));
    expect(screen.getByRole("button", { name: "AI로 지우기" }).hasAttribute("disabled")).toBe(false);
  });

  it("돌린 그림은 넓힐 방향 버튼을 잠그고 이유를 보인다", async () => {
    await openDialog("expand", { selected: { ...IMAGE, rotation: 30 } });
    for (const side of ["위", "아래", "왼쪽", "오른쪽"]) {
      expect(screen.getByRole("button", { name: side }).hasAttribute("disabled"), side).toBe(true);
    }
    expect(screen.getByTestId("free-layer-expand-summary").textContent).toBe("돌린 그림은 넓힐 수 없어요. 회전을 0°로 되돌린 뒤 다시 해 주세요.");
    expect(screen.getByRole("button", { name: "AI로 넓히기" }).hasAttribute("disabled")).toBe(true);
  });

  it("캔버스 선택이 있으면 그 영역을 미리 칠했다고 알린다", async () => {
    runtime.rasterize.mockReturnValue("data:image/png;base64,c2VsZWN0aW9u");
    const pixelSel = { featherPx: 0, invert: false, subpaths: [{ mode: "add", points: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }] }] };
    await openDialog("fill", { pixelSel });
    await waitFor(() => expect(screen.getByTestId("fake-mask-editor").getAttribute("data-initial")).toBe("data:image/png;base64,c2VsZWN0aW9u"));
    expect(screen.getByTestId("free-layer-mask-prefilled").textContent).toBe("캔버스에서 고른 영역을 미리 칠해 두었어요. 붓이나 클릭으로 더하거나 뺄 수 있어요.");
  });

  it("기기에서 지우는 동안 진행 상태와 취소를 보이고, 취소하면 알린다", async () => {
    runtime.erase.mockImplementation(({ signal }: { signal: AbortSignal }) => new Promise((resolve) => {
      signal.addEventListener("abort", () => resolve({ ok: false, code: "cancelled" }), { once: true });
    }));
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "기기에서 지우기" }));
    const progress = await screen.findByText("기기에서 메우는 중…");
    expect(progress.closest("[role='status']")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect((await screen.findByText("취소했어요.")).getAttribute("role")).toBe("status");
  });

  it("막힌 대상과 읽지 못한 그림은 role=alert로 알린다", async () => {
    render(<StudioFreeImageLayerEditDialog model={model({ selected: { ...IMAGE, hidden: true } })} initialMode="remove" onClose={vi.fn()} />);
    expect((await screen.findByText("숨긴 레이어예요. 보이게 한 뒤 다시 해 주세요.")).getAttribute("role")).toBe("alert");
    cleanup();
    runtime.snapshot.mockResolvedValue({ ok: false, code: "unreadable" });
    render(<StudioFreeImageLayerEditDialog model={model()} initialMode="remove" onClose={vi.fn()} />);
    const alert = await screen.findByText("그림 픽셀을 읽지 못했어요. 다른 사이트에서 가져온 그림일 수 있으니 그림 파일을 다시 올려 주세요.");
    expect(alert.getAttribute("role")).toBe("alert");
  });

  it("영어 화면에서는 한글 없이 보인다", async () => {
    useI18n.setState({ lang: "en" });
    await openDialog();
    const dialog = screen.getByRole("dialog", { name: "Edit images with AI" });
    expect(screen.getByRole("button", { name: "Erase on this device" })).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(screen.getByRole("button", { name: "Expand" }));
    expect(dialog.textContent).not.toMatch(/[가-힣]/u);
  });
});

describe("AI 조명 보정 화면", () => {
  it("조명 설정을 고른 뒤 생성·비교·수동 삽입 순서로만 원고를 고친다", async () => {
    const commit = vi.fn(() => true), undoDocument = vi.fn();
    const provenance = { action: "edited", provider: "cloudflare", model: "actual-model", transport: "server", promptVersion: 1, createdAt: "2026-12-09T00:00:00.000Z" };
    runtime.relight.mockResolvedValue({ ok: true, data: { src: "data:image/png;base64,cmVzdWx0", provenance } });
    await openDialog("remove", { commit, undoDocument });
    fireEvent.click(screen.getByRole("button", { name: "조명 보정", exact: true }));
    expect(screen.queryByTestId("fake-mask-editor")).toBeNull();
    expect(runtime.relight).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("빛의 분위기"), { target: { value: "sunset" } });
    fireEvent.change(screen.getByLabelText("빛이 오는 쪽 · 그림 원본 기준"), { target: { value: "right" } });
    fireEvent.change(screen.getByLabelText("보정 강도"), { target: { value: "strong" } });
    expect(runtime.relight).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /이 그림을 AI로 고칠 권리/u }));
    fireEvent.click(screen.getByRole("button", { name: "AI 조명 결과 만들기" }));
    await screen.findByAltText("AI 조명 보정 결과");
    expect(screen.getByAltText("조명 보정 전 원본")).toBeTruthy();
    expect(runtime.relight).toHaveBeenCalledWith(expect.objectContaining({ settings: { preset: "sunset", direction: "right", strength: "strong" } }));
    expect(commit).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "이 레이어에 적용" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "조명 결과를 새 레이어로 넣기" }));
    expect(commit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(undoDocument).toHaveBeenCalledTimes(1);
  });

  it("영어 조명 화면은 설정과 전송·원본 보존 설명까지 영어로 보인다", async () => {
    useI18n.setState({ lang: "en" });
    await openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Relight", exact: true }));
    expect(screen.getByLabelText("Light mood")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Generate relighting preview" })).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).not.toMatch(/[가-힣]/u);
    expect(runtime.relight).not.toHaveBeenCalled();
  });
});
