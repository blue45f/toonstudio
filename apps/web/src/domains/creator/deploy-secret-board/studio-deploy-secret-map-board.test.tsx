// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { findJosaMarks } from "@/shared/lib/josa-mark-diagnostics";

import {
  DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
  MetadataGuardError,
  StudioDeploySecretMapBoard,
  assertMetadataOnlyEntry,
  assertMetadataOnlySnapshot,
  computeDeploySecretMapSummary,
  containsHighEntropySecretToken,
  containsRawSecretPattern,
  filterDerivedConstants,
  filterSecretMapEntries,
  isValidReissueConsoleUrl,
  type DeploySecretMapSnapshot,
  type SecretMapFilterTab,
} from "./index";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function buildToken(parts: readonly string[]): string {
  return parts.join("");
}

function makePopulatedTestSnapshot(): DeploySecretMapSnapshot {
  const fpMap: Readonly<Record<string, string>> = {
    CLOUDFLARE_ACCOUNT_ID: "fp:1a2b3c4d5e6f",
    CLOUDFLARE_API_TOKEN: "fp:2b3c4d5e6f7a",
    ONPOD_DEPLOY_TOKEN: "fp:b148128790ab",
    ONPOD_API_ENV_JSON: "fp:4d5e6f7a8b9c",
    CORE_ORIGIN_SECRET: "fp:5e6f7a8b9c0d",
    ONPOD_TOKEN: "fp:6f7a8b9c0d1e",
    DATABASE_URL: "fp:7a8b9c0d1e2f",
    CLOUDFLARE_EDGE_ORIGIN_SECRET: "fp:5e6f7a8b9c0d",
    VITE_KAKAO_JAVASCRIPT_KEY: "fp:8b9c0d1e2f3a",
  };
  return assertMetadataOnlySnapshot({
    ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
    mode: "local-vault-linked",
    entries: DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries.map((entry) => {
      const fp = fpMap[entry.envName] ?? null;
      return {
        ...entry,
        localStatus: fp ? "present" : "missing",
        fingerprint: fp,
        githubSyncStatus: entry.syncedDestinations.includes("github-env:production-deploy")
          ? "synced"
          : "not-applicable",
        rotationAgeDays: entry.envName === "ONPOD_DEPLOY_TOKEN" ? 15 : null,
      };
    }),
  });
}

describe("deploy-secret-map-model P0/P1/P2 하드닝 가드 및 계산", () => {
  it("P0-1·P1-7: 모든 시크릿 패턴·고엔트로피·envName 오염을 정적 코드로 차단하며 원문을 절대 에코하지 않는다", () => {
    const baseEntry = DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries[0];
    const frozen = assertMetadataOnlyEntry(baseEntry);
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.syncedDestinations)).toBe(true);

    const forbiddenSamples = [
      buildToken(["msy", "_", "SyntheticMeshySecret123456"]),
      buildToken(["sk-", "ant-", "api03-SyntheticAnthropic999"]),
      buildToken(["ghp", "_", "SyntheticGitHubToken99887766"]),
      buildToken(["github_pat", "_", "11AAAAAA0123456789ABCDEF"]),
      buildToken(["live_sk", "_", "TossLiveKey9988776655"]),
      buildToken(["test_sk", "_", "TossTestKey1122334455"]),
      buildToken(["live_gsk", "_", "TossGlobalKey12345678"]),
      buildToken(["AKIA", "0123456789ABCDEF"]),
      buildToken(["xoxb", "-1234567890-abcdefghijkl"]),
      buildToken(["redis://", ":", "RedisPass", "9988", "@cache.local:6379/0"]),
      buildToken(["postgresql://", "admin", ":", "SuperSecretPass99", "@db.internal:5432/app"]),
      buildToken(["eyJ", "hbGciOiJIUzI1NiJ9.", "eyJzdWIiOiIxMjM0NTY3OCJ9"]),
      buildToken(["KEY_", "op_u_", "BoundaryBypass99887766"]),
    ];

    for (const secretSample of forbiddenSamples) {
      expect(containsRawSecretPattern(secretSample)).toBe(true);
      // envName에 직접 시크릿을 넣어도 에러 메시지에 원문이 0바이트 포함되어야 한다
      let caught: unknown;
      try {
        assertMetadataOnlyEntry({ ...baseEntry, envName: secretSample }, 0);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(MetadataGuardError);
      expect((caught as MetadataGuardError).reasonCode).toBe("RAW_SECRET_PATTERN_DETECTED");
      expect((caught as MetadataGuardError).message).not.toContain(secretSample);
    }

    // 자유 텍스트 고엔트로피 32-hex 차단
    const rawHex = buildToken(["0123456789abcdef", "fedcba9876543210"]);
    expect(containsHighEntropySecretToken(rawHex)).toBe(true);
    expect(() => assertMetadataOnlyEntry({ ...baseEntry, purposeKo: `키 ${rawHex}` })).toThrow(MetadataGuardError);
  });

  it("P1-12·P1-13·P1-14: allowlist 외 필드, 비문자열 필드, 비허용 URL 호스트, 필수 격리 위반, derived.id를 차단한다", () => {
    const baseEntry = DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries[0];

    // 알 수 없는 / 대소문자 변형 원문 필드 전부 차단
    for (const extra of [{ Value: "x" }, { secret_value: "x" }, { accessToken: "x" }, { meta: { value: "x" } }]) {
      expect(() => assertMetadataOnlyEntry({ ...baseEntry, ...extra })).toThrow(/UNKNOWN_OR_FORBIDDEN_FIELD/u);
    }
    // 배열로 위장한 purposeKo 차단
    expect(() => assertMetadataOnlyEntry({ ...baseEntry, purposeKo: ["sk-ant-hidden"] })).toThrow(
      /INVALID_FIELD_TYPE_OR_LENGTH/u,
    );
    // 비허용 URL / javascript: / userinfo URL 차단
    expect(isValidReissueConsoleUrl("https://dash.cloudflare.com/")).toBe(true);
    expect(isValidReissueConsoleUrl("javascript:alert(1)")).toBe(false);
    expect(isValidReissueConsoleUrl("https://phish.example.com/")).toBe(false);
    expect(() => assertMetadataOnlyEntry({ ...baseEntry, reissueConsoleUrl: "https://phish.example.com/" })).toThrow(
      /INVALID_REISSUE_URL_OR_HOST/u,
    );
    // 8자리 짧은 지문 거부(12자리 이상 필수)
    expect(() => assertMetadataOnlyEntry({ ...baseEntry, fingerprint: "fp:1a2b3c4d" })).toThrow(
      /INVALID_FINGERPRINT_FORMAT/u,
    );
    // ONPOD_TOKEN의 neverUploadTo 비우기 / github-env 연결 차단
    const onpodOwner = DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries.find((e) => e.envName === "ONPOD_TOKEN")!;
    expect(() =>
      assertMetadataOnlyEntry({
        ...onpodOwner,
        neverUploadTo: [],
        syncedDestinations: ["github-env:production-deploy"],
      }),
    ).toThrow(/MANDATORY_GITHUB_ISOLATION_VIOLATION/u);
    // derived.id 오염 차단
    const badDerivedToken = buildToken(["ghp", "_", "DerivedIdSecret123456"]);
    expect(() =>
      assertMetadataOnlySnapshot({
        ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
        derivedConstants: [
          { ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.derivedConstants[0], id: badDerivedToken },
        ],
      }),
    ).toThrow(/RAW_SECRET_PATTERN_DETECTED/u);
  });

  it("P1-15·P2-23: 기본 스냅샷은 미조회 상태를 정직하게 표현하고 만료·불완전 짝·쌍별 영향 문구를 계산한다", () => {
    const defaultSummary = computeDeploySecretMapSummary(DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT);
    expect(defaultSummary.readinessKnown).toBe(false);
    expect(defaultSummary.cloudDeployReadinessPercent).toBeNull();
    expect(defaultSummary.recommendedNextCommand).toBe("node scripts/deploy-secrets-map.mjs --check-github");

    const populated = makePopulatedTestSnapshot();
    const expiredAndIncomplete: DeploySecretMapSnapshot = {
      ...populated,
      redundantEnvKeys: ["VERCEL_TOKEN"],
      entries: [
        ...populated.entries.map((entry) => {
          if (entry.envName === "ONPOD_DEPLOY_TOKEN") {
            return { ...entry, rotationDays: 90, rotationAgeDays: 95, githubSyncStatus: "missing" as const };
          }
          if (entry.envName === "CLOUDFLARE_EDGE_ORIGIN_SECRET") {
            return { ...entry, localStatus: "missing" as const, fingerprint: null };
          }
          return entry;
        }),
        {
          id: "rt-api-ticket",
          envName: "STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET",
          tier: "required-api-runtime",
          canonicalVault: ".env.infrastructure.local",
          syncedDestinations: ["onpod:toonstudio-api"],
          neverUploadTo: ["git"],
          cloudDeployNeeded: false,
          maskedByPlatform: true,
          pairedWith: "REALTIME_TICKET_SECRET",
          reissueConsoleUrl: "https://dash.cloudflare.com/",
          oneLineSyncCommand: "pnpm run deploy:auth:sync",
          purposeKo: "실시간 API 티켓 서명",
          localStatus: "present",
          fingerprint: "fp:aaaa11112222",
          githubSyncStatus: "not-applicable",
        },
        {
          id: "rt-worker-ticket",
          envName: "REALTIME_TICKET_SECRET",
          tier: "required-api-runtime",
          canonicalVault: ".env.infrastructure.local",
          syncedDestinations: ["cloudflare-worker:toonspectrum-realtime"],
          neverUploadTo: ["git"],
          cloudDeployNeeded: false,
          maskedByPlatform: true,
          pairedWith: "STUDIO_REALTIME_CLOUDFLARE_TICKET_SECRET",
          reissueConsoleUrl: "https://dash.cloudflare.com/",
          oneLineSyncCommand: "pnpm run deploy:auth:sync",
          purposeKo: "실시간 Worker 티켓 검증",
          localStatus: "present",
          fingerprint: "fp:bbbb33334444",
          githubSyncStatus: "not-applicable",
        },
      ],
    };

    const summary = computeDeploySecretMapSummary(expiredAndIncomplete);
    expect(summary.readinessKnown).toBe(true);
    expect(summary.cloudDeployReadinessPercent).toBe(80);
    expect(summary.driftAlerts.some((a) => a.code === "rotation-expired" && a.messageKo.includes("만료되었습니다"))).toBe(true);
    expect(summary.driftAlerts.some((a) => a.code === "pair-incomplete")).toBe(true);
    const rtAlert = summary.driftAlerts.find((a) => a.code === "pair-fingerprint-mismatch");
    expect(rtAlert?.messageKo).toContain("실시간 협업");
    expect(rtAlert?.messageKo).not.toContain("/api/* 403");
    // 키 이름은 늘 영문이라 조사를 고를 수 없다.
    for (const alert of summary.driftAlerts) expect(findJosaMarks(alert.messageKo), alert.messageKo).toEqual([]);

    expect(filterSecretMapEntries(populated.entries, { tab: "required-cloud-deploy", query: "", maskedOnly: false })).toHaveLength(5);
    expect(filterDerivedConstants(populated.derivedConstants, "R2")).toHaveLength(1);
  });
});

describe("StudioDeploySecretMapBoard UI·접근성·보안 회귀", () => {
  it("P1-15·P1-16: 기본 미조회 표시, 비동기 복사 성공/2초 리셋/반복 알림 및 실패 처리가 정확하다", async () => {
    render(<StudioDeploySecretMapBoard />);
    expect(screen.getByTestId("readiness-percent").textContent).toBe("미조회");
    expect(screen.getByTestId("recommended-next-command").textContent).toContain("--check-github");
    cleanup();

    vi.useFakeTimers();
    const copyResolve = vi.fn().mockResolvedValue(undefined);
    render(<StudioDeploySecretMapBoard snapshot={makePopulatedTestSnapshot()} onCopyCommand={copyResolve} />);
    expect(screen.getByTestId("readiness-percent").textContent).toBe("100%");

    const btn = screen.getByTestId("copy-cloud-deploy-btn");
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(copyResolve).toHaveBeenCalledTimes(1);
    expect(btn.textContent).toContain("복사됨");
    expect(screen.getByTestId("copy-live-notice").textContent).toContain("#1");

    // 2초 후 초기화
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(btn.textContent).not.toContain("복사됨");

    // 2차 클릭 시 시퀀스 번호가 증가해 재알림
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(screen.getByTestId("copy-live-notice").textContent).toContain("#2");
    cleanup();

    // 복사 실패(거부) 시 성공 알림 금지 + 수동 선택 안내
    const copyReject = vi.fn().mockRejectedValue(new Error("denied"));
    render(<StudioDeploySecretMapBoard snapshot={makePopulatedTestSnapshot()} onCopyCommand={copyReject} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("copy-cloud-deploy-btn"));
    });
    expect(screen.getByTestId("copy-cloud-deploy-btn").textContent).toContain("직접 선택");
    expect(screen.getByTestId("copy-live-notice").textContent).toContain("실패했습니다");
  });

  it("P2-25·P2-26·P2-28: 잘못된 initialTab 클램프, 전 패널 마운트·tabIndex=0, 포커스 복귀, 결과 수 알림, 컨텍스트 라벨", () => {
    render(
      <StudioDeploySecretMapBoard
        snapshot={makePopulatedTestSnapshot()}
        initialTab={"nonexistent-tab" as SecretMapFilterTab}
      />,
    );

    const tabAll = screen.getByTestId("secret-tab-all");
    expect(tabAll.getAttribute("aria-selected")).toBe("true");
    expect(tabAll.tabIndex).toBe(0);

    // 모든 탭의 aria-controls 대상 패널이 DOM에 존재하며 tabIndex=0
    for (const tab of screen.getAllByRole("tab")) {
      const panelId = tab.getAttribute("aria-controls");
      expect(panelId).toBeTruthy();
      const panel = document.getElementById(panelId!);
      expect(panel).toBeTruthy();
      expect(panel?.getAttribute("role")).toBe("tabpanel");
      expect(panel?.tabIndex).toBe(0);
    }

    // 검색 → 지우기 클릭 시 검색창으로 포커스 복귀 & 결과 수 status 갱신
    const searchInput = screen.getByTestId("secret-map-search");
    fireEvent.change(searchInput, { target: { value: "MESHY" } });
    expect(screen.getByTestId("result-count-status").textContent).toContain("1개 항목");

    fireEvent.click(screen.getByTestId("clear-search-btn"));
    expect(document.activeElement).toBe(searchInput);
    expect(screen.getByTestId("result-count-status").textContent).toContain("11개 항목");

    // 컨텍스트 aria-label & (새 창) 안내 확인
    const copyEntryBtn = screen.getByTestId("copy-entry-cmd-cloudflare-api-token");
    expect(copyEntryBtn.getAttribute("aria-label")).toContain("CLOUDFLARE_API_TOKEN");
    const reissueLink = screen.getByLabelText("CLOUDFLARE_API_TOKEN 재발급 콘솔 열기 (새 창)");
    expect(reissueLink.getAttribute("href")).toBe("https://dash.cloudflare.com/profile/api-tokens");
  });

  it("P0-1·P1-17·P1-18·P2-27: 오염된 envName 차단 시 원문 0바이트·중복 aria-live 제거·forced-colors:focus-visible 준수", () => {
    const leakedEnvName = buildToken(["sk-", "ant-", "api03-EnvNameLeak99999"]);
    const tainted: DeploySecretMapSnapshot = {
      ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
      entries: [
        { ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries[0], envName: leakedEnvName },
      ],
    };

    const { container } = render(<StudioDeploySecretMapBoard snapshot={tainted} />);
    const blocked = screen.getByTestId("deploy-secret-map-blocked");
    expect(blocked.getAttribute("role")).toBe("alert");
    expect(blocked.getAttribute("aria-live")).toBeNull();
    expect(container.textContent).not.toContain(leakedEnvName);
    expect(container.textContent).toContain("RAW_SECRET_PATTERN_DETECTED");
    cleanup();

    const getItemSpy = vi.spyOn(Storage.prototype, "getItem");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const { container: cleanContainer } = render(<StudioDeploySecretMapBoard />);
    const html = cleanContainer.innerHTML;
    expect(html).toContain("forced-colors:focus-visible:outline-2");
    expect(html).not.toMatch(/(?<!focus-visible:)forced-colors:outline-2/u);
    expect(html).not.toContain("transition-all");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });
});
