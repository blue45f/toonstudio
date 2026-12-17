/**
 * plaza-handoff-ops.service.ts — 구인 광장 객관 신뢰 지표, 대타 스타일시트 인계 팩,
 * `.clip/.psd` 규격·레이어 사전 점검(PSD 8BPS 헤더 파싱 포함), 교육기관 무상 합평 보드.
 */

import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  boundedInteger,
  boundedText,
  requireStudioEcosystemActor,
} from "./studio-ecosystem-actor";

import { StudioEcosystemEventsService } from "./studio-ecosystem-events.service";
import { StudioEcosystemService } from "./studio-ecosystem.service";

export type ObjectiveTrustBadgeTier =
  | "unverified"
  | "verified-handoff"
  | "clean-finisher"
  | "studio-anchor";

export interface ObjectiveTrustBadgeRecord {
  readonly avatarId: string;
  readonly nickname: string;
  readonly verifiedHandoffCount: number;
  readonly onTimeHandoffCount: number;
  readonly firstLockPassCount: number;
  readonly onTimeDeliveryRatePct: number;
  readonly cleanPassRatePct: number;
  readonly medianResponseMinutes: number;
  readonly badgeTier: ObjectiveTrustBadgeTier;
  readonly badgeLabelKo: string;
  /** 기록을 남긴 서로 다른 기록자 수. 한 사람이 부풀린 기록과 구분한다. */
  readonly distinctReporterCount: number;
  /** 서버가 인계 실물을 검증한 것이 아니라 기록자 신고를 모은 값이다. */
  readonly basis: "reporter-declared";
  readonly updatedAt: string;
}

export interface StarterKitColorChip {
  readonly roleKo: string;
  readonly hex: string;
}

export type ManuscriptColorProfile = "sRGB" | "Display-P3" | "CMYK" | "Grayscale";

export interface PartyStarterKitPack {
  readonly partyId: string;
  readonly workTitle: string;
  readonly canvasWidthPx: number;
  readonly dpi: number;
  readonly colorProfile: ManuscriptColorProfile;
  readonly brushSpecKo: string;
  readonly perspectiveGuideKo: string;
  readonly colorChips: readonly StarterKitColorChip[];
  readonly updatedAt: string;
}

export interface PlazaPreflightIssue {
  readonly code:
    | "missing_width"
    | "missing_dpi"
    | "missing_color_profile"
    | "width_mismatch"
    | "dpi_mismatch"
    | "color_profile_mismatch"
    | "no_changed_layers"
    | "unresolved_mandatory_pins";
  readonly severity: "blocker" | "warning";
  readonly messageKo: string;
}

export interface PlazaPreflightResult {
  readonly passed: boolean;
  readonly parsedFromBinary: boolean;
  readonly fileName: string;
  readonly expectedWidthPx: number;
  readonly expectedDpi: number;
  readonly expectedColorProfile: ManuscriptColorProfile;
  readonly detectedWidthPx: number | null;
  readonly detectedHeightPx: number | null;
  readonly detectedDpi: number | null;
  readonly detectedColorProfile: ManuscriptColorProfile | null;
  readonly changedLayerCount: number;
  readonly unresolvedMandatoryPinCount: number;
  readonly issues: readonly PlazaPreflightIssue[];
  readonly summaryKo: string;
}

export interface AcademySubmissionItem {
  readonly submissionId: string;
  readonly studentName: string;
  readonly episodeCutLabel: string;
  readonly unresolvedPinCount: number;
  readonly passedSpecPreflight: boolean;
  readonly approvalLocked: boolean;
  readonly submittedByUserId: string;
  readonly submittedAt: string;
}

export interface AcademyCritiqueClassroomRecord {
  readonly classroomId: string;
  readonly institutionName: string;
  readonly courseTitle: string;
  readonly instructorName: string;
  readonly cohortSize: number;
  readonly inviteCode?: string;
  readonly feeKrw: 0;
  readonly targetWidthPx: number;
  readonly targetDpi: number;
  readonly submissions: readonly AcademySubmissionItem[];
  readonly createdAt: string;
}

export function computeObjectiveBadgeTier(input: {
  readonly verifiedHandoffCount: number;
  readonly onTimeDeliveryRatePct: number;
  readonly cleanPassRatePct: number;
  readonly distinctReporterCount?: number;
}): { readonly tier: ObjectiveTrustBadgeTier; readonly labelKo: string } {
  const reporters = input.distinctReporterCount ?? input.verifiedHandoffCount;
  if (
    reporters >= 5
    && input.verifiedHandoffCount >= 25
    && input.onTimeDeliveryRatePct >= 95
    && input.cleanPassRatePct >= 85
  ) {
    return { tier: "studio-anchor", labelKo: "안정 마감 마스터" };
  }
  if (
    reporters >= 3
    && input.verifiedHandoffCount >= 10
    && input.onTimeDeliveryRatePct >= 90
    && input.cleanPassRatePct >= 80
  ) {
    return { tier: "clean-finisher", labelKo: "1회 승인 우수" };
  }
  if (reporters >= 2 && input.verifiedHandoffCount >= 3) {
    return { tier: "verified-handoff", labelKo: "인계 기록 확인" };
  }
  return { tier: "unverified", labelKo: "신규 참여" };
}

/**
 * PSD/PSB(`8BPS`) 바이너리 헤더(최소 26바이트)에서 가로·세로 픽셀과 컬러 모드를 추출한다.
 * 구조: [0..3]="8BPS", [4..5]=version(1|2), [12..13]=channels, [14..17]=height, [18..21]=width, [24..25]=colorMode
 */
export function parsePsdHeaderBase64(headerBase64: string): {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly colorProfile: ManuscriptColorProfile;
} | null {
  try {
    const buf = Buffer.from(headerBase64, "base64");
    if (buf.length < 26) return null;
    const sig = buf.subarray(0, 4).toString("ascii");
    if (sig !== "8BPS") return null;
    const version = buf.readUInt16BE(4);
    if (version !== 1 && version !== 2) return null;
    const heightPx = buf.readUInt32BE(14);
    const widthPx = buf.readUInt32BE(18);
    const colorMode = buf.readUInt16BE(24);
    if (widthPx <= 0 || heightPx <= 0) return null;
    const colorProfile: ManuscriptColorProfile =
      colorMode === 4
        ? "CMYK"
        : colorMode === 1
          ? "Grayscale"
          : "sRGB";
    return { widthPx, heightPx, colorProfile };
  } catch {
    return null;
  }
}

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/u;

@Injectable()
export class PlazaHandoffOpsService {
  private readonly trustMap = new Map<string, {
    avatarId: string;
    nickname: string;
    verifiedHandoffCount: number;
    onTimeHandoffCount: number;
    firstLockPassCount: number;
    responseSamples: number[];
    reporters: Set<string>;
    updatedAt: string;
  }>();

  /** 같은 인계를 여러 번 적어 배지를 부풀리지 못하게 기록자+인계 참조를 한 번만 받는다. */
  private readonly recordedHandoffs = new Set<string>();
  /** 기록자 한 명이 같은 상대에게 남길 수 있는 기록 수 상한. */
  private readonly handoffCountByPair = new Map<string, number>();
  private readonly starterKitOwners = new Map<string, string>();
  private readonly classroomOwners = new Map<string, string>();

  private readonly starterKits = new Map<string, PartyStarterKitPack>();

  private classrooms: AcademyCritiqueClassroomRecord[] = [];

  constructor(
    @Optional() private readonly events?: StudioEcosystemEventsService,
    @Optional() @Inject(StudioEcosystemService)
    private readonly ecosystem?: StudioEcosystemService,
  ) {}

  private toBadgeRecord(raw: {
    avatarId: string;
    nickname: string;
    verifiedHandoffCount: number;
    onTimeHandoffCount: number;
    firstLockPassCount: number;
    responseSamples: number[];
    reporters?: ReadonlySet<string>;
    updatedAt: string;
  }): ObjectiveTrustBadgeRecord {
    const total = Math.max(1, raw.verifiedHandoffCount);
    const onTimeDeliveryRatePct = Math.round(
      (raw.onTimeHandoffCount / total) * 100,
    );
    const cleanPassRatePct = Math.round(
      (raw.firstLockPassCount / total) * 100,
    );
    const sorted = [...raw.responseSamples].sort((a, b) => a - b);
    const medianResponseMinutes =
      sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)]! : 15;
    const distinctReporterCount = raw.reporters?.size ?? 0;
    const badge = computeObjectiveBadgeTier({
      verifiedHandoffCount: raw.verifiedHandoffCount,
      onTimeDeliveryRatePct,
      cleanPassRatePct,
      distinctReporterCount,
    });
    return {
      avatarId: raw.avatarId,
      nickname: raw.nickname,
      verifiedHandoffCount: raw.verifiedHandoffCount,
      onTimeHandoffCount: raw.onTimeHandoffCount,
      firstLockPassCount: raw.firstLockPassCount,
      onTimeDeliveryRatePct,
      cleanPassRatePct,
      medianResponseMinutes,
      badgeTier: badge.tier,
      badgeLabelKo: badge.labelKo,
      distinctReporterCount,
      basis: "reporter-declared",
      updatedAt: raw.updatedAt,
    };
  }

  listTrustBadges() {
    return {
      items: [...this.trustMap.values()].map((entry) => this.toBadgeRecord(entry)),
    };
  }

  recordVerifiedHandoff(
    input: {
      readonly avatarId: string;
      readonly nickname?: string;
      readonly handoffReference: string;
      readonly deliveredOnTime: boolean;
      readonly passedFirstLock: boolean;
      readonly responseMinutes?: number;
    },
    actorUserId: string | undefined,
  ): ObjectiveTrustBadgeRecord {
    const actor = requireStudioEcosystemActor(actorUserId);
    const avatarId = boundedText(input?.avatarId, "어시스턴트 식별자", 128);
    if (avatarId === actor) {
      throw new ForbiddenException("자기 인계 기록은 직접 적을 수 없어요.");
    }
    const handoffReference = boundedText(input?.handoffReference, "인계 참조", 128);
    const dedupeKey = `${actor}\u0000${avatarId}\u0000${handoffReference}`;
    if (this.recordedHandoffs.has(dedupeKey)) {
      throw new ConflictException("이미 기록한 인계예요.");
    }
    const pairKey = `${actor}\u0000${avatarId}`;
    if ((this.handoffCountByPair.get(pairKey) ?? 0) >= 10) {
      throw new ConflictException("같은 상대에게는 인계 기록을 열 번까지만 남길 수 있어요.");
    }
    if (typeof input?.deliveredOnTime !== "boolean" || typeof input?.passedFirstLock !== "boolean") {
      throw new BadRequestException("인계 결과를 확인해 주세요.");
    }
    if (!this.trustMap.has(avatarId) && this.trustMap.size >= 5_000) {
      throw new ServiceUnavailableException("신뢰 배지 저장 공간이 가득 찼어요.");
    }
    const responseMinutes = input.responseMinutes === undefined
      ? 10
      : boundedInteger(input.responseMinutes, "응답 시간(분)", 1, 10_080);
    const nickname = boundedText(input?.nickname, "닉네임", 60, false);
    const prev = this.trustMap.get(avatarId) ?? {
      avatarId,
      nickname: nickname || avatarId,
      verifiedHandoffCount: 0,
      onTimeHandoffCount: 0,
      firstLockPassCount: 0,
      responseSamples: [],
      reporters: new Set<string>(),
      updatedAt: new Date().toISOString(),
    };
    const updated = {
      avatarId,
      nickname: nickname || prev.nickname,
      verifiedHandoffCount: prev.verifiedHandoffCount + 1,
      onTimeHandoffCount: prev.onTimeHandoffCount + (input.deliveredOnTime ? 1 : 0),
      firstLockPassCount: prev.firstLockPassCount + (input.passedFirstLock ? 1 : 0),
      responseSamples: [...prev.responseSamples.slice(-19), responseMinutes],
      reporters: new Set([...prev.reporters, actor]),
      updatedAt: new Date().toISOString(),
    };
    this.recordedHandoffs.add(dedupeKey);
    this.handoffCountByPair.set(pairKey, (this.handoffCountByPair.get(pairKey) ?? 0) + 1);
    this.trustMap.set(avatarId, updated);
    const badgeRecord = this.toBadgeRecord(updated);
    this.events?.emit("plaza.trust_updated", {
      avatarId: badgeRecord.avatarId,
      badgeTier: badgeRecord.badgeTier,
      verifiedHandoffCount: badgeRecord.verifiedHandoffCount,
    });
    return badgeRecord;
  }

  getStarterKit(partyId: string, actorUserId?: string): PartyStarterKitPack {
    requireStudioEcosystemActor(actorUserId);
    const cleanId = boundedText(partyId, "파티 식별자", 128);
    return (
      this.starterKits.get(cleanId) ?? {
        partyId: cleanId,
        workTitle: "공유 검수 파티 기본 인계 팩",
        canvasWidthPx: 1440,
        dpi: 300,
        colorProfile: "sRGB",
        brushSpecKo: "주선 G펜 6~8px · 안티에일리어싱 중간 고정",
        perspectiveGuideKo: "콘티 가이드 레이어 소실점 기준 유지",
        colorChips: [
          { roleKo: "주선 잉크", hex: "#1C1917" },
          { roleKo: "기본 피부톤", hex: "#F5DFD2" },
        ],
        updatedAt: new Date().toISOString(),
      }
    );
  }

  saveStarterKit(
    partyId: string,
    input: {
      readonly workTitle: string;
      readonly canvasWidthPx: number;
      readonly dpi: number;
      readonly colorProfile: ManuscriptColorProfile;
      readonly brushSpecKo: string;
      readonly perspectiveGuideKo: string;
      readonly colorChips: readonly StarterKitColorChip[];
    },
    actorUserId: string | undefined,
  ): PartyStarterKitPack {
    const actor = requireStudioEcosystemActor(actorUserId);
    const cleanId = boundedText(partyId, "파티 식별자", 128);
    // 실제 파티가 있으면 만든 사람만 인계 팩을 정한다. 파티 목록이 공개라
    // 식별자를 아는 제3자가 먼저 저장해 파티 주인을 잠그는 선점을 막는다.
    const partyCreator = this.ecosystem?.plazaPartyCreatorUserId(cleanId) ?? null;
    if (partyCreator && partyCreator !== actor) {
      throw new ForbiddenException("이 인계 팩을 바꿀 권한이 없어요.");
    }
    const owner = this.starterKitOwners.get(cleanId);
    if (owner && owner !== actor && partyCreator !== actor) {
      throw new ForbiddenException("이 인계 팩을 바꿀 권한이 없어요.");
    }
    if (!owner && this.starterKits.size >= 5_000) {
      throw new ServiceUnavailableException("인계 팩 저장 공간이 가득 찼어요.");
    }
    const width = boundedInteger(input?.canvasWidthPx, "원고 가로 폭", 400, 10_000);
    const dpi = boundedInteger(input?.dpi, "원고 해상도", 72, 1200);
    if (!Array.isArray(input?.colorChips) || input.colorChips.length > 12) {
      throw new BadRequestException("컬러칩은 12개 이내로 입력해 주세요.");
    }
    const chips = input.colorChips
      .filter((c) => typeof c?.roleKo === "string" && c.roleKo.trim() && HEX_COLOR_RE.test(c.hex ?? ""))
      .map((c) => ({ roleKo: boundedText(c.roleKo, "컬러칩 이름", 40), hex: c.hex.toUpperCase() }));

    const allowedProfiles: readonly ManuscriptColorProfile[] = [
      "sRGB",
      "Display-P3",
      "CMYK",
      "Grayscale",
    ];
    if (!allowedProfiles.includes(input.colorProfile)) {
      throw new BadRequestException("컬러 프로필을 확인해 주세요.");
    }
    const profile = input.colorProfile;

    const pack: PartyStarterKitPack = {
      partyId: cleanId,
      workTitle: boundedText(input.workTitle, "작품명", 120, false) || "작품 스타일시트 인계 팩",
      canvasWidthPx: width,
      dpi,
      colorProfile: profile,
      brushSpecKo: boundedText(input.brushSpecKo, "브러시 규격", 300, false) || "주선 G펜 7px · 필압 기준 유지",
      perspectiveGuideKo: boundedText(input.perspectiveGuideKo, "투시 가이드", 300, false) || "배경 투시 가이드 레이어 준수",
      colorChips:
        chips.length > 0
          ? chips
          : [{ roleKo: "기본 주선", hex: "#1C1917" }],
      updatedAt: new Date().toISOString(),
    };
    this.starterKitOwners.set(cleanId, actor);
    this.starterKits.set(cleanId, pack);
    this.events?.emit("plaza.starter_kit_updated", {
      partyId: cleanId,
      canvasWidthPx: pack.canvasWidthPx,
      dpi: pack.dpi,
    });
    return pack;
  }

  inspectManuscriptPreflight(input: {
    readonly partyId?: string;
    readonly fileName: string;
    readonly headerBase64?: string;
    readonly reportedWidthPx?: number;
    readonly reportedHeightPx?: number;
    readonly reportedDpi?: number;
    readonly reportedColorProfile?: ManuscriptColorProfile;
    readonly changedLayerNames?: readonly string[];
    readonly unresolvedMandatoryPinCount?: number;
  }, actorUserId?: string): PlazaPreflightResult {
    const actor = requireStudioEcosystemActor(actorUserId);
    const fileName = boundedText(input?.fileName, "파일명", 200, false) || "manuscript.clip";
    if (typeof input?.headerBase64 === "string" && input.headerBase64.length > 65_536) {
      throw new BadRequestException("파일 헤더가 너무 커요.");
    }
    const kit = this.getStarterKit(
      boundedText(input?.partyId, "파티 식별자", 128, false) || "default-party",
      actor,
    );
    const binaryParsed = input.headerBase64
      ? parsePsdHeaderBase64(input.headerBase64)
      : null;

    const optionalBounded = (value: number | undefined, label: string, max: number) =>
      value === undefined ? null : boundedInteger(value, label, 1, max);
    const detectedWidthPx = binaryParsed?.widthPx ?? optionalBounded(input.reportedWidthPx, "가로 폭", 100_000);
    const detectedHeightPx = binaryParsed?.heightPx ?? optionalBounded(input.reportedHeightPx, "세로 폭", 500_000);
    const detectedDpi = optionalBounded(input.reportedDpi, "해상도", 2400);
    const allowedProfiles: readonly ManuscriptColorProfile[] = ["sRGB", "Display-P3", "CMYK", "Grayscale"];
    if (input.reportedColorProfile !== undefined && !allowedProfiles.includes(input.reportedColorProfile)) {
      throw new BadRequestException("컬러 프로필을 확인해 주세요.");
    }
    const detectedColorProfile = binaryParsed?.colorProfile ?? input.reportedColorProfile ?? null;
    if (input.changedLayerNames !== undefined && (!Array.isArray(input.changedLayerNames) || input.changedLayerNames.length > 500)) {
      throw new BadRequestException("변경 레이어 목록은 500개 이내로 입력해 주세요.");
    }
    const changedLayers = (input.changedLayerNames ?? []).filter(
      (n) => typeof n === "string" && Boolean(n.trim()),
    );
    const unresolvedPins = input.unresolvedMandatoryPinCount === undefined
      ? 0
      : boundedInteger(input.unresolvedMandatoryPinCount, "미해결 필수 핀 수", 0, 100_000);

    const issues: PlazaPreflightIssue[] = [];
    // 확인할 값이 없으면 통과가 아니라 확인 불가로 막는다.
    if (detectedWidthPx === null) {
      issues.push({
        code: "missing_width",
        severity: "blocker",
        messageKo: "가로 폭을 확인할 수 없어요. 파일 헤더나 가로 폭을 함께 보내 주세요.",
      });
    }
    if (detectedDpi === null) {
      issues.push({
        code: "missing_dpi",
        severity: "blocker",
        messageKo: "해상도(DPI)를 확인할 수 없어요.",
      });
    }
    if (detectedColorProfile === null) {
      issues.push({
        code: "missing_color_profile",
        severity: "blocker",
        messageKo: "컬러 프로필을 확인할 수 없어요.",
      });
    }
    if (detectedWidthPx !== null && detectedWidthPx !== kit.canvasWidthPx) {
      issues.push({
        code: "width_mismatch",
        severity: "blocker",
        messageKo: `가로 폭 불일치: 파티 기준 ${kit.canvasWidthPx}px ↔ 제출 파일 ${detectedWidthPx}px`,
      });
    }
    if (detectedDpi !== null && detectedDpi !== kit.dpi) {
      issues.push({
        code: "dpi_mismatch",
        severity: "warning",
        messageKo: `해상도(DPI) 차이: 파티 기준 ${kit.dpi}dpi ↔ 제출 파일 ${detectedDpi}dpi`,
      });
    }
    if (
      detectedColorProfile !== null
      && detectedColorProfile !== kit.colorProfile
    ) {
      issues.push({
        code: "color_profile_mismatch",
        severity: "blocker",
        messageKo: `컬러 모드 이탈: 파티 기준 ${kit.colorProfile} ↔ 제출 파일 ${detectedColorProfile}`,
      });
    }
    if (changedLayers.length === 0) {
      issues.push({
        code: "no_changed_layers",
        severity: "warning",
        messageKo: "이전 버전 대비 변경된 수정 레이어 목록이 감지되지 않았어요.",
      });
    }
    if (unresolvedPins > 0) {
      issues.push({
        code: "unresolved_mandatory_pins",
        severity: "blocker",
        messageKo: `미해결 필수 수정 핀 ${unresolvedPins}건이 남아 최종 승인이 잠겨요.`,
      });
    }

    const hasBlocker = issues.some((item) => item.severity === "blocker");
    const passed = !hasBlocker;
    const summaryKo = passed
      ? issues.length === 0
        ? "원고 규격·컬러 모드·필수 수정 핀 검사를 모두 통과했어요."
        : `필수 규격 통과 (참고 경고 ${issues.length}건 확인 권장)`
      : `승인 보류: 필수 규격·수정 핀 미충족 ${issues.filter((i) => i.severity === "blocker").length}건`;

    this.events?.emit("plaza.preflight_checked", {
      fileName,
      passed,
      issueCount: issues.length,
    });

    return {
      passed,
      parsedFromBinary: Boolean(binaryParsed),
      fileName,
      expectedWidthPx: kit.canvasWidthPx,
      expectedDpi: kit.dpi,
      expectedColorProfile: kit.colorProfile,
      detectedWidthPx,
      detectedHeightPx,
      detectedDpi,
      detectedColorProfile,
      changedLayerCount: changedLayers.length,
      unresolvedMandatoryPinCount: unresolvedPins,
      issues,
      summaryKo,
    };
  }

  listAcademyClassrooms(actorUserId?: string) {
    const actor = requireStudioEcosystemActor(actorUserId);
    return {
      items: this.classrooms.map((room) =>
        this.classroomOwners.get(room.classroomId) === actor
          ? room
          : { ...room, inviteCode: undefined, submissions: [] },
      ),
    };
  }

  createAcademyClassroom(input: {
    readonly institutionName: string;
    readonly courseTitle: string;
    readonly instructorName: string;
    readonly cohortSize?: number;
    readonly targetWidthPx?: number;
    readonly targetDpi?: number;
  }, actorUserId?: string): AcademyCritiqueClassroomRecord {
    const actor = requireStudioEcosystemActor(actorUserId);
    if (this.classrooms.length >= 1_000) {
      throw new ServiceUnavailableException("합평 클래스룸 저장 공간이 가득 찼어요.");
    }
    const inst = boundedText(input?.institutionName, "교육기관명", 60);
    const course = boundedText(input?.courseTitle, "수업명", 80);
    if (inst.length < 2 || course.length < 2) {
      throw new BadRequestException("교육기관명과 수업명을 모두 2자 이상 입력해 주세요.");
    }
    const record: AcademyCritiqueClassroomRecord = {
      classroomId: `acad-${randomBytes(9).toString("hex")}`,
      institutionName: inst,
      courseTitle: course,
      instructorName: boundedText(input.instructorName, "강사명", 40, false) || "담당 교수·강사",
      cohortSize: input.cohortSize === undefined ? 25 : boundedInteger(input.cohortSize, "수강 인원", 1, 200),
      inviteCode: `ACAD-${randomBytes(6).toString("hex").toUpperCase()}`,
      feeKrw: 0,
      targetWidthPx: input.targetWidthPx === undefined ? 1440 : boundedInteger(input.targetWidthPx, "목표 가로 폭", 600, 10_000),
      targetDpi: input.targetDpi === undefined ? 300 : boundedInteger(input.targetDpi, "목표 해상도", 72, 1200),
      submissions: [],
      createdAt: new Date().toISOString(),
    };
    this.classroomOwners.set(record.classroomId, actor);
    this.classrooms.unshift(record);
    this.events?.emit("academy.classroom_created", {
      classroomId: record.classroomId,
      institutionName: record.institutionName,
    });
    return record;
  }

  submitClassroomCut(
    classroomId: string,
    input: {
      readonly studentName: string;
      readonly episodeCutLabel: string;
      readonly inviteCode?: string;
      readonly unresolvedPinCount?: number;
      readonly passedSpecPreflight?: boolean;
    },
    actorUserId?: string,
  ): AcademySubmissionItem {
    const actor = requireStudioEcosystemActor(actorUserId);
    const idx = this.classrooms.findIndex((c) => c.classroomId === classroomId);
    if (idx < 0) {
      throw new BadRequestException("존재하지 않는 합평 클래스룸이에요.");
    }
    const target = this.classrooms[idx]!;
    if (
      this.classroomOwners.get(target.classroomId) !== actor
      && boundedText(input?.inviteCode, "초대 코드", 40, false) !== target.inviteCode
    ) {
      throw new ForbiddenException("합평 클래스룸 초대 코드가 필요해요.");
    }
    const unresolvedPinCount = input.unresolvedPinCount === undefined
      ? 0
      : boundedInteger(input.unresolvedPinCount, "미해결 핀 수", 0, 100_000);
    const passedSpecPreflight = input.passedSpecPreflight === true;
    const item: AcademySubmissionItem = {
      submissionId: `sub-${randomBytes(9).toString("hex")}`,
      studentName: boundedText(input.studentName, "수강생 이름", 40, false) || "수강생",
      episodeCutLabel: boundedText(input.episodeCutLabel, "과제 구간", 60, false) || "주차 실습 원고",
      submittedByUserId: actor,
      unresolvedPinCount,
      passedSpecPreflight,
      approvalLocked: unresolvedPinCount > 0 || !passedSpecPreflight,
      submittedAt: new Date().toISOString(),
    };
    this.classrooms[idx] = {
      ...target,
      submissions: [item, ...target.submissions].slice(0, 50),
    };
    return item;
  }
}
