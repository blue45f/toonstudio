import { Inject, Injectable, Optional } from "@nestjs/common";
import type { Pool } from "pg";

export const IP_GOVERNANCE_POOL = Symbol("IP_GOVERNANCE_POOL");

export type ApiTrustSealLevel = "verified-10-stage" | "verified-commercial" | "unverified";

/**
 * 철회 사유 코드의 정본 목록. 철회 요청 검증(ip-governance.controller.ts)이 이 목록 밖의 코드를 막고,
 * 재발급은 코드별로 무너진 확인 항목(ip-governance.service.ts의 REVOCATION_REASON_FACT)을 옮기지 않는다.
 */
export const API_REVOCATION_REASON_CODES = [
  "font-license-expired",
  "voice-contract-terminated",
  "asset-takedown",
  "manual-compliance-hold",
] as const;
export type ApiRevocationReasonCode = (typeof API_REVOCATION_REASON_CODES)[number];

export interface ApiReaderTrustSeal {
  readonly sealSchemaVersion: 1;
  readonly slug: string;
  readonly seriesTitle: string;
  readonly level: ApiTrustSealLevel;
  readonly verifiedStagesCount: number;
  readonly totalStagesCount: number;
  readonly commercialAssetsCleared: boolean;
  /**
   * AI 학습(TDM) 거부 여부. true는 거부(TDM-Reservation: 1), false는 거부하지 않음(0)이다.
   * 운영자가 밝히지 않았으면 null이고, 이때는 TDM 예약 헤더를 붙이지 않는다.
   */
  readonly aiTrainingOptOut: boolean | null;
  readonly voiceConsentVerified: boolean;
  readonly globalLocalesCount: number;
  readonly masterAuditHash: string;
  readonly issuedAtIso: string;
  readonly sealDigestHash: string;
}

export interface ApiRevocationRecord {
  readonly revocationId: string;
  readonly slug: string;
  readonly sealDigestHash: string;
  readonly reasonCode: ApiRevocationReasonCode;
  readonly reasonDetail: string;
  readonly revokedAtIso: string;
}

/**
 * IP 거버넌스 영속 저장소 어댑터.
 * PostgreSQL `pg` Pool이 주입되면 실제 SQL 테이블에 영속 저장하고,
 * 미주입 로컬/단위 테스트 환경에서는 안전한 인메모리 저장소로 폴백한다.
 */
@Injectable()
export class IpGovernanceRepository {
  private readonly sealsBySlug = new Map<string, ApiReaderTrustSeal>();
  private readonly revocationsByTitleAndSeal = new Map<string, ApiRevocationRecord>();
  private readonly supersededBySlug = new Map<string, string>();

  constructor(
    @Optional()
    @Inject(IP_GOVERNANCE_POOL)
    private readonly pool: Pool | null = null,
  ) {}

  async findSealBySlug(slug: string): Promise<ApiReaderTrustSeal | null> {
    if (this.pool) {
      const res = await this.pool.query<{ payload: ApiReaderTrustSeal }>(
        "SELECT payload FROM public.ip_governance_issued_trust_seals WHERE slug = $1",
        [slug],
      );
      return res.rows[0]?.payload ?? null;
    }
    return this.sealsBySlug.get(slug) ?? null;
  }

  async saveSeal(seal: ApiReaderTrustSeal): Promise<void> {
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO public.ip_governance_issued_trust_seals(slug, payload, updated_at)
         VALUES($1, $2::jsonb, now())
         ON CONFLICT (slug) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
        [seal.slug, JSON.stringify(seal)],
      );
      return;
    }
    this.sealsBySlug.set(seal.slug, seal);
  }

  async findTitleRevocation(slug: string, sealDigestHash: string): Promise<ApiRevocationRecord | null> {
    if (this.pool) {
      const res = await this.pool.query<{ payload: ApiRevocationRecord }>(
        "SELECT payload FROM public.ip_governance_title_revocations WHERE slug = $1 AND seal_digest_hash = $2",
        [slug, sealDigestHash],
      );
      return res.rows[0]?.payload ?? null;
    }
    return this.revocationsByTitleAndSeal.get(JSON.stringify([slug, sealDigestHash])) ?? null;
  }

  async saveRevocation(record: ApiRevocationRecord): Promise<void> {
    if (this.pool) {
      await this.pool.query(
        `INSERT INTO public.ip_governance_title_revocations(seal_digest_hash, slug, payload, revoked_at)
         VALUES($1, $2, $3::jsonb, $4::timestamptz)
         ON CONFLICT (slug, seal_digest_hash) DO UPDATE SET payload = EXCLUDED.payload, revoked_at = EXCLUDED.revoked_at`,
        [record.sealDigestHash, record.slug, JSON.stringify(record), record.revokedAtIso],
      );
      return;
    }
    this.revocationsByTitleAndSeal.set(JSON.stringify([record.slug, record.sealDigestHash]), record);
  }

  async findSupersededSealHash(slug: string): Promise<string | null> {
    if (this.pool) {
      const res = await this.pool.query<{ superseded_seal_digest_hash: string | null }>(
        "SELECT superseded_seal_digest_hash FROM public.ip_governance_issued_trust_seals WHERE slug = $1",
        [slug],
      );
      return res.rows[0]?.superseded_seal_digest_hash ?? null;
    }
    return this.supersededBySlug.get(slug) ?? null;
  }

  async replaceSeal(seal: ApiReaderTrustSeal, previousSealDigestHash: string): Promise<boolean> {
    if (this.pool) {
      const result = await this.pool.query(
        `UPDATE public.ip_governance_issued_trust_seals
         SET payload = $2::jsonb, superseded_seal_digest_hash = $3, updated_at = now()
         WHERE slug = $1 AND payload->>'sealDigestHash' = $3`,
        [seal.slug, JSON.stringify(seal), previousSealDigestHash],
      );
      return result.rowCount === 1;
    }
    if (this.sealsBySlug.get(seal.slug)?.sealDigestHash !== previousSealDigestHash) return false;
    this.sealsBySlug.set(seal.slug, seal);
    this.supersededBySlug.set(seal.slug, previousSealDigestHash);
    return true;
  }
}
