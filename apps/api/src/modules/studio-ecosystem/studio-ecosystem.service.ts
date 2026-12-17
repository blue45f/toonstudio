import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { BadRequestException, ForbiddenException, Injectable, Optional } from "@nestjs/common";
import {
  SECURITY_PERMISSION_LABELS, SECURITY_ROLE_CATALOG, canAssignTargetRole,
  createSecurityAuditEntry, evaluateSecurityPermission,
  type RbacEvaluationResult, type RoleAssignmentRecord, type SecurityAuditEntry,
  type SecurityPermissionId, type SecurityRoleId, type SecurityScopeType,
} from "@toonstudio/contracts/studio-security-rbac";

import { boundedInteger, boundedText, requireStudioEcosystemActor } from "./studio-ecosystem-actor";
import { StudioEcosystemEventsService } from "./studio-ecosystem-events.service";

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

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_CAFE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_CAFE_IMAGES = 8;
/** 첨부 전체 data URL 길이 상한(10MB 이미지 1장의 base64 길이를 조금 넘긴 값). */
const MAX_CAFE_ATTACHMENT_CHARS = 14_000_000;
const MAX_ASSIGNMENTS = 1_000;
const MAX_AUDIT_LOGS = 200;
const MAX_CAFE_POSTS = 200;
const MAX_PLAZA_PARTIES = 100;
const MAX_PLAZA_MESSAGES = 100;
const MAX_PLAZA_PRESENCE = 200;
const MAX_PLAZA_EMOTES = 40;

const ROLE_IDS = new Set<string>(SECURITY_ROLE_CATALOG.map((role) => role.id));
const PERMISSION_IDS = new Set<string>(Object.keys(SECURITY_PERMISSION_LABELS));
const SCOPE_TYPES = new Set<string>(["studio", "team", "work", "project"]);
const AVAILABILITIES = new Set<string>(["urgent-sub-ready", "online-ready", "busy"]);
const FACINGS = new Set<string>(["down", "left", "right", "up"]);

/**
 * 예전 시드 가짜 데이터. 상태 파일에 그대로 남아 있어도 복원하지 않는다.
 * 운영자가 상태 파일로 프로비저닝한 배정·파티·글은 시드와 정확히 같지
 * 않은 한 유지된다. 시드 배정을 지웠으므로, 프로비저닝된 배정이 없으면
 * 역할 부여는 fail-closed로 막힌다(부트스트랩은 상태 파일 프로비저닝 필요).
 */
const SEED_ASSIGNMENTS: readonly RoleAssignmentRecord[] = [
  { userId: "u-owner", displayName: "스튜디오 대표", roleId: "studio_owner", scopeType: "studio", scopeId: "studio-chronicle" },
  { userId: "u-line", displayName: "선화 어시스턴트", roleId: "line_assistant", scopeType: "work", scopeId: "work-gate-breaker" },
  { userId: "u-guest", displayName: "외부 검수자", roleId: "guest_reviewer", scopeType: "project", scopeId: "proj-s2-relaunch" },
];
const SEED_PARTY_IDS = new Set(["party-gate-01"]);
const SEED_MESSAGE_IDS = new Set(["plaza-msg-seed-1", "plaza-msg-seed-2"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 선택 텍스트: 없으면 "", 문자열이 아니면 400, 길이를 넘으면 400. */
function optionalText(value: unknown, label: string, maxLength: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new BadRequestException(`${label} 정보가 필요해요.`);
  return boundedText(value, label, maxLength, false);
}

function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new BadRequestException(`${label} 값을 확인해 주세요.`);
  return value;
}

function enumValue<T extends string>(value: unknown, label: string, allowed: ReadonlySet<string>): T {
  if (typeof value !== "string" || !allowed.has(value)) {
    throw new BadRequestException(`${label} 값을 확인해 주세요.`);
  }
  return value as T;
}

/**
 * 상태 파일은 서버 쪽 파일이라 클라이언트 입력처럼 전 필드를 재검증하지
 * 않는다. 대신 깨진 항목이 런타임을 죽이지 않게 핵심 필드·열거값·배열
 * 형태만 확인하고, 시드 가짜 데이터는 여기서 걸러 되살리지 않는다.
 */
function persistedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function persistedAssignment(value: unknown): RoleAssignmentRecord | null {
  if (!isRecord(value)) return null;
  const userId = persistedText(value.userId, 128);
  const displayName = persistedText(value.displayName, 80);
  const scopeId = persistedText(value.scopeId, 128);
  if (!userId || !displayName || !scopeId) return null;
  if (typeof value.roleId !== "string" || !ROLE_IDS.has(value.roleId)) return null;
  if (typeof value.scopeType !== "string" || !SCOPE_TYPES.has(value.scopeType)) return null;
  const seed = SEED_ASSIGNMENTS.find((item) => item.userId === userId);
  if (seed && seed.displayName === displayName && seed.roleId === value.roleId &&
      seed.scopeType === value.scopeType && seed.scopeId === scopeId) return null;
  const permissions = (raw: unknown): SecurityPermissionId[] =>
    Array.isArray(raw)
      ? raw.filter((i): i is SecurityPermissionId =>
          typeof i === "string" && PERMISSION_IDS.has(i)).slice(0, PERMISSION_IDS.size)
      : [];
  const extraGranted = permissions(value.extraGranted);
  const explicitlyRevoked = permissions(value.explicitlyRevoked);
  const allowedIpCidrs = Array.isArray(value.allowedIpCidrs)
    ? value.allowedIpCidrs.map((i) => persistedText(i, 64))
        .filter((i): i is string => i !== null).slice(0, 32)
    : [];
  return {
    userId, displayName, scopeId,
    roleId: value.roleId as SecurityRoleId,
    scopeType: value.scopeType as SecurityScopeType,
    ...(extraGranted.length ? { extraGranted } : {}),
    ...(explicitlyRevoked.length ? { explicitlyRevoked } : {}),
    ...(allowedIpCidrs.length ? { allowedIpCidrs } : {}),
  };
}

function persistedParty(value: unknown): EcosystemPlazaPartyRecord | null {
  if (!isRecord(value) || !Array.isArray(value.slots)) return null;
  const partyId = persistedText(value.partyId, 128);
  const title = persistedText(value.title, 120);
  if (!partyId || !title || SEED_PARTY_IDS.has(partyId)) return null;
  const slots: EcosystemPlazaPartyRecord["slots"] = [];
  for (const raw of value.slots.slice(0, 20)) {
    if (!isRecord(raw)) continue;
    const slotId = persistedText(raw.slotId, 128);
    const roleCode = persistedText(raw.roleCode, 32);
    if (!slotId || !roleCode) continue;
    const requiredCount = typeof raw.requiredCount === "number" && Number.isFinite(raw.requiredCount)
      ? Math.max(1, Math.min(100, Math.round(raw.requiredCount))) : 1;
    slots.push({
      slotId, roleCode, requiredCount, urgent: raw.urgent === true,
      filledAvatarIds: Array.isArray(raw.filledAvatarIds)
        ? raw.filledAvatarIds.map((i) => persistedText(i, 128))
            .filter((i): i is string => i !== null).slice(0, requiredCount)
        : [],
      budgetPerCutKrw: typeof raw.budgetPerCutKrw === "number" && Number.isFinite(raw.budgetPerCutKrw)
        ? Math.max(0, Math.min(10_000_000, Math.round(raw.budgetPerCutKrw))) : 15_000,
    });
  }
  if (slots.length === 0) return null;
  const creatorUserId = persistedText(value.creatorUserId, 128);
  const collaborationPostId = persistedText(value.collaborationPostId, 80);
  return {
    partyId, title, slots,
    studioName: persistedText(value.studioName, 80) ?? "독립 스튜디오",
    genre: persistedText(value.genre, 40) ?? "modern-fantasy",
    ...(creatorUserId ? { creatorUserId } : {}),
    ...(collaborationPostId ? { collaborationPostId } : {}),
  };
}

/** id·본문 같은 핵심 문자열 필드가 온전한 항목만 복원한다. */
function persistedRecord<T>(
  value: unknown,
  required: readonly (readonly [string, number])[],
  rejectIds?: ReadonlySet<string>,
): T | null {
  if (!isRecord(value)) return null;
  for (const [field, maxLength] of required) {
    if (!persistedText(value[field], maxLength)) return null;
  }
  if (rejectIds && typeof value.id === "string" && rejectIds.has(value.id)) return null;
  return value as T;
}

const persistedMessage = (value: unknown) =>
  persistedRecord<EcosystemPlazaMessageRecord>(
    value, [["id", 128], ["text", 280], ["createdAt", 64]], SEED_MESSAGE_IDS);

const persistedEmote = (value: unknown) =>
  persistedRecord<EcosystemPlazaEmoteRecord>(
    value, [["id", 128], ["senderId", 128], ["emoteId", 32], ["createdAt", 64]]);

function persistedAuditLog(value: unknown): SecurityAuditEntry | null {
  const record = persistedRecord<SecurityAuditEntry>(value, [
    ["id", 128], ["actorUserId", 128], ["action", 200],
    ["targetUserId", 128], ["scopeId", 128], ["createdAt", 64],
  ]);
  return record && SCOPE_TYPES.has(record.scopeType) ? record : null;
}

function persistedPresence(value: unknown): EcosystemPlazaPresenceRecord | null {
  const record = persistedRecord<EcosystemPlazaPresenceRecord>(value, [["userId", 128]]);
  if (!record) return null;
  return {
    ...record,
    nickname: persistedText(record.nickname, 40) ?? "익명 어시스턴트",
    roleCode: persistedText(record.roleCode, 32) ?? "001.003",
    availability: AVAILABILITIES.has(record.availability) ? record.availability : "online-ready",
    tools: Array.isArray(record.tools)
      ? record.tools.map((i) => persistedText(i, 40))
          .filter((i): i is string => i !== null).slice(0, 10)
      : [],
    cutRateKrw: typeof record.cutRateKrw === "number" && Number.isFinite(record.cutRateKrw)
      ? Math.max(0, Math.min(10_000_000, Math.round(record.cutRateKrw))) : 15_000,
    updatedAt: persistedText(record.updatedAt, 64) ?? new Date(0).toISOString(),
  };
}

function persistedCafePost(value: unknown): EcosystemCafePostRecord | null {
  const record = persistedRecord<EcosystemCafePostRecord>(
    value, [["id", 128], ["cafeId", 128], ["title", 160], ["createdAt", 64]]);
  if (!record || !SCOPE_TYPES.has(record.scope)) return null;
  if (typeof record.body !== "string" || record.body.length > 10_000) return null;
  const attachments = (Array.isArray(record.attachments) ? record.attachments : [])
    .slice(0, MAX_CAFE_IMAGES)
    .filter((att) =>
      isRecord(att) && typeof att.mimeType === "string" &&
      ALLOWED_IMAGE_MIMES.has(att.mimeType) &&
      typeof att.sizeBytes === "number" && att.sizeBytes > 0 &&
      att.sizeBytes <= MAX_CAFE_IMAGE_BYTES &&
      typeof att.dataUrl === "string" &&
      att.dataUrl.length <= MAX_CAFE_ATTACHMENT_CHARS &&
      att.dataUrl.startsWith(`data:${att.mimeType};base64,`));
  const authorUserId = persistedText(record.authorUserId, 128);
  const { authorUserId: _rawAuthor, ...rest } = record;
  return {
    ...rest, attachments,
    channel: persistedText(record.channel, 64) ?? "general",
    authorName: persistedText(record.authorName, 40) ?? "익명 창작자",
    ...(authorUserId ? { authorUserId } : {}),
  };
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

@Injectable()
export class StudioEcosystemService {
  private readonly stateFilePath = process.env.TOONSTUDIO_ECOSYSTEM_STATE_FILE?.trim() || "";
  private readonly assignments = new Map<string, RoleAssignmentRecord>();
  private readonly auditLogs: SecurityAuditEntry[] = [];
  private readonly cafePosts: EcosystemCafePostRecord[] = [];
  private readonly plazaPresence = new Map<string, EcosystemPlazaPresenceRecord>();
  private readonly plazaEmotes: EcosystemPlazaEmoteRecord[] = [];
  private readonly plazaMessages: EcosystemPlazaMessageRecord[] = [];
  private readonly plazaParties: EcosystemPlazaPartyRecord[] = [];

  constructor(@Optional() private readonly events?: StudioEcosystemEventsService) {
    this.loadPersistedState();
  }

  private loadPersistedState() {
    if (!this.stateFilePath || !existsSync(this.stateFilePath)) return;
    try {
      const raw: unknown = JSON.parse(readFileSync(this.stateFilePath, "utf8"));
      if (!isRecord(raw)) return;
      const restore = <T,>(value: unknown, parse: (item: unknown) => T | null, cap: number): T[] =>
        Array.isArray(value)
          ? value.map(parse).filter((item): item is T => item !== null).slice(0, cap)
          : [];
      for (const a of restore(raw.assignments, persistedAssignment, MAX_ASSIGNMENTS)) {
        this.assignments.set(a.userId, a);
      }
      this.auditLogs.push(...restore(raw.auditLogs, persistedAuditLog, MAX_AUDIT_LOGS));
      this.cafePosts.push(...restore(raw.cafePosts, persistedCafePost, MAX_CAFE_POSTS));
      this.plazaParties.push(...restore(raw.plazaParties, persistedParty, MAX_PLAZA_PARTIES));
      this.plazaMessages.push(...restore(raw.plazaMessages, persistedMessage, MAX_PLAZA_MESSAGES));
      // 프레즌스는 오래된 것부터 버린다: 파일 순서의 뒤쪽(최근 갱신)을 남긴다.
      const presence = Array.isArray(raw.plazaPresence)
        ? raw.plazaPresence.map(persistedPresence)
            .filter((i): i is EcosystemPlazaPresenceRecord => i !== null)
            .slice(-MAX_PLAZA_PRESENCE)
        : [];
      for (const record of presence) this.plazaPresence.set(record.userId, record);
      this.plazaEmotes.push(...restore(raw.plazaEmotes, persistedEmote, MAX_PLAZA_EMOTES));
    } catch {
      // 손상된 스냅샷 파일은 무시하고 빈 상태로 기동한다(시드를 되살리지 않는다).
    }
  }

  private persistState() {
    if (!this.stateFilePath) return;
    try {
      mkdirSync(dirname(this.stateFilePath), { recursive: true });
      writeFileSync(this.stateFilePath, JSON.stringify({
        assignments: [...this.assignments.values()].slice(0, MAX_ASSIGNMENTS),
        auditLogs: this.auditLogs.slice(0, MAX_AUDIT_LOGS),
        cafePosts: this.cafePosts.slice(0, MAX_CAFE_POSTS),
        plazaParties: this.plazaParties.slice(0, MAX_PLAZA_PARTIES),
        plazaMessages: this.plazaMessages.slice(0, MAX_PLAZA_MESSAGES),
        plazaPresence: [...this.plazaPresence.values()].slice(-MAX_PLAZA_PRESENCE),
        plazaEmotes: this.plazaEmotes.slice(0, MAX_PLAZA_EMOTES),
      }, null, 2), "utf8");
    } catch {
      // 디스크 쓰기 실패 시 메모리 상태는 유지한다.
    }
  }

  listRoles() {
    return { roles: SECURITY_ROLE_CATALOG };
  }

  evaluatePermission(
    input: {
      /** 평가 대상. 생략하면 본인. 타인은 rbac 관리 권한자만 평가할 수 있다. */
      readonly userId?: string; readonly permission: SecurityPermissionId;
      readonly clientIp?: string;
    },
    actorUserId: string | undefined,
  ): RbacEvaluationResult {
    const actor = requireStudioEcosystemActor(actorUserId);
    const permission = enumValue<SecurityPermissionId>(input?.permission, "권한", PERMISSION_IDS);
    // 본문의 clientIp는 위조할 수 있어 판정 근거로 쓰지 않는다(형식만 검증).
    optionalText(input?.clientIp, "접속 IP", 64);
    const targetUserId = optionalText(input?.userId, "평가 대상", 128) || actor;
    if (targetUserId !== actor && !this.hasPermission(actor, "rbac:manage_roles")) {
      throw new ForbiddenException("다른 사용자의 권한은 역할 관리 권한자만 평가할 수 있어요.");
    }
    const assignment = this.assignments.get(targetUserId) ?? {
      userId: targetUserId, displayName: "미지정 게스트",
      roleId: "guest_reviewer" as const, scopeType: "project" as const, scopeId: "default",
    };
    const result = evaluateSecurityPermission(assignment, permission);
    if (result.allowed && assignment.allowedIpCidrs?.length) {
      // 실제 접속 IP를 확인할 수 없으므로 IP 제한 배정은 허용하지 않는다(fail-closed).
      return { ...result, allowed: false, enforceWatermark: true,
        reasonKo: "접속 IP를 확인할 수 없어 IP 제한이 걸린 권한은 허용하지 않아요." };
    }
    return result;
  }

  private hasPermission(actor: string, permission: SecurityPermissionId): boolean {
    const assignment = this.assignments.get(actor);
    return assignment !== undefined && !assignment.allowedIpCidrs?.length &&
      evaluateSecurityPermission(assignment, permission).allowed;
  }

  assignRole(
    input: {
      readonly targetUserId: string; readonly displayName?: string;
      readonly roleId: SecurityRoleId; readonly scopeType: SecurityScopeType;
      readonly scopeId: string;
    },
    actorUserId: string | undefined,
  ): { readonly assignment: RoleAssignmentRecord; readonly audit: SecurityAuditEntry } {
    const actorId = requireStudioEcosystemActor(actorUserId);
    const targetUserId = boundedText(input?.targetUserId, "대상 사용자", 128);
    const roleId = enumValue<SecurityRoleId>(input?.roleId, "역할", ROLE_IDS);
    const scopeType = enumValue<SecurityScopeType>(input?.scopeType, "범위 종류", SCOPE_TYPES);
    const scopeId = boundedText(input?.scopeId, "범위", 128);
    const displayName = optionalText(input?.displayName, "표시 이름", 80) || targetUserId;
    // 본문에 actorUserId를 넣어도 무시한다. 권한 근거는 인증 actor의 실제
    // 배정뿐이며, 프로비저닝된 배정이 없으면 fail-closed로 막힌다.
    const actor = this.assignments.get(actorId);
    if (!actor || targetUserId === actorId || !canAssignTargetRole(actor.roleId, roleId) ||
        !this.hasPermission(actorId, "rbac:manage_roles") ||
        (actor.scopeType !== "studio" &&
          (actor.scopeType !== scopeType || actor.scopeId !== scopeId))) {
      throw new ForbiddenException("해당 보안 역할을 부여할 수 있는 권한이 없어요.");
    }
    if (!this.assignments.has(targetUserId) && this.assignments.size >= MAX_ASSIGNMENTS) {
      throw new BadRequestException("역할 배정 저장 공간이 가득 찼어요.");
    }
    const previousRole = this.assignments.get(targetUserId)?.roleId ?? "none";
    const assignment: RoleAssignmentRecord = { userId: targetUserId, displayName, roleId, scopeType, scopeId };
    this.assignments.set(targetUserId, assignment);
    const audit = createSecurityAuditEntry({
      actorUserId: actorId, action: `role.assigned:${previousRole}->${roleId}`,
      targetUserId, scopeType, scopeId,
    });
    this.auditLogs.unshift(audit);
    if (this.auditLogs.length > MAX_AUDIT_LOGS) this.auditLogs.length = MAX_AUDIT_LOGS;
    this.persistState();
    this.events?.emit("rbac.role_assigned", { targetUserId, roleId, scopeType, scopeId });
    return { assignment, audit };
  }

  listAuditLogs(actorUserId: string | undefined) {
    const actor = requireStudioEcosystemActor(actorUserId);
    if (!this.hasPermission(actor, "audit:view_logs")) {
      throw new ForbiddenException("보안 감사 로그를 볼 수 있는 권한이 없어요.");
    }
    return { items: this.auditLogs.slice(0, 50) };
  }

  /** 파티가 있으면 만든 사람 식별자, 없으면 null. 인계 팩 소유 판정에 쓴다. */
  plazaPartyCreatorUserId(partyId: string): string | null {
    const party = this.plazaParties.find((entry) => entry.partyId === partyId);
    return party?.creatorUserId ?? null;
  }

  listPlazaParties() {
    return { parties: this.plazaParties.map((party) => ({
      ...party,
      slots: party.slots.map((slot) => ({ ...slot, filledAvatarIds: [...slot.filledAvatarIds] })),
    })) };
  }

  createPlazaParty(
    input: {
      readonly title: string; readonly studioName?: string; readonly genre?: string;
      readonly roleCode?: string; readonly budgetPerCutKrw?: number;
      readonly urgent?: boolean; readonly collaborationPostId?: string;
    },
    actorUserId: string | undefined,
  ): EcosystemPlazaPartyRecord {
    const actor = requireStudioEcosystemActor(actorUserId);
    const title = boundedText(input?.title, "파티 모집 제목", 120);
    if (title.length < 2) throw new BadRequestException("파티 모집 제목은 2자 이상이어야 해요.");
    const collaborationPostId = optionalText(input?.collaborationPostId, "연결 공고", 80) || undefined;
    const party: EcosystemPlazaPartyRecord = {
      partyId: newId("party"), title, creatorUserId: actor,
      studioName: optionalText(input?.studioName, "스튜디오 이름", 80) || "독립 스튜디오",
      genre: optionalText(input?.genre, "장르", 40) || "modern-fantasy",
      ...(collaborationPostId ? { collaborationPostId } : {}),
      slots: [{
        slotId: newId("slot"),
        roleCode: optionalText(input?.roleCode, "역할 코드", 32) || "001.003",
        requiredCount: 1, filledAvatarIds: [],
        budgetPerCutKrw: Math.max(5000, input?.budgetPerCutKrw === undefined
          ? 15_000 : boundedInteger(input.budgetPerCutKrw, "컷당 예산", 0, 10_000_000)),
        urgent: optionalBoolean(input?.urgent, "긴급 여부") ?? false,
      }],
    };
    this.plazaParties.unshift(party);
    if (this.plazaParties.length > MAX_PLAZA_PARTIES) this.plazaParties.length = MAX_PLAZA_PARTIES;
    this.persistState();
    this.events?.emit("plaza.party_created", {
      partyId: party.partyId, title: party.title, genre: party.genre, creatorUserId: actor,
      ...(collaborationPostId ? { collaborationPostId } : {}),
    });
    return party;
  }

  assignPlazaSlot(partyId: string, slotId: string, avatarId: string, actorUserId: string | undefined) {
    const actor = requireStudioEcosystemActor(actorUserId);
    const cleanPartyId = boundedText(partyId, "파티 식별자", 128);
    const cleanSlotId = boundedText(slotId, "슬롯 식별자", 128);
    const cleanAvatarId = boundedText(avatarId, "아바타 식별자", 128);
    const party = this.plazaParties.find((p) => p.partyId === cleanPartyId);
    if (!party) throw new BadRequestException("존재하지 않는 구인 광장 파티예요.");
    if (party.creatorUserId !== actor) {
      throw new ForbiddenException("파티 슬롯은 파티를 만든 사람만 배정할 수 있어요.");
    }
    const slot = party.slots.find((s) => s.slotId === cleanSlotId);
    if (!slot) throw new BadRequestException("존재하지 않는 파티 슬롯이에요.");
    const handoffReviewPath =
      `/collaborate/workspace?party=${encodeURIComponent(cleanPartyId)}&slot=${encodeURIComponent(cleanSlotId)}`;
    if (slot.filledAvatarIds.includes(cleanAvatarId)) {
      return { party, assigned: true, brokerageFeeRate: 0 as const, handoffReviewPath };
    }
    if (slot.filledAvatarIds.length >= slot.requiredCount) {
      throw new BadRequestException("해당 파티 슬롯 정원이 이미 마감됐어요.");
    }
    slot.filledAvatarIds.push(cleanAvatarId);
    this.persistState();
    this.events?.emit("plaza.slot_assigned", {
      partyId: cleanPartyId, slotId: cleanSlotId, avatarId: cleanAvatarId, handoffReviewPath,
    });
    return { party, assigned: true, brokerageFeeRate: 0 as const, handoffReviewPath };
  }

  listPlazaMessages(partyId?: string) {
    const cleanPartyId = optionalText(partyId, "파티 식별자", 128) || null;
    const items = cleanPartyId
      ? this.plazaMessages.filter((m) => m.partyId === cleanPartyId || m.partyId === null)
      : this.plazaMessages;
    return { items: items.slice(0, 50).map((item) => ({ ...item })) };
  }

  postPlazaMessage(
    input: {
      readonly partyId?: string | null; readonly senderName?: string;
      readonly roleLabel?: string; readonly text: string;
    },
    actorUserId: string | undefined,
  ): EcosystemPlazaMessageRecord {
    const actor = requireStudioEcosystemActor(actorUserId);
    const text = boundedText(input?.text, "광장 소통 메시지", 280);
    if (text.length < 2) {
      throw new BadRequestException("광장 소통 메시지는 2자 이상 280자 이하로 입력해 주세요.");
    }
    const record: EcosystemPlazaMessageRecord = {
      id: newId("plaza-msg"), senderId: actor, text,
      partyId: optionalText(input?.partyId, "파티 식별자", 128) || null,
      senderName: optionalText(input?.senderName, "보낸 사람 이름", 40) || "광장 창작자",
      roleLabel: optionalText(input?.roleLabel, "역할 표시", 30) || "어시스턴트·작가",
      createdAt: new Date().toISOString(),
    };
    this.plazaMessages.unshift(record);
    if (this.plazaMessages.length > MAX_PLAZA_MESSAGES) {
      this.plazaMessages.length = MAX_PLAZA_MESSAGES;
    }
    this.persistState();
    this.events?.emit("plaza.message_posted", {
      id: record.id, partyId: record.partyId, senderId: record.senderId,
      senderName: record.senderName, roleLabel: record.roleLabel,
      text: record.text, createdAt: record.createdAt,
    });
    return record;
  }

  listPlazaPresence() {
    return { items: [...this.plazaPresence.values()].map((item) => ({
      ...item, tools: [...item.tools],
    })) };
  }

  upsertPlazaPresence(
    input: {
      readonly nickname?: string; readonly roleCode?: string;
      readonly availability?: PlazaPresenceAvailability;
      readonly tools?: readonly string[]; readonly cutRateKrw?: number;
      readonly avatarArchetype?: string; readonly headline?: string;
      readonly emoteId?: string; readonly floorX?: number; readonly floorY?: number;
      readonly facing?: PlazaAvatarFacing;
    },
    actorUserId: string | undefined,
  ): EcosystemPlazaPresenceRecord {
    // 본문의 userId는 무시하고 인증 actor의 프레즌스만 갱신한다.
    const actor = requireStudioEcosystemActor(actorUserId);
    const availability = input?.availability === undefined
      ? "online-ready"
      : enumValue<PlazaPresenceAvailability>(input.availability, "대기 상태", AVAILABILITIES);
    let tools: string[] | undefined;
    if (input?.tools !== undefined) {
      if (!Array.isArray(input.tools) || input.tools.length > 10) {
        throw new BadRequestException("사용 도구는 최대 10개까지 입력해 주세요.");
      }
      tools = input.tools.map((tool) => boundedText(tool, "사용 도구", 40));
    }
    const existing = this.plazaPresence.get(actor);
    const avatarArchetype =
      optionalText(input?.avatarArchetype, "아바타 종류", 32) || existing?.avatarArchetype;
    const headline = input?.headline !== undefined
      ? optionalText(input.headline, "한줄 간판", 48) || undefined
      : existing?.headline;
    const emoteId = optionalText(input?.emoteId, "감정 동작", 32) || existing?.emoteId;
    const floorX = input?.floorX === undefined
      ? existing?.floorX : boundedInteger(input.floorX, "가로 좌표", 0, 2000);
    const floorY = input?.floorY === undefined
      ? existing?.floorY : boundedInteger(input.floorY, "세로 좌표", 0, 2000);
    const facing = input?.facing === undefined
      ? existing?.facing
      : enumValue<PlazaAvatarFacing>(input.facing, "아바타 방향", FACINGS);
    const record: EcosystemPlazaPresenceRecord = {
      userId: actor, availability,
      nickname: optionalText(input?.nickname, "닉네임", 40) || "익명 어시스턴트",
      roleCode: optionalText(input?.roleCode, "역할 코드", 32) || "001.003",
      tools: tools && tools.length > 0 ? tools : ["clip-studio-ex"],
      cutRateKrw: Math.max(5000, input?.cutRateKrw === undefined
        ? 15_000 : boundedInteger(input.cutRateKrw, "컷 단가", 0, 10_000_000)),
      ...(avatarArchetype ? { avatarArchetype } : {}),
      ...(headline ? { headline } : {}),
      ...(emoteId ? { emoteId } : {}),
      ...(floorX !== undefined ? { floorX } : {}),
      ...(floorY !== undefined ? { floorY } : {}),
      ...(facing ? { facing } : {}),
      updatedAt: new Date().toISOString(),
    };
    // 갱신 순서를 최신으로 옮기고, 상한을 넘으면 가장 오래된 프레즌스를 버린다.
    this.plazaPresence.delete(actor);
    this.plazaPresence.set(actor, record);
    while (this.plazaPresence.size > MAX_PLAZA_PRESENCE) {
      const oldest = this.plazaPresence.keys().next().value;
      if (oldest === undefined) break;
      this.plazaPresence.delete(oldest);
    }
    this.persistState();
    this.events?.emit("plaza.presence_updated", {
      userId: record.userId, nickname: record.nickname, roleCode: record.roleCode,
      availability: record.availability,
      ...(avatarArchetype ? { avatarArchetype } : {}),
      ...(headline ? { headline } : {}),
      ...(emoteId ? { emoteId } : {}),
      ...(floorX !== undefined ? { floorX } : {}),
      ...(floorY !== undefined ? { floorY } : {}),
      ...(facing ? { facing } : {}),
    });
    return record;
  }

  listPlazaEmotes() {
    return { items: this.plazaEmotes.slice(0, 24).map((item) => ({ ...item })) };
  }

  triggerPlazaEmote(
    input: {
      readonly senderName?: string; readonly emoteId: string;
      readonly zoneId?: string | null; readonly shoutoutText?: string | null;
    },
    actorUserId: string | undefined,
  ): EcosystemPlazaEmoteRecord {
    // 본문의 senderId는 무시하고 인증 actor로 강제한다.
    const actor = requireStudioEcosystemActor(actorUserId);
    const shoutout = optionalText(input?.shoutoutText, "확성기 한줄 외침", 80);
    const record: EcosystemPlazaEmoteRecord = {
      id: newId("plaza-emote"), senderId: actor,
      senderName: optionalText(input?.senderName, "보낸 사람 이름", 40) || "광장 창작자",
      emoteId: boundedText(input?.emoteId, "감정 동작 식별자", 32),
      zoneId: optionalText(input?.zoneId, "구역 식별자", 40) || null,
      shoutoutText: shoutout.length >= 2 ? shoutout : null,
      createdAt: new Date().toISOString(),
    };
    this.plazaEmotes.unshift(record);
    if (this.plazaEmotes.length > MAX_PLAZA_EMOTES) this.plazaEmotes.length = MAX_PLAZA_EMOTES;
    this.persistState();
    this.events?.emit("plaza.emote_triggered", {
      id: record.id, senderId: record.senderId, senderName: record.senderName,
      emoteId: record.emoteId, zoneId: record.zoneId,
      shoutoutText: record.shoutoutText, createdAt: record.createdAt,
    });
    return record;
  }

  listCafePosts(scope?: string) {
    const cleanScope = scope === undefined
      ? undefined : enumValue<SecurityScopeType>(scope, "카페 범위", SCOPE_TYPES);
    const filtered = cleanScope
      ? this.cafePosts.filter((post) => post.scope === cleanScope)
      : this.cafePosts;
    // 목록 응답이 첨부 data URL로 무한히 커지지 않게 건수와 총량을 함께 제한한다.
    const items: EcosystemCafePostRecord[] = [];
    let attachmentChars = 0;
    for (const post of filtered.slice(0, 50)) {
      const attachments = post.attachments.map((attachment) => {
        if (attachmentChars + attachment.dataUrl.length > 20_000_000) {
          return { ...attachment, dataUrl: "" };
        }
        attachmentChars += attachment.dataUrl.length;
        return { ...attachment };
      });
      items.push({ ...post, attachments });
    }
    return { items };
  }

  createCafePost(
    input: {
      readonly cafeId: string; readonly scope: SecurityScopeType;
      readonly channel?: string; readonly authorName?: string;
      readonly title: string; readonly body?: string;
      readonly attachments?: readonly EcosystemCafePostAttachmentInput[];
    },
    actorUserId: string | undefined,
  ): EcosystemCafePostRecord {
    const actor = requireStudioEcosystemActor(actorUserId);
    const cafeId = boundedText(input?.cafeId, "카페 식별자", 128);
    const scope = enumValue<SecurityScopeType>(input?.scope, "카페 범위", SCOPE_TYPES);
    const title = boundedText(input?.title, "게시글 제목", 160);
    if (title.length < 2) throw new BadRequestException("게시글 제목은 2자 이상이어야 해요.");
    const body = optionalText(input?.body, "게시글 본문", 10_000);
    if (input?.attachments !== undefined && !Array.isArray(input.attachments)) {
      throw new BadRequestException("첨부 이미지 정보를 확인해 주세요.");
    }
    const rawAttachments = input?.attachments ?? [];
    if (rawAttachments.length > MAX_CAFE_IMAGES) {
      throw new BadRequestException(`이미지는 최대 ${MAX_CAFE_IMAGES}장까지 첨부할 수 있어요.`);
    }
    if (!body && rawAttachments.length === 0) {
      throw new BadRequestException("본문 또는 이미지 첨부가 필요해요.");
    }
    let attachmentChars = 0;
    const attachments: EcosystemCafePostAttachmentInput[] = rawAttachments.map((raw) => {
      if (!isRecord(raw)) throw new BadRequestException("첨부 이미지 정보를 확인해 주세요.");
      const mimeType = boundedText(raw.mimeType, "이미지 형식", 64);
      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        throw new BadRequestException("PNG, JPG, WebP, GIF 이미지만 업로드할 수 있어요.");
      }
      const sizeBytes = boundedInteger(raw.sizeBytes, "이미지 크기", 1, MAX_CAFE_IMAGE_BYTES);
      if (typeof raw.dataUrl !== "string" ||
          !raw.dataUrl.startsWith(`data:${mimeType};base64,`)) {
        throw new BadRequestException("올바른 이미지 데이터 URL 형식이 아니에요.");
      }
      attachmentChars += raw.dataUrl.length;
      if (attachmentChars > MAX_CAFE_ATTACHMENT_CHARS) {
        throw new BadRequestException("첨부 이미지 전체 크기가 너무 커요.");
      }
      const caption = optionalText(raw.caption, "이미지 설명", 200);
      const spoilerBlur = optionalBoolean(raw.spoilerBlur, "스포일러 가림 여부");
      return {
        fileName: boundedText(raw.fileName, "파일명", 200),
        mimeType, sizeBytes, dataUrl: raw.dataUrl,
        ...(caption ? { caption } : {}),
        ...(spoilerBlur !== undefined ? { spoilerBlur } : {}),
      };
    });
    const post: EcosystemCafePostRecord = {
      id: newId("cafe-post"), cafeId, scope, title, body, attachments,
      channel: optionalText(input?.channel, "채널", 64) || "general",
      authorUserId: actor,
      authorName: optionalText(input?.authorName, "작성자 이름", 40) || "익명 창작자",
      createdAt: new Date().toISOString(),
    };
    this.cafePosts.unshift(post);
    if (this.cafePosts.length > MAX_CAFE_POSTS) this.cafePosts.length = MAX_CAFE_POSTS;
    this.persistState();
    this.events?.emit("cafe.post_created", {
      postId: post.id, cafeId: post.cafeId, scope: post.scope,
      title: post.title, authorUserId: actor,
    });
    return post;
  }

  compileModelerCut(
    input: {
      readonly artStyle: string; readonly cameraShot: string;
      readonly lighting: string; readonly backgroundPrompt?: string;
      readonly preserveLineartPass?: boolean;
    },
    actorUserId: string | undefined,
  ) {
    requireStudioEcosystemActor(actorUserId);
    const artStyle = boundedText(input?.artStyle, "화풍", 80);
    const cameraShot = boundedText(input?.cameraShot, "카메라 구도", 80);
    const lighting = boundedText(input?.lighting, "조명", 80);
    const bg = optionalText(input?.backgroundPrompt, "배경 설명", 500) || "clean webtoon background";
    const preserveLineartPass = optionalBoolean(input?.preserveLineartPass, "선화 패스 유지 여부");
    return {
      positivePrompt: `Korean webtoon (${artStyle}), ${cameraShot}, ${lighting}, background: ${bg}`,
      renderPasses: preserveLineartPass === false
        ? (["composite"] as const)
        : (["lineart", "flat-color", "cel-shade", "composite"] as const),
    };
  }

  evaluateIpReadiness(
    input: {
      readonly workTitle?: string; readonly publishedEpisodes: number;
      readonly hasCleanRightsBom: boolean;
    },
    actorUserId: string | undefined,
  ) {
    requireStudioEcosystemActor(actorUserId);
    const episodes = boundedInteger(input?.publishedEpisodes, "공개 회차 수", 0, 100_000);
    const hasCleanRightsBom = optionalBoolean(input?.hasCleanRightsBom, "권리 정리 여부");
    if (hasCleanRightsBom === undefined) {
      throw new BadRequestException("권리 정리 여부를 확인해 주세요.");
    }
    const score = hasCleanRightsBom ? Math.min(100, 50 + Math.min(50, episodes)) : 30;
    return {
      workTitle: optionalText(input?.workTitle, "작품명", 120) || "미정 작품",
      readinessScore: score,
      status: !hasCleanRightsBom ? "blocked" : score >= 80 ? "ready" : "needs-prep",
    };
  }

  triageSupportMessage(message: string, actorUserId: string | undefined) {
    requireStudioEcosystemActor(actorUserId);
    const normalized = optionalText(message, "문의 내용", 2_000).toLowerCase();
    if (/(결제|환불|정산)/u.test(normalized)) {
      return { category: "billing-refund", suggestHumanEscalation: true, estimatedQueueMinutes: 4 };
    }
    if (/(권한|보안|rbac|워터마크)/u.test(normalized)) {
      return { category: "rbac-security", suggestHumanEscalation: true, estimatedQueueMinutes: 3 };
    }
    if (/(저장|복구|opfs)/u.test(normalized)) {
      return { category: "manuscript-recovery", suggestHumanEscalation: false, estimatedQueueMinutes: 2 };
    }
    return { category: "general", suggestHumanEscalation: false, estimatedQueueMinutes: 5 };
  }
}
