import { describe, expect, it } from "vitest";

import { buildStudioAssetRightsManifest } from "../assets/asset-rights-manifest";
import { projectStudioAssetRightsUsages } from "../assets/asset-rights-projection";
import { planStudioBg3dLtLayers } from "../bg3d/studio-bg3d-lt-layer-plan";
import {
  createDefaultStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "../bg3d/studio-bg3d-scene-document";

import type { El } from "../studio-element-model";

function image(overrides: Partial<Extract<El, { type: "image" }>> = {}) {
  return {
    id: "image-1",
    type: "image",
    src: "data:image/png;base64,AA==",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    ...overrides,
  } as Extract<El, { type: "image" }>;
}

describe("projectStudioAssetRightsUsages", () => {
  it("projects placed community and builtin assets with their persisted licenses", () => {
    const usages = projectStudioAssetRightsUsages([
      {
        id: "page-1",
        elements: [
          image({
            id: "community-image",
            communityAssetCredit: {
              assetId: "asset-1",
              authorName: "윤",
              licenseId: "cc-by-4.0",
              licenseLabel: "CC BY",
              attributionText: "윤 · 원본",
              attributionRequired: true,
              commercialUse: true,
              containsAi: false,
            },
          }),
          image({
            id: "builtin-image",
            builtinRasterAssetId: "builtin-raster-school-corridor",
          }),
        ],
      },
    ]);

    expect(usages).toEqual([
      expect.objectContaining({
        assetId: "asset-1",
        pageId: "page-1",
        elementId: "community-image",
        licenseId: "cc-by-4.0",
        source: { kind: "community", id: "asset-1" },
      }),
      expect.objectContaining({
        assetId: "builtin-raster-school-corridor",
        licenseId: "toonspectrum-standard",
        source: { kind: "builtin", id: "builtin-raster-school-corridor" },
      }),
    ]);
  });

  it("keeps unknown uploads, AI generations and 3D captures fail-closed", () => {
    const usages = projectStudioAssetRightsUsages([
      {
        id: "page-1",
        elements: [
          image(),
          image({
            id: "ai-image",
            aiProvenance: {
              provider: "example",
              model: "image-v1",
              action: "generated",
            },
          }),
          image({ id: "3d-image", bg3dScene: {} as never }),
        ],
      },
    ]);

    expect(usages.map((usage) => ({
      assetId: usage.assetId,
      source: usage.source?.kind,
      licenseId: usage.licenseId,
    }))).toEqual([
      { assetId: "local:image-1", source: "local-upload", licenseId: "unknown" },
      { assetId: "ai:ai-image", source: "ai-generated", licenseId: "unknown" },
      { assetId: "3d:3d-image", source: "3d-library", licenseId: "unknown" },
    ]);
  });

  it("does not turn authored vector and drawing elements into external assets", () => {
    const usages = projectStudioAssetRightsUsages([
      {
        id: "page-1",
        elements: [
          { id: "text-1", type: "text", text: "안녕" } as El,
          { id: "draw-1", type: "draw", points: [] } as unknown as El,
        ],
      },
    ]);

    expect(usages).toEqual([]);
  });

  it("projects verified CC0 1.0 rights for procedural 3D presets and Market CC0 3D models across all LT layers", () => {
    const proceduralScene: StudioBg3dSceneDocument = {
      ...createDefaultStudioBg3dSceneDocument(),
      nodes: [
        {
          id: "node-floor",
          name: "바닥",
          kind: "primitive",
          primitiveKind: "box",
          color: "#ece7dd",
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [6, 0.2, 6] },
          visible: true,
          locked: false,
          castsShadow: true,
          receivesShadow: true,
        },
      ],
    };
    const marketCc0Scene: StudioBg3dSceneDocument = {
      ...createDefaultStudioBg3dSceneDocument(),
      attachments: [
        {
          id: "att-cc0-chair",
          name: "chair.glb",
          mime: "model/gltf-binary" as const,
          byteSize: 2048,
          hash: `sha256:${"a".repeat(64)}`,
          source: "local-library" as const,
          rights: {
            status: "public-domain" as const,
            commercialUse: true,
            attributionRequired: false,
            licenseName: "CC0 1.0",
            attribution: "Poly Haven",
          },
        },
      ],
      nodes: [
        {
          id: "node-chair",
          name: "의자",
          kind: "model",
          attachmentId: "att-cc0-chair",
          transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
          visible: true,
          locked: false,
          castsShadow: true,
          receivesShadow: true,
        },
      ],
    };
    const unverifiedScene = {
      ...createDefaultStudioBg3dSceneDocument(),
      attachments: [
        {
          id: "att-user-upload",
          name: "custom.glb",
          mime: "model/gltf-binary" as const,
          byteSize: 4096,
          hash: `sha256:${"b".repeat(64)}`,
          source: "upload" as const,
          rights: {
            status: "unknown" as const,
            commercialUse: false,
            attributionRequired: true,
          },
        },
      ],
    };

    const png = "data:image/png;base64,iVBORw0KGgo=";
    const template = image({ id: "tpl", src: png, width: 640, height: 360 });
    type ImageElement = Extract<El, { type: "image" }>;
    const cc0Plan = planStudioBg3dLtLayers<ImageElement, StudioBg3dSceneDocument>({
      elements: [],
      groups: [],
      render: {
        kind: "separated",
        width: 640,
        height: 360,
        bg3dScene: marketCc0Scene,
        layers: [
          { role: "color", pngDataUrl: png, width: 640, height: 360 },
          { role: "tone", pngDataUrl: png, width: 640, height: 360 },
          { role: "main-line", pngDataUrl: png, width: 640, height: 360 },
        ],
      },
      allocations: {
        bundleId: "bundle-cc0",
        groupId: "group-cc0",
        elementIds: { color: "lt-color", tone: "lt-tone", "main-line": "lt-main" },
      },
      newElementTemplate: template,
    });
    expect(cc0Plan.ok).toBe(true);
    if (!cc0Plan.ok) return;

    const procPlan = planStudioBg3dLtLayers<ImageElement, StudioBg3dSceneDocument>({
      elements: cc0Plan.nextElements,
      groups: cc0Plan.nextGroups,
      render: {
        kind: "separated",
        width: 640,
        height: 360,
        bg3dScene: proceduralScene,
        layers: [
          { role: "color", pngDataUrl: png, width: 640, height: 360 },
          { role: "main-line", pngDataUrl: png, width: 640, height: 360 },
        ],
      },
      allocations: {
        bundleId: "bundle-proc",
        groupId: "group-proc",
        elementIds: { color: "proc-color", "main-line": "proc-main" },
      },
      newElementTemplate: template,
    });
    expect(procPlan.ok).toBe(true);
    if (!procPlan.ok) return;

    const usages = projectStudioAssetRightsUsages([
      { id: "page-1", elements: procPlan.nextElements as unknown as El[] },
    ]);
    expect(usages).toHaveLength(5);
    for (const usage of usages) {
      expect(usage.licenseId).toBe("cc0-1.0");
      expect(usage.attributionRequired).toBe(false);
    }
    const cc0Anchor = usages.find((u) => u.elementId === "lt-main");
    expect(cc0Anchor).toMatchObject({
      licenseId: "cc0-1.0",
      commercialUse: "allowed",
      aiTraining: "not-applicable",
      redistribution: "allowed",
      attributionText: "Poly Haven",
    });
    const procAnchor = usages.find((u) => u.elementId === "proc-main");
    expect(procAnchor).toMatchObject({
      licenseId: "cc0-1.0",
      commercialUse: "allowed",
      aiTraining: "not-applicable",
      redistribution: "allowed",
    });

    const manifest = buildStudioAssetRightsManifest({
      workId: "work-bg3d-cc0",
      usages,
      attestation: {
        status: "confirmed",
        reviewedAt: "2026-12-25T00:00:00.000Z",
        reviewer: "작가",
      },
    });
    expect(manifest.diagnostics).toEqual([]);
    expect(manifest.readyForPublishPreflight).toBe(true);

    const unverifiedUsages = projectStudioAssetRightsUsages([
      {
        id: "page-2",
        elements: [image({ id: "unverified-3d", bg3dScene: unverifiedScene as never })],
      },
    ]);
    expect(unverifiedUsages[0]).toMatchObject({
      assetId: "3d:unverified-3d",
      licenseId: "unknown",
      commercialUse: "unknown",
    });
  });

  it("fails closed on adversarial BG3D CC0 bypass vectors in both Rights BOM projection and LT layer generation", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    type ImageElement = Extract<El, { type: "image" }>;
    const primitiveNode = {
      id: "node-box",
      name: "상자",
      kind: "primitive" as const,
      primitiveKind: "box" as const,
      color: "#d8d4ca",
      transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      visible: true,
      locked: false,
      castsShadow: true,
      receivesShadow: true,
    } as const;
    const baseAttachment = {
      id: "att-1",
      name: "asset.glb",
      mime: "model/gltf-binary" as const,
      byteSize: 2048,
      hash: `sha256:${"c".repeat(64)}`,
      source: "local-library" as const,
      rights: {
        status: "public-domain" as const,
        commercialUse: true,
        attributionRequired: false,
        licenseName: "CC0 1.0",
        attribution: "Poly Haven",
      },
    };
    const proceduralBase = {
      ...createDefaultStudioBg3dSceneDocument(),
      nodes: [primitiveNode],
    };

    const adversarialCases: ReadonlyArray<{
      readonly label: string;
      readonly scene: unknown;
      readonly elementPatch?: Partial<ImageElement>;
    }> = [
      {
        label: "user upload claiming public-domain CC0 1.0",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{ ...baseAttachment, source: "upload" }],
        },
      },
      {
        label: "bundled source instead of local-library",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{ ...baseAttachment, source: "bundled" }],
        },
      },
      {
        label: "loose CC0 substring with attributionRequired=true",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{
            ...baseAttachment,
            rights: {
              ...baseAttachment.rights,
              licenseName: "CC BY 4.0 (derived from CC0)",
              attributionRequired: true,
            },
          }],
        },
      },
      {
        label: "negated CC0 string",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{
            ...baseAttachment,
            rights: { ...baseAttachment.rights, licenseName: "Not CC0" },
          }],
        },
      },
      {
        label: "strict CC0 licenseName with attributionRequired=true",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{
            ...baseAttachment,
            rights: { ...baseAttachment.rights, attributionRequired: true },
          }],
        },
      },
      {
        label: "strict CC0 licenseName with non-public-domain status",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{
            ...baseAttachment,
            rights: { ...baseAttachment.rights, status: "licensed" },
          }],
        },
      },
      {
        label: "missing commercialUse (undefined)",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [{
            ...baseAttachment,
            rights: {
              status: "public-domain",
              commercialUse: undefined,
              attributionRequired: false,
              licenseName: "CC0 1.0",
            },
          }],
        },
      },
      {
        label: "procedural attachments=[] with element.vrmScene attached",
        scene: proceduralBase,
        elementPatch: { vrmScene: { version: 1 } as never },
      },
      {
        label: "procedural attachments=[] with pinnedVersionedCut.source.linkedVrm",
        scene: {
          ...proceduralBase,
          pinnedVersionedCut: {
            id: "cut-1",
            source: { linkedVrm: { version: 1, documentScope: `sha256:${"d".repeat(64)}`, characters: [] } },
          },
        },
      },
      {
        label: "verified CC0 attachment with pinnedVersionedCut.source.linkedVrm",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [baseAttachment],
          pinnedVersionedCut: {
            id: "cut-2",
            source: { linkedVrm: { version: 1, documentScope: `sha256:${"e".repeat(64)}`, characters: [] } },
          },
        },
      },
      {
        label: "attachments=[] with unattached custom model node",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [],
          nodes: [
            primitiveNode,
            {
              id: "node-rogue-model",
              name: "미등록 모델",
              kind: "model",
              attachmentId: "att-missing",
              transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
              visible: true,
              locked: false,
              castsShadow: true,
              receivesShadow: true,
            },
          ],
        },
      },
      {
        label: "verified CC0 attachment plus unattached dangling model node",
        scene: {
          ...createDefaultStudioBg3dSceneDocument(),
          attachments: [baseAttachment],
          nodes: [
            {
              id: "node-rogue-model-2",
              name: "미등록 모델",
              kind: "model",
              attachmentId: "att-unverified",
              transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
              visible: true,
              locked: false,
              castsShadow: true,
              receivesShadow: true,
            },
          ],
        },
      },
      {
        label: "empty stub with attachments=[] and nodes=[]",
        scene: createDefaultStudioBg3dSceneDocument(),
      },
    ];

    for (const [index, entry] of adversarialCases.entries()) {
      const projected = projectStudioAssetRightsUsages([
        {
          id: "page-adv",
          elements: [image({ id: `adv-${index}`, bg3dScene: entry.scene as never, ...entry.elementPatch })],
        },
      ]);
      expect(projected[0], entry.label).toMatchObject({
        assetId: `3d:adv-${index}`,
        licenseId: "unknown",
        commercialUse: "unknown",
        aiTraining: "unknown",
        redistribution: "unknown",
      });

      const template = image({ id: `tpl-${index}`, src: png, width: 640, height: 360, ...entry.elementPatch });
      const ltPlan = planStudioBg3dLtLayers<ImageElement, unknown>({
        elements: [],
        groups: [],
        render: {
          kind: "separated",
          width: 640,
          height: 360,
          bg3dScene: entry.scene,
          layers: [
            { role: "color", pngDataUrl: png, width: 640, height: 360 },
            { role: "main-line", pngDataUrl: png, width: 640, height: 360 },
          ],
        },
        allocations: {
          bundleId: `bundle-adv-${index}`,
          groupId: `group-adv-${index}`,
          elementIds: { color: `adv-color-${index}`, "main-line": `adv-main-${index}` },
        },
        newElementTemplate: template,
      });
      expect(ltPlan.ok, entry.label).toBe(true);
      if (!ltPlan.ok) continue;
      for (const layerEl of ltPlan.nextElements) {
        expect(layerEl.communityAssetCredit, `${entry.label} (${layerEl.id})`).toBeUndefined();
      }
      const ltUsages = projectStudioAssetRightsUsages([
        { id: "page-lt-adv", elements: ltPlan.nextElements as unknown as El[] },
      ]);
      for (const usage of ltUsages) {
        expect(usage.licenseId, `${entry.label} (${usage.elementId})`).toBe("unknown");
      }
    }

    // Updating a verified CC0 LT bundle with an unverified upload strips stale derived credits.
    const verifiedTemplate = image({ id: "tpl-upgrade", src: png, width: 640, height: 360 });
    const initialPlan = planStudioBg3dLtLayers<ImageElement, unknown>({
      elements: [],
      groups: [],
      render: {
        kind: "separated",
        width: 640,
        height: 360,
        bg3dScene: proceduralBase,
        layers: [
          { role: "color", pngDataUrl: png, width: 640, height: 360 },
          { role: "main-line", pngDataUrl: png, width: 640, height: 360 },
        ],
      },
      allocations: {
        bundleId: "bundle-revoke",
        groupId: "group-revoke",
        elementIds: { color: "rev-color", "main-line": "rev-main" },
      },
      newElementTemplate: verifiedTemplate,
    });
    expect(initialPlan.ok).toBe(true);
    if (!initialPlan.ok) return;
    expect(initialPlan.nextElements.find((el) => el.id === "rev-color")?.communityAssetCredit?.licenseId).toBe("cc0-1.0");

    const updatedPlan = planStudioBg3dLtLayers<ImageElement, unknown>({
      elements: initialPlan.nextElements,
      groups: initialPlan.nextGroups,
      targetElementId: "rev-main",
      render: {
        kind: "separated",
        width: 640,
        height: 360,
        bg3dScene: { ...createDefaultStudioBg3dSceneDocument(), attachments: [{ ...baseAttachment, source: "upload" }] },
        layers: [
          { role: "color", pngDataUrl: png, width: 640, height: 360 },
          { role: "main-line", pngDataUrl: png, width: 640, height: 360 },
        ],
      },
    });
    expect(updatedPlan.ok).toBe(true);
    if (!updatedPlan.ok) return;
    expect(updatedPlan.nextElements.find((el) => el.id === "rev-color")?.communityAssetCredit).toBeUndefined();
  });
});
