import { createHash } from "node:crypto";
import { buffer } from "node:stream/consumers";

import { expect, type Locator, type Page } from "@playwright/test";

import type { WebtoonScene } from "./studio-webtoon-scene";

export const ARTWORK_PHONE_NAME = "노을 휴대폰";

/** 투명한 여백 안에 노을을 배경으로 한 작은 휴대폰 한 대를 직접 그린다. */
export async function paintedPhone(page: Page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 112;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("원화용 캔버스를 만들 수 없습니다.");
    ctx.fillStyle = "#ff6558";
    ctx.fillRect(5, 6, 54, 100);
    ctx.fillStyle = "#172047";
    ctx.fillRect(7, 8, 50, 96);
    const sunset = ctx.createLinearGradient(10, 15, 54, 93);
    sunset.addColorStop(0, "#5144cd");
    sunset.addColorStop(0.55, "#ff86b1");
    sunset.addColorStop(1, "#ffd781");
    ctx.fillStyle = sunset;
    ctx.fillRect(10, 15, 44, 80);
    ctx.fillStyle = "#fff4b9";
    ctx.beginPath();
    ctx.arc(38, 51, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#254789";
    ctx.fill(new Path2D("M10 76 L25 53 L42 73 L54 60 L54 95 L10 95 Z"));
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(26, 10, 12, 2);
    ctx.fillRect(23, 98, 18, 2);
    for (const x of [15, 25, 35, 45]) ctx.fillRect(x, 84, 5, 5);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "sunset-phone.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
}

/** 표시된 높이와 별도로 다운로드한 GLB의 실제 정점에서 가로·세로·두께를 잰다. */
export async function inspectPhone(page: Page, button: Locator, activate: (target: Locator) => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent("download"), activate(button)]);
  expect(download.suggestedFilename()).toBe(ARTWORK_PHONE_NAME + ".glb");
  const stream = await download.createReadStream();
  if (!stream) throw new Error("휴대폰 GLB를 읽을 수 없습니다.");
  const bytes = await buffer(stream);
  expect(bytes.toString("ascii", 0, 4)).toBe("glTF");
  expect(bytes.readUInt32LE(4)).toBe(2);
  expect(bytes.readUInt32LE(8)).toBe(bytes.length);
  expect(bytes.toString("ascii", 16, 20)).toBe("JSON");
  const bin = 20 + bytes.readUInt32LE(12);
  expect(bytes.readUInt32LE(bin + 4)).toBe(0x004e4942);
  expect(bin + 8 + bytes.readUInt32LE(bin)).toBe(bytes.length);
  const glb: {
    scene: number;
    scenes: { name: string; extras?: { toonstudioArtworkProp?: unknown } }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { bufferView: number; componentType: number; type: string; count: number; byteOffset?: number }[];
    bufferViews: { byteOffset?: number; byteLength: number; byteStride?: number }[];
    images: { bufferView: number }[];
  } = JSON.parse(bytes.toString("utf8", 20, bin));
  expect(glb.scenes[glb.scene].name).toBe(ARTWORK_PHONE_NAME);
  expect(glb.scenes[glb.scene].extras?.toonstudioArtworkProp).toMatchObject({
    metricPolicy: "authored-metres", heightMetres: 0.14,
  });
  expect(glb.bufferViews[glb.images[0].bufferView].byteLength).toBeGreaterThan(0);
  const positions = glb.accessors[glb.meshes[0].primitives[0].attributes.POSITION];
  expect(positions).toMatchObject({ componentType: 5126, type: "VEC3" });
  const view = glb.bufferViews[positions.bufferView];
  const stride = view.byteStride ?? 12;
  const offset = positions.byteOffset ?? 0;
  expect(positions.count).toBeGreaterThan(0);
  expect(stride).toBeGreaterThanOrEqual(12);
  expect(offset + (positions.count - 1) * stride + 12).toBeLessThanOrEqual(view.byteLength);
  const start = bin + 8 + (view.byteOffset ?? 0) + offset;
  const size = [0, 1, 2].map(axis => {
    let low = Infinity, high = -Infinity;
    for (let index = 0; index < positions.count; index++) {
      const value = bytes.readFloatLE(start + index * stride + axis * 4);
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    return high - low;
  });
  expect(size[1]).toBeCloseTo(0.14, 4);
  expect(size[0]).toBeLessThan(size[1]);
  expect(size[2]).toBeGreaterThan(0);
  expect(size[2]).toBeLessThan(size[0]);
  return { hash: "sha256:" + createHash("sha256").update(bytes).digest("hex"), size };
}

function uniformScale(node: WebtoonScene["nodes"][number]) {
  const { transform } = node;
  if (!("scale" in transform) || !Array.isArray(transform.scale)) throw new Error(node.name + " 배율이 없습니다.");
  const scale: unknown[] = transform.scale;
  expect(scale).toHaveLength(3);
  const [value] = scale;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) throw new Error(node.name + " 배율이 잘못됐습니다.");
  for (const axis of scale) {
    if (typeof axis !== "number") throw new Error(node.name + " 배율이 숫자가 아닙니다.");
    expect(axis).toBeCloseTo(value, 6);
  }
  return value;
}

export function expectHeldPhone(scene: WebtoonScene, actorId: string, propId: string, model: Awaited<ReturnType<typeof inspectPhone>>) {
  expect(scene.nodes).toHaveLength(3);
  expect(scene.attachments).toHaveLength(3);
  const actor = scene.nodes.find(node => node.id === actorId);
  const phone = scene.nodes.find(node => node.id === propId);
  if (!actor || !phone) throw new Error("배치한 배역이나 휴대폰이 저장되지 않았습니다.");
  expect(actor.pose?.enabled).toBe(true);
  expect(actor.pose?.joints.length).toBeGreaterThan(0);
  expect(scene.nodes.filter(node => node.handGrip).map(node => node.id)).toEqual([propId]);
  expect(phone.name).toContain(ARTWORK_PHONE_NAME);
  expect(phone).toMatchObject({ parentId: actorId, handGrip: { side: "right" } });
  // '아침 창가에서'의 허리에 댄 오른팔 자세가 있어야 분리할 때 원래 연기로 돌아갈 수 있다.
  expect(phone.handGrip?.before.length).toBeGreaterThan(0);
  expect(phone.transform.position.every(Number.isFinite)).toBe(true);
  expect(scene.attachments.find(item => item.id === phone.attachmentId)).toMatchObject({
    hash: model.hash, source: "local-library", metricPolicy: "authored-metres",
    rights: { status: "owned", commercialUse: false },
  });
  // 2m 정규화와 부모·자식 변환을 모두 반영해 쥔 뒤에도 실제 높이가 14cm인지 확인한다.
  const height = model.size[1] * 2 / Math.max(...model.size) * uniformScale(actor) * uniformScale(phone);
  expect(height).toBeCloseTo(0.14, 3);
}
