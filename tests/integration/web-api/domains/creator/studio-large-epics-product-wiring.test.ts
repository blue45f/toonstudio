import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = join(process.cwd());
const source = (relativePath: string) =>
  readFileSync(join(repoRoot, relativePath), "utf8");

describe("large Studio epic product wiring", () => {
  it("connects the advanced AI surface to append-only reviewed proposals", () => {
    const advancedTools = source(
      "apps/web/src/domains/creator/ai/StudioAdvancedAiTools.tsx",
    );
    const connectedPanel = source(
      "apps/web/src/domains/creator/ai/StudioConnectedStrokeProposalPanel.tsx",
    );
    const bridge = source(
      "apps/web/src/domains/creator/ai/studio-stroke-proposal-bridge.ts",
    );

    expect(advancedTools).toContain("<StudioConnectedStrokeProposalPanel />");
    expect(connectedPanel).toContain("useStudioStrokeProposalBridgeSnapshot()");
    expect(connectedPanel).toContain("applyStudioStrokeProposalTransaction");
    expect(bridge).toContain("export function useStudioAiCanvasBridge");
    expect(bridge).toContain("transaction.addedStrokes.forEach");
    expect(bridge).toContain("const { ownerId, documentId, elements, appendElement } = input;");
    expect(bridge).toContain("appendElement(cloneElementForProposal(source, transaction, index))");
    expect(bridge).toContain("cloneElementForProposal");
  });

  it("keeps 3D generation authenticated and reachable from the AI workspace", () => {
    const advancedTools = source(
      "apps/web/src/domains/creator/ai/StudioAdvancedAiTools.tsx",
    );
    const aiWorkspace = source(
      "apps/web/src/domains/creator/ai/StudioAiToolPopoverBody.tsx",
    );
    const panel = source(
      "apps/web/src/domains/creator/ai/StudioAi3dGenerationPanel.tsx",
    );

    expect(advancedTools).toContain("useUnifiedAiAuxSettings()");
    expect(advancedTools).toContain("userId && showPanel");
    expect(advancedTools).toContain("hasProviderKey || (userId !== undefined && historyOwner === userId)");
    expect(advancedTools).toContain("onClick={() => setHistoryOwner(userId)}");
    expect(panel).toContain("const historyOnly = availableProviders.length === 0");
    const inputValidation = panel.match(/const inputValid =([^;]*);/u)?.[1];
    expect(inputValidation).toBeDefined();
    expect(inputValidation).toMatch(/(?:^|&&)\s*!historyOnly\s*&&/u);
    expect(panel).toContain('historyOnly ? history.filter(item => item.state === "ready") : history');
    expect(advancedTools).toContain(
      "STUDIO_3D_PROVIDERS.filter((provider) => Boolean(studio3dProviderKey(aux.settings, provider)))",
    );
    expect(advancedTools).toContain("const hasProviderKey = availableProviders.length > 0");
    expect(advancedTools).toContain(
      "providerApiKeyFor: (provider) => studio3dProviderKey(getUnifiedAiAuxSettings(), provider)",
    );
    expect(advancedTools).not.toContain("providerApiKey:");
    expect(advancedTools).toContain("availableProviders={availableProviders}");
    expect(advancedTools).toContain("onInsertArtifact={");
    expect(advancedTools).toContain("onSaveArtifact={");
    expect(aiWorkspace).toContain("<StudioAdvancedAiTools");
    const editor = source("apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx");
    expect(editor).toContain("const modelBridge = useStudioGenerated3dHostBridge(");
    expect(editor).toContain("<StudioGeneratedModelContext.Provider value={modelBridge}>");
    expect(aiWorkspace).toContain("const modelBridge = useContext(StudioGeneratedModelContext)");
    expect(aiWorkspace).toContain("onInsertGenerated3d={modelBridge && !masterEditMode");
    expect(aiWorkspace).toContain('data-studio-ai-translation-launcher="true"');
    expect(aiWorkspace).toContain('data-studio-ai-localization-qa-launcher="true"');
    expect(panel).toContain("readonly client: Studio3dGenerationHttpClient");
    expect(panel).toContain("readonly onInsertArtifact?:");
    expect(panel).toContain("readonly onSaveArtifact?:");
  });

  it("registers the 3D generation controller and service in the Studio AI API module", () => {
    const moduleSource = source(
      "apps/api/src/modules/studio-ai/studio-ai.module.ts",
    );

    expect(moduleSource).toContain("Studio3dGenerationController");
    expect(moduleSource).toContain("Studio3dGenerationService");
  });

  it("keeps perceptual color sliders on the shared Lab conversion core", () => {
    const sliders = source(
      "apps/web/src/domains/creator/color/StudioColorSlidersPanel.tsx",
    );
    const labCore = source(
      "apps/web/src/domains/creator/workspace/lab-color.ts",
    );

    expect(sliders).toContain('from "../workspace/lab-color"');
    expect(sliders).toContain("hexToLab");
    expect(sliders).toContain("labToHex");
    expect(labCore).toContain("export function hexToLab");
    expect(labCore).toContain("export function labToHex");
  });
});
