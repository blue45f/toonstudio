import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const attachHostsSource = readFileSync(
  new URL("./studio-bg3d-editor-attach-hosts.ts", import.meta.url),
  "utf8",
);
const templateSwitchHostSource = readFileSync(
  new URL("./studio-bg3d-editor-template-switch-host.ts", import.meta.url),
  "utf8",
);

describe("BG3D built-in template switch runtime boundary", () => {
  it("overrides the legacy scene-ops command before downstream hosts capture it", () => {
    const sceneOps = attachHostsSource.indexOf("attachStudioBg3dEditorSceneOpsHost(h)");
    const templateSwitch = attachHostsSource.indexOf("attachStudioBg3dEditorTemplateSwitchHost(");
    const transform = attachHostsSource.indexOf("attachStudioBg3dEditorTransformHost(h)");

    expect(sceneOps).toBeGreaterThan(-1);
    expect(templateSwitch).toBeGreaterThan(sceneOps);
    expect(transform).toBeGreaterThan(templateSwitch);
  });

  it("does not switch templates while physics owns transient runtime state", () => {
    const physicsGuard = templateSwitchHostSource.indexOf(
      "isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)",
    );
    const liveRuntime = templateSwitchHostSource.indexOf(
      "const live = physicsRuntimeSourceRef.current",
    );

    expect(physicsGuard).toBeGreaterThan(-1);
    expect(liveRuntime).toBeGreaterThan(physicsGuard);
  });

  it("plans one catalog slot and refuses silent dependent-object deletion", () => {
    expect(templateSwitchHostSource).toContain("planStudioBg3dCatalogTemplateSwitch({");
    expect(templateSwitchHostSource).toContain("if (!switchPlan)");
    expect(templateSwitchHostSource).toContain("switchPlan.retainedPrimitives");
    expect(templateSwitchHostSource).toContain("switchPlan.retainedCustomModels");
    expect(templateSwitchHostSource).not.toContain("live.primitives.length");
  });

  it("captures the exact live state and commits one history transition before publication", () => {
    const snapshot = templateSwitchHostSource.indexOf(
      "const before = createStudioBg3dHistorySnapshot({",
    );
    const history = templateSwitchHostSource.indexOf("commitImmediateHistoryTransition(");
    const canonicalCommit = templateSwitchHostSource.indexOf(
      "replaceCanonicalDocumentState({",
    );

    expect(snapshot).toBeGreaterThan(-1);
    expect(history).toBeGreaterThan(snapshot);
    expect(canonicalCommit).toBeGreaterThan(history);
    expect(templateSwitchHostSource.match(/commitImmediateHistoryTransition\(/gu)).toHaveLength(1);
    expect(templateSwitchHostSource.match(/replaceCanonicalDocumentState\(\{/gu)).toHaveLength(1);
    expect(templateSwitchHostSource).not.toContain("physicsRuntimeSourceRef.current =");
    expect(templateSwitchHostSource).not.toContain("setPrimitives(nextPrimitives)");
    expect(templateSwitchHostSource).not.toContain("setCustomModels(nextCustomModels)");
    expect(templateSwitchHostSource).toContain("primitives: nextPrimitives");
    expect(templateSwitchHostSource).toContain("customModels: nextCustomModels");
    expect(templateSwitchHostSource).toContain("primitives: live.primitives");
    expect(templateSwitchHostSource).toContain("customModels: live.customModels");
    expect(templateSwitchHostSource).toContain("document: live.document");
    expect(templateSwitchHostSource).toContain("live.document,\n      before,");
  });

  it("selects the replacement hierarchy's first root and clears stale errors only after success", () => {
    // #3136부터 교체 계층 전체가 아니라 첫 번째 루트 하나만 고른다. 교실 템플릿처럼 111개가 한꺼번에
    // 선택돼 변환 핸들과 선택 배지가 방 전체를 덮지 않게 하기 위해서다.
    const roots = templateSwitchHostSource.indexOf(
      "const selectedRoots = orderStudioBg3dHierarchySelectionRootsFirst(parts);",
    );
    const select = templateSwitchHostSource.indexOf("setSelectedIds(new Set(selectedRoots.slice(0, 1)))");
    const clearError = templateSwitchHostSource.indexOf("setError(null)", select);
    const canonicalCommit = templateSwitchHostSource.indexOf("replaceCanonicalDocumentState({");

    expect(roots).toBeGreaterThan(canonicalCommit);
    expect(select).toBeGreaterThan(roots);
    expect(clearError).toBeGreaterThan(select);
    expect(templateSwitchHostSource.match(/setSelectedIds\(/gu)).toHaveLength(1);
  });
});
