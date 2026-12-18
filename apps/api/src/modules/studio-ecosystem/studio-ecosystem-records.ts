import type { SecurityScopeType } from "@toonstudio/contracts/studio-security-rbac";

export interface EcosystemCafePostAttachmentInput {
  readonly fileName: string; readonly mimeType: string;
  readonly sizeBytes: number; readonly dataUrl: string;
  readonly caption?: string; readonly spoilerBlur?: boolean;
}

export interface EcosystemCafePostRecord {
  readonly id: string; readonly cafeId: string;
  readonly scope: SecurityScopeType; readonly channel: string;
  /** 인증 actor. 없으면 인증 도입 전 상태 파일에서 복원된 글이다. */
  readonly authorUserId?: string; readonly authorName: string;
  readonly title: string; readonly body: string;
  readonly attachments: readonly EcosystemCafePostAttachmentInput[];
  readonly createdAt: string;
}

export interface EcosystemPlazaPartyRecord {
  readonly partyId: string; readonly title: string;
  readonly studioName: string; readonly genre: string;
  /** 파티 생성자(인증 actor). 없으면 인증 도입 전 복원 파티라 슬롯 배정이 막힌다. */
  readonly creatorUserId?: string; readonly collaborationPostId?: string;
  readonly slots: {
    readonly slotId: string; readonly roleCode: string;
    readonly requiredCount: number; readonly filledAvatarIds: string[];
    readonly budgetPerCutKrw: number; readonly urgent: boolean;
  }[];
}

export type PlazaPresenceAvailability = "urgent-sub-ready" | "online-ready" | "busy";
export type PlazaAvatarFacing = "down" | "left" | "right" | "up";

export interface EcosystemPlazaMessageRecord {
  readonly id: string; readonly partyId: string | null;
  /** 작성자(인증 actor). 없으면 인증 도입 전 복원 메시지다. */
  readonly senderId?: string; readonly senderName: string;
  readonly roleLabel: string; readonly text: string; readonly createdAt: string;
}

export interface EcosystemPlazaPresenceRecord {
  readonly userId: string; readonly nickname: string; readonly roleCode: string;
  readonly availability: PlazaPresenceAvailability;
  readonly tools: readonly string[]; readonly cutRateKrw: number;
  readonly avatarArchetype?: string; readonly headline?: string;
  readonly emoteId?: string; readonly floorX?: number; readonly floorY?: number;
  readonly facing?: PlazaAvatarFacing; readonly updatedAt: string;
}

export interface EcosystemPlazaEmoteRecord {
  readonly id: string; readonly senderId: string; readonly senderName: string;
  readonly emoteId: string; readonly zoneId: string | null;
  readonly shoutoutText: string | null; readonly createdAt: string;
}
