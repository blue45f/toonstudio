import { describe, expect, it } from "vitest";

import { buildComicWorldCapabilitySql, buildComicWorldRuntimeAclSql } from "./comic-world-database-contract.mjs";
import { BOOTSTRAP_CONTRACT_PATHS } from "./bootstrap-database-contract-paths.mjs";
import { loadBootstrapContract } from "./bootstrap-empty-production-database.mjs";
import { buildManagedRuntimeAclSql } from "./prepare-managed-database-bootstrap.mjs";
import { buildProtectedRecordCapabilitySql } from "./protected-record-database-contracts.mjs";

describe("세계관 자료실 운영 DB 권한", () => {
  it("기존 음성·참여 migration 뒤의 두 자료실 번호와 정본 fingerprint가 함께 갱신된다", () => {
    const contract = loadBootstrapContract();
    const libraries = contract.manifest.filter(({ sequence }) => sequence >= 157 && sequence <= 160);
    expect(libraries.map(({ id }) => id)).toEqual([
      "0157_custom_voice", "0158_community_participation", "0159_character_canon_library", "0160_comic_world_library",
    ]);
    expect(contract.fingerprintPaths).toEqual(expect.arrayContaining(libraries.map(({ relativePath }) => relativePath)));
    expect(contract.fingerprintPaths).not.toContain("apps/api/src/platform/database/migrations/0157_character_canon_library.sql");
    expect(contract.fingerprintPaths).not.toContain("apps/api/src/platform/database/migrations/0158_comic_world_library.sql");
    expect(BOOTSTRAP_CONTRACT_PATHS).toContain("scripts/character-canon-database-contract.mjs");
  });
  it("일반·관리 역할과 SQL 식별자 삽입을 거절한다", () => {
    for (const role of ["public", "anon", "authenticated", "service_role", "postgres", "pg_read_all_data", 'runtime";DROP TABLE x;--']) {
      expect(() => buildComicWorldRuntimeAclSql(role)).toThrow();
      expect(() => buildComicWorldCapabilitySql(role)).toThrow();
    }
  });
  it("소유자·생성시각·직접 삭제를 권한에서 제외하고 변경 가능한 세 열만 허용한다", () => {
    const sql = buildComicWorldRuntimeAclSql("webdex_runtime");
    expect(sql).toContain('GRANT SELECT, INSERT ON TABLE public.comic_world_library TO "webdex_runtime"');
    expect(sql).toContain('GRANT UPDATE (revision, document, "updatedAt")');
    expect(sql).not.toMatch(/GRANT\s+(?:DELETE|TRUNCATE|ALL)\b/u);
    const verification = buildComicWorldCapabilitySql("webdex_runtime");
    expect(verification).toContain("WITH GRANT OPTION");
    expect(verification).toContain("has_column_privilege(0::oid");
    expect(verification).not.toMatch(/\b(?:GRANT|REVOKE)\s+(?:ALL|SELECT|INSERT|UPDATE)\b/u);
  });
  it("빈 DB·운영 migration·관리형 준비와 fingerprint가 같은 정본 권한을 사용한다", () => {
    expect(BOOTSTRAP_CONTRACT_PATHS).toContain("scripts/comic-world-database-contract.mjs");
    expect(buildManagedRuntimeAclSql("webdex_runtime")).toContain(buildComicWorldRuntimeAclSql("webdex_runtime").trim());
    expect(buildProtectedRecordCapabilitySql("webdex_runtime")).toContain(buildComicWorldCapabilitySql("webdex_runtime"));
  });
});
