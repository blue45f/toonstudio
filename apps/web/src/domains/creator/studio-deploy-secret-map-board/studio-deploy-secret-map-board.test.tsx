// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
  StudioDeploySecretMapBoard,
  assertMetadataOnlyEntry,
  computeDeploySecretMapSummary,
  containsRawSecretPattern,
  filterDerivedConstants,
  filterSecretMapEntries,
  type DeploySecretMapSnapshot,
  type SecretMapEntryMetadata,
} from "./index";

afterEach(() => {
  cleanup();
});

function buildToken(parts: readonly string[]): string {
  return parts.join("");
}

describe("deploy-secret-map-model 보안 가드 및 순수 계산", () => {
  it("assertMetadataOnlyEntry는 msy_/sk-ant-/ghp_/postgres:///eyJ 패턴과 원문 필드를 즉시 거부하고 원문을 오류에 노출하지 않는다", () => {
    const baseEntry = DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries[0];
    expect(assertMetadataOnlyEntry(baseEntry)).toBe(baseEntry);

    const forbiddenSamples = [
      buildToken(["msy", "_", "SyntheticMeshySecret123456"]),
      buildToken(["sk-", "ant-", "api03-SyntheticAnthropic999"]),
      buildToken(["ghp", "_", "SyntheticGitHubToken99887766"]),
      `postgresql://${["admin", "SuperSecretPass99"].join(":")}@db.internal:5432/app`,
      buildToken(["eyJ", "hbGciOiJIUzI1NiJ9.", "eyJzdWIiOiIxMjM0NTY3OCJ9"]),
      buildToken(["op_", "u_", "SyntheticOwnerToken12345678"]),
      buildToken(["cf", "at_", "SyntheticCloudflareToken0123456789"]),
    ];

    for (const secretSample of forbiddenSamples) {
      expect(containsRawSecretPattern(secretSample)).toBe(true);
      const tainted: SecretMapEntryMetadata = {
        ...baseEntry,
        purposeKo: `오염된 설명 ${secretSample}`,
      };
      let thrownMessage = "";
      try {
        assertMetadataOnlyEntry(tainted);
      } catch (error) {
        thrownMessage = error instanceof Error ? error.message : String(error);
      }
      expect(thrownMessage).toContain("보안 가드 차단");
      expect(thrownMessage).not.toContain(secretSample);
    }

    // 금지된 원문 필드명 차단
    expect(() =>
      assertMetadataOnlyEntry({
        ...baseEntry,
        rawValue: "anything",
      }),
    ).toThrow(/원문 비밀 필드/u);

    // 지문 형식 검증
    expect(() =>
      assertMetadataOnlyEntry({
        ...baseEntry,
        fingerprint: "not-a-sha-fingerprint",
      }),
    ).toThrow(/지문은/u);

    // neverUploadTo 위반 차단
    const onpodOwner = DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries.find((e) => e.envName === "ONPOD_TOKEN");
    expect(onpodOwner).toBeDefined();
    expect(() =>
      assertMetadataOnlyEntry({
        ...onpodOwner!,
        syncedDestinations: ["github-env:production-deploy"],
      }),
    ).toThrow(/최소권한 격리 위반/u);
  });

  it("준비율, 짝 지문 불일치, 키 만료 임박, GitHub 드리프트, 불필요 env 경보를 정확히 계산한다", () => {
    const customSnapshot: DeploySecretMapSnapshot = {
      ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
      mode: "local-vault-linked",
      redundantEnvKeys: ["VERCEL_TOKEN", "RENDER_SERVICE_ID"],
      entries: DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries.map((entry) => {
        if (entry.envName === "ONPOD_DEPLOY_TOKEN") {
          return { ...entry, rotationDays: 90, rotationAgeDays: 88, githubSyncStatus: "missing" };
        }
        if (entry.envName === "CLOUDFLARE_EDGE_ORIGIN_SECRET") {
          return { ...entry, fingerprint: "fp:deadbeef" };
        }
        return entry;
      }),
    };

    const summary = computeDeploySecretMapSummary(customSnapshot);
    expect(summary.requiredCloudTotalCount).toBe(5);
    expect(summary.requiredCloudReadyCount).toBe(4);
    expect(summary.cloudDeployReadinessPercent).toBe(80);
    expect(summary.derivedEliminatedEnvCount).toBe(customSnapshot.derivedConstants.length);
    expect(summary.driftAlerts.some((a) => a.code === "pair-fingerprint-mismatch")).toBe(true);
    expect(summary.driftAlerts.some((a) => a.code === "rotation-expiring" && a.severity === "error")).toBe(true);
    expect(summary.driftAlerts.some((a) => a.code === "github-sync-drift")).toBe(true);
    expect(summary.driftAlerts.some((a) => a.code === "redundant-env-present")).toBe(true);
  });

  it("필터링이 분류 탭, 한국어/키 이름 검색어, 마스킹 전용 토글에 따라 정확히 동작한다", () => {
    const cloudOnly = filterSecretMapEntries(DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries, {
      tab: "required-cloud-deploy",
      query: "",
      maskedOnly: false,
    });
    expect(cloudOnly).toHaveLength(5);

    const maskedCloudOnly = filterSecretMapEntries(DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries, {
      tab: "required-cloud-deploy",
      query: "",
      maskedOnly: true,
    });
    expect(maskedCloudOnly.some((e) => e.envName === "CLOUDFLARE_ACCOUNT_ID")).toBe(false);
    expect(maskedCloudOnly.some((e) => e.envName === "CLOUDFLARE_API_TOKEN")).toBe(true);

    const byKorean = filterSecretMapEntries(DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries, {
      tab: "all",
      query: "카카오",
      maskedOnly: false,
    });
    expect(byKorean.map((e) => e.envName)).toEqual(["VITE_KAKAO_JAVASCRIPT_KEY"]);

    const derivedR2 = filterDerivedConstants(DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.derivedConstants, "R2");
    expect(derivedR2.map((c) => c.envName)).toEqual(["CLOUDFLARE_R2_BUCKET"]);
  });
});

describe("StudioDeploySecretMapBoard UI 및 접근성·보안 회귀", () => {
  it("기본 메타데이터 스냅샷을 렌더하고 1초 검색·마스킹 필터·명령 복사가 동작한다", () => {
    const onCopyCommand = vi.fn();
    render(<StudioDeploySecretMapBoard onCopyCommand={onCopyCommand} />);

    expect(screen.getByTestId("studio-deploy-secret-map-board")).toBeTruthy();
    expect(screen.getByTestId("zero-plaintext-badge").textContent).toContain("원문 0바이트");
    expect(screen.getByTestId("readiness-percent").textContent).toBe("100%");
    expect(screen.getByTestId("derived-eliminated-count").textContent).toContain("6개 감축");

    // 1줄 클라우드 배포 명령 복사
    fireEvent.click(screen.getByTestId("copy-cloud-deploy-btn"));
    expect(onCopyCommand).toHaveBeenCalledWith(DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.cloudDeployCommand);

    // 1초 검색
    const searchInput = screen.getByTestId("secret-map-search");
    fireEvent.change(searchInput, { target: { value: "MESHY" } });
    expect(screen.getByTestId("secret-entry-meshy-api-key")).toBeTruthy();
    expect(screen.queryByTestId("secret-entry-cloudflare-api-token")).toBeNull();

    // 검색 초기화 후 마스킹 주의만 보기
    fireEvent.change(searchInput, { target: { value: "" } });
    const maskedBtn = screen.getByTestId("toggle-masked-only-btn");
    fireEvent.click(maskedBtn);
    expect(maskedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("secret-entry-cloudflare-account-id")).toBeNull();
    expect(screen.getByTestId("secret-entry-cloudflare-api-token")).toBeTruthy();
  });

  it("WAI-ARIA 로빙 탭 키보드 탐색(ArrowRight/ArrowLeft/Home/End)과 env 불필요 상수 탭이 정상 동작한다", () => {
    render(<StudioDeploySecretMapBoard />);

    const tabAll = screen.getByTestId("secret-tab-all");
    const tabCloud = screen.getByTestId("secret-tab-required-cloud-deploy");
    const tabDerived = screen.getByTestId("secret-tab-derived-no-env-needed");

    expect(tabAll.getAttribute("aria-selected")).toBe("true");
    expect(tabAll.tabIndex).toBe(0);
    expect(tabCloud.tabIndex).toBe(-1);

    fireEvent.keyDown(tabAll, { key: "ArrowRight" });
    expect(tabCloud.getAttribute("aria-selected")).toBe("true");
    expect(tabCloud.tabIndex).toBe(0);
    expect(document.activeElement).toBe(tabCloud);

    fireEvent.keyDown(tabCloud, { key: "End" });
    expect(tabDerived.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabDerived);
    expect(screen.getByTestId("derived-constants-list")).toBeTruthy();
    expect(screen.getByTestId("derived-item-derived-r2-bucket")).toBeTruthy();

    fireEvent.keyDown(tabDerived, { key: "Home" });
    expect(tabAll.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabAll);
  });

  it("오염된 시크릿 원문이 props로 전달되면 fail-closed로 차단하고 DOM에 원문을 0바이트 노출한다", () => {
    const leakedToken = buildToken(["sk-", "ant-", "api03-MustNeverAppearInDom999999"]);
    const taintedSnapshot: DeploySecretMapSnapshot = {
      ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT,
      entries: [
        {
          ...DEFAULT_DEPLOY_SECRET_MAP_SNAPSHOT.entries[0],
          purposeKo: `유출 시도 ${leakedToken}`,
        },
      ],
    };

    const { container } = render(<StudioDeploySecretMapBoard snapshot={taintedSnapshot} />);
    const blocked = screen.getByTestId("deploy-secret-map-blocked");
    expect(blocked.getAttribute("role")).toBe("alert");
    expect(container.textContent).not.toContain(leakedToken);
  });

  it("디자인·위생 규약: forced-colors/min-h-11/keep-all/tabular-nums 적용 및 transition-all/Web Storage 0건이다", () => {
    const getItemSpy = vi.spyOn(Storage.prototype, "getItem");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<StudioDeploySecretMapBoard />);
    const markup = container.innerHTML;

    expect(markup).not.toContain("transition-all");
    expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
    expect(markup).toContain("forced-colors:");
    expect(markup).toContain("min-h-11");
    expect(markup).toContain("[word-break:keep-all]");
    expect(markup).toContain("tabular-nums");
    expect(getItemSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });
});
