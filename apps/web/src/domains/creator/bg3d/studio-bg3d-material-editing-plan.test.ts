import { afterEach, describe, expect, it, vi } from "vitest";
import { collectStudioBg3dMaterialRows, collectStudioBg3dMaterialSelection, planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";
import { materialFixture, MATERIAL_TEST_PNG } from "./studio-bg3d-material-editing.test-fixture";
import { hydrateStudioBg3dDocumentToRuntime, adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { planStudioBg3dSceneEntityRemoval, preflightAndDeleteStudioBg3dPersistedModel } from "./studio-bg3d-scene-removal";

const owners: ReturnType<typeof materialFixture>[] = [];
const fixture = () => { const value = materialFixture(); owners.push(value); return value; };
afterEach(() => { for (const owner of owners.splice(0)) owner.dispose(); });
describe("원본 재질 식별과 공유 편집", () => {
  it("그룹 선택 전체의 서로 다른 모든 슬롯을 하나의 추출 재질로 교체하고 선택 밖 공유 표면은 유지한다", () => {
    const f = fixture();
    const document = { ...f.document, nodes: f.document.nodes.map(node => node.id === "second" ? { ...node, parentId: "first" } : node) };
    const material = { ...f.target.definition, id: "local:7", settings: { ...f.target.definition.settings, colorMode: "replace", color: "#123abc" } } satisfies typeof f.target.definition;
    const plan = planStudioBg3dMaterialEdit(document, f.sources, { type: "paint-selection", nodeIds: ["first"], material });
    expect(plan.affectedNodeIds).toEqual(["first", "second"]);
    const rows = collectStudioBg3dMaterialRows(plan.document, f.sources);
    expect(rows.filter(row => row.nodeId !== "different-asset").every(row => row.definition.id === "local:7")).toBe(true);
    expect(rows.filter(row => row.nodeId === "different-asset").every(row => row.definition.settings.colorMode === "original")).toBe(true);
    expect(plan.document.nodes.find(node => node.id === "first")?.materialSlots).toHaveLength(3);
    expect(plan.document.nodes.find(node => node.id === "second")?.materialSlots).toHaveLength(3);
    expect(document.materialEditing).toBeUndefined(); expect(f.a.shared.color.getHexString()).toBe("884422");
  });
  it("전체 교체의 마지막 대상이 잠겼거나 UV가 없으면 앞의 모델도 바꾸지 않는다", () => {
    const f = fixture(), original = JSON.stringify(f.document);
    const material = { ...f.target.definition, id: "local:9", image: MATERIAL_TEST_PNG };
    const action = { type: "paint-selection", nodeIds: ["first", "different-asset"], material } as const;
    const locked = { ...f.document, nodes: f.document.nodes.map(node => node.id === "different-asset" ? { ...node, locked: true } : node) };
    expect(() => planStudioBg3dMaterialEdit(locked, f.sources, action)).toThrow(/잠겨/);
    f.b.single.geometry.deleteAttribute("uv");
    expect(() => planStudioBg3dMaterialEdit(f.document, f.sources, action)).toThrow(/UV/);
    expect(JSON.stringify(f.document)).toBe(original);
  });
  it("이름과 UUID가 아닌 파일 해시·원본 재질 인덱스로 같은 재질의 표면만 함께 바꾼다", () => {
    const f = fixture(), definition = { ...f.target.definition, settings: { ...f.target.definition.settings, colorMode: "replace", color: "#112233", colorStrength: 1 } } satisfies typeof f.target.definition;
    const plan = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.target, definition });
    expect(plan.affectedNodeIds).toEqual(["first", "second"]);
    const rows = collectStudioBg3dMaterialRows(plan.document, f.sources);
    expect(rows.filter((row) => row.definition.settings.color === "#112233")).toHaveLength(4);
    expect(rows.filter((row) => row.slot.materialKey === "gltf:1").every((row) => row.definition.settings.colorMode === "original")).toBe(true);
    expect(rows.filter((row) => row.nodeId === "different-asset").every((row) => row.definition.settings.colorMode === "original")).toBe(true);
    expect(f.a.shared.color.getHexString()).toBe("884422");
    expect(f.document.materialEditing).toBeUndefined();
  });
  it("고유화 뒤 편집은 선택한 메시 슬롯 하나만 바꾸며 정본 저장과 재열기에서 유지한다", () => {
    const f = fixture();
    const unique = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "unique", target: f.target });
    const row = collectStudioBg3dMaterialRows(unique.document, f.sources).find((value) => value.key === f.target.key);
    if (!row) throw new Error("고유화 표면 없음");
    const edited = planStudioBg3dMaterialEdit(unique.document, f.sources, { type: "edit", target: row,
      definition: { ...row.definition, uv: { ...row.definition.uv, scaleX: 2, rotationDegrees: 15 } } });
    expect(edited.affectedNodeIds).toEqual(["first"]);
    const raw = serializeStudioBg3dSceneDocument(edited.document);
    if (!raw) throw new Error("정본 직렬화 실패");
    const restored = parseStudioBg3dSceneDocument(raw);
    if (!restored) throw new Error("정본 재열기 실패");
    const runtime = hydrateStudioBg3dDocumentToRuntime({ document: restored, storageModelIdByAttachmentId: new Map([["asset-a", "stored-a"], ["asset-b", "stored-b"]]) });
    expect(runtime.ok).toBe(true);
    expect(runtime.customModels.find((model) => model.id === "first")?.materialSlots).toEqual([{ surfaceId: "mesh:0.0:slot:0", materialId: "local:1" }]);
    const roundTrip = adaptStudioBg3dRuntimeToDocument({ ...runtime, baseDocument: restored, attachmentByStorageModelId: f.attachments });
    expect(roundTrip.serialized).toBe(raw);
    expect(collectStudioBg3dMaterialRows(restored, f.sources).filter((value) => value.definition.uv.scaleX === 2)).toHaveLength(1);
  });
  it("다른 모델에 칠한 재질은 원래 물체를 모두 지워도 원본 GLB 의존 자산을 보존하고 보관함 삭제는 막는다", async () => {
    const f = fixture(), target = f.rows.find((row) => row.nodeId === "different-asset");
    if (!target) throw new Error("칠할 표면 없음");
    const painted = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "paint", target, material: f.target.definition });
    const runtime = hydrateStudioBg3dDocumentToRuntime({ document: painted.document, storageModelIdByAttachmentId: new Map([["asset-a", "stored-a"], ["asset-b", "stored-b"]]) });
    const removed = planStudioBg3dSceneEntityRemoval({ snapshot: { ...runtime, document: painted.document }, entityIds: new Set(["first", "second"]) });
    if (!removed.ok) throw new Error("객체 삭제 계획 실패");
    const saved = adaptStudioBg3dRuntimeToDocument({ ...removed.snapshot,
      baseDocument: removed.snapshot.document, attachmentByStorageModelId: f.attachments }).document;
    expect(saved.attachments.map((attachment) => attachment.hash)).toContain(f.attachmentA.hash);
    expect(saved.nodes).toHaveLength(1);
    const paintedRow = collectStudioBg3dMaterialRows(saved, f.sources).find((row) => row.key === target.key);
    expect(paintedRow?.definition.source.attachmentHash).toBe(f.attachmentA.hash);
    const deletePersistedModel = vi.fn<(_: string) => Promise<void>>(async () => undefined);
    expect(await preflightAndDeleteStudioBg3dPersistedModel({ snapshot: { ...removed.snapshot, document: saved }, storageModelId: "stored-a",
      attachmentId: "asset-a", deletePersistedModel })).toMatchObject({ ok: false, reason: "material-source-in-use" });
    expect(deletePersistedModel).not.toHaveBeenCalled();
  });
  it("그룹 선택은 자손을 포함하고 공유하는 잠긴 자손이 있으면 전체 변경을 거부한다", () => {
    const f = fixture(), document = { ...f.document, nodes: f.document.nodes.map((node) => node.id === "second" ? { ...node, parentId: "first", locked: true } : node) };
    expect([...collectStudioBg3dMaterialSelection(document, new Set(["first"]))]).toEqual(["first", "second"]);
    const before = JSON.stringify(document);
    expect(() => planStudioBg3dMaterialEdit(document, f.sources, { type: "edit", target: f.target, definition: f.target.definition })).toThrow(/잠겨/);
    expect(JSON.stringify(document)).toBe(before);
    expect(() => planStudioBg3dMaterialEdit(document, f.sources, { type: "unique", target: f.target })).not.toThrow();
  });
  it("원본 투명도·UV·특수 셰이더 제약을 사전 검사하여 일부 표면도 변경하지 않는다", () => {
    const f = fixture();
    expect(() => planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.target,
      definition: { ...f.target.definition, settings: { ...f.target.definition.settings, opacityMultiplier: 0.5 } } })).toThrow(/투명도/);
    f.a.multi.geometry.deleteAttribute("uv");
    expect(() => planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.target,
      definition: { ...f.target.definition, image: MATERIAL_TEST_PNG } })).toThrow(/UV/);
    f.a.shared.onBeforeCompile = () => undefined;
    expect(() => planStudioBg3dMaterialEdit(f.document, f.sources, { type: "unique", target: f.target })).toThrow(/표면/);
    expect(f.document.materialEditing).toBeUndefined();
  });
  it("표면 중 하나라도 없는 슬롯을 가리키면 무시하지 않고 거부한다", () => {
    const f = fixture(), unique = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "unique", target: f.target });
    const broken = { ...unique.document, nodes: unique.document.nodes.map((node) => node.id === "first"
      ? { ...node, materialSlots: [{ surfaceId: "mesh:9:slot:0", materialId: "local:1" }] } : node) };
    expect(() => collectStudioBg3dMaterialRows(broken, f.sources)).toThrow(/표면/);
  });
  it("이미지와 UV를 공유 정의에 저장하되 외부 URL·정의 없는 연결·한도 초과는 strict parser에서 거부한다", () => {
    const f = fixture(), plan = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.target,
      definition: { ...f.target.definition, image: MATERIAL_TEST_PNG } });
    const raw = serializeStudioBg3dSceneDocument(plan.document);
    expect(raw && parseStudioBg3dSceneDocument(raw)?.materialEditing?.definitions[0]?.image).toEqual(MATERIAL_TEST_PNG);
    const definition = plan.document.materialEditing?.definitions[0];
    if (!definition) throw new Error("공유 정의 없음");
    for (const invalid of [
      { ...definition, image: { ...MATERIAL_TEST_PNG, dataUrl: "https://example.com/image.png" } },
      { ...definition, uv: { ...definition.uv, scaleX: 0 } },
      { ...definition, source: { ...definition.source, attachmentHash: `sha256:${"c".repeat(64)}` } },
      { ...definition, settings: { ...definition.settings, opacityMultiplier: Number.NaN } },
    ]) expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...plan.document, materialEditing: { version: 1, definitions: [invalid] } }))).toBeNull();
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...f.document, nodes: f.document.nodes.map((node) => ({ ...node,
      materialSlots: [{ surfaceId: f.target.surfaceId, materialId: "local:1" }] })) }))).toBeNull();
  });
  it("미편집 레거시 장면은 새 선택 필드 없이 같은 바이트로 왕복한다", () => {
    const f = fixture(), raw = serializeStudioBg3dSceneDocument(f.document);
    if (!raw) throw new Error("레거시 문서 없음");
    expect(raw).not.toContain("materialEditing"); expect(raw).not.toContain("materialSlots");
    expect(serializeStudioBg3dSceneDocument(parseStudioBg3dSceneDocument(raw))).toBe(raw);
  });
});
