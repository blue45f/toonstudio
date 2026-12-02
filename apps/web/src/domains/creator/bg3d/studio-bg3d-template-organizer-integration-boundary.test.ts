import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

function source(file: string): string {
  return readFileSync(new URL(file, import.meta.url), "utf8");
}

const sceneOpsSource = source("./studio-bg3d-editor-scene-ops-host.ts");
const placementSource = source("./studio-bg3d-editor-placement-host.ts");
const transformSource = source("./studio-bg3d-editor-transform-host.ts");
const sidebarSource = source("./StudioBg3dEditorSidebar.tsx");
const sidebarExtrasSource = source("./StudioBg3dEditorSidebarExtras.tsx");
const userTemplatePanelSource = source("./StudioBg3dUserTemplateLibraryPanel.tsx");
const effectsSource = source("./useStudioBg3dEditorEffects.ts");
const runtimeBindingsSource = source("./studio-bg3d-editor-runtime-bindings.ts");
const organizerRuntimeSource = source("./studio-bg3d-template-organizer-runtime.ts");
const measurementTemplateSource = source("./studio-bg3d-measurement-template.ts");

function expectInOrder(value: string, markers: readonly string[]): void {
  let cursor = -1;
  for (const marker of markers) {
    const next = value.indexOf(marker, cursor + 1);
    expect(next, marker).toBeGreaterThan(cursor);
    cursor = next;
  }
}

describe("Studio BG3D template organizer integration boundary", () => {
  it("tags every built-in scene-template node as one instance and selects only its first root", () => {
    const start = sceneOpsSource.indexOf("const addSceneTemplate = (templateId: string) =>");
    const end = sceneOpsSource.indexOf("const addRoomBuild = (", start);
    const addTemplate = sceneOpsSource.slice(start, end);

    expectInOrder(addTemplate, [
      "instantiateSceneTemplate(template, live.primitives.length)",
      "allocateStudioBg3dTemplateInstanceNodeIds({",
      'sourceKind: "catalog"',
      "const parts = rawParts.map",
      "replaceCanonicalDocumentState(",
      // 프리셋 적용은 첫 루트 하나만 선택한다 — 111개 전부를 선택하던 구 동작은 버그였다.
      "setSelectedIds(new Set(allocation.nodeIds.slice(0, 1)))",
    ]);
  });

  it("tags user-template nodes before hydration and selects the complete committed group", () => {
    const start = placementSource.indexOf("async function applyUserTemplate(");
    const end = placementSource.indexOf("h.applyUserTemplate = applyUserTemplate", start);
    const applyTemplate = placementSource.slice(start, end);

    expectInOrder(applyTemplate, [
      "const templateNodeIds = allocateStudioBg3dMeasurementTemplateNodeIds({",
      "document: entry.document",
      "sourceId: entry.id",
      'if (!templateNodeIds) throw new Error("template-instance-id")',
      "instantiateBg3dTemplateDocument(",
      '() => templateNodeIds[templateNodeOrdinal++] ?? ""',
      "hydrateStudioBg3dDocumentToRuntime({",
      "orderStudioBg3dHierarchySelectionRootsFirst(insertedEntities)",
    ]);
    const allocate = measurementTemplateSource.slice(
      measurementTemplateSource.indexOf("export function allocateStudioBg3dMeasurementTemplateNodeIds("),
      measurementTemplateSource.indexOf("export function assertStudioBg3dTemplateHydration("),
    );
    expectInOrder(allocate, [
      "if (input.document.nodes.length === 0)",
      "readStudioBg3dSceneMeasurements(input.document).guides.length > 0 ? [] : null",
      "return allocateStudioBg3dTemplateInstanceNodeIds({",
      'sourceKind: "user"',
      "nodeCount: input.document.nodes.length",
      "occupiedNodeIds: input.occupiedNodeIds",
    ]);
  });

  it("commits arrange, reset, and delete as atomic history transitions", () => {
    const organizerHost = sceneOpsSource.slice(
      sceneOpsSource.indexOf("const templateInstances = collectStudioBg3dTemplateInstances"),
      sceneOpsSource.indexOf("// Refs shared across hosts"),
    );

    expect(organizerHost).toContain('import("./studio-bg3d-template-organizer-runtime")');
    expect(organizerRuntimeSource).toContain("planStudioBg3dTemplateInstanceArrangement({");
    expect(organizerRuntimeSource).toContain("h.readStudioBg3dTemplateNodeWorldBounds(node.id)");
    expect(organizerHost).toContain("h.readStudioBg3dTemplateNodeWorldBounds = (nodeId: string)");
    expect(organizerHost).toContain("readStudioBg3dTemplateStaticModelWorldBounds(");
    expect(organizerRuntimeSource).toContain("planStudioBg3dTemplateInstanceReset({");
    expect(organizerRuntimeSource).toContain("planStudioBg3dSceneEntityRemoval({");
    expect(organizerRuntimeSource.match(/commitImmediateHistoryTransition\(/gu)).toHaveLength(3);
    expect(organizerRuntimeSource.match(/replaceCanonicalDocumentState\(/gu)).toHaveLength(2);
    expect(organizerRuntimeSource).toContain("commitSceneEntityRemoval(plan)");
    expect(organizerHost).toContain("membershipInstanceIds: Object.freeze(");
    expect(organizerHost).toContain("sceneEpoch: ltInsertSceneEpochRef.current");
    expect(organizerRuntimeSource).toContain("requestOwnsCurrentSession(h, request)");
    expect(organizerRuntimeSource).toContain("requestMatchesCurrentScene(h, request)");
  });

  it("keeps hierarchy transforms and duplicates root-driven with remapped provenance", () => {
    // 2026-10-05 51b98af9a(연결 복제): 일반·연결 복제가 같은 구현을 공유하고 linked 플래그는
    // linkedSourceId만 가른다. 템플릿 식별자 재할당·계층 패치는 두 진입점 모두에 적용돼야 한다.
    const duplicateStart = sceneOpsSource.indexOf("const duplicateSelectedImpl = (linked: boolean) =>");
    const duplicateEnd = sceneOpsSource.indexOf("h.duplicateSelected = duplicateSelected", duplicateStart);
    const duplicate = sceneOpsSource.slice(duplicateStart, duplicateEnd);

    expect(duplicateStart).toBeGreaterThanOrEqual(0);
    expect(duplicateEnd).toBeGreaterThan(duplicateStart);
    expect(duplicate).toContain("const duplicateSelected = () => duplicateSelectedImpl(false);");
    expect(sceneOpsSource).toContain("const duplicateSelectedLinked = () => duplicateSelectedImpl(true);");
    expect(placementSource).toContain("orderStudioBg3dHierarchySelectionRootsFirst(insertedEntities)");
    expect(transformSource).toContain("hasStudioBg3dSelectedAncestor(");
    // 2026-10-25(b5302793): @ts-nocheck·any 정리로 추출된 호스트의 콜백 매개변수에 타입 주석이 붙었다.
    expect(transformSource).toContain("(ancestor: BgPrimitive | BgCustomModelInstance) => !isBgObjectTransformBlocked(ancestor)");
    expect(transformSource).toContain("p.id !== firstSelectedId && hasSelectedTransformDriverAncestor(p)");
    expect(transformSource).toContain("m.id !== firstSelectedId && hasSelectedTransformDriverAncestor(m)");
    expect(duplicate).toContain("allocateStudioBg3dTemplateInstanceNodeIds({");
    expect(duplicate).toContain("instance.baselineOffset[0] + 0.4");
    expect(duplicate).toContain("instance.baselineOffset[2] + 0.4");
    expect(duplicate).toContain("taggedCloneIdBySourceId");
    expect(duplicate).toContain("resolveStudioBg3dDuplicateHierarchyPatch({ source, clone, cloneIdBySourceId })");
  });

  it("wires the dedicated organizer through the existing template panel only", () => {
    expect(sidebarSource).toContain("templates={BG_SCENE_TEMPLATES}");
    expect(sidebarSource).toContain("templateCategories={BG_SCENE_TEMPLATE_CATEGORIES}");
    expect(sidebarSource).toContain("compositePresets={COMPOSITE_PRESETS}");
    expect(sidebarSource).toContain("templateInstances={h.templateInstanceSummaries}");
    expect(sidebarSource).toContain("onArrangeAllTemplateInstances={h.arrangeAllTemplateInstances}");
    expect(sidebarSource).toContain("onResetAllTemplateInstances={h.resetAllTemplateInstances}");
    expect(sidebarSource).toContain("onDeleteAllTemplateInstances={h.deleteAllTemplateInstances}");
  });

  it("owns saved user templates in the Templates tab instead of the Models tab", () => {
    expect(sidebarSource).toContain("<StudioBg3dUserTemplateLibraryPanel");
    expect(sidebarSource).toContain("entries={templateLibrary}");
    expect(sidebarSource).toContain("status={templateLibraryStatus}");
    expect(sidebarSource).toContain("notice={templateLibraryNotice}");
    // 2026-10-25(b5302793): @ts-nocheck·any 정리로 사이드바 콜백 매개변수에 타입 주석이 붙었다.
    expect(sidebarSource).toContain("onApply={(entry: any) => void applyUserTemplate(entry)}");
    expect(sidebarSource).toContain("onDelete={(id: string) => void handleDeleteTemplate(id)}");
    expect(sidebarSource).toContain("setTemplateLibraryLoadRevision((revision: number) => revision + 1)");
    expect(sidebarExtrasSource).not.toContain("내 템플릿");
    expect(userTemplatePanelSource).toContain("현재 장면을 내 템플릿으로 저장");
    expect(userTemplatePanelSource).toContain("다시 불러오기");
  });

  it("keeps secondary template-tab panels folded until the user opens them", () => {
    // 보조 패널(검증 장면·내 템플릿)은 기본 접힘 — 열릴 때만 마운트한다. 핵심인 씬 템플릿과
    // 방 만들기는 접힘 없이 바로 보인다.
    expect(sidebarSource).toContain('data-testid="bg3d-sidebar-verified-scenes-disclosure"');
    expect(sidebarSource).toContain('data-testid="bg3d-sidebar-user-template-library-disclosure"');
    expect(sidebarSource).toContain(
      "const [sidebarVerifiedScenesOpen, setSidebarVerifiedScenesOpen] = useSidebarState(false);",
    );
    expect(sidebarSource).toContain(
      "const [sidebarUserTemplateLibraryOpen, setSidebarUserTemplateLibraryOpen] = useSidebarState(false);",
    );
    expect(sidebarSource).toContain("{sidebarVerifiedScenesOpen ? (");
    expect(sidebarSource).toContain("{sidebarUserTemplateLibraryOpen ? (");
    expect(sidebarSource).toContain("<StudioBg3dSceneTemplatePanel");
    expect(sidebarSource).toContain("<StudioBg3dRoomBuilderPanel");
  });

  it("keeps the template surface out of initial BG3D activation until its tab opens", () => {
    expect(runtimeBindingsSource).not.toContain(
      'export { StudioBg3dSceneTemplatePanel } from "./StudioBg3dSceneTemplatePanel"',
    );
    expect(runtimeBindingsSource).toContain(
      'import("./StudioBg3dSceneTemplatePanel")',
    );
    expect(runtimeBindingsSource).toContain(
      'import("./StudioBg3dUserTemplateLibraryPanel")',
    );
    expect(sidebarSource).toContain('activePanelTab === "templates" ? (');
    expect(sidebarSource).toContain("<Suspense fallback={(");
    expect(sceneOpsSource).toContain('import("./studio-bg3d-template-organizer-runtime")');
  });

  it("loads and retries user templates only while the Templates tab owns the surface", () => {
    expect(effectsSource).toContain(
      'if (!open || activePanelTab !== "templates") return;',
    );
    expect(effectsSource).toContain("loadBg3dTemplates()");
    expect(effectsSource).toContain("templateLibraryLoadRevision,");
    expect(effectsSource).toContain("setTemplateLibraryNotice(null)");
    expect(effectsSource).toContain("resolveBg3dTemplateMigrationErrorByCode(cause.code)");
    expect(effectsSource).not.toContain(
      '(!modelsPanelActivated && activePanelTab !== "templates")',
    );
  });
});
