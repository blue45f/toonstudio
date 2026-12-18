import { randomUUID } from "node:crypto";
import { BadRequestException } from "@nestjs/common";
import {
  SECURITY_PERMISSION_LABELS, SECURITY_ROLE_CATALOG,
  type RoleAssignmentRecord, type SecurityAuditEntry,
  type SecurityPermissionId, type SecurityRoleId, type SecurityScopeType,
} from "@toonstudio/contracts/studio-security-rbac";

import { boundedText } from "./studio-ecosystem-actor";
import type {
  EcosystemCafePostRecord, EcosystemPlazaEmoteRecord, EcosystemPlazaMessageRecord,
  EcosystemPlazaPartyRecord, EcosystemPlazaPresenceRecord,
} from "./studio-ecosystem-records";

export const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export const MAX_CAFE_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_CAFE_IMAGES = 8;
/** 첨부 전체 data URL 길이 상한(10MB 이미지 1장의 base64 길이를 조금 넘긴 값). */
export const MAX_CAFE_ATTACHMENT_CHARS = 14_000_000;
export const MAX_ASSIGNMENTS = 1_000;
export const MAX_AUDIT_LOGS = 200;
export const MAX_CAFE_POSTS = 200;
export const MAX_PLAZA_PARTIES = 100;
export const MAX_PLAZA_MESSAGES = 100;
export const MAX_PLAZA_PRESENCE = 200;
export const MAX_PLAZA_EMOTES = 40;

export const ROLE_IDS = new Set<string>(SECURITY_ROLE_CATALOG.map((role) => role.id));
export const PERMISSION_IDS = new Set<string>(Object.keys(SECURITY_PERMISSION_LABELS));
export const SCOPE_TYPES = new Set<string>(["studio", "team", "work", "project"]);
export const AVAILABILITIES = new Set<string>(["urgent-sub-ready", "online-ready", "busy"]);
export const FACINGS = new Set<string>(["down", "left", "right", "up"]);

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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 선택 텍스트: 없으면 "", 문자열이 아니면 400, 길이를 넘으면 400. */
export function optionalText(value: unknown, label: string, maxLength: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new BadRequestException(`${label} 정보가 필요해요.`);
  return boundedText(value, label, maxLength, false);
}

export function optionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new BadRequestException(`${label} 값을 확인해 주세요.`);
  return value;
}

export function enumValue<T extends string>(value: unknown, label: string, allowed: ReadonlySet<string>): T {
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

export function persistedAssignment(value: unknown): RoleAssignmentRecord | null {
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

export function persistedParty(value: unknown): EcosystemPlazaPartyRecord | null {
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

export const persistedMessage = (value: unknown) =>
  persistedRecord<EcosystemPlazaMessageRecord>(
    value, [["id", 128], ["text", 280], ["createdAt", 64]], SEED_MESSAGE_IDS);

export const persistedEmote = (value: unknown) =>
  persistedRecord<EcosystemPlazaEmoteRecord>(
    value, [["id", 128], ["senderId", 128], ["emoteId", 32], ["createdAt", 64]]);

export function persistedAuditLog(value: unknown): SecurityAuditEntry | null {
  const record = persistedRecord<SecurityAuditEntry>(value, [
    ["id", 128], ["actorUserId", 128], ["action", 200],
    ["targetUserId", 128], ["scopeId", 128], ["createdAt", 64],
  ]);
  return record && SCOPE_TYPES.has(record.scopeType) ? record : null;
}

export function persistedPresence(value: unknown): EcosystemPlazaPresenceRecord | null {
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

export function persistedCafePost(value: unknown): EcosystemCafePostRecord | null {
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

export function newId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}
