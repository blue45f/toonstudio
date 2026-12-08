import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** 커밋 전 UI도 기준 HEAD와 실제 적용 파일의 바이트 증거를 함께 남긴다. */
export async function verifyExperienceAppliedFiles(root, files) {
  if (!Array.isArray(files) || files.length === 0) throw new Error("적용 manifest의 files 목록이 비어 있습니다.");
  for (const entry of files) {
    if (typeof entry.path !== "string" || !/^[a-f0-9]{64}$/u.test(entry.sha256)) throw new Error("적용 manifest의 경로·SHA256 형식이 올바르지 않습니다.");
    const filename = path.resolve(root, entry.path);
    if (!filename.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error("적용 manifest가 저장소 바깥 경로를 가리킵니다.");
    const actual = createHash("sha256").update(await readFile(filename)).digest("hex");
    if (actual !== entry.sha256) throw new Error(`적용 manifest와 실제 파일이 다릅니다: ${entry.path}. 동기화와 manifest를 다시 확인하세요.`);
  }
  return files.length;
}

export async function experienceAuditSource(root) {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const manifestPath = process.env.AUDIT_SOURCE_MANIFEST;
  if (!manifestPath) return { base: head, workingTreeApplied: false, appliedManifestSha256: null, verifiedFileCount: 0 };
  const bytes = await readFile(manifestPath);
  const manifest = JSON.parse(bytes.toString("utf8"));
  if (manifest.base !== head) throw new Error("적용 manifest의 base와 현재 HEAD가 다릅니다. 현재 소스용 manifest로 다시 실행하세요.");
  const verifiedFileCount = await verifyExperienceAppliedFiles(root, manifest.files);
  return { base: head, workingTreeApplied: true, appliedManifestSha256: createHash("sha256").update(bytes).digest("hex"), appliedManifestPath: path.resolve(manifestPath), verifiedFileCount };
}
