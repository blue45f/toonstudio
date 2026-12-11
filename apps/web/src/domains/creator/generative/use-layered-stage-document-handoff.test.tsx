// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { Link, MemoryRouter } from "react-router-dom";
import { deviceCompareAndSet } from "./__tests__/layered-stage-storage-fixture";
import { afterEach, expect, it, vi } from "vitest";
import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { LayeredStageEasyComicHandoff } from "../easy-comic/LayeredStageEasyComicHandoff";
import { createEasyComicArtworkAsset } from "../easy-comic/easy-comic-artwork-assets";
import { createStarterEasyComicProject } from "../easy-comic/easy-comic-director";
import { saveEasyComicProject, type EasyComicLibraryStorage } from "../easy-comic/easy-comic-project-library";
import * as handoffs from "../easy-comic/easy-comic-project-storage";
import { createInitialWorkbenchState, type WorkbenchRasterLayer } from "./layered-stage-canvas-engine";
import * as images from "./layered-stage-image-assets";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb } from "./layered-stage-storage-and-psd";
import { StudioLayeredStageWorkbench } from "./StudioLayeredStageWorkbench";
import { useLayeredStageDocument } from "./use-layered-stage-document";

vi.mock(import("@/shared/lib/i18n-bilingual-copy"), async (importOriginal) => ({
  ...await importOriginal(),
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => "actor-a" }));
vi.mock("./use-layered-stage-generation", () => ({
  useLayeredStageGeneration: () => ({ busy: false, discardPending: vi.fn() }),
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("컷 전용 문서의 flush가 receipt와 픽셀을 저장 완료한 뒤 반환하고 기본 문서는 보호한다", async () => {
  const original = { ...createInitialWorkbenchState(2, 2), title: "기본 원고 보존" };
  await saveWorkbenchToLocalDb(original, "actor-a");
  const documentId = `easy-comic-cut-${crypto.randomUUID()}`;
  const hook = renderHook(() => useLayeredStageDocument("actor-a", documentId));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  const origin = { handoffId: "handoff-a", projectId: "project-a", panelId: "panel-a", projectRevision: crypto.randomUUID() };
  await act(async () => {
    hook.result.current.edit((doc) => ({ ...doc, ...createInitialWorkbenchState(2, 2), documentId, easyComicOrigin: origin, title: "컷의 원고" }));
    const saved = await hook.result.current.flush();
    expect(saved.identity).toBe(hook.result.current.documentIdentity);
    expect(saved.document.easyComicOrigin).toEqual(origin);
    expect((await hook.result.current.flush(saved.revision)).storageRevision).toBe(saved.storageRevision);
    const stored = await loadWorkbenchFromLocalDb("actor-a", documentId);
    expect(stored?.easyComicOrigin).toEqual(origin);
    expect(stored?.storageRevision).toBe(saved.storageRevision);
    expect(stored?.layers).toEqual(saved.document.layers);
  });
  expect(hook.result.current.saved).toBe(true);
  expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("기본 원고 보존");
  hook.unmount();
  const reopened = renderHook(() => useLayeredStageDocument("actor-a", documentId));
  await waitFor(() => expect(reopened.result.current.saved).toBe(true));
  expect(reopened.result.current.document.easyComicOrigin).toEqual(origin);
});

function HandoffHarness({ id }: { readonly id: string }) {
  const documentId = `easy-comic-cut-${id}`;
  const session = useLayeredStageDocument("actor-a", documentId);
  return <>
    <output aria-label="원고 식별자">{session.documentIdentity}</output>
    <output aria-label="현재 제목">{session.document.title}</output>
    <button type="button" onClick={() => session.edit(document => ({ ...document, title: "새 편집" }))}>편집</button>
    <button type="button" onClick={() => session.replace({ ...createInitialWorkbenchState(2, 2), documentId, title: "다른 원고" }, session.revision)}>교체</button>
    <LayeredStageEasyComicHandoff actorId="actor-a" handoffId={id} session={session} locked={false} onBusyChange={() => {}} />
  </>;
}

async function prepareHandoff(decodeGate?: Promise<void>) {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Blob", NodeBlob);
  const rows = new Map<string, string>();
  const storage: EasyComicLibraryStorage = {
    getItem: key => rows.get(key) ?? null, setItem: (key, value) => { rows.set(key, value); },
  };
  const project = createStarterEasyComicProject("four-cut-grid");
  const panel = project.panels[1];
  if (!panel) throw new Error("두 번째 컷이 필요해요.");
  const { entry } = await saveEasyComicProject("actor-a", project, "", null, () => true, storage);
  const asset = await createEasyComicArtworkAsset(new Blob([Uint8Array.from(atob(LAYERED_TEST_PNG), byte => byte.charCodeAt(0))], { type: "image/png" }));
  const id = crypto.randomUUID();
  const packet = await handoffs.stageEasyComicArtworkHandoff({
    schemaVersion: 1, actorId: "actor-a", id, direction: "to-artwork", documentId: `easy-comic-cut-${id}`,
    origin: { handoffId: id, projectId: project.id, panelId: panel.id, projectRevision: String(entry.revision) },
    status: "pending", assetId: asset.id, createdAtIso: new Date().toISOString(),
  }, asset, { storage });
  // jsdom에 없는 이미지 디코더만 대체하고 실제 원고 교체, SQLite 저장과 전송 큐 갱신을 거친다.
  const decoded: WorkbenchRasterLayer = {
    kind: "raster", id: "decoded", parentId: null, name: "원본", stage: "coloring", visible: true, opacity: 1,
    blendMode: "normal", x: 0, y: 0, width: 2, height: 2, rgba: new Uint8Array(16).fill(255), characterId: null, commercialRights: null,
  };
  const decode = vi.spyOn(images, "layerFromRoundtripDataUrl").mockImplementation(async () => {
    await decodeGate;
    return decoded;
  });
  const status = async () => (await handoffs.readEasyComicArtworkHandoff("actor-a", id)).packet.status;
  return { id, packet, status, decode };
}

async function readyHandoff() {
  const { id, packet, status } = await prepareHandoff();
  render(<MemoryRouter><HandoffHarness id={id} /></MemoryRouter>);
  const apply = await screen.findByTestId("layered-easy-comic-apply");
  return { apply, packet, status };
}

it.each(["성공", "실패"])("첫 컷 디코딩 중 다른 원고를 요청하면 디코딩 %s 후 잠금을 풀고 전환한다", async (result) => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const gate = Promise.withResolvers<void>();
  const { id, packet, status, decode } = await prepareHandoff(gate.promise);
  // 빈 원고의 자동 저장 시각에 따라 결과가 달라지지 않도록 먼저 저장한 판본을 기준으로 비교한다.
  await saveWorkbenchToLocalDb({ ...createInitialWorkbenchState(2, 2), documentId: packet.documentId }, "actor-a");
  const original = await loadWorkbenchFromLocalDb("actor-a", packet.documentId);
  expect(original).not.toBeNull();
  const target = createInitialWorkbenchState(4, 4);
  await saveWorkbenchToLocalDb({
    ...target, layers: target.layers.map((layer, index) => index === 0 ? { ...layer, name: "다음 원고의 원본" } : layer),
  }, "actor-a");
  render(<MemoryRouter initialEntries={[`/studio?document=${packet.documentId}&comicHandoff=${id}`]}>
    <Link to="/studio">다음 원고로</Link>
    <StudioLayeredStageWorkbench />
  </MemoryRouter>);
  const apply = await screen.findByTestId("layered-easy-comic-apply");
  await waitFor(() => expect(apply.hasAttribute("disabled")).toBe(false));
  fireEvent.click(apply);
  expect(decode).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("link", { name: "다음 원고로" }));
  await screen.findByText("이전 작품의 작업이 끝나면 새 원고를 열어요.");
  expect(screen.getByTestId("layered-easy-comic-apply")).toBe(apply);
  expect(screen.queryByText("다음 원고의 원본")).toBeNull();
  expect(await status()).toBe("pending");
  await act(async () => {
    if (result === "성공") gate.resolve();
    else gate.reject(new Error("그림을 디코딩할 수 없어요."));
  });
  await screen.findByText("다음 원고의 원본");
  expect(decode).toHaveBeenCalledTimes(1);
  expect(await status()).toBe(result === "성공" ? "applied" : "pending");
  const saved = await loadWorkbenchFromLocalDb("actor-a", packet.documentId);
  if (result === "성공") {
    expect(saved?.easyComicOrigin).toEqual(packet.origin);
    expect(saved?.layers).toHaveLength(5);
  } else expect(saved).toEqual(original);
});

it("첫 컷 적용은 교체된 원고의 새 식별자로 저장을 확인하고 그때만 인계를 완료한다", async () => {
  const { apply, packet, status } = await readyHandoff();
  const previous = screen.getByLabelText("원고 식별자").textContent;
  expect(await status()).toBe("pending");
  fireEvent.click(apply);
  await waitFor(() => expect(screen.queryByTestId("layered-easy-comic-incoming")).toBeNull());
  expect(screen.getByLabelText("원고 식별자").textContent).not.toBe(previous);
  expect(await status()).toBe("applied");
  const saved = await loadWorkbenchFromLocalDb("actor-a", packet.documentId);
  expect(saved?.easyComicOrigin).toEqual(packet.origin);
  expect(saved?.layers).toHaveLength(5);
});

it.each(["편집", "교체"])("원고 저장 후 전달 큐가 기다리는 중 %s하면 이전 원고를 완료 처리하지 않는다", async change => {
  const { apply, packet, status } = await readyHandoff();
  const acknowledge = handoffs.acknowledgeEasyComicArtwork;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const pending = vi.spyOn(handoffs, "acknowledgeEasyComicArtwork").mockImplementationOnce(async (...args) => {
    await gate;
    return acknowledge(...args);
  });
  fireEvent.click(apply);
  await waitFor(() => expect(pending).toHaveBeenCalledTimes(1));
  expect((await loadWorkbenchFromLocalDb("actor-a", packet.documentId))?.easyComicOrigin).toEqual(packet.origin);
  fireEvent.click(screen.getByRole("button", { name: change }));
  await act(async () => { release(); });
  await screen.findByRole("alert");
  expect(await status()).toBe("pending");
  expect(screen.getByLabelText("현재 제목").textContent).toBe(change === "편집" ? "새 편집" : "다른 원고");
  expect(screen.getByTestId("layered-easy-comic-incoming")).toBeTruthy();
});

it("원고 편집 후 오래된 revision의 flush는 성공 receipt를 반환하지 않는다", async () => {
  const hook = renderHook(() => useLayeredStageDocument("actor-a"));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  const revision = hook.result.current.revision;
  act(() => hook.result.current.edit((doc) => ({ ...doc, title: "최신 편집" })));
  await act(async () => { await expect(hook.result.current.flush(revision)).rejects.toThrow(/원고가 바뀌어/u); });
  expect(hook.result.current.document.title).toBe("최신 편집");
});

it("flush 중 quota는 호출자에게 실패를 전달하고 원고 receipt를 저장된 것으로 오인하지 않는다", async () => {
  const documentId = `easy-comic-cut-${crypto.randomUUID()}`;
  const hook = renderHook(() => useLayeredStageDocument("actor-a", documentId));
  await waitFor(() => expect(hook.result.current.hydrating).toBe(false));
  deviceCompareAndSet.mockRejectedValueOnce(new DOMException("공간 부족", "QuotaExceededError"));
  await act(async () => { await expect(hook.result.current.flush()).rejects.toMatchObject({ name: "QuotaExceededError" }); });
  expect(hook.result.current.saved).toBe(false);
  expect(hook.result.current.storageError).toContain("공간");
  expect(await loadWorkbenchFromLocalDb("actor-a", hook.result.current.document.documentId)).toBeNull();
});
