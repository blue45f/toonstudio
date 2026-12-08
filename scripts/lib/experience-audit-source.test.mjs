import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { verifyExperienceAppliedFiles } from "./experience-audit-source.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("같은 HEAD라도 manifest 이후 바뀐 제품 바이트는 적용본으로 인정하지 않는다", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "experience-source-"));
  try {
    await writeFile(path.join(root, "screen.tsx"), "첫 화면");
    const files = [{ path: "screen.tsx", sha256: createHash("sha256").update("첫 화면").digest("hex") }];
    assert.equal(await verifyExperienceAppliedFiles(root, files), 1);
    await writeFile(path.join(root, "screen.tsx"), "수정된 화면");
    await assert.rejects(verifyExperienceAppliedFiles(root, files), /실제 파일이 다릅니다/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("빈 manifest나 저장소 밖 파일을 적용 증거로 받아들이지 않는다", async () => {
  await assert.rejects(verifyExperienceAppliedFiles("/temporary", []), /비어/u);
  await assert.rejects(verifyExperienceAppliedFiles("/temporary", [{ path: "../outside", sha256: "0".repeat(64) }]), /바깥/u);
});
