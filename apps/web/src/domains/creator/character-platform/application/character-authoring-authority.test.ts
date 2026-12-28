import { describe, expect, it } from "vitest";

import {
  CharacterAuthoringAuthority,
  dispatchCharacterAuthoringCommand,
  type CharacterAuthoringCommand,
} from "./character-authoring-authority";
import {
  createCharacterDocumentV2,
  projectCharacterRecipeV1,
} from "../document/character-document";
import {
  migrateCharacterDocumentV2ToV3,
  validateCharacterDocumentV3,
} from "../document/character-document-document";
import { fixtureDocument } from "../project/character-project.test-fixture";

import type { CharacterRecipe } from "../sculpt-workspace/character-sculpt-contract";

const recipe: CharacterRecipe = {
  version: 1,
  slots: {
    "face-shape": null,
    eyes: null,
    irises: null,
    nose: null,
    mouth: null,
    ears: null,
    hair: null,
    body: null,
    top: null,
    bottom: null,
    shoes: null,
    accessory: [],
    expression: null,
    pose: null,
    "hand-pose": null,
  },
  colors: {
    skin: null,
    hairBase: null,
    hairTip: null,
    iris: null,
    top: null,
    bottom: null,
    shoes: null,
  },
  handSide: "both",
};

function document() {
  return migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:authority",
    model: {
      assetId: "hero",
      assetVersion: "1",
      contentSha256: null,
      mode: "canonical",
      topologyFamily: "toon-standard",
      topologyRevision: "topology:v1",
      rigRevision: "rig:v1",
      morphRevision: "morph:v1",
      rendererRevision: "renderer:v1",
    },
    compatibility: {
      grade: "canonical",
      supported: [],
      partial: [],
      unsupported: [],
      sourceRevision: "manifest:v1",
    },
    recipe: projectCharacterRecipeV1(recipe),
    colors: recipe.colors,
    revision: 2,
    now: "2026-09-24T00:00:00.000Z",
  }));
}

function colorCommand(revision = 2): CharacterAuthoringCommand {
  return {
    commandId: "character.color/iris-blue",
    label: "눈동자 색",
    source: "user",
    expectedDocumentId: "character:authority",
    expectedRevision: revision,
    committedAt: "2026-09-24T00:01:00.000Z",
    operations: [{ kind: "set-color", target: "iris", color: "#3366ff" }],
  };
}

describe("Character V3 authoring authority", () => {
  it("포즈와 피부·눈·머리 색에는 펜선을 유지하고 표정·체형·의상·모델·획 변경에는 다시 투영한다", () => {
    const authority = new CharacterAuthoringAuthority(fixtureDocument());
    const before = authority.getSnapshot().document;
    const preview = (next: typeof before) => {
      const result = authority.beginPreview({
        ...colorCommand(before.revision), expectedDocumentId: before.documentId,
        operations: [{ kind: "restore-document", document: next }],
      }, true);
      expect(result.status).toBe("applied");
      const candidate = authority.getSnapshot().previewDocument;
      if (!candidate) throw new Error("미리보기가 없습니다.");
      return candidate;
    };
    const posed = preview({ ...before, pose: { ...before.pose, root: { ...before.pose.root, position: [0.1, 0, 0] } } });
    expect(posed.surfaceInk).toBe(before.surfaceInk);
    expect(posed.groom).toBe(before.groom);
    expect(posed.geometryStrokes).toBe(before.geometryStrokes);
    const colors = { ...before.look.colors, skin: "#eecbaa", iris: "#552211", hairBase: "#112233" };
    const tinted = preview({ ...before, look: { ...before.look, colors } });
    expect(tinted.surfaceInk).toBe(before.surfaceInk);
    expect(tinted.look.colors).toEqual(colors);
    const dressed = preview({ ...before, look: { ...before.look, colors: { ...colors, top: "#117766" } } });
    expect(dressed.surfaceInk).not.toBe(before.surfaceInk);
    const scaled = preview({ ...tinted, deformation: { layers: [{
      kind: "proportion", layerId: "body", name: "체형", enabled: true, measurements: { legLength: 1.1 },
    }] } });
    expect(scaled.surfaceInk).not.toBe(before.surfaceInk);
    expect(scaled.surfaceInk.layers).toBe(before.surfaceInk.layers);
    const edited = preview({ ...tinted, surfaceInk: { ...before.surfaceInk,
      layers: before.surfaceInk.layers.map(layer => ({ ...layer, opacity: 0.43 })),
    } });
    expect(edited.surfaceInk.layers[0].opacity).toBe(0.43);
    expect(edited.surfaceInk.layers).not.toBe(before.surfaceInk.layers);
    const expression = preview({ ...before, expression: { ...before.expression, weights: { happy: 0.6 } } });
    expect(expression.surfaceInk).not.toBe(before.surfaceInk);
    expect(expression.surfaceInk).toEqual(before.surfaceInk);
    expect(expression.groom).toBe(before.groom);
    const model = preview({ ...before, model: { ...before.model, assetId: "other" } });
    expect(model.groom).not.toBe(before.groom);
    expect(model.surfaceInk).not.toBe(before.surfaceInk);
    expect(model.geometryStrokes).not.toBe(before.geometryStrokes);
    const cleared = preview({ ...before, surfaceInk: { version: 1, layers: [] } });
    expect(cleared.surfaceInk.layers).toHaveLength(0);
    expect(authority.cancelPreview()).toBe(true);
    expect(authority.getSnapshot().document).toBe(before);
    expect(before.surfaceInk.layers[0].strokes).toHaveLength(2);
  });

  it("고급 편집에서 팔을 바꿔도 손과 잠금을 유지하고 직접 바꾼 손만 자동 적용에서 뺀다", () => {
    const base = document();
    const fixedControllers = [{ id: "lock", bone: "rightHand", lockPosition: false, lockRotation: true }];
    const finger = [0, 0, 0, 1] as const;
    const moved = [0, 0, 0.6, 0.8] as const;
    const before = { ...base, pose: { ...base.pose, bones: { leftIndexDistal: finger, rightIndexDistal: finger } } };
    const owner = new CharacterAuthoringAuthority({
      ...before, pose: { ...before.pose, fixedControllers, presetHands: ["left", "right"] },
    });
    const sync = (previousProjection: typeof base, projection: typeof base) => {
      const command = colorCommand(owner.getSnapshot().document.revision);
      expect(owner.dispatch({ ...command, operations: [{
        kind: "sync-compatibility-projection", sourceFingerprint: "source", previousProjection, projection,
      }] }).status).toBe("applied");
      return owner.getSnapshot().document.pose;
    };
    const arm = { ...base, pose: { ...base.pose, poseId: "manual", bones: { ...before.pose.bones, leftUpperArm: moved } } };
    expect(sync(before, arm)).toMatchObject({ presetHands: ["left", "right"], fixedControllers });
    const hand = { ...base, pose: { ...arm.pose, bones: { ...arm.pose.bones, leftIndexDistal: moved } } };
    expect(sync(arm, hand)).toMatchObject({ presetHands: ["right"], fixedControllers, bones: { leftIndexDistal: moved } });
    expect(owner.undo()).toBe(true);
    expect(owner.getSnapshot().document.pose.presetHands).toEqual(["left", "right"]);
  });

  it("commits multiple serializable operations as one revision", () => {
    const before = document();
    const result = dispatchCharacterAuthoringCommand(before, {
      ...colorCommand(),
      operations: [
        ...colorCommand().operations,
        {
          kind: "set-slot",
          slot: "hair",
          selection: {
            entryId: "hair:bob",
            entryVersion: "1",
            providerId: "toonstudio-builtin",
            catalogRevision: "catalog:v1",
          },
        },
      ],
    });

    expect(result.receipt.status).toBe("applied");
    expect(result.document.revision).toBe(3);
    expect(result.document.look.colors.iris).toBe("#3366ff");
    expect(result.document.recipe.slots.hair?.entryId).toBe("hair:bob");
    expect(result.receipt.changedSections).toEqual(["recipe", "look"]);
  });

  it("supports transient preview, one-step commit, undo and redo", () => {
    const authority = new CharacterAuthoringAuthority(document());
    expect(authority.beginPreview(colorCommand()).status).toBe("applied");
    expect(authority.getSnapshot().document.look.colors.iris).toBeNull();
    expect(authority.getSnapshot().previewDocument?.look.colors.iris).toBe("#3366ff");

    const committed = authority.commitPreview("2026-09-24T00:02:00.000Z");
    expect(committed?.status).toBe("applied");
    expect(authority.getSnapshot().document.revision).toBe(3);
    expect(authority.getSnapshot().historyLength).toBe(1);

    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.revision).toBe(4);
    expect(authority.getSnapshot().document.look.colors.iris).toBeNull();
    expect(authority.redo()).toBe(true);
    expect(authority.getSnapshot().document.revision).toBe(5);
    expect(authority.getSnapshot().document.look.colors.iris).toBe("#3366ff");
  });

  it("여러 번 되돌려도 다음 명령을 표시하고 실제 변경이 생길 때만 다시 실행할 기록을 지운다", () => {
    const authority = new CharacterAuthoringAuthority(document());
    const snapshot = authority.getSnapshot;
    expect(authority.dispatch(colorCommand()).status).toBe("applied");
    expect(authority.dispatch({
      ...colorCommand(snapshot().document.revision),
      commandId: "character.color/hair", label: "머리 색",
      operations: [{ kind: "set-color", target: "hairBase", color: "#aa6633" }],
    }).status).toBe("applied");
    expect(snapshot().redoLabel).toBeNull();
    expect(authority.undo()).toBe(true);
    expect(snapshot()).toMatchObject({ recentLabels: ["눈동자 색"], redoLabel: "머리 색" });
    expect(authority.dispatch(colorCommand(snapshot().document.revision)).status).toBe("noop");
    expect(snapshot().redoLabel).toBe("머리 색");
    expect(authority.undo()).toBe(true);
    expect(snapshot().redoLabel).toBe("눈동자 색");
    expect(authority.redo()).toBe(true);
    expect(snapshot().redoLabel).toBe("머리 색");
    expect(authority.dispatch({
      ...colorCommand(snapshot().document.revision),
      operations: [{ kind: "set-color", target: "iris", color: "#223344" }],
    }).status).toBe("applied");
    expect(snapshot()).toMatchObject({ canRedo: false, redoLabel: null });
  });

  it("드래그를 원래 값에서 마치면 문서와 이력을 유지하고 다음 편집의 잠금을 해제한다", () => {
    const authority = new CharacterAuthoringAuthority(document());
    const baseline = authority.getSnapshot().document;
    const command = colorCommand();
    expect(authority.beginPreview(command).status).toBe("applied");
    expect(authority.beginPreview({ ...command,
      operations: [{ kind: "set-color", target: "iris", color: null }],
    }, true).status).toBe("noop");
    expect(authority.commitPreview()?.status).toBe("noop");
    expect(authority.getSnapshot().previewCommandId).toBeNull();
    expect(authority.getSnapshot().previewDocument).toBeNull();
    expect(authority.getSnapshot().document).toBe(baseline);
    expect(authority.getSnapshot().historyLength).toBe(0);
    expect(authority.beginPreview(command).status).toBe("applied");
  });

  it("rejects stale worker results instead of overwriting newer edits", () => {
    const authority = new CharacterAuthoringAuthority(document());
    const token = authority.beginJob("job:pose-photo", 100);
    expect(authority.dispatch(colorCommand()).status).toBe("applied");

    const result = authority.commitJob(token, {
      commandId: "character.worker/late",
      label: "늦게 끝난 Worker",
      operations: [{ kind: "set-color", target: "hairBase", color: "#111111" }],
    });
    expect(result.status).toBe("stale");
    expect(authority.getSnapshot().document.look.colors.hairBase).toBeNull();
    expect(authority.getSnapshot().document.revision).toBe(3);
  });

  it("commits free-space geometry strokes through the same revision authority", () => {
    const authority = new CharacterAuthoringAuthority(document());
    const receipt = authority.dispatch({
      commandId: "character.geometry-stroke/add",
      label: "3D 지오메트리 선",
      source: "user",
      expectedDocumentId: "character:authority",
      expectedRevision: 2,
      operations: [{
        kind: "replace-geometry-strokes",
        geometryStrokes: {
          version: 1,
          strokes: [{
            strokeId: "stroke:test",
            name: "테스트 선",
            visible: true,
            locked: false,
            status: "valid",
            style: {
              color: "#111111", baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0.5,
              pressureWidth: 0.5, profile: "ribbon", fill: true, lineOnly: false,
            },
            points: [
              { anchor: { kind: "free", position: [0, 0, 0] }, pressure: 0.5, width: 1, twist: 0 },
              { anchor: { kind: "free", position: [0.2, 0.1, 0] }, pressure: 0.5, width: 0.5, twist: 0 },
            ],
          }],
        },
      }],
    });
    expect(receipt.status).toBe("applied");
    expect(receipt.changedSections).toEqual(["geometryStrokes"]);
    expect(authority.getSnapshot().document.geometryStrokes.strokes).toHaveLength(1);
  });

  it("preserves topology-bound authoring data and marks it for reprojection", () => {
    const authority = new CharacterAuthoringAuthority(document());
    expect(authority.dispatch({
      commandId: "character.geometry-stroke/surface",
      label: "표면 지오메트리 선",
      source: "user",
      expectedDocumentId: "character:authority",
      expectedRevision: 2,
      operations: [{
        kind: "replace-geometry-strokes",
        geometryStrokes: {
          version: 1,
          strokes: [{
            strokeId: "stroke:surface",
            name: "표면선",
            visible: true,
            locked: false,
            status: "valid",
            style: {
              color: "#111111", baseWidth: 0.01, opacity: 1, taperStart: 0, taperEnd: 0,
              pressureWidth: 0, profile: "ribbon", fill: true, lineOnly: false,
            },
            points: [
              {
                anchor: {
                  kind: "surface",
                  position: [0, 0, 0],
                  normal: [0, 0, 1],
                  meshAssetId: "mesh:face",
                  topologyRevision: "topology:v1",
                  primitiveIndex: 0,
                  triangleIndex: 1,
                  barycentric: [0.2, 0.3, 0.5],
                },
                pressure: 0.5,
                width: 1,
                twist: 0,
              },
              {
                anchor: {
                  kind: "surface",
                  position: [0.2, 0.1, 0],
                  normal: [0, 0, 1],
                  meshAssetId: "mesh:face",
                  topologyRevision: "topology:v1",
                  primitiveIndex: 0,
                  triangleIndex: 2,
                  barycentric: [0.2, 0.3, 0.5],
                },
                pressure: 0.5,
                width: 0.5,
                twist: 0,
              },
            ],
          }],
        },
      }],
    }).status).toBe("applied");

    const projected = validateCharacterDocumentV3({
      ...document(),
      topology: { ...document().topology, revision: "topology:v2" },
      groom: { ...document().groom, topologyRevision: "topology:v2" },
    });
    const current = authority.getSnapshot().document;
    const synced = authority.dispatch({
      commandId: "character.compatibility-sync/topology-v2",
      label: "호환 런타임 상태 동기화",
      source: "system",
      expectedDocumentId: current.documentId,
      expectedRevision: current.revision,
      operations: [{
        kind: "sync-compatibility-projection",
        projection: projected,
        sourceFingerprint: "fingerprint:topology-v2",
      }],
    });

    expect(synced.status).toBe("applied");
    const after = authority.getSnapshot().document;
    expect(after.topology.revision).toBe("topology:v2");
    expect(after.geometryStrokes.strokes).toHaveLength(1);
    expect(after.geometryStrokes.strokes[0]?.status).toBe("needs-reprojection");
    expect(after.sourceReceipts).toContainEqual(expect.objectContaining({
      kind: "compatibility-projection",
      sourceFingerprint: "fingerprint:topology-v2",
      topologyChanged: true,
    }));
  });

  it("never accepts a command for another document", () => {
    const result = dispatchCharacterAuthoringCommand(document(), {
      ...colorCommand(),
      expectedDocumentId: "character:other",
    });
    expect(result.receipt.status).toBe("stale");
    expect(result.document.revision).toBe(2);
  });
});
