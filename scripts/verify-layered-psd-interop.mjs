#!/usr/bin/env -S node --import tsx
/** node --import tsx scripts/verify-layered-psd-interop.mjs · GIMP 3.0.4 + Python 플러그인 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { decodeLayeredPsdOrPsb } from "@toonstudio/studio-format-gateway/layered-psd-roundtrip";
import { Image, encodePng } from "image-js";

import { createCreativeLayerPsd } from "../apps/web/src/domains/creator/generative/creative-tools/creative-layer-document.ts";

const width = 13;
const height = 9;
const orders = ["first-at-top", "first-at-bottom"];
const edit = [39, 78, 196, 255];
const samples = ["인물-선화 🧵.png", "배경-한강.png"].map((name, index) => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba.set([
      (22 + i * 7 + index * 106) % 256,
      (243 + i * 9 + index * 33) % 256,
      (87 + i * 3 + index * 7) % 256,
      [255, 128, 0, 127, 1, 254][(i + index) % 6],
    ], i * 4);
  }
  return { name, rgba };
});

// 외부 앱에서 직접 픽셀을 읽고 원본 보존 사본과 한 픽셀을 편집한 사본을 각각 저장한다.
const batch = String.raw`
import json, os
from gi.repository import Gimp, Gio, Gegl

def local_file(name):
    return Gio.File.new_for_path(os.path.abspath(name))

def export(image, name):
    proc = Gimp.get_pdb().lookup_procedure("file-psd-export")
    config = proc.create_config()
    config.set_property("run-mode", Gimp.RunMode.NONINTERACTIVE)
    config.set_property("image", image)
    config.set_property("file", local_file(name))
    config.set_property("include-color-profile", True)
    if proc.run(config).index(0) != Gimp.PDBStatusType.SUCCESS:
        raise RuntimeError("PSD export failed")

report = {"version": Gimp.version(), "orders": {}}
for order in ("first-at-top", "first-at-bottom"):
    image = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, local_file(order + ".psd"))
    try:
        layers = image.get_layers()
        report["orders"][order] = [layer.get_name() for layer in layers]
        for index, layer in enumerate(layers):
            buf = layer.get_buffer()
            rgba = buf.get(buf.get_extent(), 1.0, "R'G'B'A u8", Gegl.AbyssPolicy.NONE)
            with open(order + str(index) + ".rgba", "wb") as output:
                output.write(bytes(rgba))
        export(image, order + "-saved.psd")
        pixels = layers[0].get_buffer()
        pixels.set(Gegl.Rectangle.new(0, 0, 1, 1), "R'G'B'A u8", [39, 78, 196, 255])
        pixels.flush()
        layers[0].update(0, 0, 1, 1)
        export(image, order + "-edited.psd")
    finally:
        image.delete()
with open("report.json", "w", encoding="utf8") as stream:
    json.dump(report, stream)
`;

function checkLayers(document, expected) {
  assert.equal(document.canvasWidth, width);
  assert.equal(document.canvasHeight, height);
  assert.deepEqual(document.layers.map((layer) => layer.name), expected.map((item) => item.name));
  for (const [i, layer] of document.layers.entries()) {
    assert.equal(layer.kind, "raster");
    assert.equal(layer.visible, true);
    assert.equal(layer.opacity, 1);
    assert.deepEqual([layer.left, layer.top, layer.width, layer.height], [0, 0, width, height]);
    assert.deepEqual(layer.rgba, expected[i].rgba);
  }
}

async function verify(dir) {
  const sources = samples.map(({ name, rgba }, layerIndex) => ({
    name, layerIndex, kind: "image",
    blob: new Blob([encodePng(new Image(width, height, { colorModel: "RGBA", data: rgba }))], { type: "image/png" }),
  }));
  for (const order of orders) {
    const file = await createCreativeLayerPsd(sources, order, new AbortController().signal);
    writeFileSync(join(dir, order + ".psd"), new Uint8Array(await file.arrayBuffer()));
  }
  execFileSync("gimp-console", [
    "--new-instance", "--no-interface", "--no-data", "--no-fonts", "--quit",
    "--batch-interpreter=python-fu-eval", "--batch", batch,
  ], {
    cwd: dir, timeout: 180_000, stdio: "pipe",
    env: { ...process.env, HOME: dir, GIMP3_DIRECTORY: join(dir, "profile") },
  });
  const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8"));
  const load = (name) => decodeLayeredPsdOrPsb(new Uint8Array(readFileSync(join(dir, name))));
  for (const order of orders) {
    const expected = order === "first-at-top" ? samples : [...samples].reverse();
    assert.deepEqual(report.orders[order], expected.map(({ name }) => name));
    expected.forEach(({ rgba }, i) => {
      assert.deepEqual(new Uint8Array(readFileSync(join(dir, order + i + ".rgba"))), rgba);
    });
    const original = load(order + ".psd");
    const saved = load(order + "-saved.psd");
    checkLayers(original, expected);
    checkLayers(saved, expected);
    const edited = expected.map(({ name, rgba }) => ({ name, rgba: rgba.slice() }));
    edited[0].rgba.set(edit, 0);
    checkLayers(load(order + "-edited.psd"), edited);
    let differingChannels = 0;
    let maxDelta = 0;
    for (const [i, value] of original.compositeRgba.entries()) {
      const delta = Math.abs(value - saved.compositeRgba[i]);
      if (i % 4 === 3) assert.equal(delta, 0, "합성 알파가 다릅니다.");
      if (delta) differingChannels += 1;
      maxDelta = Math.max(maxDelta, delta);
    }
    console.log(JSON.stringify({ version: report.version, order, rgbaBytes: width * height * 8, differingChannels, maxDelta }));
    // 레이어 RGBA는 위에서 완전 일치를 요구한다. 8비트 합성 미리보기의 반올림은 별도로 보고한다.
    assert.ok(differingChannels <= 1 && maxDelta <= 2, "합성 미리보기 색상 차이가 커졌습니다.");
  }
}

const dir = mkdtempSync(join(tmpdir(), "layered-psd-"));
try {
  await verify(dir);
} catch (error) {
  const reason = error instanceof Error ? error.message.split("\n")[0] : "검증 실패";
  console.error("PSD 왕복 검증 실패. GIMP 3.0.4, gimp-console과 Python 플러그인 설치를 확인하고 다시 실행하세요.", reason);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
