import { afterEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { createDefaultStudioBg3dSceneDocument, normalizeStudioBg3dSceneDocument, type StudioBg3dPrimitiveNode } from "./studio-bg3d-scene-document";
import { createStudioBg3dObjectClipboardDocument, parseStudioBg3dObjectClipboard,
  serializeStudioBg3dObjectClipboard, STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX } from "./studio-bg3d-object-clipboard-codec";
import { prepareStudioBg3dObjectClipboardInsertion, transformStudioBg3dObjectClipboard } from "./studio-bg3d-object-clipboard-plan";
import { calculateStudioBg3dThreeWorldMatrix } from "./studio-bg3d-three-hierarchy";
import { materialFixture } from "./studio-bg3d-material-editing.test-fixture";
import { collectStudioBg3dMaterialRows, planStudioBg3dMaterialEdit } from "./studio-bg3d-material-editing-plan";

const dispose: (() => void)[] = [];
afterEach(() => { for (const cleanup of dispose.splice(0)) cleanup(); });
function primitive(id: string, parentId: string | null = null): StudioBg3dPrimitiveNode {
  return { id, parentId, name: id, kind: "primitive", primitiveKind: "box", color: "#88aacc", visible: true,
    locked: false, castsShadow: true, receivesShadow: true,
    transform: { position: [1, 2, 3], rotation: [0, 0, 0], scale: [1, 1, 1] } };
}
function scene(nodes: readonly StudioBg3dPrimitiveNode[]) { return normalizeStudioBg3dSceneDocument({ ...createDefaultStudioBg3dSceneDocument(), nodes }); }
function ids() { let i = 0; return () => `clipboard-${++i}`; }

describe("창 간 배경 오브젝트 클립보드", () => {
  it("컴포넌트 행의 선택도 구성 노드로 확장하고 복사본의 새 컴포넌트를 공유한다", () => {
    const componentRef = { id: "furniture", name: "가구" };
    const source = scene([{ ...primitive("chair"), componentRef }, { ...primitive("desk"), componentRef }, primitive("outside")]);
    const copied = createStudioBg3dObjectClipboardDocument({ document: source, selectedIds: new Set([componentRef.id]), sources: new Map() });
    expect([...copied.nodeIds]).toEqual(["chair", "desk"]);
    const pasted = prepareStudioBg3dObjectClipboardInsertion({ destination: source, source: copied.document, createId: ids() });
    const componentIds = new Set(pasted.incoming.nodes.map((node) => node.componentRef?.id));
    expect(componentIds.size).toBe(1); expect(componentIds.has(componentRef.id)).toBe(false); expect(componentIds.has(undefined)).toBe(false);
  });
  it("선택의 모든 자손과 내부 연결 복제를 보존하고 외부 연결은 독립시킨다", () => {
    const parent = primitive("parent"), child = { ...primitive("child", parent.id), linkedSourceId: "parent" };
    const outside = { ...primitive("outside"), linkedSourceId: "parent" };
    const source = scene([parent, child, outside]);
    const copied = createStudioBg3dObjectClipboardDocument({ document: source, selectedIds: new Set([parent.id]), sources: new Map() });
    expect([...copied.nodeIds]).toEqual(["parent", "child"]);
    const pasted = prepareStudioBg3dObjectClipboardInsertion({ destination: source, source: copied.document, createId: ids() });
    const [a, b] = pasted.incoming.nodes;
    expect(b.parentId).toBe(a.id); expect(b.linkedSourceId).toBe(a.id);
    expect(pasted.combined.nodes.slice(0, 3)).toEqual(source.nodes);
    const separate = createStudioBg3dObjectClipboardDocument({ document: source, selectedIds: new Set([outside.id]), sources: new Map() });
    expect(separate.document.nodes[0].linkedSourceId).toBeUndefined();
  });

  it("부모를 제외해 복사해도 회전·배율·이동의 실제 월드 행렬을 유지한다", () => {
    const parent = { ...primitive("parent"), transform: { position: [7, 2, -3] as const, rotation: [0, 0.6, 0] as const, scale: [2, 2, 2] as const } };
    const child = primitive("child", parent.id), source = scene([parent, child]);
    const copied = createStudioBg3dObjectClipboardDocument({ document: source, selectedIds: new Set([child.id]), sources: new Map() });
    const actual = copied.document.nodes[0]; expect(actual.parentId).toBeNull();
    const expectedWorld = calculateStudioBg3dThreeWorldMatrix(source.nodes.map((node) => ({ id: node.id, parentId: node.parentId, ...node.transform })), child.id);
    const actualWorld = calculateStudioBg3dThreeWorldMatrix([{ id: actual.id, ...actual.transform }], actual.id);
    if (!expectedWorld || !actualWorld) throw new Error("계층 행렬 fixture 실패");
    actualWorld.elements.forEach((value, index) => expect(value).toBeCloseTo(expectedWorld.elements[index], 8));
  });

  it("비균일 부모와 회전 자식의 shear를 조용히 변형하지 않는다", () => {
    const parent = { ...primitive("parent"), transform: { ...primitive("parent").transform, scale: [2, 1, 3] as const } };
    const child = { ...primitive("child", parent.id), transform: { ...primitive("child").transform, rotation: [0, 0.6, 0] as const } };
    expect(() => createStudioBg3dObjectClipboardDocument({ document: scene([parent, child]), selectedIds: new Set([child.id]), sources: new Map() })).toThrow("부모도 함께");
  });

  it("일반 텍스트와 이미지 복사를 방해하지 않고 손상·초과·비정본 입력을 거부한다", () => {
    const copied = createStudioBg3dObjectClipboardDocument({ document: scene([primitive("one")]), selectedIds: new Set(["one"]), sources: new Map() });
    const text = serializeStudioBg3dObjectClipboard(copied.document);
    expect(parseStudioBg3dObjectClipboard(text)).toEqual(copied.document);
    expect(parseStudioBg3dObjectClipboard("대사 텍스트")).toBeNull();
    expect(() => parseStudioBg3dObjectClipboard(STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX + "{" )).toThrow("손상");
    expect(() => parseStudioBg3dObjectClipboard(text + " ")).toThrow("손상");
    expect(() => parseStudioBg3dObjectClipboard(STUDIO_BG3D_OBJECT_CLIPBOARD_PREFIX + "x".repeat(400_000))).toThrow("한도");
  });

  it("카메라·컷·측정·숨김 태그 설정은 다른 프로젝트로 덮어쓰지 않는다", () => {
    const source = { ...scene([primitive("one")]), meta: { name: "원본 프로젝트", hiddenTags: ["hidden"] },
      camera: { ...createDefaultStudioBg3dSceneDocument().camera, position: [90, 3, 20] as const } };
    const copied = createStudioBg3dObjectClipboardDocument({ document: source, selectedIds: new Set(["one"]), sources: new Map() });
    expect(copied.document.meta).toBeUndefined(); expect(copied.document.camera).toEqual(createDefaultStudioBg3dSceneDocument().camera);
    const destination = { ...scene([]), meta: { name: "받는 프로젝트" } };
    const pasted = prepareStudioBg3dObjectClipboardInsertion({ destination, source: copied.document, createId: ids() });
    expect(pasted.combined.camera).toEqual(destination.camera); expect(pasted.combined.meta).toEqual(destination.meta);
  });

  it("쥔 물건만 복사하면 독립시키고 인물까지 복사하면 새 부모에 연결한다", () => {
    const f = materialFixture(); dispose.push(f.dispose);
    const handGrip = { side: "left", before: [] } as const;
    const document = normalizeStudioBg3dSceneDocument({
      ...f.document,
      nodes: f.document.nodes.map(node => node.id === "second" ? { ...node, parentId: "first", handGrip } : node),
    });
    const copy = (...selected: string[]) => createStudioBg3dObjectClipboardDocument({
      document, selectedIds: new Set(selected), sources: f.sources,
    }).document;
    const single = copy("second");
    expect(single.nodes).toHaveLength(1);
    expect(single.nodes[0].parentId).toBeNull();
    expect(single.nodes[0]).not.toHaveProperty("handGrip");
    const source = parseStudioBg3dObjectClipboard(serializeStudioBg3dObjectClipboard(copy("first", "second")));
    if (!source) throw new Error("인물과 소품을 읽지 못했습니다.");
    const pasted = prepareStudioBg3dObjectClipboardInsertion({ destination: f.document, source, createId: ids() });
    const [actorId, propId] = pasted.nodeIds;
    expect(pasted.combined.nodes.find(node => node.id === propId)).toMatchObject({ parentId: actorId, handGrip });
  });

  it("같은 모델의 서로 다른 공유 재질을 섞지 않고 실제 표면 모양을 보존한다", () => {
    const f = materialFixture(); dispose.push(f.dispose);
    const edited = planStudioBg3dMaterialEdit(f.document, f.sources, { type: "edit", target: f.target,
      definition: { ...f.target.definition, settings: { ...f.target.definition.settings, colorMode: "replace", color: "#ff2200" } } }).document;
    const copied = createStudioBg3dObjectClipboardDocument({ document: edited, selectedIds: new Set(["first"]), sources: f.sources });
    const pasted = prepareStudioBg3dObjectClipboardInsertion({ destination: f.document, source: copied.document, createId: ids() });
    const rows = collectStudioBg3dMaterialRows(pasted.combined, f.sources);
    expect(rows.find((row) => row.nodeId === "first")?.definition.settings.colorMode).toBe("original");
    const added = rows.filter((row) => row.nodeId === pasted.nodeIds[0] && row.slot.materialKey === f.target.slot.materialKey);
    expect(added.length).toBeGreaterThan(0); expect(added.every((row) => row.definition.settings.color === "#ff2200")).toBe(true);
    expect(added.every((row) => row.definition.id.startsWith("local:"))).toBe(true);
    expect(pasted.combined.attachments).toEqual(f.document.attachments);
  });

  it("외부 모델·재질 원본 누락이나 같은 해시의 권리 변경을 성공 처리하지 않는다", () => {
    const f = materialFixture(); dispose.push(f.dispose);
    expect(() => createStudioBg3dObjectClipboardDocument({ document: f.document, selectedIds: new Set(["first"]), sources: new Map() })).toThrow("원본");
    const source = createStudioBg3dObjectClipboardDocument({ document: f.document, selectedIds: new Set(["first"]), sources: f.sources }).document;
    const changed = { ...source, attachments: source.attachments.map((attachment) => ({ ...attachment, rights: { ...attachment.rights, commercialUse: false } })) };
    expect(() => prepareStudioBg3dObjectClipboardInsertion({ destination: f.document, source: changed, createId: ids() })).toThrow("출처");
  });

  it("반복 ID·노드 한도 초과를 쓰기 전에 중단한다", () => {
    const source = scene([primitive("one")]);
    expect(() => prepareStudioBg3dObjectClipboardInsertion({ destination: source, source, createId: () => "one" })).toThrow("식별자");
    const destination = { ...source, budgets: { ...source.budgets, complexity: { ...source.budgets.complexity, maxNodes: 1 } } };
    expect(() => prepareStudioBg3dObjectClipboardInsertion({ destination, source, createId: ids() })).toThrow("한도");
  });

  it("미리보기와 확정의 같은 월드 delta를 루트에 한 번만 적용한다", () => {
    const source = scene([primitive("parent"), primitive("child", "parent")]);
    const transformed = transformStudioBg3dObjectClipboard(source, new THREE.Matrix4().makeTranslation(10, -1, 2));
    expect(transformed.nodes[0].transform.position).toEqual([11, 1, 5]);
    expect(transformed.nodes[1].transform).toEqual(source.nodes[1].transform);
    expect(source.nodes[0].transform.position).toEqual([1, 2, 3]);
  });
});
