/**
 * education-lti.service.ts — 교육 LTI 1.3 Tool Provider 서비스.
 *
 * 기관 소유자가 LMS(Canvas·Moodle 등)를 플랫폼으로 등록하고, LTI 런치로
 * 들어온 학습자를 반·과제에 연결한다. 5축 루브릭 채점 점수는 AGS로
 * LMS에 돌려보낼 수 있다.
 *
 * 권한: 플랫폼 등록·관리는 기관 소유자만, 런치는 서명 검증이 통과한
 * 경우만, deployment_id가 등록된 플랫폼의 것만 허용한다. AGS 점수
 * 전송은 반 강사 또는 기관 소유자만 한다.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";

import { webAppBaseUrl } from "../../server/oauth";
import { signSession } from "../../server/session";
import {
  EDUCATION_ADMIN_ACCESS,
  EDUCATION_STORE,
  EducationServiceBase,
  requireUserId,
} from "../education/education.service.base";
import {
  createEducationId,
  type EducationAdminAccess,
  type EducationAssignmentRecord,
  type EducationClassRecord,
  type EducationInstitutionRecord,
  type EducationStore,
} from "../education/education.store";
import {
  buildDeepLinkingResponsePayload,
  buildLtiLoginUrl,
  buildLtiToolJwks,
  getAgsLineitemScoreMaximum,
  loadLtiToolKey,
  postAgsScore,
  requestAgsAccessToken,
  signLtiToolJwt,
  verifyLtiIdToken,
  type LtiLaunchClaims,
  type LtiToolKey,
} from "./education-lti.launch";
import {
  computeAgsScoreGiven,
  hasAgsScoreScope,
  ltiRolesToClassRole,
  validateDeepLinkContentItems,
  validateLtiPlatformInput,
} from "./education-lti.policy";
import { consumeLtiNonce, issueLtiState, readLtiState } from "./education-lti.state";
import {
  createLtiId,
  dbEducationLtiStore,
  ltiAccountProvider,
  type EducationLtiLaunchRecord,
  type EducationLtiPlatformRecord,
  type EducationLtiStore,
  type EducationLtiUserRecord,
} from "./education-lti.store";

export const EDUCATION_LTI_STORE = Symbol("EDUCATION_LTI_STORE");
export const EDUCATION_LTI_FETCH = Symbol("EDUCATION_LTI_FETCH");

const AGS_SCORE_SCOPE = "https://purl.imsglobal.org/spec/lti-ags/scope/score";
const AVATAR_COLORS = ["#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a"];

function avatarFor(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function toIso(value: Date): string {
  return value.toISOString();
}

/** LTI 도구(ToonStudio API)의 공개 베이스 주소. LMS 등록에 쓰는 절대 URL의 뿌리다. */
export function ltiToolBaseUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.LTI_TOOL_BASE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    return url.toString().replace(/\/+$/u, "");
  } catch {
    return null;
  }
}

export interface EducationLtiPlatformView {
  readonly id: string;
  readonly institutionId: string;
  readonly name: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly deploymentId: string;
  readonly status: string;
  readonly learnerAgeAttested: boolean;
  readonly learnerAgeAttestedAt: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** LMS에 등록할 도구 주소. LTI_TOOL_BASE_URL이 없으면 상대 경로다. */
  readonly toolBaseUrl: string | null;
  readonly loginUrl: string;
  readonly launchUrl: string;
  readonly jwksUrl: string;
  readonly redirectUri: string;
}

export interface EducationLtiLaunchResult {
  readonly userId: string;
  readonly sessionVersion: number;
  readonly classId: string;
  readonly assignmentId: string | null;
  readonly messageType: "resource-link" | "deep-linking";
  readonly redirectUrl: string;
  readonly launchId: string;
}

@Injectable()
export class EducationLtiService extends EducationServiceBase {
  private readonly ltiStore: EducationLtiStore;
  private readonly fetchImpl: typeof fetch;

  constructor(
    @Inject(EDUCATION_LTI_STORE) @Optional() ltiStore?: EducationLtiStore,
    @Inject(EDUCATION_STORE) @Optional() educationStore?: EducationStore,
    @Inject(EDUCATION_ADMIN_ACCESS) @Optional() adminAccess?: EducationAdminAccess,
    @Inject(EDUCATION_LTI_FETCH) @Optional() fetchImpl?: typeof fetch,
  ) {
    super(educationStore, adminAccess);
    this.ltiStore = ltiStore ?? dbEducationLtiStore;
    this.fetchImpl = fetchImpl ?? fetch;
  }

  private toPlatformView(row: EducationLtiPlatformRecord): EducationLtiPlatformView {
    const base = ltiToolBaseUrl();
    const prefix = base ?? "";
    return {
      id: row.id,
      institutionId: row.institutionId,
      name: row.name,
      issuer: row.issuer,
      clientId: row.clientId,
      deploymentId: row.deploymentId,
      status: row.status,
      learnerAgeAttested: row.learnerAgeAttestedAt !== null,
      learnerAgeAttestedAt: row.learnerAgeAttestedAt ? toIso(row.learnerAgeAttestedAt) : null,
      createdBy: row.createdBy,
      createdAt: toIso(row.createdAt),
      updatedAt: toIso(row.updatedAt),
      toolBaseUrl: base,
      loginUrl: `${prefix}/api/education/lti/platforms/${row.id}/login`,
      launchUrl: `${prefix}/api/education/lti/launch`,
      jwksUrl: `${prefix}/api/education/lti/jwks`,
      redirectUri: `${prefix}/api/education/lti/launch`,
    };
  }

  private async requirePlatform(platformId: string): Promise<EducationLtiPlatformRecord> {
    const row = await this.ltiStore.getPlatform(platformId);
    if (!row) throw new NotFoundException("LMS 플랫폼을 찾을 수 없어요.");
    return row;
  }

  private async requireLaunch(launchId: string): Promise<EducationLtiLaunchRecord> {
    const row = await this.ltiStore.getLaunch(launchId);
    if (!row) throw new NotFoundException("LTI 런치를 찾을 수 없어요.");
    return row;
  }

  private async requireInstitutionOwnerOrAdmin(
    actorId: string,
    institution: EducationInstitutionRecord,
  ): Promise<void> {
    if (institution.ownerId === actorId) return;
    if (await this.adminAccess.isAdmin(actorId)) return;
    throw new ForbiddenException("기관 관리자만 할 수 있어요.");
  }

  async registerPlatform(
    userId: string | undefined,
    institutionId: string,
    body: unknown,
  ): Promise<{ platform: EducationLtiPlatformView }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    await this.requireInstitutionOwnerOrAdmin(actorId, institution);
    const input = validateLtiPlatformInput(body);
    if (!input) throw new BadRequestException("LMS 플랫폼 정보가 올바르지 않아요.");
    const existing = await this.ltiStore.getPlatformByIdentity(input.issuer, input.clientId, input.deploymentId);
    if (existing) throw new ConflictException("이미 등록된 LMS 플랫폼이에요.");
    const { learnerAgeAttested, ...platformInput } = input;
    const row = await this.ltiStore.createPlatform({
      id: createLtiId(),
      institutionId,
      ...platformInput,
      status: "active",
      learnerAgeAttestedAt: learnerAgeAttested ? new Date() : null,
      learnerAgeAttestedBy: learnerAgeAttested ? actorId : null,
      createdBy: actorId,
    });
    return { platform: this.toPlatformView(row) };
  }

  async listPlatforms(
    userId: string | undefined,
    institutionId: string,
  ): Promise<{ platforms: EducationLtiPlatformView[] }> {
    const actorId = requireUserId(userId);
    const institution = await this.requireInstitution(institutionId);
    await this.requireInstitutionOwnerOrAdmin(actorId, institution);
    const rows = await this.ltiStore.listPlatformsByInstitution(institutionId);
    return { platforms: rows.map((row) => this.toPlatformView(row)) };
  }

  async deletePlatform(userId: string | undefined, platformId: string): Promise<{ deleted: true }> {
    const actorId = requireUserId(userId);
    const platform = await this.requirePlatform(platformId);
    const institution = await this.requireInstitution(platform.institutionId);
    await this.requireInstitutionOwnerOrAdmin(actorId, institution);
    await this.ltiStore.deletePlatform(platformId);
    return { deleted: true };
  }

  /** 도구 공개키 JWKS. 키가 없으면 null이다(컨트롤러가 503으로 답한다). */
  getToolJwks(): { readonly keys: readonly Record<string, unknown>[] } | null {
    const toolKey = loadLtiToolKey();
    if (!toolKey) return null;
    return buildLtiToolJwks(toolKey);
  }

  /** 로그인 개시: 플랫폼 인증 엔드포인트로 보낼 URL과 state·nonce를 만든다. */
  async buildLoginStart(
    platformId: string,
    loginHint: string | null,
  ): Promise<{ authorizeUrl: string; state: string; nonce: string }> {
    const platform = await this.requirePlatform(platformId);
    if (platform.status !== "active") throw new BadRequestException("사용 중지된 LMS 플랫폼이에요.");
    const base = ltiToolBaseUrl();
    if (!base) throw new BadRequestException("LTI 도구 주소가 설정되지 않았어요.");
    const { state, nonce } = issueLtiState(platform.id);
    const authorizeUrl = buildLtiLoginUrl(platform.authLoginUrl, {
      clientId: platform.clientId,
      redirectUri: `${base}/api/education/lti/launch`,
      state,
      nonce,
      loginHint,
    });
    return { authorizeUrl, state, nonce };
  }

  private async findOrCreateLtiUser(
    platform: EducationLtiPlatformRecord,
    claims: LtiLaunchClaims,
  ): Promise<EducationLtiUserRecord> {
    const provider = ltiAccountProvider(platform.id);
    const linkedUserId = await this.ltiStore.findAccountUserId(provider, claims.sub);
    if (linkedUserId) {
      const linked = await this.ltiStore.getUser(linkedUserId);
      if (linked) {
        if (linked.status !== "active") throw new ForbiddenException("사용할 수 없는 계정이에요.");
        return linked;
      }
    }
    let user = await this.ltiStore.findUserByEmail(claims.email);
    if (user) {
      if (user.status !== "active") throw new ForbiddenException("사용할 수 없는 계정이에요.");
      // 플랫폼은 기관 소유자가 임의로 등록할 수 있어, LMS가 주장한
      // 이메일만으로 기존 계정을 연결하면 계정 탈취가 된다. 기관
      // 소유자 본인 계정만 연결하고, 나머지는 기존 로그인 뒤 연결을 요구한다.
      const institution = await this.requireInstitution(platform.institutionId);
      if (institution.ownerId !== user.id) {
        throw new ForbiddenException("이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 LMS 연결을 확인해 주세요.");
      }
    } else {
      // 베타는 만 14세 이상만 가입한다. LMS 런치만으로는 연령을 알 수 없어,
      // 기관이 학습자 전원 14세 이상을 확인한 플랫폼에서만 새 계정을 만든다.
      if (!platform.learnerAgeAttestedAt) {
        throw new ForbiddenException({
          code: "age_confirmation_required",
          message: "기관의 만 14세 이상 확인이 없어 새 계정을 만들 수 없어요. 기관 관리자에게 문의해 주세요.",
        });
      }
      user = await this.ltiStore.createUser({
        id: createLtiId(),
        name: claims.name ?? claims.email.split("@")[0],
        email: claims.email,
        image: claims.picture,
        avatar: avatarFor(claims.email),
        ageConfirmedAt: new Date(),
        agePolicyVersion: "age-14-institution-attested-1",
      });
    }
    await this.ltiStore.createAccountLink(user.id, provider, claims.sub);
    return user;
  }

  private async ensureClassMember(
    classId: string,
    userId: string,
    role: "instructor" | "student",
  ): Promise<void> {
    const member = await this.store.findClassMember(classId, userId);
    if (!member) {
      await this.store.createClassMember({
        id: createEducationId(),
        classId,
        userId,
        role,
        status: "active",
        joinedAt: new Date(),
      });
      return;
    }
    if (member.status !== "active" || member.role !== role) {
      // 초대 참여와 같은 저장소 경계를 써서 재활성화·역할 전환 시 이전 공유 동의를 만료시킨다.
      const updated = await this.store.updateClassMember(member.id, { status: "active", role });
      if (!updated) throw new ConflictException("LMS 반 참여 상태를 갱신하지 못했어요. 다시 접속해 주세요.");
    }
  }

  private async resolveClass(
    platform: EducationLtiPlatformRecord,
    claims: LtiLaunchClaims,
    userId: string,
    role: "instructor" | "student",
  ): Promise<EducationClassRecord> {
    if (!claims.context) throw new BadRequestException("LMS 강좌 정보가 없는 런치예요.");
    const mapping = await this.ltiStore.findContext(platform.id, claims.context.id);
    let classRow: EducationClassRecord | null = null;
    if (mapping) {
      classRow = await this.store.getClass(mapping.classId);
    }
    if (!classRow) {
      if (role !== "instructor") {
        throw new BadRequestException("아직 LMS 강좌에 연결된 반이 없어요. 강사가 먼저 열어 주세요.");
      }
      classRow = await this.store.createClass({
        id: createEducationId(),
        institutionId: platform.institutionId,
        name: claims.context.title ?? "LMS 강좌",
        templateId: "webtoon-foundation",
        description: "LMS에서 연결된 반",
        status: "active",
        createdBy: userId,
      });
      await this.ltiStore.createContext({
        id: createLtiId(),
        platformId: platform.id,
        contextId: claims.context.id,
        classId: classRow.id,
        title: claims.context.title ?? "",
      });
    }
    await this.ensureClassMember(classRow.id, userId, role);
    return classRow;
  }

  private assignmentIdFromTargetLinkUri(targetLinkUri: string | null): string | null {
    if (!targetLinkUri) return null;
    try {
      const assignmentId = new URL(targetLinkUri).searchParams.get("assignment");
      if (!assignmentId || assignmentId.length > 512) return null;
      return assignmentId;
    } catch {
      return null;
    }
  }

  private async resolveAssignment(
    platform: EducationLtiPlatformRecord,
    claims: LtiLaunchClaims,
    classRow: EducationClassRecord,
    userId: string,
    role: "instructor" | "student",
  ): Promise<EducationAssignmentRecord | null> {
    if (!claims.resourceLink) return null;
    const link = await this.ltiStore.findResourceLink(platform.id, claims.resourceLink.id);
    if (link) {
      if (claims.ags?.lineitem && link.lineitemUrl !== claims.ags.lineitem) {
        await this.ltiStore.updateResourceLink(link.id, { lineitemUrl: claims.ags.lineitem });
      }
      const assignment = await this.store.getAssignment(link.assignmentId);
      if (assignment) {
        if (role === "student") {
          await this.ensureAssignedSubmissions(assignment, [userId]);
        }
        return assignment;
      }
    }
    // 딥 링킹으로 고른 과제는 content item URL의 assignment 파라미터로 찾는다.
    const hintedId = this.assignmentIdFromTargetLinkUri(claims.targetLinkUri);
    if (hintedId) {
      const hinted = await this.store.getAssignment(hintedId);
      if (hinted && hinted.classId === classRow.id) {
        await this.ltiStore.createResourceLink({
          id: createLtiId(),
          platformId: platform.id,
          resourceLinkId: claims.resourceLink.id,
          assignmentId: hinted.id,
          title: claims.resourceLink.title ?? hinted.title,
          lineitemUrl: claims.ags?.lineitem ?? null,
        });
        if (role === "student") {
          await this.ensureAssignedSubmissions(hinted, [userId]);
        }
        return hinted;
      }
    }
    if (role !== "instructor") {
      throw new BadRequestException("아직 LMS 과제에 연결된 과제가 없어요. 강사가 먼저 열어 주세요.");
    }
    const assignment = await this.store.createAssignment({
      id: createEducationId(),
      classId: classRow.id,
      title: claims.resourceLink.title ?? "LMS 과제",
      week: 1,
      lessonId: null,
      dueDate: "",
      notes: "LMS에서 연결된 과제",
      status: "open",
      createdBy: userId,
    });
    await this.ltiStore.createResourceLink({
      id: createLtiId(),
      platformId: platform.id,
      resourceLinkId: claims.resourceLink.id,
      assignmentId: assignment.id,
      title: claims.resourceLink.title ?? assignment.title,
      lineitemUrl: claims.ags?.lineitem ?? null,
    });
    return assignment;
  }

  /** LTI 런치를 검증하고 반·과제에 연결한다. 세션 토큰은 컨트롤러가 발급한다. */
  async completeLaunch(input: {
    readonly idToken: string;
    readonly state: string;
  }): Promise<EducationLtiLaunchResult> {
    const parsed = readLtiState(input.state);
    if (!parsed) throw new BadRequestException("LTI 인증이 만료되었거나 올바르지 않아요.");
    const platform = await this.requirePlatform(parsed.platformId);
    if (platform.status !== "active") throw new ForbiddenException("사용 중지된 LMS 플랫폼이에요.");
    const claims = await verifyLtiIdToken(input.idToken, {
      issuer: platform.issuer,
      audience: platform.clientId,
      deploymentId: platform.deploymentId,
      nonce: parsed.nonce,
      keySetUrl: platform.keySetUrl,
      fetchImpl: this.fetchImpl,
    });
    if (!(await consumeLtiNonce(parsed.nonce))) {
      throw new BadRequestException("이미 사용된 LTI 인증이에요. LMS에서 다시 열어 주세요.");
    }
    const role = ltiRolesToClassRole(claims.roles);
    if (!role) throw new BadRequestException("LMS 역할이 강사·학습자가 아니에요.");
    const user = await this.findOrCreateLtiUser(platform, claims);
    const classRow = await this.resolveClass(platform, claims, user.id, role);
    const assignment =
      claims.messageType === "LtiResourceLinkRequest"
        ? await this.resolveAssignment(platform, claims, classRow, user.id, role)
        : null;
    const messageType: "resource-link" | "deep-linking" =
      claims.messageType === "LtiResourceLinkRequest" ? "resource-link" : "deep-linking";
    const launch = await this.ltiStore.createLaunch({
      id: createLtiId(),
      platformId: platform.id,
      deploymentId: platform.deploymentId,
      messageType,
      userId: user.id,
      ltiSub: claims.sub,
      contextId: claims.context?.id ?? null,
      resourceLinkId: claims.resourceLink?.id ?? null,
      roles: [...claims.roles],
      lineitemUrl: claims.ags?.lineitem ?? null,
      targetLinkUri: claims.targetLinkUri,
      deepLinkReturnUrl: claims.deepLinkingSettings?.deepLinkReturnUrl ?? null,
      deepLinkData: claims.deepLinkingSettings?.data ?? null,
    });
    const web = webAppBaseUrl();
    const redirectUrl =
      messageType === "deep-linking"
        ? `${web}/learn/lti/deep-linking?launch=${launch.id}`
        : `${web}/learn/classroom?classId=${classRow.id}`;
    return {
      userId: user.id,
      sessionVersion: user.sessionVersion,
      classId: classRow.id,
      assignmentId: assignment?.id ?? null,
      messageType,
      redirectUrl,
      launchId: launch.id,
    };
  }

  /** 세션 토큰을 만든다. 컨트롤러가 쿠키로 발급한다. */
  signLaunchSession(userId: string, sessionVersion: number): string {
    return signSession(userId, sessionVersion);
  }

  /** 딥 링킹 런치의 선택 화면에 필요한 정보를 돌려준다. */
  async getDeepLinkingLaunch(
    userId: string | undefined,
    launchId: string,
  ): Promise<{
    launch: {
      id: string;
      platformId: string;
      platformName: string;
      /** 딥 링킹 항목 URL의 뿌리. 선택 화면이 과제를 가리키는 로그인 URL을 만든다. */
      loginUrl: string;
      returnUrl: string;
      data: string | null;
      acceptTypes: readonly string[];
    };
    institutionId: string;
    classes: { id: string; name: string }[];
  }> {
    const actorId = requireUserId(userId);
    const launch = await this.requireLaunch(launchId);
    if (launch.messageType !== "deep-linking") {
      throw new BadRequestException("딥 링킹 런치가 아니에요.");
    }
    const platform = await this.requirePlatform(launch.platformId);
    const institution = await this.requireInstitution(platform.institutionId);
    if (launch.userId !== actorId && institution.ownerId !== actorId && !(await this.adminAccess.isAdmin(actorId))) {
      throw new ForbiddenException("딥 링킹을 시작한 강사만 볼 수 있어요.");
    }
    if (!launch.deepLinkReturnUrl) {
      throw new BadRequestException("딥 링킹 반환 주소가 없어요.");
    }
    const classes = await this.store.listClassesByInstitution(institution.id);
    return {
      launch: {
        id: launch.id,
        platformId: platform.id,
        platformName: platform.name,
        loginUrl: this.toPlatformView(platform).loginUrl,
        returnUrl: launch.deepLinkReturnUrl,
        data: launch.deepLinkData,
        acceptTypes: ["ltiResourceLink"],
      },
      institutionId: institution.id,
      classes: classes.map((row) => ({ id: row.id, name: row.name })),
    };
  }

  /** 딥 링킹 응답 JWT를 만든다. 웹 선택 화면이 LMS 반환 주소로 보낸다. */
  async createDeepLinkingResponse(
    userId: string | undefined,
    launchId: string,
    body: unknown,
  ): Promise<{ returnUrl: string; jwt: string }> {
    const actorId = requireUserId(userId);
    const launch = await this.requireLaunch(launchId);
    if (launch.messageType !== "deep-linking") {
      throw new BadRequestException("딥 링킹 런치가 아니에요.");
    }
    const platform = await this.requirePlatform(launch.platformId);
    const institution = await this.requireInstitution(platform.institutionId);
    if (launch.userId !== actorId && institution.ownerId !== actorId && !(await this.adminAccess.isAdmin(actorId))) {
      throw new ForbiddenException("딥 링킹을 시작한 강사만 할 수 있어요.");
    }
    if (!launch.deepLinkReturnUrl) {
      throw new BadRequestException("딥 링킹 반환 주소가 없어요.");
    }
    const items = validateDeepLinkContentItems(
      (body as Record<string, unknown> | null)?.contentItems,
    );
    if (!items) throw new BadRequestException("딥 링킹 항목이 올바르지 않아요.");
    const loginUrlPrefix = `${ltiToolBaseUrl() ?? ""}/api/education/lti/platforms/${platform.id}/login`;
    for (const item of items) {
      if (!item.url.startsWith(loginUrlPrefix)) {
        throw new BadRequestException("딥 링킹 항목 주소가 ToonStudio 로그인 주소가 아니에요.");
      }
    }
    const toolKey = this.requireToolKey();
    const payload = buildDeepLinkingResponsePayload({
      issuer: platform.clientId,
      audience: platform.issuer,
      deploymentId: platform.deploymentId,
      data: launch.deepLinkData,
      contentItems: items,
    });
    return { returnUrl: launch.deepLinkReturnUrl, jwt: signLtiToolJwt(toolKey, payload) };
  }

  private requireToolKey(): LtiToolKey {
    const toolKey = loadLtiToolKey();
    if (!toolKey) {
      throw new BadRequestException("LTI 도구 키가 설정되지 않았어요.");
    }
    return toolKey;
  }

  /** 5축 루브릭 채점 점수를 AGS로 LMS에 보낸다. */
  async postSubmissionScore(
    userId: string | undefined,
    submissionId: string,
  ): Promise<{
    scoreGiven: number;
    scoreMaximum: number;
    lineitemUrl: string;
    postedAt: string;
  }> {
    const actorId = requireUserId(userId);
    const submission = await this.store.getSubmission(submissionId);
    if (!submission) throw new NotFoundException("제출을 찾을 수 없어요.");
    const assignment = await this.store.getAssignment(submission.assignmentId);
    if (!assignment) throw new NotFoundException("과제를 찾을 수 없어요.");
    const classRow = await this.requireClass(assignment.classId);
    await this.requireClassInstructor(actorId, classRow);
    const grade = await this.store.getGradeBySubmission(submissionId);
    if (!grade) throw new ConflictException("아직 채점되지 않은 제출이에요.");
    const link = await this.ltiStore.findResourceLinkByAssignment(assignment.id);
    if (!link) throw new BadRequestException("LMS에 연결된 과제가 아니에요.");
    const platform = await this.requirePlatform(link.platformId);
    if (platform.status !== "active") throw new BadRequestException("사용 중지된 LMS 플랫폼이에요.");
    if (!link.lineitemUrl) {
      throw new BadRequestException("LMS 성적 주소가 없어요. LMS에서 과제를 다시 열어 주세요.");
    }
    const ltiSub = await this.ltiStore.findLtiSubByUserPlatform(
      submission.studentId,
      ltiAccountProvider(platform.id),
    );
    if (!ltiSub) throw new BadRequestException("LMS 계정으로 들어온 학생이 아니에요.");
    const toolKey = this.requireToolKey();
    const accessToken = await requestAgsAccessToken({
      tokenEndpoint: platform.authTokenUrl,
      clientId: platform.clientId,
      toolKey,
      scope: AGS_SCORE_SCOPE,
      fetchImpl: this.fetchImpl,
    });
    const scoreMaximum =
      (await getAgsLineitemScoreMaximum({
        lineitemUrl: link.lineitemUrl,
        accessToken,
        fetchImpl: this.fetchImpl,
      })) ?? 25;
    const scoreGiven = computeAgsScoreGiven(grade.totalScore, scoreMaximum);
    if (scoreGiven === null) throw new BadRequestException("채점 점수가 올바르지 않아요.");
    await postAgsScore({
      lineitemUrl: link.lineitemUrl,
      accessToken,
      userId: ltiSub,
      scoreGiven,
      scoreMaximum,
      comment: grade.feedback || undefined,
      fetchImpl: this.fetchImpl,
    });
    return {
      scoreGiven,
      scoreMaximum,
      lineitemUrl: link.lineitemUrl,
      postedAt: new Date().toISOString(),
    };
  }

  /** AGS 스코프 확인(런치 클레임용). 점수 전송은 이 스코프가 있어야 한다. */
  hasScoreScope(scope: readonly string[]): boolean {
    return hasAgsScoreScope(scope);
  }
}
