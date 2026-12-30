// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudioStagePrivateAssets } from "./StudioStagePrivateAssets";
import { StudioStagePropTemplates } from "./StudioStagePropTemplates";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { StudioStagePropTemplateError, type StagePropTemplate } from "./studio-stage-prop-template-records";
import type { StudioBg3dPropPlacement } from "./studio-bg3d-object-clipboard-ports";
import type { createStagePropTemplateLibrary } from "./studio-stage-prop-template-storage";

const auth = vi.hoisted(() => ({ actor: "one", revision: 1, listeners: new Set<() => void>() }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => auth.actor, getAuthSessionRevision: () => auth.revision, listeners: auth.listeners,
}));
type Library = ReturnType<typeof createStagePropTemplateLibrary>;
const repo = vi.hoisted(() => ({
  list: vi.fn<Library["list"]>(), read: vi.fn<Library["read"]>(), save: vi.fn<Library["save"]>(), remove: vi.fn<Library["remove"]>(),
}));
vi.mock("./studio-stage-prop-template-storage", () => ({ createStagePropTemplateLibrary: () => repo, verifyStagePropTemplateSources: vi.fn() }));
beforeEach(() => { auth.actor = "one"; auth.revision = 1; vi.resetAllMocks(); });
afterEach(cleanup);
const button = (name: string) => screen.getByRole("button", { name });
const open = () => fireEvent.click(button("내 소품 조합"));
function fixture() {
  const document = adaptStudioBg3dRuntimeToDocument({
    primitives: [{ id: "pen", kind: "box", color: "#ffffff", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
    customModels: [], attachmentByStorageModelId: new Map(), baseDocument: createDefaultStudioBg3dSceneDocument(),
  }).document;
  const selection = { document, prepare: vi.fn(), isCurrent: () => true };
  const owner = JSON.stringify(["user:one", "work", "desk"]);
  const entry: StagePropTemplate = { id: "props-a", name: "필기구", createdAt: 1, document, owner, restrictions: [], commercialUse: true };
  const captureSelection = vi.fn(() => selection);
  const placeSelection = vi.fn(async (_placement: StudioBg3dPropPlacement) => true);
  const h = createHost({ cutWorkId: "desk", cutDocumentKey: "page-a", selectedIds: new Set(["pen"]), primitives: [{ id: "pen" }],
    objectClipboard: { ready: true, disabled: false, busy: false, captureSelection, placeSelection } });
  repo.list.mockResolvedValue([]);
  repo.read.mockResolvedValue(entry);
  repo.save.mockResolvedValue([entry]);
  repo.remove.mockResolvedValue([]);
  return { h, selection, entry, captureSelection, placeSelection };
}

describe("장면 도우미의 내 소품 조합", () => {
  it("접힌 상태에서는 읽지 않고 실패 후 다시 열어 중복 이름을 고쳐 저장하고 삭제를 취소할 수 있다", async () => {
    const { h, entry, selection } = fixture();
    repo.list.mockRejectedValueOnce(new Error("읽기 실패"));
    repo.save.mockRejectedValueOnce(new StudioStagePropTemplateError("duplicate"));
    render(<StudioStagePropTemplates h={h} busy={false} />);
    expect(repo.list).not.toHaveBeenCalled();
    expect(button("내 소품 조합").getAttribute("aria-expanded")).toBe("false");
    open();
    fireEvent.click(await screen.findByRole("button", { name: "목록 새로고침" }));
    const name = await screen.findByRole("textbox", { name: "소품 조합 이름" });
    fireEvent.change(name, { target: { value: "기존" } });
    fireEvent.click(button("조합 저장"));
    expect((await screen.findByRole("alert")).textContent).toContain("같은 이름");
    expect(name).toHaveProperty("value", "기존");
    fireEvent.change(name, { target: { value: "필기구" } });
    fireEvent.click(button("조합 저장"));
    await screen.findByRole("option", { name: "필기구 · 1개" });
    expect(repo.save).toHaveBeenLastCalledWith(entry.owner, "필기구", selection, expect.objectContaining({ signal: expect.anything() }));
    fireEvent.click(button("조합 삭제")); fireEvent.click(button("취소"));
    expect(repo.remove).not.toHaveBeenCalled();
    fireEvent.click(button("조합 삭제")); fireEvent.click(button("조합만 삭제"));
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    expect(repo.remove).toHaveBeenCalledWith(entry.owner, entry.id, expect.anything());
  });

  it("소재가 없는 컷에서도 저장한 조합을 불러와 미리보고 계정 전환 시 배치를 무효화한다", async () => {
    const { h, entry, placeSelection } = fixture(), onTemplatePreview = vi.fn();
    repo.list.mockResolvedValue([entry]);
    render(<StudioStagePrivateAssets h={{ ...h, selectedIds: new Set(), primitives: [] }} goal="props"
      assets={[]} busy={false} onTemplatePreview={onTemplatePreview} onAdd={vi.fn()} onOpenProfessional={vi.fn()} />);
    open();
    fireEvent.click(await screen.findByRole("button", { name: "장면에 추가" }));
    await waitFor(() => expect(onTemplatePreview).toHaveBeenCalledOnce());
    expect(repo.read).toHaveBeenCalledWith(entry.owner, entry.id);
    const placement = placeSelection.mock.calls[0]?.[0];
    expect(placement?.document).toEqual(entry.document);
    expect(placement?.isCurrent()).toBe(true);
    act(() => { auth.actor = "two"; auth.revision++; auth.listeners.forEach(listener => listener()); });
    expect(placement?.isCurrent()).toBe(false);
    expect(screen.queryByText(/필기구/)).toBeNull();
    expect(button("내 소품 조합").getAttribute("aria-expanded")).toBe("false");
  });

  it("인물·숨긴 도형·잠긴 도형은 저장할 수 없고 권한 없는 팀 작품에는 목록을 표시하지 않는다", async () => {
    const { h, captureSelection } = fixture();
    const view = render(<StudioStagePropTemplates h={{ ...h, selectedIds: new Set(["actor"]),
      customModels: [{ id: "actor", modelId: "lead", name: "주인공" }], genericModelClassifications: new Map([["lead", "character"]]) }} busy={false} />);
    open();
    await screen.findByText(/인물과 배경을 빼고/);
    expect(screen.queryByRole("button", { name: "조합 저장" })).toBeNull();
    for (const node of [{ id: "pen", visible: false }, { id: "pen", locked: true }]) {
      view.rerender(<StudioStagePropTemplates h={{ ...h, primitives: [node] }} busy={false} />);
      expect(screen.queryByRole("button", { name: "조합 저장" })).toBeNull();
    }
    expect(captureSelection).not.toHaveBeenCalled();
    view.rerender(<StudioStagePropTemplates h={{ ...h, cutTeamDocument: true, cutWorkId: null }} busy={false} />);
    expect(screen.queryByRole("button", { name: "내 소품 조합" })).toBeNull();
  });
});
