import { closeSync, openSync, readSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { applyStageShotActing, readStageShotActing, STAGE_HEAD, STAGE_NECK } from "../contracts/studio-stage-shot-acting";
import {
  applyStudioBg3dShot, duplicateStudioBg3dShot, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { projectStudioBg3dShotVisibilityToRuntime } from "./studio-bg3d-shot-runtime";
import { projectMarkedFraming } from "./studio-stage-framing-export";
import { actingFixture } from "./studio-stage-framing-acting.test-fixture";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";

describe("구도에 함께 기억한 두 배역의 표정과 시선", () => {
  it("배역 22명의 두 해상도에서 목과 머리의 순번과 연결을 원본 스킨에서 확인한다", () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
    expect(WEBTOON_STAGE_CAST).toHaveLength(22);
    for (const name of WEBTOON_STAGE_CAST) for (const profile of ["mobile", "desktop"] as const) {
      const fd = openSync(join(dir, webtoonStageModel(name, profile).assetUrl), "r");
      try {
        const header = Buffer.alloc(20);
        expect(readSync(fd, header)).toBe(header.length);
        expect(header.toString("ascii", 16)).toBe("JSON");
        const json = Buffer.alloc(header.readUInt32LE(12));
        expect(readSync(fd, json)).toBe(json.length);
        const glb: { skins: { joints: number[] }[]; nodes: { name: string; children?: number[] }[] } = JSON.parse(json.toString());
        expect(glb.skins).toHaveLength(1);
        const { joints } = glb.skins[0];
        expect(joints).toHaveLength(65);
        const index = (joint: string) => joints[Number(joint.split("-").at(-1))];
        const neck = glb.nodes[index(STAGE_NECK)];
        expect(neck.name).toBe("mixamorig:Neck");
        expect(neck.children).toContain(index(STAGE_HEAD));
        expect(glb.nodes[index(STAGE_HEAD)].name).toBe("mixamorig:Head");
      } finally {
        closeSync(fd);
      }
    }
  });

  it("다시 열어 저장소 키가 바뀌어도 구도별 연기를 꺼내고 몸·손·잠긴 소품과 이전 구도를 유지한다", () => {
    const f = actingFixture();
    const current = readStageShotActing(f.source, ["first", "second"]);
    if (!current) throw new Error("현재 배역을 찾지 못했어요.");
    const source = { ...f.document, shots: [f.shot, { ...f.shot, id: "other", acting: current }] };
    const serialized = serializeStudioBg3dSceneDocument(source);
    const opened = serialized && parseStudioBg3dSceneDocument(serialized);
    if (!opened) throw new Error("저장한 두 구도를 다시 열 수 없어요.");
    const runtime = hydrateStudioBg3dDocumentToRuntime({
      document: opened, storageModelIdByAttachmentId: new Map(opened.attachments.map(file => [file.id, "reopened-" + file.id])),
    });
    const marked = projectMarkedFraming(opened, ["portrait", "other"]);
    if (!marked) throw new Error("출력할 구도가 없어요.");
    const applied = applyStudioBg3dShot(marked, "portrait");
    if (!applied) throw new Error("표시한 구도에 연기를 적용할 수 없어요.");
    const next = projectStudioBg3dShotVisibilityToRuntime([], runtime.customModels, applied);
    if (!next) throw new Error("촬영할 배역을 찾을 수 없어요.");
    const [a, b, prop] = next.customModels;
    expect(a.bodyProportions).toEqual(f.current[0].bodyProportions);
    expect(a).toEqual({ ...runtime.customModels[0], morph: f.saved[0].morph,
      pose: { ...f.current[0].pose, joints: [...(f.current[0].pose?.joints.slice(0, 2) ?? []), ...(f.saved[0].pose?.joints ?? [])] } });
    expect(b.modelId).toBe("reopened-attach-1");
    expect(b.morph).toBeUndefined();
    expect(b.pose?.joints).toEqual([]);
    expect(prop).toEqual(runtime.customModels[2]);
    const restored = applyStudioBg3dShot(applied, "other");
    expect(restored && readStageShotActing(restored, ["first", "second"])).toEqual(current);
    expect(serializeStudioBg3dSceneDocument(opened)).toBe(serialized);
    const duplicate = duplicateStudioBg3dShot(opened, "portrait", { id: "duplicate", name: "다음 대사" });
    expect(duplicate?.shots?.find(shot => shot.id === "duplicate")?.acting).toEqual(f.acting);
  });

  it.each(["잠금", "숨김", "태그", "연결", "교체", "삭제", "재등록", "출처", "지문", "크기", "다른 표정"] as const)(
    "%s 상태에서 원래 배역이 확인되지 않으면 한 명만 바꾸지 않는다", kind => {
      const f = actingFixture();
      const changed: StudioBg3dSceneDocument = {
        ...f.document,
        ...(kind === "태그" && { meta: { ...f.document.meta, hiddenTags: ["숨김"] } }),
        nodes: f.document.nodes.filter(node => !(kind === "삭제" && node.id === "second")).map(node => {
          if (node.id !== "second" || node.kind !== "model") return node;
          if (kind === "잠금") return { ...node, locked: true };
          if (kind === "숨김") return { ...node, visible: false };
          if (kind === "태그") return { ...node, tags: ["숨김"] };
          if (kind === "연결") return { ...node, linkedSourceId: "first" };
          if (kind === "교체") return { ...node, attachmentId: f.acting[0].attachmentId };
          if (kind === "재등록") return { ...node, attachmentId: "replaced" };
          if (kind === "다른 표정") return { ...node, morph: { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-5", weightOffset: 1 }] } };
          return node;
        }),
        attachments: f.document.attachments.map(file => file.id !== "attach-1" ? file
          : kind === "재등록" ? { ...file, id: "replaced" }
          : kind === "출처" ? { ...file, source: "upload" }
          : kind === "지문" ? { ...file, hash: "sha256:" + "c".repeat(64) }
          : kind === "크기" ? { ...file, byteSize: file.byteSize + 1 } : file),
      };
      expect(applyStageShotActing(changed, f.acting)).toBeNull();
      expect(projectStudioBg3dShotVisibilityToRuntime([], f.current, { ...changed, activeShotId: f.shot.id })).toBeNull();
    });

  it("표시하지 않은 구도의 배역을 잠가도 따로 고른 일반 구도는 촬영한다", () => {
    const f = actingFixture();
    const models = f.current.map(model => model.id === "second" ? { ...model, locked: true } : model);
    const document = f.documentFor(models, {
      ...f.document, shots: [f.shot, { id: "camera", name: "배경", camera: f.shot.camera }],
    });
    const selected = projectMarkedFraming(document, ["camera"]);
    const applied = selected && applyStudioBg3dShot(selected, "camera");
    if (!applied) throw new Error("일반 구도를 찾지 못했어요.");
    expect(applied.activeShotId).toBe("camera");
    const projection = projectStudioBg3dShotVisibilityToRuntime([], models, applied);
    expect(projection?.customModels[0].morph).toEqual(f.current[0].morph);
    expect(projection?.customModels[1].locked).toBe(true);
  });

  it("앞머리가 눈썹을 덮는 교한에게 없는 눈썹 변위를 요청하면 실제 촬영 전에 중단한다", () => {
    const f = actingFixture();
    const bad = normalizeStudioBg3dSceneDocument({
      ...f.document,
      shots: [{ ...f.shot, acting: [f.acting[0], { ...f.acting[1], face: f.current[0].morph }] }],
    });
    const applied = applyStudioBg3dShot(bad, "portrait");
    if (!applied) throw new Error("검사할 구도를 만들 수 없어요.");
    expect(projectStudioBg3dShotVisibilityToRuntime([], f.current, applied)).toBeNull();
  });

  it("원고에서 손 관절 키를 지정하거나 다른 메시의 변위를 넘기면 저장하지 않는다", () => {
    const f = actingFixture();
    for (const patch of [
      { jointKey: "skin-0:joint-18" }, { head: [0, 0, 0, 0] }, { hash: "unverified" },
      { face: { enabled: true, weight: 1, targets: [{ targetKey: "mesh-1:target-0", weightOffset: 0.5 }] } },
      { nodeId: f.acting[1].nodeId },
    ]) {
      const shot = { ...f.shot, acting: [{ ...f.acting[0], ...patch }, f.acting[1]] };
      expect(serializeStudioBg3dSceneDocument({ ...f.document, shots: [shot] })).toBeNull();
    }
  });
});
