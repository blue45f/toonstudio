import { describe, expect, it } from "vitest";

import {
  buildExportManifest,
  normalizeExportPath,
  parseExportManifest,
  planRestoreDryRun,
  serializeExportManifest,
  validateExportManifest,
  verifyExportManifest,
  type ActualExportFile,
  type ExportManifestEntry,
} from "./export-manifest-model";

const entries: ExportManifestEntry[] = [
  { path: "pages/002.png", sizeBytes: 200, kind: "image", checksum: { algorithm: "sha-256", value: "bbb" } },
  { path: "manuscript.json", sizeBytes: 100, kind: "manuscript", checksum: { algorithm: "sha-256", value: "aaa" } },
  { path: "pages/001.png", sizeBytes: 150, kind: "image", checksum: { algorithm: "sha-256", value: "ccc" } },
];

const actualOk: ActualExportFile[] = entries.map((entry) => ({
  path: entry.path,
  sizeBytes: entry.sizeBytes,
  checksum: entry.checksum,
}));

describe("buildExportManifest 매니페스트 만들기", () => {
  it("경로를 정규화·정렬하고 총량과 종류별 바이트를 집계한다", () => {
    const built = buildExportManifest("export-1", [
      { path: "./pages\\001.png", sizeBytes: 10, kind: "image" },
      ...entries,
    ], "2026-12-17T00:00:00.000Z");
    expect(built.manifest.entries.map((entry) => entry.path)).toEqual([
      "manuscript.json",
      "pages/001.png",
      "pages/001.png",
      "pages/002.png",
    ]);
    expect(built.fileCount).toBe(4);
    expect(built.totalBytes).toBe(460);
    expect(built.bytesByKind).toEqual({ image: 360, manuscript: 100 });
    expect(built.checksummedCount).toBe(3);
    expect(built.manifest.createdAt).toBe("2026-12-17T00:00:00.000Z");
    // 정규화 뒤 겹친 경로는 오류로 드러난다.
    expect(built.issues.map((issue) => issue.code)).toContain("duplicate-path");
  });

  it("절대 경로·탈출 경로·음수 크기·빈 체크섬을 잡는다", () => {
    const issues = validateExportManifest({
      id: "bad",
      entries: [
        { path: "/etc/passwd", sizeBytes: 1 },
        { path: "../outside.png", sizeBytes: 1 },
        { path: "ok.png", sizeBytes: -5 },
        { path: "sum.png", sizeBytes: 1, checksum: { algorithm: "", value: "" } },
        { path: "  ", sizeBytes: 1 },
      ],
    });
    expect(issues.map((issue) => issue.code)).toEqual([
      "absolute-path",
      "path-traversal",
      "invalid-size",
      "empty-checksum",
      "empty-path",
    ]);
  });

  it("normalizeExportPath는 역슬래시와 ./와 겹친 슬래시를 정리한다", () => {
    expect(normalizeExportPath(" .\\a//b.png ")).toBe("a/b.png");
  });
});

describe("verifyExportManifest 대조 검증", () => {
  const { manifest } = buildExportManifest("export-1", entries);

  it("전부 일치하면 intact이고 여분 파일은 따로 남는다", () => {
    const result = verifyExportManifest(manifest, [
      ...actualOk,
      { path: "memo.txt", sizeBytes: 3 },
    ]);
    expect(result.intact).toBe(true);
    expect(result.okCount).toBe(3);
    expect(result.extraPaths).toEqual(["memo.txt"]);
  });

  it("누락·크기 불일치·체크섬 불일치를 가려낸다", () => {
    const result = verifyExportManifest(manifest, [
      { path: "manuscript.json", sizeBytes: 100, checksum: { algorithm: "sha-256", value: "zzz" } },
      { path: "pages/001.png", sizeBytes: 999, checksum: { algorithm: "sha-256", value: "ccc" } },
      // pages/002.png 누락
    ]);
    expect(result.intact).toBe(false);
    expect(result.checksumMismatchPaths).toEqual(["manuscript.json"]);
    expect(result.sizeMismatchPaths).toEqual(["pages/001.png"]);
    const sizeMismatch = result.files.find((file) => file.path === "pages/001.png");
    expect(sizeMismatch?.detail.ko).toContain("{recordedSizeBytes}");
    expect(sizeMismatch?.detailValues).toEqual({ recordedSizeBytes: 150, actualSizeBytes: 999 });
    expect(result.missingPaths).toEqual(["pages/002.png"]);
    expect(result.okCount).toBe(0);
  });

  it("체크섬 대소문자·공백 차이는 일치로 보고, 알고리즘이 다르면 비교 불가다", () => {
    const same = verifyExportManifest(manifest, actualOk.map((file) => ({
      ...file,
      checksum: { algorithm: "SHA-256", value: ` ${file.checksum?.value.toUpperCase()} ` },
    })));
    expect(same.intact).toBe(true);

    const otherAlgorithm = verifyExportManifest(manifest, actualOk.map((file) => ({
      ...file,
      checksum: { algorithm: "md5", value: file.checksum?.value ?? "" },
    })));
    expect(otherAlgorithm.intact).toBe(false);
    expect(otherAlgorithm.unverifiablePaths).toHaveLength(3);
    expect(otherAlgorithm.checksumMismatchPaths).toEqual([]);
  });

  it("체크섬이 없는 항목은 통과가 아니라 검증 불가로 남는다", () => {
    const noChecksum = buildExportManifest("export-2", [{ path: "a.png", sizeBytes: 10 }]).manifest;
    const result = verifyExportManifest(noChecksum, [{ path: "a.png", sizeBytes: 10 }]);
    expect(result.intact).toBe(false);
    expect(result.unverifiablePaths).toEqual(["a.png"]);
  });

  it("실제 파일 경로가 중복되면 첫 파일이 맞아도 문제로 본다", () => {
    const result = verifyExportManifest(manifest, [
      ...actualOk,
      {
        path: "./pages\\001.png",
        sizeBytes: 150,
        checksum: { algorithm: "sha-256", value: "ccc" },
      },
      { path: "memo.txt", sizeBytes: 3 },
      { path: "memo.txt", sizeBytes: 3 },
    ]);
    expect(result.intact).toBe(false);
    expect(result.duplicatePaths).toEqual(["pages/001.png", "memo.txt"]);
    expect(result.okCount).toBe(2);
    expect(result.extraPaths).toEqual(["memo.txt"]);
    expect(result.files.find((file) => file.path === "pages/001.png")?.status).toBe("duplicate");
    expect(result.files.find((file) => file.path === "memo.txt")?.status).toBe("duplicate");
  });

  it("빈 매니페스트는 intact로 치지 않는다", () => {
    const empty = buildExportManifest("export-3", []).manifest;
    expect(verifyExportManifest(empty, []).intact).toBe(false);
  });
});

describe("planRestoreDryRun 복원 드라이런", () => {
  const { manifest } = buildExportManifest("export-1", entries);

  it("온전한 묶음 + 충분한 공간이면 진행 가능하고, 실행은 하지 않는다", () => {
    const plan = planRestoreDryRun(manifest, actualOk, { availableBytes: 1000 });
    expect(plan.executed).toBe(false);
    expect(plan.canProceed).toBe(true);
    expect(plan.restoreCount).toBe(3);
    expect(plan.plannedBytes).toBe(450);
    expect(plan.fitsAvailableBytes).toBe(true);
    expect(plan.blockers).toEqual([]);
  });

  it("빈 매니페스트는 공간이 충분해도 진행할 수 없다", () => {
    const empty = buildExportManifest("export-empty", []).manifest;
    const plan = planRestoreDryRun(empty, [], { availableBytes: 1000 });
    expect(plan.executed).toBe(false);
    expect(plan.canProceed).toBe(false);
    expect(plan.restoreCount).toBe(0);
    expect(plan.blockedCount).toBe(0);
    expect(plan.plannedBytes).toBe(0);
    expect(plan.blockers.map((blocker) => blocker.detail.ko).join(" ")).toContain("비어 있어요");

    // 여분 파일만 있어도 복원할 것이 없으므로 마찬가지다.
    const extraOnly = planRestoreDryRun(empty, [{ path: "memo.txt", sizeBytes: 3 }], {
      availableBytes: 1000,
    });
    expect(extraOnly.canProceed).toBe(false);
    expect(extraOnly.steps).toEqual([]);
  });

  it("누락·불일치 파일은 막힌 단계로 남고 진행할 수 없다", () => {
    const plan = planRestoreDryRun(manifest, [
      { path: "manuscript.json", sizeBytes: 100, checksum: { algorithm: "sha-256", value: "aaa" } },
      { path: "pages/001.png", sizeBytes: 150, checksum: { algorithm: "sha-256", value: "nope" } },
    ], { availableBytes: 1000 });
    expect(plan.canProceed).toBe(false);
    expect(plan.restoreCount).toBe(1);
    expect(plan.blockedCount).toBe(2);
    expect(plan.steps.filter((step) => step.action === "blocked").map((step) => step.path))
      .toEqual(["pages/001.png", "pages/002.png"]);
    expect(plan.blockers.length).toBeGreaterThan(0);
  });

  it("실제 파일 경로가 중복되면 복원 계획을 진행할 수 없다", () => {
    const duplicated = planRestoreDryRun(
      manifest,
      [
        ...actualOk,
        {
          path: "manuscript.json",
          sizeBytes: 100,
          checksum: { algorithm: "sha-256", value: "aaa" },
        },
      ],
      { availableBytes: 1000 },
    );
    expect(duplicated.canProceed).toBe(false);
    expect(duplicated.steps.find((step) => step.path === "manuscript.json")?.action).toBe(
      "blocked",
    );
    expect(duplicated.blockers.map((blocker) => blocker.detail.ko).join(" ")).toContain(
      "같은 경로의 실제 파일이 여럿",
    );

    // 매니페스트 밖 경로의 중복도 어느 파일인지 정할 수 없어 막는다.
    const duplicatedExtra = planRestoreDryRun(
      manifest,
      [...actualOk, { path: "memo.txt", sizeBytes: 3 }, { path: "memo.txt", sizeBytes: 3 }],
      { availableBytes: 1000 },
    );
    expect(duplicatedExtra.canProceed).toBe(false);
    expect(duplicatedExtra.restoreCount).toBe(3);
    expect(duplicatedExtra.blockedCount).toBe(0);
    expect(duplicatedExtra.blockers.map((blocker) => blocker.detailValues.path)).toContain("memo.txt");
  });

  it("여유 공간을 모르면 용량 미확인으로 막고, 모자라면 그 사유가 남는다", () => {
    const unknown = planRestoreDryRun(manifest, actualOk);
    expect(unknown.fitsAvailableBytes).toBeNull();
    expect(unknown.canProceed).toBe(false);
    expect(unknown.blockers.map((blocker) => blocker.detail.ko).join(" ")).toContain("여유 공간");

    const tight = planRestoreDryRun(manifest, actualOk, { availableBytes: 449 });
    expect(tight.fitsAvailableBytes).toBe(false);
    expect(tight.canProceed).toBe(false);
    const spaceBlocker = tight.blockers.find((blocker) => blocker.detailValues.plannedBytes !== undefined);
    expect(spaceBlocker?.detail.ko).toContain("{plannedBytes}");
    expect(spaceBlocker?.detailValues).toEqual({ plannedBytes: 450, availableBytes: 449 });
  });

  it("대상 충돌은 방침대로 막기·건너뛰기·덮어쓰기 계획으로 갈린다", () => {
    const options = { availableBytes: 1000, existingTargetPaths: ["manuscript.json"] };
    const blocked = planRestoreDryRun(manifest, actualOk, options);
    expect(blocked.blockedCount).toBe(1);
    expect(blocked.canProceed).toBe(false);

    const skipped = planRestoreDryRun(manifest, actualOk, { ...options, conflictPolicy: "skip" });
    expect(skipped.skipCount).toBe(1);
    expect(skipped.plannedBytes).toBe(350);
    expect(skipped.canProceed).toBe(true);

    const overwrite = planRestoreDryRun(manifest, actualOk, { ...options, conflictPolicy: "overwrite-planned" });
    expect(overwrite.restoreCount).toBe(3);
    expect(overwrite.steps.find((step) => step.path === "manuscript.json")?.reason.ko).toContain("덮어쓰");
  });

  it("체크섬 검증 불가 파일은 기본으로 막고, 허용할 때만 계획에 넣는다", () => {
    const noChecksum = buildExportManifest("export-2", [{ path: "a.png", sizeBytes: 10 }]).manifest;
    const actual = [{ path: "a.png", sizeBytes: 10 }];
    const strict = planRestoreDryRun(noChecksum, actual, { availableBytes: 100 });
    expect(strict.blockedCount).toBe(1);
    expect(strict.canProceed).toBe(false);

    const allowed = planRestoreDryRun(noChecksum, actual, { availableBytes: 100, allowUnverifiable: true });
    expect(allowed.restoreCount).toBe(1);
    expect(allowed.canProceed).toBe(true);
    expect(allowed.steps[0].reason.ko).toContain("미확인");
  });
});

describe("매니페스트 직렬화 왕복", () => {
  it("직렬화→파싱이 유지되고 깨진 값은 null이다", () => {
    const { manifest } = buildExportManifest("export-1", entries, "2026-12-17T00:00:00.000Z");
    expect(parseExportManifest(serializeExportManifest(manifest))).toEqual(manifest);
    expect(parseExportManifest(null)).toBeNull();
    expect(parseExportManifest("{not json")).toBeNull();
    expect(parseExportManifest(JSON.stringify({ id: 1, entries: [] }))).toBeNull();
    expect(parseExportManifest(JSON.stringify({ id: "x", entries: [{ path: "a" }] }))).toBeNull();
  });
});

describe("export-manifest-model 중복·깨진 모양 경계", () => {
  it("매니페스트 중복 경로는 한 번만 대조하고 복원 차단 사유로 남는다", () => {
    const manifest = {
      id: "dup",
      entries: [
        { path: "a.png", sizeBytes: 10, checksum: { algorithm: "sha-256", value: "aaa" } },
        { path: "./a.png", sizeBytes: 20, checksum: { algorithm: "sha-256", value: "bbb" } },
      ],
    };
    const actual = [{ path: "a.png", sizeBytes: 10, checksum: { algorithm: "sha-256", value: "aaa" } }];
    const verification = verifyExportManifest(manifest, actual);
    expect(verification.files).toHaveLength(1);
    expect(verification.files[0]?.status).toBe("ok");
    expect(verification.manifestIssues.map((issue) => issue.code)).toEqual(["duplicate-path"]);
    expect(verification.intact).toBe(false);

    const plan = planRestoreDryRun(manifest, actual, { availableBytes: 100 });
    expect(plan.steps).toHaveLength(1);
    expect(plan.canProceed).toBe(false);
    expect(plan.blockers.map((blocker) => blocker.detail.ko)).toContain(
      "같은 경로가 두 번 들어 있어요.",
    );
  });

  it("알고리즘이 빈 체크섬은 기록된 체크섬으로 세지 않는다", () => {
    const built = buildExportManifest("export-2", [
      { path: "a.png", sizeBytes: 10, checksum: { algorithm: "sha-256", value: "aaa" } },
      { path: "b.png", sizeBytes: 10, checksum: { algorithm: " ", value: "bbb" } },
    ]);
    expect(built.checksummedCount).toBe(1);
    expect(built.issues.map((issue) => issue.code)).toEqual(["empty-checksum"]);
  });

  it("중첩 모양이 깨진 저장 매니페스트는 부분 복원하지 않고 null이다", () => {
    expect(parseExportManifest("123")).toBeNull();
    expect(parseExportManifest(JSON.stringify({ id: "x", entries: [null] }))).toBeNull();
    expect(
      parseExportManifest(
        JSON.stringify({ id: "x", entries: [{ path: "a", sizeBytes: 1, checksum: null }] }),
      ),
    ).toBeNull();
    expect(
      parseExportManifest(
        JSON.stringify({
          id: "x",
          entries: [{ path: "a", sizeBytes: 1, checksum: { algorithm: 1, value: "v" } }],
        }),
      ),
    ).toBeNull();
    expect(
      parseExportManifest(
        JSON.stringify({
          id: "x",
          entries: [{ path: "a", sizeBytes: 1, checksum: { algorithm: "sha-256", value: 2 } }],
        }),
      ),
    ).toBeNull();
  });
});
