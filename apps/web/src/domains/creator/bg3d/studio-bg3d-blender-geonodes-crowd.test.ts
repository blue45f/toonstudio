import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { generateCrowd3dInstancingPlan } from "../auto-bg-crowd/auto-bg-crowd-3d-instancer";
import { buildBlender53GeoNodesCrowdScript } from "./studio-bg3d-blender-geonodes-crowd";

describe("Blender 5.3 Geometry Nodes 대규모 군중 브리지", () => {
  it("Blender 5.3 호환 Geometry Nodes 소켓·EEVEE·Metric·바닥 접지 스크립트를 생성한다", () => {
    const plan = generateCrowd3dInstancingPlan({
      theme: "rofan-ballroom",
      timeOfDay: "sunset",
      targetCount: 240,
      seed: 4242,
    });

    const exported = buildBlender53GeoNodesCrowdScript(plan, {
      collectionName: "Ballroom Guests 5.3",
      realizeInstances: true,
      nprShading: true,
      eeveeSamples: 32,
    });

    expect(exported.blenderVersionTarget).toBe("5.3");
    expect(exported.renderEngine).toBe("BLENDER_EEVEE");
    expect(exported.agentCount).toBe(240);
    expect(exported.script).toContain("scene.render.engine = 'BLENDER_EEVEE'");
    expect(exported.script).not.toContain("BLENDER_EEVEE_NEXT");
    expect(exported.script).not.toContain("wm.read_factory_settings");
    expect(exported.script).not.toContain("wm.read_homefile");
    expect(exported.script).toContain("scene.unit_settings.system = 'METRIC'");
    expect(exported.script).toContain("scene.unit_settings.scale_length = 1.0");
    expect(exported.script).toContain("verts = [(p[0], p[1], 0.0) for p in CROWD_POINTS]");
    expect(exported.script).toContain("bpy.data.node_groups.new(NODE_GROUP_NAME, 'GeometryNodeTree')");
    expect(exported.script).toContain("tree.interface.new_socket(name='Geometry', in_out='INPUT', socket_type='NodeSocketGeometry')");
    expect(exported.script).toContain("GeometryNodeInstanceOnPoints");
    expect(exported.script).toContain("GeometryNodeRealizeInstances");
    expect(exported.script).toContain("ShaderNodeValToRGB");
    expect(exported.script).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const match = exported.script.match(/CROWD_POINTS = (\[.*\])/u);
    expect(match).not.toBeNull();
    const parsedPoints = JSON.parse(match![1]) as unknown[];
    expect(parsedPoints).toHaveLength(240);
  });

  it("스크립트 생성기 소스에도 원시 HEX나 any 타입이 없다", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "./studio-bg3d-blender-geonodes-crowd.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(source).not.toMatch(/\bany\b/u);
  });
});
