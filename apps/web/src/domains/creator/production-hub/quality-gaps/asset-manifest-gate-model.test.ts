import { describe, expect, it } from "vitest";

import {
  assetGateIssuesFor,
  evaluateAssetManifestGate,
  type AssetManifestEntry,
} from "./asset-manifest-gate-model";

function entry(partial: Partial<AssetManifestEntry> & { id: string }): AssetManifestEntry {
  return {
    path: `${partial.id}.png`,
    hash: `hash-${partial.id}`,
    sizeBytes: 1024,
    format: "png",
    rightsStatus: "verified",
    ...partial,
  };
}

describe("evaluateAssetManifestGate 통과·차단", () => {
  it("해시·크기·형식·권리가 모두 갖춰지면 통과한다", () => {
    const result = evaluateAssetManifestGate([entry({ id: "a" }), entry({ id: "b" })]);
    expect(result.verdict).toBe("pass");
    expect(result.canProceed).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(result.totalEntries).toBe(2);
  });

  it("빈 매니페스트는 통과가 아니라 차단이다", () => {
    const result = evaluateAssetManifestGate([]);
    expect(result.verdict).toBe("block");
    expect(result.canProceed).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("empty-manifest");
  });

  it("빈 id·경로 항목은 차단하고 빈 값끼리 중복으로 세지 않는다", () => {
    const result = evaluateAssetManifestGate([
      entry({ id: "", path: "a.png" }),
      entry({ id: "b", path: "  " }),
      entry({ id: " ", path: "" }),
    ]);
    expect(result.verdict).toBe("block");
    expect(result.canProceed).toBe(false);
    expect(result.issues.filter((issue) => issue.code === "missing-id")).toHaveLength(2);
    expect(result.issues.filter((issue) => issue.code === "missing-path")).toHaveLength(2);
    expect(result.issues.find((issue) => issue.code === "missing-path")?.assetId).toBe("b");
    expect(result.duplicateIds).toEqual([]);
    expect(result.duplicatePaths).toEqual([]);
    expect(result.issues.map((issue) => issue.code)).not.toContain("duplicate-id");
    expect(result.issues.map((issue) => issue.code)).not.toContain("duplicate-path");
  });

  it("해시·크기가 없으면 차단되고, 정책으로 요구를 끌 수 있다", () => {
    const incomplete: AssetManifestEntry = {
      id: "a",
      path: "a.png",
      format: "png",
      rightsStatus: "verified",
    };
    const blocked = evaluateAssetManifestGate([incomplete]);
    expect(blocked.verdict).toBe("block");
    expect(blocked.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["missing-hash", "missing-size"]),
    );

    const relaxed = evaluateAssetManifestGate([incomplete], {
      unverifiedRights: "block",
      requireHash: false,
      requireSize: false,
    });
    expect(relaxed.verdict).toBe("pass");
  });

  it("크기가 0·음수·소수면 invalid-size, 상한을 넘으면 size-over-limit이다", () => {
    const invalid = evaluateAssetManifestGate([entry({ id: "a", sizeBytes: 0 })]);
    expect(invalid.issues.map((issue) => issue.code)).toContain("invalid-size");

    const over = evaluateAssetManifestGate([entry({ id: "a", sizeBytes: 5000 })], {
      unverifiedRights: "block",
      maxSizeBytes: 4096,
    });
    expect(over.verdict).toBe("block");
    expect(over.issues.map((issue) => issue.code)).toContain("size-over-limit");
  });

  it("허용 형식 밖이면 차단되고, 형식 표기는 대소문자·앞점을 정규화한다", () => {
    const policy = { unverifiedRights: "block" as const, allowedFormats: ["png", "webp"] };
    const ok = evaluateAssetManifestGate([entry({ id: "a", format: ".PNG" })], policy);
    expect(ok.verdict).toBe("pass");

    const bad = evaluateAssetManifestGate([entry({ id: "a", format: "tiff" })], policy);
    expect(bad.verdict).toBe("block");
    expect(bad.issues.map((issue) => issue.code)).toContain("unsupported-format");
  });

  it("형식 표기가 없으면 경고로 진행할 수 있다", () => {
    const { format: _format, ...noFormat } = entry({ id: "a" });
    const result = evaluateAssetManifestGate([noFormat]);
    expect(result.verdict).toBe("warn");
    expect(result.canProceed).toBe(true);
    expect(result.warnIssueCount).toBe(1);
  });
});

describe("evaluateAssetManifestGate 권리 정책", () => {
  it("권리 미검증은 기본 정책에서 차단, warn 정책에서는 경고다", () => {
    const unverified = entry({ id: "a", rightsStatus: "unverified" });
    const blocked = evaluateAssetManifestGate([unverified]);
    expect(blocked.verdict).toBe("block");
    expect(blocked.issues[0]?.code).toBe("rights-unverified");
    expect(blocked.issues[0]?.severity).toBe("block");

    const warned = evaluateAssetManifestGate([unverified], { unverifiedRights: "warn" });
    expect(warned.verdict).toBe("warn");
    expect(warned.canProceed).toBe(true);
    expect(warned.issues[0]?.severity).toBe("warn");
  });

  it("사용 제한 자산은 warn 정책에서도 항상 차단된다", () => {
    const result = evaluateAssetManifestGate(
      [entry({ id: "a", rightsStatus: "restricted" })],
      { unverifiedRights: "warn" },
    );
    expect(result.verdict).toBe("block");
    expect(result.issues.map((issue) => issue.code)).toContain("rights-restricted");
  });
});

describe("evaluateAssetManifestGate 누락·중복 탐지", () => {
  it("기대 목록에 있는데 없는 자산은 누락으로 차단된다", () => {
    const result = evaluateAssetManifestGate(
      [entry({ id: "a" })],
      undefined,
      ["a", "b", "b", "c"],
    );
    expect(result.verdict).toBe("block");
    expect(result.missingAssetIds).toEqual(["b", "c"]);
    expect(
      result.issues.filter((issue) => issue.code === "missing-asset"),
    ).toHaveLength(2);
    const missing = result.issues.find((issue) => issue.code === "missing-asset");
    expect(missing?.detail.ko).toContain("{assetId}");
    expect(missing?.detailValues).toEqual({ assetId: "b" });
  });

  it("기대 목록을 주지 않으면 누락을 판정하지 않는다", () => {
    const result = evaluateAssetManifestGate([entry({ id: "a" })]);
    expect(result.missingAssetIds).toEqual([]);
    expect(result.verdict).toBe("pass");
  });

  it("id·경로 중복은 차단, 같은 해시는 경고다", () => {
    const result = evaluateAssetManifestGate([
      entry({ id: "a", path: "shared.png", hash: "same" }),
      entry({ id: "a", path: "shared.png", hash: "same" }),
    ]);
    expect(result.verdict).toBe("block");
    expect(result.duplicateIds).toEqual(["a"]);
    expect(result.duplicatePaths).toEqual(["shared.png"]);
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).toContain("duplicate-id");
    expect(codes).toContain("duplicate-path");
    const hashIssue = result.issues.find((issue) => issue.code === "duplicate-hash");
    expect(hashIssue?.severity).toBe("warn");
    expect(hashIssue?.detailValues).toEqual({ hash: "same" });
  });

  it("자산별 문제만 골라 볼 수 있다", () => {
    const result = evaluateAssetManifestGate([
      entry({ id: "a", rightsStatus: "unverified" }),
      entry({ id: "b" }),
    ]);
    expect(assetGateIssuesFor(result, "a").map((issue) => issue.code)).toEqual([
      "rights-unverified",
    ]);
    expect(assetGateIssuesFor(result, "b")).toHaveLength(0);
  });
});

describe("asset-manifest-gate-model 공백뿐인 재료", () => {
  it("공백뿐인 해시·형식은 없는 재료로 판정한다", () => {
    const result = evaluateAssetManifestGate([entry({ id: "a", hash: "  ", format: " ." })]);
    expect(result.issues.map((issue) => issue.code)).toEqual(["missing-hash", "missing-format"]);
    expect(result.verdict).toBe("block");
  });
});
