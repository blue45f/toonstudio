import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";

import { TeamWorkspaceRepository } from "../production-collaboration/team-workspace.repository";

import {
  boundedInteger,
  boundedText,
  requireStudioEcosystemActor,
} from "./studio-ecosystem-actor";

export interface VerifiedAssetEntryInput {
  readonly assetName: string;
  readonly category: "3d-bg" | "font" | "brush" | "texture" | "ai-assist";
  readonly licenseType: string;
  readonly licenseVerified: boolean;
}

export interface DeliveryRightsCertificateRecord {
  readonly certificateId: string;
  readonly issuerUserId: string;
  readonly workTitle: string;
  readonly episodeLabel: string;
  readonly creatorName: string;
  readonly assetCount: number;
  readonly verifiedAssets: readonly VerifiedAssetEntryInput[];
  readonly zeroUnauthorizedAiConfirmed: boolean;
  /** 소재 사용권은 발급자가 선언한 내역이다. 서버가 라이선스 원본을 대조했다는 뜻이 아니다. */
  readonly attestationBasis: "issuer-declared";
  readonly sha256Digest: string;
  readonly shortVerifyCode: string;
  readonly issuedAt: string;
}

export interface GuestReviewPinEntry {
  readonly pinId: string;
  readonly reviewerLabel: string;
  readonly cutNumber: number;
  readonly noteKo: string;
  readonly mandatory: boolean;
  readonly createdAt: string;
}

export interface GuestReviewLinkRecord {
  /** 원문 토큰은 발급 응답에서 한 번만 돌려준다. 저장소에는 해시만 남긴다. */
  readonly token?: string;
  readonly workspaceId: string;
  readonly episodeCutLabel: string;
  readonly status: "active" | "revoked";
  readonly expiresAt: string;
  readonly pins: readonly GuestReviewPinEntry[];
  readonly createdAt: string;
}

interface StoredGuestReviewLink extends Omit<GuestReviewLinkRecord, "token"> {
  readonly tokenHash: string;
  readonly createdByUserId: string;
}

export interface StudioByokPolicyRecord {
  readonly workspaceId: string;
  readonly enabled: boolean;
  readonly provider: "openai" | "anthropic" | "gemini" | "local";
  readonly maskedKeyHint: string | null;
  readonly platformTokenChargeKrw: 0;
  readonly updatedAt: string;
}

interface StoredByokPolicy extends StudioByokPolicyRecord {
  readonly ownerUserId: string;
}

export const HANDOFF_PROOF_STORE_MAX_ENTRIES = 5_000;
export const GUEST_REVIEW_PIN_MAX_ENTRIES = 200;

const ASSET_CATEGORIES = new Set([
  "3d-bg",
  "font",
  "brush",
  "texture",
  "ai-assist",
]);
const BYOK_PROVIDERS = new Set(["openai", "anthropic", "gemini", "local"]);

function assertStoreCapacity(size: number, hasKey: boolean, label: string): void {
  // 남의 기록을 밀어내는 FIFO 대신 가득 차면 새 발급을 거절한다.
  if (!hasKey && size >= HANDOFF_PROOF_STORE_MAX_ENTRIES) {
    throw new ServiceUnavailableException(
      `${label} 저장 공간이 가득 차 지금은 새로 만들 수 없어요.`,
    );
  }
}

function maskKeyHint(rawHint?: string): string | null {
  if (typeof rawHint !== "string") return null;
  const trimmed = rawHint.trim();
  if (!trimmed) return null;
  if (trimmed.length > 128) {
    throw new BadRequestException("키 힌트는 마지막 네 자리만 입력해 주세요.");
  }
  const tail = trimmed.slice(-4).replace(/[^A-Za-z0-9]/gu, "X");
  return `****-${tail.padStart(4, "X")}`;
}

function hashGuestToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function toGuestView(link: StoredGuestReviewLink): GuestReviewLinkRecord {
  return {
    workspaceId: link.workspaceId,
    episodeCutLabel: link.episodeCutLabel,
    status: link.status,
    expiresAt: link.expiresAt,
    pins: link.pins,
    createdAt: link.createdAt,
  };
}

@Injectable()
export class HandoffProofAndGuestService {
  private readonly certificates = new Map<string, DeliveryRightsCertificateRecord>();
  private readonly guestLinks = new Map<string, StoredGuestReviewLink>();
  private readonly byokPolicies = new Map<string, StoredByokPolicy>();

  constructor(
    @Inject(TeamWorkspaceRepository)
    private readonly workspaces: Pick<TeamWorkspaceRepository, "withWorkspaceOwner">,
  ) {}

  issueDeliveryRightsCertificate(
    input: {
      readonly workTitle: string;
      readonly episodeLabel: string;
      readonly creatorName: string;
      readonly verifiedAssets: readonly VerifiedAssetEntryInput[];
      readonly zeroUnauthorizedAiConfirmed: boolean;
    },
    actorUserId: string | undefined,
  ): DeliveryRightsCertificateRecord {
    const issuerUserId = requireStudioEcosystemActor(actorUserId);
    const workTitle = boundedText(input?.workTitle, "작품명", 120);
    const episodeLabel = boundedText(input?.episodeLabel, "회차", 80);
    const creatorName = boundedText(input?.creatorName, "작성자", 80);
    if (input?.zeroUnauthorizedAiConfirmed !== true) {
      throw new BadRequestException("무단 학습·미허가 생성물 미혼입 확인이 필요해요.");
    }
    if (!Array.isArray(input.verifiedAssets) || input.verifiedAssets.length > 200) {
      throw new BadRequestException("소재 목록은 200개 이내로 입력해 주세요.");
    }
    const seenNames = new Set<string>();
    const assets = input.verifiedAssets.map((asset) => {
      const assetName = boundedText(asset?.assetName, "소재명", 160);
      const licenseType = boundedText(asset?.licenseType, "사용권 종류", 120);
      if (!ASSET_CATEGORIES.has(asset?.category)) {
        throw new BadRequestException("소재 종류를 확인해 주세요.");
      }
      if (asset.licenseVerified !== true) {
        throw new BadRequestException(
          `사용권 미확인 소재(${assetName})가 남아 확인서를 발급할 수 없어요.`,
        );
      }
      if (seenNames.has(assetName)) {
        throw new BadRequestException(`소재(${assetName})가 중복됐어요.`);
      }
      seenNames.add(assetName);
      return { assetName, category: asset.category, licenseType, licenseVerified: true } satisfies VerifiedAssetEntryInput;
    });

    const issuedAt = new Date().toISOString();
    const sha256Digest = createHash("sha256")
      .update(JSON.stringify({
        issuerUserId,
        workTitle,
        episodeLabel,
        creatorName,
        zeroUnauthorizedAiConfirmed: true,
        attestationBasis: "issuer-declared",
        assets,
        issuedAt,
      }), "utf8")
      .digest("hex");
    const certificateId = `cert_${sha256Digest.slice(0, 32)}`;
    assertStoreCapacity(this.certificates.size, this.certificates.has(certificateId), "납품 권리 확인서");
    const record: DeliveryRightsCertificateRecord = {
      certificateId,
      issuerUserId,
      workTitle,
      episodeLabel,
      creatorName,
      assetCount: assets.length,
      verifiedAssets: assets,
      zeroUnauthorizedAiConfirmed: true,
      attestationBasis: "issuer-declared",
      sha256Digest,
      shortVerifyCode: sha256Digest.slice(0, 8).toUpperCase(),
      issuedAt,
    };
    this.certificates.set(certificateId, record);
    return record;
  }

  verifyDeliveryRightsCertificate(
    certificateId: string,
    expectedDigest?: string,
  ): { readonly valid: boolean; readonly certificate: DeliveryRightsCertificateRecord } {
    const cert = this.certificates.get(boundedText(certificateId, "확인서 식별자", 80));
    if (!cert) {
      throw new NotFoundException("발급된 납품 권리 확인서를 찾을 수 없어요.");
    }
    const expected = typeof expectedDigest === "string" ? expectedDigest.trim().toLowerCase() : "";
    const valid = /^[0-9a-f]{64}$/u.test(expected)
      && timingSafeEqual(Buffer.from(cert.sha256Digest, "hex"), Buffer.from(expected, "hex"));
    return { valid, certificate: cert };
  }

  createGuestReviewLink(
    input: {
      readonly workspaceId: string;
      readonly episodeCutLabel: string;
      readonly ttlHours?: number;
    },
    actorUserId: string | undefined,
  ): GuestReviewLinkRecord {
    const createdByUserId = requireStudioEcosystemActor(actorUserId);
    const workspaceId = boundedText(input?.workspaceId, "작업방 ID", 128);
    const episodeCutLabel = boundedText(input?.episodeCutLabel, "검수 대상", 160);
    const ttl = input?.ttlHours === undefined
      ? 48
      : boundedInteger(input.ttlHours, "열람 기한(시간)", 1, 168);
    this.pruneExpiredGuestLinks();
    assertStoreCapacity(this.guestLinks.size, false, "외부 검수 링크");
    const now = Date.now();
    const token = `grv_${randomBytes(32).toString("base64url")}`;
    const stored: StoredGuestReviewLink = {
      tokenHash: hashGuestToken(token),
      workspaceId,
      episodeCutLabel,
      createdByUserId,
      status: "active",
      expiresAt: new Date(now + ttl * 3600_000).toISOString(),
      pins: [],
      createdAt: new Date(now).toISOString(),
    };
    this.guestLinks.set(stored.tokenHash, stored);
    return { token, ...toGuestView(stored) };
  }

  private pruneExpiredGuestLinks(): void {
    const now = Date.now();
    for (const [hash, link] of this.guestLinks) {
      if (Date.parse(link.expiresAt) <= now) this.guestLinks.delete(hash);
    }
  }

  private findGuestLink(token: string): StoredGuestReviewLink {
    const raw = boundedText(token, "외부 검수 링크", 160);
    const link = this.guestLinks.get(hashGuestToken(raw));
    if (!link) throw new NotFoundException("유효하지 않은 외부 검수 링크예요.");
    return link;
  }

  private assertActiveGuestLink(token: string): StoredGuestReviewLink {
    const link = this.findGuestLink(token);
    if (link.status !== "active") throw new ForbiddenException("회수된 외부 검수 링크예요.");
    if (Date.parse(link.expiresAt) <= Date.now()) {
      throw new ForbiddenException("열람 기한이 만료된 외부 검수 링크예요.");
    }
    return link;
  }

  getGuestReviewSession(token: string): GuestReviewLinkRecord {
    return toGuestView(this.assertActiveGuestLink(token));
  }

  submitGuestReviewPin(
    token: string,
    input: {
      readonly reviewerLabel: string;
      readonly cutNumber: number;
      readonly noteKo: string;
      readonly mandatory?: boolean;
    },
  ): GuestReviewLinkRecord {
    const current = this.assertActiveGuestLink(token);
    if (current.pins.length >= GUEST_REVIEW_PIN_MAX_ENTRIES) {
      throw new ConflictException("이 검수 링크에 남길 수 있는 수정 요청 수를 넘었어요.");
    }
    if (!Number.isInteger(input?.cutNumber)) {
      throw new BadRequestException("컷 번호는 양의 정수로 입력해 주세요.");
    }
    const pin: GuestReviewPinEntry = {
      pinId: `gpin_${randomBytes(12).toString("hex")}`,
      reviewerLabel: boundedText(input?.reviewerLabel, "검수자 이름", 60, false) || "외부 검수자",
      cutNumber: boundedInteger(input?.cutNumber, "컷 번호", 1, 100_000),
      noteKo: boundedText(input?.noteKo, "수정 요청 내용", 2_000),
      mandatory: input?.mandatory !== false,
      createdAt: new Date().toISOString(),
    };
    const updated: StoredGuestReviewLink = { ...current, pins: [...current.pins, pin] };
    this.guestLinks.set(updated.tokenHash, updated);
    return toGuestView(updated);
  }

  revokeGuestReviewLink(token: string, actorUserId: string | undefined): GuestReviewLinkRecord {
    const actor = requireStudioEcosystemActor(actorUserId);
    const link = this.findGuestLink(token);
    if (link.createdByUserId !== actor) {
      throw new ForbiddenException("링크를 만든 사람만 회수할 수 있어요.");
    }
    const revoked: StoredGuestReviewLink = { ...link, status: "revoked" };
    this.guestLinks.set(revoked.tokenHash, revoked);
    return toGuestView(revoked);
  }

  async configureStudioByokPolicy(
    input: {
      readonly workspaceId: string;
      readonly enabled: boolean;
      readonly provider: "openai" | "anthropic" | "gemini" | "local";
      readonly keyTailHint?: string;
    },
    actorUserId: string | undefined,
  ): Promise<StudioByokPolicyRecord> {
    const ownerUserId = requireStudioEcosystemActor(actorUserId);
    const workspaceId = boundedText(input?.workspaceId, "작업방 ID", 128);
    if (typeof input?.enabled !== "boolean" || !BYOK_PROVIDERS.has(input.provider)) {
      throw new BadRequestException("자체 AI 키 설정을 확인해 주세요.");
    }
    return this.workspaces.withWorkspaceOwner(ownerUserId, workspaceId, () => {
      assertStoreCapacity(this.byokPolicies.size, this.byokPolicies.has(workspaceId), "자체 AI 키 정책");
      const stored: StoredByokPolicy = {
        workspaceId,
        ownerUserId,
        enabled: input.enabled,
        provider: input.provider,
        maskedKeyHint: input.enabled ? maskKeyHint(input.keyTailHint) : null,
        platformTokenChargeKrw: 0,
        updatedAt: new Date().toISOString(),
      };
      this.byokPolicies.set(workspaceId, stored);
      const { ownerUserId: _owner, ...view } = stored;
      return view;
    });
  }

  async getStudioByokPolicy(workspaceId: string, actorUserId: string | undefined): Promise<StudioByokPolicyRecord> {
    const actor = requireStudioEcosystemActor(actorUserId);
    const cleanId = boundedText(workspaceId, "작업방 ID", 128);
    return this.workspaces.withWorkspaceOwner(actor, cleanId, () => {
      const existing = this.byokPolicies.get(cleanId);
      if (!existing || existing.ownerUserId !== actor) {
        return {
          workspaceId: cleanId,
          enabled: false,
          provider: "local",
          maskedKeyHint: null,
          platformTokenChargeKrw: 0,
          updatedAt: "2026-11-26T00:00:00.000Z",
        };
      }
      const { ownerUserId: _owner, ...view } = existing;
      return view;
    });
  }
}
