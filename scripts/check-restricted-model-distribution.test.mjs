import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inspectRestrictedModels, main, REVIEWED_MODEL_FINDINGS } from "./check-restricted-model-distribution.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("이름이 바뀌어도 해시가 같은 제한 가중치를 찾고 다른 바이트는 혼동하지 않는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "toonstudio-model-distribution-"));
  try {
    const bytes = Buffer.from("가상 제한 가중치 fixture");
    const finding = { model: "fixture", sha256: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length, status: "restricted" };
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "assets", "renamed.ONNX"), bytes);
    await writeFile(join(root, "other.onnx"), "다른 모델");
    await writeFile(join(root, "ignored.txt"), "모델과 길이가 다른 문서");
    const result = await inspectRestrictedModels(root, [finding]);
    assert.equal(result.scope, "selected-known-model-byte-hashes");
    assert.equal(result.inspected, 2);
    assert.equal(result.filesVisited, 3);
    assert.equal(result.onnxFiles, 2);
    assert.deepEqual(result.matches, [{ path: join("assets", "renamed.ONNX"), ...finding }]);
    await assert.rejects(inspectRestrictedModels(join(root, "missing")), { code: "ENOENT" });
    await symlink(join(root, "other.onnx"), join(root, "linked.onnx"));
    await assert.rejects(inspectRestrictedModels(root, [finding]), /심볼릭 링크/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("확장자를 바꾸거나 없앤 원본도 찾고 같은 크기의 다른 파일은 허위 검출하지 않는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "toonstudio-model-renamed-"));
  try {
    const bytes = Buffer.from("같은 모델 바이트");
    const finding = { model: "fixture", sha256: createHash("sha256").update(bytes).digest("hex"), byteLength: bytes.length, status: "restricted" };
    await writeFile(join(root, "asset.bin"), bytes);
    await writeFile(join(root, "extensionless"), bytes);
    await writeFile(join(root, "unrelated.bin"), Buffer.alloc(bytes.length));
    const result = await inspectRestrictedModels(root, [finding]);
    assert.equal(result.filesVisited, 3);
    assert.equal(result.onnxFiles, 0);
    assert.equal(result.inspected, 3);
    assert.deepEqual(result.matches.map((match) => match.path), ["asset.bin", "extensionless"]);
    assert.equal(result.blockingMatches.length, 2);
    assert.equal(result.reviewMatches.length, 0);
    const reviewOnly = await inspectRestrictedModels(root, [{ ...finding, disposition: "review" }]);
    assert.equal(reviewOnly.matches.length, 2);
    assert.equal(reviewOnly.blockingMatches.length, 0);
    assert.equal(reviewOnly.reviewMatches.length, 2);
    await assert.rejects(inspectRestrictedModels(root, [{ ...finding, byteLength: 0 }]), /byteLength/u);
    await assert.rejects(inspectRestrictedModels(root, [finding, { ...finding, disposition: "review" }]), /중복/u);
    await symlink(root, join(root, "root-link"));
    await assert.rejects(inspectRestrictedModels(join(root, "root-link"), [finding]), /루트의 심볼릭 링크/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Depth Anything V2 Base·Large 변환본은 배포를 막고, 앱이 쓰는 Small q4f16은 목록에 없다", () => {
  const depth = REVIEWED_MODEL_FINDINGS.filter((finding) => finding.model.startsWith("Depth Anything V2 "));
  // onnx-community Base·Large 저장소 onnx/ 아래의 서로 다른 바이트 14개(uint8은 quantized와 같은 파일).
  assert.equal(depth.length, 14);
  for (const finding of depth) {
    assert.equal(finding.disposition, "block");
    assert.equal(finding.status, "noncommercial-cc-by-nc-4.0");
    assert.match(finding.sha256, /^[0-9a-f]{64}$/u);
    assert.match(finding.source, /^https:\/\/huggingface\.co\/onnx-community\/depth-anything-v2-(?:base|large)\/tree\/[0-9a-f]{40}$/u);
  }
  assert.equal(new Set(REVIEWED_MODEL_FINDINGS.map((finding) => finding.sha256)).size, REVIEWED_MODEL_FINDINGS.length);
  // 앱에 담는 Small q4f16(Apache-2.0)의 해시는 막는 목록에 들어가면 안 된다.
  assert.equal(REVIEWED_MODEL_FINDINGS.some((finding) => finding.sha256 === "eca72971aea64216d767c70c534160de53b5435b588d362bac6dbd5a73f9bf1e"), false);
});

test("기본 저장소 스캔은 비상업 차단 모델 0건으로 종료 코드 0을 반환한다", async () => {
  const code = await main([]);
  assert.equal(code, 0);
});

test("Whisper base q8 인코더·병합 디코더는 학습 출처 검토 항목이라 보고만 하고 배포를 막지 않는다", () => {
  const whisper = REVIEWED_MODEL_FINDINGS.filter((finding) => finding.model.startsWith("Whisper base q8 "));
  assert.deepEqual(
    whisper.map((finding) => [finding.byteLength, finding.disposition, finding.status]),
    [
      [23_201_314, "review", "apache-model-card-training-provenance-review"],
      [53_693_315, "review", "apache-model-card-training-provenance-review"],
    ],
  );
  for (const finding of whisper) {
    assert.match(finding.sha256, /^[0-9a-f]{64}$/u);
    assert.equal(finding.source, "https://huggingface.co/onnx-community/whisper-base/tree/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c");
  }
});
