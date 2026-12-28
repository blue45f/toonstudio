import { createStudioScene3dDocument } from "../scene-3d/core-runtime/studio-scene3d-document";
import { createStudioScene3dVersionedCut } from "../scene-3d/core-runtime/studio-scene3d-shot-versions";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { studioCutVrmDocumentScope } from "../workspace/shared-3d-scene-runtime";
import { collectStudioVrmProjectArchiveReferences } from "../vrm/studio-vrm-project-library";
import { projectWithStudioSixPassVrmArchiveHistory } from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-vrm-archive";
import { verifyStudioBg3dSixPassProjectArchiveBodies } from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-project-archive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStudioBg3dSixPassBundleReceipt, hashStudioBg3dSixPassBundleManifest, parseStudioBg3dSixPassBundleManifest,
  STUDIO_BG3D_SIX_PASS_ROLES, type StudioBg3dSixPassBundleManifest } from "@toonstudio/contracts/studio-bg3d-six-pass-bundle";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";
import { upsertStudioLinked3dRenderLink } from "../workspace/linked-3d-render-document";
import { bindStudioBg3dRenderedImage } from "../studio-cuttoon-editor/studio-cuttoon-bg3d-insert";
import { studioBg3dLayerEditSource } from "../studio-cuttoon-editor/runtime/studio-bg3d-layer-resume";
import { ungroupItems } from "../layer/layers";
import { createBg3dBundleProjectFixture, createBg3dBundleTestAuthority } from "./studio-bg3d-bundle-project.test-fixture";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";

const { remoteGet, remotePut } = vi.hoisted(() => ({ remoteGet: vi.fn(), remotePut: vi.fn() }));
vi.mock("@/platform/api", () => ({ api: { raw: { get: remoteGet, put: remotePut } }, apiPath: (value: string) => `/api${value}` }));
let lineAuthority: StudioOpfsAssetStore, bundleAuthority: StudioOpfsAssetStore;
vi.mock("../workspace/linked-3d-pass-product-authority", () => ({ acquireStudioLinked3dPassProductAuthority: async () => lineAuthority }));
vi.mock("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-product-authority", () => ({ acquireStudioBg3dSixPassBundleProductAuthority: async () => bundleAuthority,
  runStudioBg3dSixPassBundleMutationExclusive: async (_scope: string, task: () => Promise<unknown>) => task() }));
beforeEach(() => { remoteGet.mockReset(); remotePut.mockReset(); vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() }))); });
afterEach(() => vi.unstubAllGlobals());
async function fixture(recapture = false) {
  const source = await createBg3dBundleProjectFixture();
  lineAuthority = recapture ? source.authority : createBg3dBundleTestAuthority();
  bundleAuthority = recapture ? source.authority : createBg3dBundleTestAuthority();
  const layers = [];
  for (const layer of source.manifest.layers) {
    const bytes = await source.authority.get(layer.artifact.contentHash);
    if (!bytes) throw new Error("회귀 PNG 원본이 없습니다.");
    layers.push({ role: layer.role, width: 1, height: 1, pngDataUrl: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` });
  }
  const result: StudioBackground3DInsertResult = { kind: "separated", width: 1, height: 1, layers,
    compositePngDataUrl: layers[0].pngDataUrl, perspectiveGuides: [], bg3dScene: source.scene };
  let page: PageState = recapture ? source.project.pagesList[0] : { ...source.project.pagesList[0], elements: [], groups: [],
    bg3dLtBundles: undefined, shared3dStage: undefined, linked3dRender: undefined };
  let accepted: boolean | Error = true, currentPageId = page.id;
  let document: StudioCrdtDocument | null = null;
  const commit = vi.fn((elements: El[], patch: Partial<PageState>) => {
    if (accepted instanceof Error) throw accepted;
    if (!accepted) return false;
    page = { ...page, ...patch, elements }; return true;
  });
  const setError = vi.fn();
  const bind = (realtime = true, workId?: string, ownsLocalDraft = () => !workId) => bindStudioBg3dRenderedImage({ canStoreLocalVrmCut: ownsLocalDraft, cutDocumentKey: "draft-A", readCurrentPage: () => page, activeElementsRef: { get current() { return page.elements; } }, setError, setStatusNotice: vi.fn(), elementById: new Map(page.elements.map((element) => [element.id, element])),
    groups: page.groups ?? [], canvasW: 720, canvasH: page.canvasH, isRealtimeTeamSession: realtime, elements: page.elements, activePage: page,
    bg3dDccSourceRef: { current: null }, commit, setSelectedId: vi.fn(), setTool: vi.fn(), announceDrawingShortcut: vi.fn(),
    masterEditMode: false, pageEditLocked: false, currentStudioDrawingAssistDocument: () => null,
    bg3dDccShotMappingsRef: { current: [] }, bg3dMutationTicketRef: { current: { test: "authorized-unit-scope" } }, canApplyStudioMutation: () => true,
    currentPageIdRef: { get current() { return currentPageId; } }, authorizedWorkAssetScopeId: workId, studioAuthUserId: undefined,
    studioCrdtDocumentRef: { get current() { return document; } }, studioCrdtSceneRuntimeRef: { current: null }, setDrawingAssistPreview: vi.fn() });
  return { ...source, result, commit, setError, bind, read: () => page, reject: () => { accepted = false; }, navigate: () => { currentPageId = "other-page"; },
    restore: (next: PageState) => { page = next; }, accept: () => { accepted = true; },
    throwCommit: () => { accepted = new Error("원고 commit 예외"); }, setDocument: (value: StudioCrdtDocument) => { document = value; } };
}
it("1인 자동 룸의 기존 분리 LT를 유지하고 CAS 준비 중 공동 편집으로 바뀌면 거절한다", async () => {
  const f = await fixture();
  const ordinary = { ...f.result, bg3dScene: createDefaultStudioBg3dSceneDocument(),
    layers: f.result.layers.filter(({ role }) => ["color", "texture-line", "main-line"].includes(role)) };
  expect(await f.bind(false)(ordinary)).toBe(true);
  const initial = f.read(), selected = initial.elements[0]!.id;
  expect(initial.elements).toHaveLength(3);
  const ownsLocal = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  expect(await f.bind(true, undefined, ownsLocal)(ordinary, selected)).toBe(false);
  expect(f.read()).toBe(initial);
  expect(f.setError).toHaveBeenLastCalledWith(expect.stringContaining("공동 편집이 시작"));
  expect(await f.bind(true)(ordinary, selected)).toBe(true);
  expect(f.read().elements.map(({ id }) => id)).toEqual(initial.elements.map(({ id }) => id));
  expect(await f.bind(true, undefined, () => false)(ordinary, selected)).toBe(true);
  expect(f.read().elements).toHaveLength(1);
});

it("기본 도형 6패스는 realtime에서도 실제 일곱 CAS 원본·두 owner·원고 한 commit으로 들어간다", async () => {
  const f = await fixture(); expect(await f.bind()(f.result)).toBe(true);
  expect(f.commit).toHaveBeenCalledOnce(); expect(f.setError).toHaveBeenLastCalledWith(null);
  const page = f.read(), bundle = page.bg3dLtBundles?.bundles[0], revision = bundle?.revisions[0];
  expect(page.elements).toHaveLength(6); expect(bundle?.activeRevisionId).toBe(revision?.renderRevisionId);
  if (!revision) throw new Error("6패스 실제 원고 영수증이 없습니다.");
  for (const artifact of [revision.scene, ...revision.layers.map((layer) => layer.artifact)]) expect(await bundleAuthority.get(artifact.contentHash, { verify: true })).not.toBeNull();
  expect(await bundleAuthority.ownerRefs(`studio-bg3d-sixpass:${page.id}:${bundle.bundleId}:${revision.renderRevisionId}`)).toHaveLength(8);
  expect(await lineAuthority.ownerRefs(`studio-linked-3d-pass:${page.id}:${bundle.bundleId}`)).toHaveLength(1);
  expect(page.elements.every((element) => element.type === "image" && element.bg3dLtBundleReference?.renderRevisionId === revision.renderRevisionId)).toBe(true);
});
it("배경 저장 중 들어온 손선은 보존하고 최신 컷에서 재시도하면 선택한 배경만 갱신한다", async () => {
  const f = await fixture(true);
  const before = f.read();
  const stroke: El = { type: "draw", id: "artist-ink", points: [1, 2, 10, 12], stroke: "#222222", strokeWidth: 3 };
  const independent: El = { type: "image", id: "another-background", src: f.result.compositePngDataUrl,
    x: 10, y: 20, width: 42, height: 42, rotation: 0, bg3dScene: createDefaultStudioBg3dSceneDocument() };
  const sixPass = f.scene.output.sixPassLt;
  if (!sixPass) throw new Error("그림자 패스가 없습니다.");
  const scene = normalizeStudioBg3dSceneDocument({ ...f.scene,
    camera: { ...f.scene.camera, fovDegrees: 71 }, output: { ...f.scene.output,
      line: { ...f.scene.output.line, widthPx: 3 }, tone: { ...f.scene.output.tone, levels: 5 },
      sixPassLt: { ...sixPass, shadowOpacity: 0.44 } } });
  const render = { ...f.result, bg3dScene: scene };
  const update = f.bind()(render, f.manifest.anchorElementId);
  const newer = { ...before, elements: [...before.elements, independent, stroke] };
  f.restore(newer);
  expect(await update).toBe(false);
  expect(f.read()).toBe(newer);
  expect(f.commit).not.toHaveBeenCalled();
  expect(await f.bind()(render, f.manifest.anchorElementId)).toBe(true);
  expect(f.read().elements.slice(-2)).toEqual([independent, stroke]);
  expect(f.read().elements.find(el => el.id === f.manifest.anchorElementId)).toMatchObject({ bg3dScene: {
    camera: { fovDegrees: 71 }, output: { line: { widthPx: 3 }, tone: { levels: 5 }, sixPassLt: { shadowOpacity: 0.44 } } } });
});
it("recapture는 여섯 stable ID·그룹·artist 표현과 이전 원본을 유지한다", async () => {
  const f = await fixture(true), before = f.read(), ids = before.elements.map((element) => element.id);
  expect(await f.bind()(f.result, f.manifest.anchorElementId)).toBe(true);
  const after = f.read(), bundle = after.bg3dLtBundles?.bundles[0];
  expect(after.elements.map((element) => element.id)).toEqual(ids); expect(after.groups).toEqual(before.groups);
  expect(after.elements.every((element) => element.type === "image" && element.opacity === .5 && element.hidden && element.blendMode === "multiply")).toBe(true);
  expect(bundle?.revisions).toHaveLength(2); expect(bundle?.revisions[1].parentRevisionId).toBe(f.manifest.renderRevisionId);
  expect(bundle?.revisions[1].linePassRevision).toBe(before.linked3dRender?.links[0].passRevision?.revision);
});
it.each(["document-rejected", "navigated"])("%s이면 native owner는 복구되고 원고가 바뀌지 않는다", async (reason) => {
  const f = await fixture(true), before = f.read();
  const lineOwner = `studio-linked-3d-pass:${before.id}:${f.manifest.bundleId}`;
  const lineRefs = await lineAuthority.ownerRefs(lineOwner), bundleOwners = await bundleAuthority.owners();
  if (reason === "document-rejected") f.reject(); else f.navigate();
  expect(await f.bind()(f.result, f.manifest.anchorElementId)).toBe(false); expect(f.read()).toBe(before);
  expect(await lineAuthority.ownerRefs(lineOwner)).toEqual(lineRefs);
  for (const owner of (await bundleAuthority.owners()).filter((owner) => !bundleOwners.includes(owner))) expect(await bundleAuthority.ownerRefs(owner)).toEqual([]);
});
it.each(["ordinary-lt", "unlink"])("native 6패스의 %s 전환은 기존 문서·원본 변경 전에 명시 거부한다", async (operation) => {
  const f = await fixture(true), base = createDefaultStudioBg3dSceneDocument(), before = f.read();
  const output = operation === "ordinary-lt" ? { ...f.result, bg3dScene: normalizeStudioBg3dSceneDocument({ ...f.scene, output: base.output }) }
    : { ...f.result, sharedStageMutation: { kind: "unlink" as const } };
  expect(await f.bind(false)(output, f.manifest.anchorElementId)).toBe(false);
  expect(f.commit).not.toHaveBeenCalled(); expect(f.read()).toBe(before);
  expect(f.setError).toHaveBeenLastCalledWith(expect.stringContaining("아직 지원하지 않아요"));
});

it("실제 adapter의 1→2→실행 취소 1→재캡처는 마지막 보존 리비전 2와 선화 번호 3을 결박한다", async () => {
  const f = await fixture();
  expect(await f.bind()(f.result)).toBe(true);
  const first = f.read(), firstBundle = first.bg3dLtBundles?.bundles[0], initial = firstBundle?.revisions[0];
  if (!firstBundle || !initial) throw new Error("첫 native 원고가 없습니다.");
  const source = await createBg3dBundleProjectFixture(true), layers = [];
  for (const layer of source.manifest.layers) {
    const bytes = await source.authority.get(layer.artifact.contentHash);
    if (!bytes) throw new Error("두 번째 캡처 PNG가 없습니다.");
    layers.push({ role: layer.role, width: 1, height: 1, pngDataUrl: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}` });
  }
  expect(await f.bind()({ ...f.result, layers }, initial.anchorElementId)).toBe(true);
  const second = f.read(), retained = second.bg3dLtBundles?.bundles[0], tip = retained?.revisions.at(-1);
  if (!retained || !tip || !second.bg3dLtBundles) throw new Error("두 번째 보존 원고가 없습니다.");
  f.restore({ ...first, bg3dLtBundles: { ...second.bg3dLtBundles, bundles: [{ ...retained, activeRevisionId: initial.renderRevisionId }] } });
  expect(await f.bind()(f.result, initial.anchorElementId)).toBe(true);
  const third = f.read(), revision = third.bg3dLtBundles?.bundles[0].revisions.at(-1);
  expect(revision?.parentRevisionId).toBe(tip.renderRevisionId);
  expect(revision?.linePassRevision).toBe(3);
  expect(third.linked3dRender?.links[0].passRevision.revision).toBe(3);
  expect(third.linked3dRender?.links[0].passRevision.artifact.contentHash).toBe(initial.layers.at(-1)?.artifact.contentHash);
  expect(third.elements.map((element) => element.id)).toEqual(first.elements.map((element) => element.id));
  expect(first.linked3dRender?.links[0].passRevision.revision).toBe(1);
  expect(second.linked3dRender?.links[0].passRevision.revision).toBe(2);
});

function remoteSealedChain(initial: StudioBg3dSixPassBundleManifest) {
  const revisions = [initial];
  const pending = new Map<string, { manifest: StudioBg3dSixPassBundleManifest; uploaded: string[] }>();
  const response = (manifest: StudioBg3dSixPassBundleManifest, sealed: boolean, uploaded: readonly string[]) => ({ json: async () => ({
    version: 1, workId: "work-one", state: sealed ? "sealed" : "prepared", manifest,
    manifestHash: hashStudioBg3dSixPassBundleManifest(manifest), sealedAt: sealed ? "2026-11-05T00:00:00Z" : null,
    receipt: sealed ? createStudioBg3dSixPassBundleReceipt(manifest, "work-one") : null, uploadedRoles: uploaded }) });
  remoteGet.mockImplementation(async (url: string) => {
    if (url.endsWith("/sealed-chain")) return { json: async () => ({ version: 1, workId: "work-one", bundleId: initial.bundleId,
      sealedTipRevisionId: revisions.at(-1)?.renderRevisionId ?? null, revisions }) };
    const id = /\/revisions\/([^/]+)/u.exec(url)?.[1];
    const manifest = revisions.find(({ renderRevisionId }) => renderRevisionId === id);
    if (!manifest) throw new Error("서버에 없는 봉인 원본입니다.");
    return response(manifest, true, ["scene", ...STUDIO_BG3D_SIX_PASS_ROLES]);
  });
  remotePut.mockImplementation(async (url: string, options: { json?: { manifest?: unknown }; body?: FormData }) => {
    const id = /\/revisions\/([^/]+)/u.exec(url)?.[1];
    if (!id) throw new Error("revision 경로가 없습니다.");
    if (options.json?.manifest) {
      const manifest = parseStudioBg3dSixPassBundleManifest(options.json.manifest);
      if (manifest.parentRevisionId !== revisions.at(-1)?.renderRevisionId) throw new Error("stale parent");
      pending.set(id, { manifest, uploaded: [] });
    }
    const record = pending.get(id);
    if (!record) throw new Error("준비된 원본이 없습니다.");
    const role = url.split("/artifacts/")[1];
    if (role) record.uploaded.push(role);
    const sealed = url.endsWith("/seal");
    if (sealed) {
      if (record.manifest.parentRevisionId !== revisions.at(-1)?.renderRevisionId || record.uploaded.length !== 7) throw new Error("봉인 경합 또는 본문 누락");
      revisions.push(record.manifest);
    }
    return response(record.manifest, sealed, record.uploaded);
  });
  return revisions;
}
it.each(["false", "throw"])("원격 봉인 후 local commit %s도 다음 명시적 적용에서 복구하여 저장한다", async (failure) => {
  const f = await fixture(true), before = f.read(), revisions = remoteSealedChain(f.manifest);
  if (failure === "false") f.reject(); else f.throwCommit();
  expect(await f.bind(true, "work-one")(f.result, f.manifest.anchorElementId)).toBe(false);
  expect(f.read()).toBe(before); expect(revisions).toHaveLength(2);
  const orphan = revisions[1], owner = `studio-bg3d-sixpass:${before.id}:${orphan.bundleId}:${orphan.renderRevisionId}`;
  expect(await bundleAuthority.ownerRefs(owner)).toEqual([]);
  f.accept();
  expect(await f.bind(true, "work-one")(f.result, f.manifest.anchorElementId)).toBe(true);
  const after = f.read(), bundle = after.bg3dLtBundles?.bundles[0];
  expect(revisions).toHaveLength(3); expect(bundle?.revisions).toHaveLength(3);
  expect(bundle?.revisions.at(-1)?.parentRevisionId).toBe(orphan.renderRevisionId);
  expect(bundle?.activeRevisionId).toBe(revisions[2].renderRevisionId);
  expect(after.elements.map(({ id }) => id)).toEqual(before.elements.map(({ id }) => id));
  expect(await bundleAuthority.ownerRefs(owner)).toHaveLength(8);
});
it("미게시 첫 native가 있는 legacy target도 서버의 stable 역할 ID를 복구해 저장한다", async () => {
  const f = await fixture(true), native = f.read(), revisions = remoteSealedChain(f.manifest);
  const elements = native.elements.filter((element) => element.type !== "image" || (element.bg3dLtRole !== "shadow" && element.bg3dLtRole !== "depth")).map((element) => {
    if (element.type !== "image") return element;
    const { bg3dLtBundleReference: _reference, ...legacy } = element;
    return legacy;
  });
  const descriptor = native.linked3dRender?.links[0].passRevision, shotId = f.scene.activeShotId;
  if (!descriptor || !native.shared3dStage || !shotId) throw new Error("legacy 연결 원고가 없습니다.");
  const linked3dRender = upsertStudioLinked3dRenderLink({ value: undefined, bundleId: f.manifest.bundleId,
    shotId, passRevision: descriptor, elements, shared3dStage: native.shared3dStage });
  if (!linked3dRender) throw new Error("legacy 네 역할의 연결을 만들지 못했습니다.");
  f.restore({ ...native, elements, linked3dRender, bg3dLtBundles: undefined });
  expect(await f.bind(true, "work-one")(f.result, f.manifest.anchorElementId)).toBe(true);
  expect(f.read().bg3dLtBundles?.bundles[0].revisions).toHaveLength(2);
  expect(revisions).toHaveLength(2);
  expect(f.read().elements.map(({ id }) => id)).toEqual(native.elements.map(({ id }) => id));
});

it("복구 전체가 CRDT 전이 예산을 넘으면 서버 seal 전에 실제 그림자 publisher가 거부한다", async () => {
  const f = await fixture(true), before = f.read(), revisions = remoteSealedChain(f.manifest);
  for (let index = 0; index < 160; index += 1) {
    const parent = revisions.at(-1);
    if (!parent) throw new Error("복구 부모가 없습니다.");
    revisions.push(parseStudioBg3dSixPassBundleManifest({ ...f.manifest,
      renderRevisionId: `orphan-${index}-${"r".repeat(75)}`, parentRevisionId: parent.renderRevisionId }));
  }
  const document = new StudioCrdtDocument();
  try {
    publishStudioCrdtSceneGraphDiff(document, [], [before]);
    f.setDocument(document);
    const original = document.encodeStateAsUpdate();
    expect(await f.bind(true, "work-one")(f.result, f.manifest.anchorElementId)).toBe(false);
    expect(remotePut).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled(); expect(f.read()).toBe(before);
    expect(f.setError).toHaveBeenLastCalledWith(expect.stringContaining("CRDT 메시지 예산"));
    expect(document.encodeStateAsUpdate()).toEqual(original);
  } finally { document.destroy(); }
});


it("렌더된 배우와 일치하는 개인 6패스만 커밋하고 앞선 버전의 원본 모델을 원고 레이어 삭제 후에도 ZIP에서 찾는다", async () => {
  const f = await fixture();
  function take(modelHash: string): StudioBackground3DInsertResult {
    const vrmScene = createStudioVrmSceneDocument({ source: "attachment", hash: `sha256:${modelHash.repeat(64)}`, byteSize: 500, mime: "model/vrm", name: "인물" });
    const actor = { elementId: "actor", label: "배우", stageTransform: { position: [0, 0, 0] as const, rotationY: 0 }, vrmScene };
    const pinnedVersionedCut = createStudioScene3dVersionedCut({ id: "cut", name: "고정", scene: createStudioScene3dDocument("fixture", "2026-11-19T00:00:00Z"), characters: {},
      linkedVrm: { version: 1, documentScope: studioCutVrmDocumentScope("draft-A", f.read().id)!, characters: [actor] } });
    const [runtime] = createStudioShared3dSceneSession([{ ...actor, scene: vrmScene }]).characters;
    return { ...f.result, bg3dScene: normalizeStudioBg3dSceneDocument({ ...f.result.bg3dScene, pinnedVersionedCut }),
      frozenVrmSixPassCapture: { sourceHash: pinnedVersionedCut.sourceHash, actors: [{ elementId: actor.elementId, sourceHash: runtime.sourceHash, placementHash: runtime.placementHash, pixels: 1 }] } };
  }
  const a = take("a"), b = take("b");
  expect(await f.bind(false)({ ...a, frozenVrmSixPassCapture: undefined })).toBe(false);
  expect(await f.bind(false)({ ...b, frozenVrmSixPassCapture: a.frozenVrmSixPassCapture })).toBe(false);
  expect(f.commit).not.toHaveBeenCalled();
  expect(await f.bind(false)(a)).toBe(true);
  const anchor = f.read().bg3dLtBundles!.bundles[0].revisions[0].anchorElementId;
  expect(await f.bind(false)(b, anchor)).toBe(true);
  expect(f.read().elements).toHaveLength(6);
  const project = { ...f.project, pagesList: [{ ...f.read(), elements: [], shared3dStage: undefined, linked3dRender: undefined }] };
  const read = (hash: `sha256:${string}`) => bundleAuthority.get(hash, { verify: true });
  const archived = await projectWithStudioSixPassVrmArchiveHistory(project, read);
  const refs = collectStudioVrmProjectArchiveReferences(archived);
  expect(refs.map(r => r.hash)).toEqual([a, b].map(r => r.bg3dScene.pinnedVersionedCut!.source.linkedVrm!.characters[0].vrmScene.model).map(model => model.source === "attachment" && model.hash));
  expect(refs.every(r => r.pointer.includes("bg3dArchiveVrmHistory") && r.pointer.endsWith("/model/hash"))).toBe(true);
  await expect(verifyStudioBg3dSixPassProjectArchiveBodies(archived, read)).resolves.toBeUndefined();
  await expect(verifyStudioBg3dSixPassProjectArchiveBodies(project, read)).rejects.toThrow(/이력/);
});

it.each([
  { realtime: false, lines: true }, { realtime: false, lines: false }, { realtime: true, lines: false },
])("현재 컷의 분리·병합 방식을 지키며 프레임과 높이까지 한 번에 추가한다 ($realtime, $lines)", async ({ realtime, lines }) => {
  const f = await fixture();
  const scene = createDefaultStudioBg3dSceneDocument();
  const ordinary: StudioBackground3DInsertResult = {
    ...f.result, bg3dScene: lines ? scene : {
      ...scene, output: { ...scene.output, line: { ...scene.output.line, enabled: false } },
    },
    layers: f.result.layers.filter(({ role }) => role === "color" || (lines && role === "main-line")),
  };
  expect(await f.bind(realtime)(ordinary)).toBe(true);
  const original = f.read();
  const source = original.elements.find(el => el.type === "image" && el.bg3dScene);
  if (source?.type !== "image" || !source.bg3dLtBundleId) throw new Error("원본 묶음이 없어요.");
  const cutCopy = { source: { page: original, bundleId: source.bg3dLtBundleId }, frameId: null };
  const once = { ...ordinary, cutCopy };
  f.commit.mockClear();
  expect(await f.bind(true)(once, source.id), f.setError.mock.lastCall?.[0]).toBe(true);
  expect(f.commit).toHaveBeenCalledTimes(1);
  const copied = f.read();
  expect(copied.id).toBe(original.id);
  expect(copied.elements.slice(0, original.elements.length)).toEqual(original.elements);
  expect(copied.groups?.slice(0, original.groups?.length)).toEqual(original.groups);
  expect(copied.groups?.length).toBe((original.groups?.length ?? 0) + 2);
  const added = copied.elements.slice(original.elements.length);
  const cut = added[0];
  if (cut?.type !== "frame") throw new Error("맨 아래에 새 컷이 없어요.");
  expect(copied.canvasH).toBeGreaterThanOrEqual(cut.y + cut.height + 24);
  expect(added).toHaveLength(original.elements.length + 1);
  for (const layer of added.slice(1)) {
    if (layer.type !== "image") throw new Error("새 3D 레이어가 없어요.");
    expect(layer.bg3dLtBundleId).not.toBe(source.bg3dLtBundleId);
    expect(layer.frameClipId).toBe(cut.id);
    expect(layer.bg3dLtRenderMode).toBe(source.bg3dLtRenderMode);
    expect(layer).toMatchObject({ x: cut.x, y: cut.y, width: cut.width, height: cut.height });
    expect(layer).not.toHaveProperty("cutCopy");
    expect(layer.bg3dScene).not.toEqual(expect.objectContaining({ cutCopy }));
  }
  expect(copied.drawingAssist).toEqual(original.drawingAssist);
  if (lines) expect(copied.linked3dRender?.links).toHaveLength(2);
  // 앞서 선택한 목적지로 다시 저장해도 현재 원고나 원본을 덮어쓸 수 없다.
  expect(await f.bind(true)(once, source.id)).toBe(false);
  expect(f.commit).toHaveBeenCalledTimes(1);
  expect(f.read()).toBe(copied);
});

it("촬영 중 편집자·페이지·원본이 바뀌거나 원고가 저장을 거절하면 빈 컷도 남기지 않는다", async () => {
  const f = await fixture();
  const ordinary = { ...f.result, bg3dScene: createDefaultStudioBg3dSceneDocument(),
    layers: f.result.layers.filter(({ role }) => role === "color" || role === "main-line") };
  expect(await f.bind(false)(ordinary)).toBe(true);
  const before = f.read();
  const source = before.elements.find(el => el.type === "image" && el.bg3dScene);
  if (source?.type !== "image" || !source.bg3dLtBundleId) throw new Error("원본 묶음이 없어요.");
  const cutCopy = { source: { page: before, bundleId: source.bg3dLtBundleId }, frameId: null };
  const result = { ...ordinary, cutCopy };
  f.commit.mockClear();
  expect(await f.bind(true, "work")(result, source.id)).toBe(false);
  expect(await f.bind(true, undefined, () => false)(result, source.id)).toBe(false);
  expect(await f.bind()(result, "deleted")).toBe(false);
  expect(await f.bind()(result)).toBe(false);
  expect(await f.bind()({ ...result, bg3dScene: f.result.bg3dScene }, source.id)).toBe(false);
  const pending = f.bind()(result, source.id);
  const edited = { ...before, name: "바꾼 원고" };
  f.restore(edited);
  expect(await pending).toBe(false);
  expect(f.read()).toBe(edited);
  f.restore(before);
  expect(f.commit).not.toHaveBeenCalled();
  f.reject();
  expect(await f.bind()(result, source.id)).toBe(false);
  expect(f.commit).toHaveBeenCalledTimes(1);
  expect(f.read()).toBe(before);
  f.accept();
  f.navigate();
  expect(await f.bind()(result, source.id)).toBe(false);
  expect(f.read()).toBe(before);
});

it("새 컷의 선화 참조를 기록하는 사이 손선이 들어오면 새 참조만 되돌리고 원본과 두 배우를 보존한다", async () => {
  const f = await fixture();
  const { createStudioBg3dLinkedCharacterCapture } = await import("./studio-bg3d-shared-stage-projection");
  const actors = ["left", "right"].map((id, index) => ({
    type: "image" as const, id, src: f.result.compositePngDataUrl, vrmScene: createStudioVrmSceneDocument(),
    x: 100 + index * 220, y: 100, width: 120, height: 240, rotation: 0,
  }));
  f.restore({ ...f.read(), elements: actors });
  const cast = createStudioShared3dSceneSession(actors.map(actor => ({ elementId: actor.id, scene: actor.vrmScene })));
  const capture = createStudioBg3dLinkedCharacterCapture(actors.map(actor => actor.id), cast.characters);
  if (!capture) throw new Error("두 배우의 촬영 정보가 필요합니다.");
  const render: StudioBackground3DInsertResult = {
    ...f.result, bg3dScene: createDefaultStudioBg3dSceneDocument(),
    layers: f.result.layers.filter(layer => layer.role === "main-line" || layer.role === "color"),
    linkedCharacterCapture: capture, sharedStageMutation: { kind: "connect" },
  };
  expect(await f.bind(false)(render)).toBe(true);
  const original = f.read();
  const anchor = original.elements.find(el => el.type === "image" && el.bg3dScene);
  if (anchor?.type !== "image" || !anchor.bg3dLtBundleId) throw new Error("원본 컷이 없습니다.");
  const bundleId = anchor.bg3dLtBundleId;
  const originalOwner = `studio-linked-3d-pass:${original.id}:${bundleId}`;
  const store = lineAuthority;
  const hashes = await store.ownerRefs(originalOwner);
  expect(hashes).toEqual([original.linked3dRender?.links[0]?.passRevision.artifact.contentHash]);
  const hidden = actors.map(actor => ({ ...actor, hidden: true }));
  expect(original.elements.filter(el => el.type === "image" && el.vrmScene)).toEqual(hidden);
  const before = structuredClone(original);
  const ink: El = { type: "draw", id: "artist", points: [20, 10, 30, 40], stroke: "#222222", strokeWidth: 3 };
  const edited = { ...original, elements: [...original.elements, ink] };
  const writes: { owner: string; hashes: readonly string[] }[] = [];
  f.commit.mockClear();
  // 같은 선화 해시를 가리키는 두 번째 소유자가 생긴 뒤, 저장 결과를 원고에 반영하기 직전에 편집한다.
  lineAuthority = {
    ...store,
    async setOwnerRefs(owner, refs, inheritance) {
      const recorded = await store.setOwnerRefs(owner, refs, inheritance);
      writes.push({ owner, hashes: await store.ownerRefs(owner) });
      if (writes.length === 1) f.restore(edited);
      return recorded;
    },
  };
  const copy = (page: PageState) => f.bind()({
    ...render, sharedStageMutation: { kind: "refresh" }, cutCopy: { source: { page, bundleId }, frameId: null },
  }, anchor.id);
  try {
    expect(await copy(original)).toBe(false);
  } finally {
    lineAuthority = store;
  }
  const pendingOwner = writes[0]?.owner;
  if (!pendingOwner) throw new Error("선화 저장 도중의 원고 변경을 재현하지 못했습니다.");
  expect(pendingOwner).not.toBe(originalOwner);
  expect(writes).toEqual([{ owner: pendingOwner, hashes }, { owner: pendingOwner, hashes: [] }]);
  expect(await store.ownerRefs(originalOwner)).toEqual(hashes);
  expect(await store.ownerRefs(pendingOwner)).toEqual([]);
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.read()).toBe(edited);
  expect(f.read()).toEqual({ ...before, elements: [...before.elements, ink] });

  expect(await copy(edited)).toBe(true);
  expect(f.commit).toHaveBeenCalledOnce();
  const copied = f.read();
  const added = copied.linked3dRender?.links.find(link => link.bundleId !== bundleId);
  if (!added) throw new Error("재시도한 컷의 선화 연결이 없습니다.");
  expect(await store.ownerRefs(`studio-linked-3d-pass:${copied.id}:${added.bundleId}`)).toEqual(hashes);
  expect(await store.ownerRefs(originalOwner)).toEqual(hashes);
  expect(copied.elements.slice(0, edited.elements.length)).toEqual(edited.elements);
  expect(copied.elements.filter(el => el.type === "image" && el.vrmScene)).toEqual(hidden);
});

it.each([true, false])("선이 나오지 않은 구도와 선화가 있는 컷 중 하나라도 다시 열 수 없으면 둘 다 보존한다 (원본 선화 $0)", async originalLine => {
  const f = await fixture();
  const source = createDefaultStudioBg3dSceneDocument();
  const lineOn = { ...source, output: { ...source.output, line: { ...source.output.line, enabled: true, strength: 1 } } };
  const capture = (withInk: boolean): StudioBackground3DInsertResult => ({
    ...f.result, bg3dScene: lineOn,
    layers: f.result.layers.filter(layer => layer.role === "color" || (withInk && layer.role === "main-line")),
  });
  // 원래 컷의 단색 면은 유효하다. 선택한 구도와 실제 선의 유무만 달라진다.
  expect(await f.bind(false)(capture(originalLine))).toBe(true);
  const original = f.read();
  const image = original.elements.find(el => el.type === "image" && el.bg3dScene);
  if (image?.type !== "image" || !image.bg3dLtBundleId) throw new Error("원래 장면을 찾지 못했어요.");
  const cutCopy = { source: { page: original, bundleId: image.bg3dLtBundleId }, frameId: null };
  f.commit.mockClear();
  expect(await f.bind(true)({ ...capture(!originalLine), cutCopy }, image.id)).toBe(false);
  expect(f.read()).toBe(original);
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.setError.mock.lastCall?.[0]).toContain("선을 끄");
  // 선을 끄고 다시 촬영한 단색 면은 선화가 있는 원본과 함께 열 수 있어야 한다.
  if (originalLine) {
    const off = { ...lineOn, output: { ...lineOn.output, line: { ...lineOn.output.line, enabled: false } } };
    expect(await f.bind(true)({ ...capture(false), bg3dScene: off, cutCopy }, image.id)).toBe(true);
    const page = f.read();
    const scenes = page.elements.filter(el => el.type === "image" && el.bg3dScene);
    expect(scenes).toHaveLength(2);
    for (const el of scenes) expect(studioBg3dLayerEditSource(el, page, page.elements)?.scene).toBeDefined();
  }
});

function panelRender(result: StudioBackground3DInsertResult, enabled: boolean, ink = enabled): StudioBackground3DInsertResult {
  const scene = createDefaultStudioBg3dSceneDocument();
  return {
    ...result, bg3dScene: { ...scene, output: { ...scene.output, line: { ...scene.output.line, enabled, strength: 1 } } },
    layers: result.layers.filter(layer => layer.role === "color" || (ink && layer.role === "main-line")),
  };
}

it("다른 컷의 선화가 남을 때 현재 컷에 선이 나오지 않으면 저장을 막고, 의도적으로 선을 끄면 두 컷을 다시 연다", async () => {
  const f = await fixture();
  const ink = panelRender(f.result, true);
  expect(await f.bind(false)(ink)).toBe(true);
  const original = f.read();
  const first = original.elements.find(el => el.type === "image" && el.bg3dScene);
  if (first?.type !== "image" || !first.bg3dLtBundleId) throw new Error("원본 묶음이 없어요.");
  const cutCopy = { source: { page: original, bundleId: first.bg3dLtBundleId }, frameId: null };
  expect(await f.bind()({ ...ink, cutCopy }, first.id)).toBe(true);
  const both = f.read();
  expect(both.linked3dRender?.links).toHaveLength(2);
  const before = structuredClone(both);
  f.commit.mockClear();
  expect(await f.bind()(panelRender(f.result, true, false), first.id)).toBe(false);
  expect(f.commit).not.toHaveBeenCalled();
  expect(f.read()).toEqual(before);
  expect(f.setError.mock.lastCall?.[0]).toContain("선을 끄");
  expect(await f.bind()(panelRender(f.result, false), first.id), f.setError.mock.lastCall?.[0]).toBe(true);
  expect(f.commit).toHaveBeenCalledOnce();
  const updated = f.read();
  expect(updated.linked3dRender?.links).toEqual(both.linked3dRender?.links.filter(link => link.bundleId !== first.bg3dLtBundleId));
  for (const page of [before, updated]) {
    const anchors = page.elements.filter(el => el.type === "image" && el.bg3dScene);
    expect(anchors).toHaveLength(2);
    for (const el of anchors) expect(studioBg3dLayerEditSource(el, page, page.elements)?.scene).toBeDefined();
  }
});

it.each([false, true])("첫 선화가 다른 컷의 재개방을 막으면 복사와 현재 컷 갱신을 모두 보류한다 (병합 %s)", async merged => {
  const f = await fixture();
  const quiet = panelRender(f.result, false);
  expect(await f.bind(false)(quiet)).toBe(true);
  const first = f.read().elements[0];
  if (first?.type !== "image" || !first.bg3dLtBundleId) throw new Error("원본 묶음이 없어요.");
  expect(await f.bind(merged)(quiet)).toBe(true);
  const valid = f.read();
  const other = valid.elements.find(el => el.type === "image" && el.id !== first.id && el.bg3dScene);
  if (other?.type !== "image" || !other.groupId) throw new Error("다른 컷의 묶음이 없어요.");
  expect(other.bg3dLtRenderMode).toBe(merged ? "combined" : "separated");
  expect(valid.linked3dRender).toBeUndefined();
  const loose = {
    ...valid, groups: valid.groups?.filter(group => group.id !== other.groupId),
    elements: [...ungroupItems(valid.elements, other.groupId)],
  };
  const looseLayer = loose.elements.find(el => el.id === other.id);
  if (!looseLayer) throw new Error("그룹에서 꺼낸 레이어가 없어요.");
  expect(studioBg3dLayerEditSource(looseLayer, loose, loose.elements)?.scene).toBeDefined();
  f.restore(loose);
  const ink = panelRender(f.result, true);
  const bundleId = first.bg3dLtBundleId;
  const copy = (page: PageState) => f.bind()({ ...ink, cutCopy: { source: { page, bundleId }, frameId: null } }, first.id);
  f.commit.mockClear();
  expect(await copy(loose)).toBe(false);
  expect(await f.bind()(ink, first.id)).toBe(false);
  expect(f.read()).toBe(loose);
  expect(f.commit).not.toHaveBeenCalled();
  f.restore(valid);
  expect(await copy(valid), f.setError.mock.lastCall?.[0]).toBe(true);
  const saved = f.read();
  const anchors = saved.elements.filter(el => el.type === "image" && el.bg3dScene);
  expect(anchors).toHaveLength(3);
  for (const el of anchors) expect(studioBg3dLayerEditSource(el, saved, saved.elements)?.scene).toBeDefined();
});
