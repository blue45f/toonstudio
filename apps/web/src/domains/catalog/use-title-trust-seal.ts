import { useEffect, useState } from "react";

import { getServiceCapabilitySnapshot } from "@/platform/service-capability-state";
import {
  verifyReaderTrustSealDigest,
  type ReaderTrustSealPayload,
} from "@/shared/lib/reader-trust-seal";
import type {
  ReaderTrustSealLiveStatus,
  SealRevocationEntry,
} from "@/shared/lib/reader-trust-seal-revocation";

/**
 * `GET /api/ip-governance/titles/:slug/trust-seal` 응답.
 * 발급된 인증이 없으면 `seal: null`, `effectiveStatus: "not-issued"`다. 조회는 인증을 만들지 않는다.
 */
interface ApiTrustSealResponse {
  readonly seal?: ReaderTrustSealPayload | null;
  readonly effectiveStatus?: "active" | "revoked" | "not-issued";
  readonly effectiveLevel?: ReaderTrustSealPayload["level"];
  readonly matchedRevocation?: SealRevocationEntry | null;
  readonly summary?: string;
}

/** 서버가 발급했고 서명 해시가 맞는 작품 인증. */
export interface TitleTrustSeal {
  readonly seal: ReaderTrustSealPayload;
  readonly liveStatus: ReaderTrustSealLiveStatus;
}

/**
 * 외부 제3자 플랫폼 카탈로그 작품 슬러그 접두사.
 * 툰스튜디오가 권리를 갖지 않은 작품이라 인증을 조회하지도, 배지를 그리지도 않는다.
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

/**
 * 응답을 독자 배지 상태로 바꾼다. 발급되지 않았거나, 상태를 알 수 없거나, 서명 해시가 맞지 않으면
 * 배지를 그리지 않도록 null을 돌려준다. 철회된 인증은 철회·미인증 상태 그대로 보여준다.
 */
function toTitleTrustSeal(body: unknown): TitleTrustSeal | null {
  if (!body || typeof body !== "object") return null;
  const json = body as ApiTrustSealResponse;
  const { seal, effectiveStatus } = json;
  if (effectiveStatus !== "active" && effectiveStatus !== "revoked") return null;
  if (!seal || !verifyReaderTrustSealDigest(seal)) return null;
  const revoked = effectiveStatus === "revoked";
  return {
    seal,
    liveStatus: {
      effectiveStatus,
      effectiveLevel: revoked || json.effectiveLevel === "unverified" ? "unverified" : seal.level,
      digestValid: true,
      matchedRevocation: json.matchedRevocation ?? null,
      summary: typeof json.summary === "string" ? json.summary : "",
      evaluatedAtIso: new Date().toISOString(),
    },
  };
}

/**
 * `/api/ip-governance/titles/:slug/trust-seal`에서 운영자가 발급한 독자용 트러스트 배지와
 * 실시간 철회 상태를 읽는 훅. 서버가 발급했고 서명 해시가 맞는 인증이 있을 때만 값을 돌려준다.
 *
 * - 외부 플랫폼 카탈로그 작품(`os-*`, `nw-*`, `rd-*`, `kw-*`, `nv-*` 등)은 조회 없이 null이다.
 * - 발급되지 않음·네트워크 오류·서버 오류에서도 null이다. 지어낸 인증으로 빈자리를 채우지 않는다.
 * - 백엔드가 `IpGovernanceModule`을 제공하지 않아 404/405/501을 반환하면
 *   모듈 수준 회로차단기를 열어 반복 404 요청을 막는다.
 */
export function useTitleTrustSeal(slug: string): TitleTrustSeal | null {
  const [loaded, setLoaded] = useState<{
    readonly forSlug: string;
    readonly value: TitleTrustSeal;
  } | null>(null);

  useEffect(() => {
    if (typeof fetch !== "function" || !slug) return;
    if (isExternalThirdPartyCatalogSlug(slug)) return;
    if (isTrustSealEndpointBlockedByGuard()) return;

    const controller = new AbortController();
    const settle = (value: TitleTrustSeal | null) => {
      if (controller.signal.aborted) return;
      // 값이 없을 때는 이 작품의 예전 배지만 지운다. 이미 비어 있으면 상태를 그대로 둬 다시 그리지 않는다.
      setLoaded((previous) => {
        if (value) return { forSlug: slug, value };
        return previous?.forSlug === slug ? null : previous;
      });
    };
    const url = `/api/ip-governance/titles/${encodeURIComponent(slug)}/trust-seal`;

    void fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 404 || res.status === 405 || res.status === 501) {
          trustSealEndpointUnavailableUntilMs = Date.now() + TRUST_SEAL_ENDPOINT_COOLDOWN_MS;
          settle(null);
          return;
        }
        settle(res.ok ? toTitleTrustSeal(await res.json()) : null);
      })
      .catch(() => {
        settle(null);
      });

    return () => controller.abort();
  }, [slug]);

  return loaded && loaded.forSlug === slug ? loaded.value : null;
}
