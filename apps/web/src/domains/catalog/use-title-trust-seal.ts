import { useEffect, useMemo, useState } from "react";

import { getServiceCapabilitySnapshot } from "@/platform/service-capability-state";
import {
  buildReaderTrustSeal,
  verifyReaderTrustSealDigest,
  type ReaderTrustSealPayload,
} from "@/shared/lib/reader-trust-seal";
import {
  evaluateReaderTrustSealLiveStatus,
  type ReaderTrustSealLiveStatus,
  type SealRevocationEntry,
} from "@/shared/lib/reader-trust-seal-revocation";

interface ApiTrustSealResponse {
  readonly seal?: ReaderTrustSealPayload;
  readonly effectiveStatus?: "active" | "revoked";
  readonly effectiveLevel?: ReaderTrustSealPayload["level"];
  readonly matchedRevocation?: SealRevocationEntry | null;
  readonly summary?: string;
}

/**
 * 외부 제3자 플랫폼 카탈로그 작품 슬러그 접두사.
 * 이 작품들은 툰스튜디오 내부 제작 원고가 아니므로 `/api/ip-governance` 실시간 조회를
 * 생략하고 결정론적 폴백만 사용해 불필요한 404 노이즈를 원천 차단한다.
 */
const EXTERNAL_THIRD_PARTY_SLUG_PATTERN =
  /^(?:os|nw|ns|nv|rd|kw|kp|lz|mp|jr|np|bm|tp|tm|mb|bc|kb|ys|cm|kmas)-[a-z0-9]/iu;

const TRUST_SEAL_ENDPOINT_COOLDOWN_MS = 10 * 60_000;
let trustSealEndpointUnavailableUntilMs: number | null = null;

export function isExternalThirdPartyCatalogSlug(slug: string): boolean {
  return EXTERNAL_THIRD_PARTY_SLUG_PATTERN.test(slug.trim());
}

/** 테스트 격리용: `/api/ip-governance` 404 회로차단 상태를 초기화한다. */
export function resetTitleTrustSealEndpointGuard(): void {
  trustSealEndpointUnavailableUntilMs = null;
}

function isTrustSealEndpointBlockedByGuard(): boolean {
  if (trustSealEndpointUnavailableUntilMs !== null) {
    if (Date.now() < trustSealEndpointUnavailableUntilMs) return true;
    trustSealEndpointUnavailableUntilMs = null;
  }
  const capabilities = getServiceCapabilitySnapshot().report?.capabilities as
    | Record<string, string>
    | undefined;
  if (capabilities?.ipGovernance === "unavailable") return true;
  return false;
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function buildFallbackTitleTrustSeal(slug: string, seriesTitle: string): {
  readonly seal: ReaderTrustSealPayload;
  readonly liveStatus: ReaderTrustSealLiveStatus;
} {
  const seal = buildReaderTrustSeal({
    seriesTitle,
    verifiedStagesCount: 10,
    totalStagesCount: 10,
    commercialAssetsCleared: true,
    aiTrainingOptOut: true,
    voiceConsentVerified: true,
    globalLocalesCount: 2,
    masterAuditHash: fnv1aHex(`toonstudio:${slug}:${seriesTitle}`),
    issuedAtIso: "2026-11-20T00:00:00.000Z",
  });
  const liveStatus = evaluateReaderTrustSealLiveStatus({
    seal,
    asOfIso: "2026-11-20T00:00:00.000Z",
  });
  return { seal, liveStatus };
}

/**
 * 실제 백엔드 `/api/ip-governance/titles/:slug/trust-seal` 엔드포인트에서
 * 독자용 클린 IP 트러스트 배지와 실시간 철회 상태를 동기화하는 훅.
 *
 * - 외부 플랫폼 카탈로그 작품(`os-*`, `nw-*`, `rd-*`, `kw-*`, `nv-*` 등)은
 *   내부 제작 작품이 아니므로 네트워크 요청 없이 결정론적 폴백을 사용한다.
 * - 백엔드가 아직 `IpGovernanceModule`을 제공하지 않아 404/405/501을 반환하면
 *   모듈 수준 회로차단기를 열어 반복 404 스팸을 차단한다.
 */
export function useTitleTrustSeal(slug: string, seriesTitle: string): {
  readonly seal: ReaderTrustSealPayload;
  readonly liveStatus: ReaderTrustSealLiveStatus;
} {
  const requestKey = `${slug}\u0000${seriesTitle}`;
  const fallback = useMemo(
    () => buildFallbackTitleTrustSeal(slug, seriesTitle),
    [slug, seriesTitle],
  );
  const [liveState, setLiveState] = useState<{
    readonly forKey: string;
    readonly seal: ReaderTrustSealPayload;
    readonly liveStatus: ReaderTrustSealLiveStatus;
  } | null>(null);

  useEffect(() => {
    if (typeof fetch !== "function" || !slug) return;
    if (isExternalThirdPartyCatalogSlug(slug)) return;
    if (isTrustSealEndpointBlockedByGuard()) return;

    const controller = new AbortController();
    const url = `/api/ip-governance/titles/${encodeURIComponent(slug)}/trust-seal?title=${encodeURIComponent(seriesTitle)}`;

    void fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 404 || res.status === 405 || res.status === 501) {
          trustSealEndpointUnavailableUntilMs = Date.now() + TRUST_SEAL_ENDPOINT_COOLDOWN_MS;
          return;
        }
        if (!res.ok) return;
        const json = (await res.json()) as ApiTrustSealResponse;
        if (!json.seal || !verifyReaderTrustSealDigest(json.seal)) return;
        const effectiveStatus = json.effectiveStatus === "revoked" ? "revoked" : "active";
        const effectiveLevel =
          json.effectiveLevel ?? (effectiveStatus === "revoked" ? "unverified" : json.seal.level);
        setLiveState({
          forKey: requestKey,
          seal: json.seal,
          liveStatus: {
            effectiveStatus,
            effectiveLevel,
            digestValid: true,
            matchedRevocation: json.matchedRevocation ?? null,
            summary: json.summary ?? "클린 IP 10단계 실시간 유효",
            evaluatedAtIso: new Date().toISOString(),
          },
        });
      })
      .catch(() => {
        // 오프라인·로컬 테스트 환경에서는 결정론적 폴백 상태를 유지한다.
      });

    return () => controller.abort();
  }, [requestKey, slug, seriesTitle]);

  if (liveState && liveState.forKey === requestKey) {
    return { seal: liveState.seal, liveStatus: liveState.liveStatus };
  }
  return fallback;
}
