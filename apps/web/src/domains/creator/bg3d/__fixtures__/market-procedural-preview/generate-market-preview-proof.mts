import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPES as recipes } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import { vectorize } from "./market-preview-contours.mjs";
import { project, rasterize, WIDTH, HEIGHT, W, H } from "./market-preview-geometry.mjs";

// Development-only generator. Run with node --import tsx <this file> [--write].
// Source: the approved ToonStudio CC0 primitive meshes, default camera and node colors.
// The default is read-only: compare every generated preview against its committed SVG.
const output = fileURLToPath(new URL("../../../../../../public/brand/market-procedural/", import.meta.url));
const write = process.argv.includes("--write");
const hash = (data: string | Uint16Array | Uint8Array) => createHash("sha256").update(data).digest("hex");
if (write) mkdirSync(output, { recursive: true });
const records = [];
for (const recipe of recipes) {
  const model = project(recipe), raster = rasterize(model.triangles);
  {
    const reverse = rasterize([...model.triangles].reverse());
    assert.equal(hash(raster.labels), hash(reverse.labels), "Visibility must not depend on draw order");
  }
  const { silhouette, fills } = vectorize(raster.labels, model.colors);
  const name = recipe.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480" preserveAspectRatio="xMidYMid meet" role="img">',
    "<title>" + name + " · 구성 미리보기</title>",
    "<desc>ToonStudio에서 제작한 3D 도형과 기본 카메라 배치를 투영한 정적 구성도입니다. 실제 Studio 렌더링과 색·조명이 다를 수 있습니다.</desc>",
    '<rect width="640" height="480" fill="#edf1f4"/>',
    '<g fill-rule="evenodd" stroke-linejoin="round" stroke-linecap="round">',
    '<path fill="#1a3040" fill-opacity=".105" transform="translate(0 5)" d="' + silhouette + '"/>',
    '<path fill="#283a47" stroke="#283a47" stroke-width="2" d="' + silhouette + '"/>',
    '<g stroke-width="1">' + fills.join("") + "</g></g></svg>\n",
  ].join("");
  assert.ok(!/(?:<script|<image|<foreignObject|<text|<style|href=|url\(|onload=|NaN|Infinity)/iu.test(svg));
  const file = recipe.key.replace("/", "-") + ".svg";
  const rawBytes = Buffer.byteLength(svg), gzipBytes = gzipSync(svg, { level: 9 }).byteLength;
  assert.match(file, /^(pose|space|scene)-[a-z0-9-]+\.svg$/u);
  assert.ok(rawBytes <= 32_768 && gzipBytes <= 10_240, file + ": SVG byte budget exceeded");
  if (write) writeFileSync(join(output, file), svg);
  else assert.equal(hash(readFileSync(join(output, file))), hash(svg), file + ": stale preview");
  const record = { file, recipeId: recipe.recipeId, releaseId: recipe.releaseId, name: recipe.name,
    category: recipe.category, label: "구성 미리보기", license: "CC0-1.0", source: "ToonStudio original-procedural",
    width: WIDTH, height: HEIGHT, nodes: model.nodes, visibleNodes: raster.visibleNodes,
    triangles: model.triangles.length, vertices: model.vertices, camera: model.camera, uniformScreenTrim: model.trim,
    zBuffer: { width: W, height: H, coveredSamples: raster.covered, overlappingSamples: raster.overlappingSamples,
      reverseOrderVerified: true, labelSha256: hash(raster.labels) },
    rawBytes, gzipBytes, sha256: hash(svg), paths: fills.length + 2 };
  records.push(record);

}
console.log(JSON.stringify(records, null, 2));
