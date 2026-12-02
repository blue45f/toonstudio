// 교육 기관용 반·과제 관리(/api/education) 전용 타입 + ky 헬퍼.
// 인증은 공유 클라이언트의 HttpOnly 세션 쿠키만 사용하므로 호출부는
// x-user-id나 브라우저 저장 토큰을 별도로 전달하지 않는다.
import { api } from "@/platform/api";

export type EducationInstitutionKind =
  | "university"
  | "academy"
  | "public"
  | "online";

export interface EducationInstitution {
  readonly id: string;
  readonly name: string;
  readonly kind: EducationInstitutionKind;
  readonly kindLabel: string;
  readonly region: string;
  readonly contactEmail: string;
  readonly ownerId: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationClass {
  readonly id: string;
  readonly institutionId: string;
  readonly name: string;
  readonly templateId: string;
  readonly description: string;
  readonly status: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type EducationClassRole = "instructor" | "student";

export interface EducationClassMember {
  readonly id: string;
  readonly classId: string;
  readonly userId: string;
  readonly role: EducationClassRole;
  readonly roleLabel: string;
  readonly status: string;
  readonly joinedAt: string;
}

export interface EducationClassInvite {
  readonly id: string;
  readonly classId: string;
  readonly role: EducationClassRole;
  readonly roleLabel: string;
  readonly expiresAt: string;
  readonly maxUses: number;
  readonly usedCount: number;
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

export interface EducationLessonPlan {
  readonly id: string;
  readonly classId: string;
  readonly ownerId: string;
  readonly name: string;
  readonly templateId: string;
  /** 수업 계획 문서 (웹 ClassroomPlan v1과 같은 모양). */
  readonly document: unknown;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationAssignment {
  readonly id: string;
  readonly classId: string;
  readonly title: string;
  readonly week: number;
  readonly lessonId: string | null;
  readonly dueDate: string;
  readonly notes: string;
  readonly status: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type EducationRubricScores = Readonly<Record<string, number>>;

export interface EducationGrade {
  readonly id: string;
  readonly submissionId: string;
  readonly graderId: string;
  readonly scores: EducationRubricScores;
  readonly totalScore: number;
  readonly grade: string;
  readonly feedback: string;
  readonly gradedAt: string;
}

export type EducationSubmissionStatus =
  | "assigned"
  | "submitted"
  | "critiqued"
  | "revised"
  | "passed";

export interface EducationSubmission {
  readonly id: string;
  readonly assignmentId: string;
  readonly studentId: string;
  readonly status: EducationSubmissionStatus;
  readonly statusLabel: string;
  readonly contentRef: string;
  readonly submittedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly grade: EducationGrade | null;
}

export interface EducationLicense {
  readonly id: string;
  readonly institutionId: string;
  readonly seats: number;
  readonly amountKrw: number;
  readonly currency: string;
  readonly status: string;
  readonly note: string;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function formatEducationKrw(amountKrw: number): string {
  return `${amountKrw.toLocaleString("ko-KR")}원`;
}

export async function fetchMyEducationInstitutions(): Promise<{
  items: readonly EducationInstitution[];
}> {
  return api.get<{ items: readonly EducationInstitution[] }>(
    "/education/institutions",
  );
}

export async function createEducationInstitution(input: {
  name: string;
  kind: EducationInstitutionKind;
  region?: string;
  contactEmail?: string;
}): Promise<{ institution: EducationInstitution }> {
  return api.post<{ institution: EducationInstitution }>(
    "/education/institutions",
    input,
  );
}

export async function fetchEducationClasses(
  institutionId: string,
): Promise<{ items: readonly EducationClass[] }> {
  return api.get<{ items: readonly EducationClass[] }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/classes`,
  );
}

export async function createEducationClass(
  institutionId: string,
  input: { name: string; templateId?: string; description?: string },
): Promise<{ class: EducationClass }> {
  return api.post<{ class: EducationClass }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/classes`,
    input,
  );
}

export async function fetchMyEducationClasses(): Promise<{
  items: readonly {
    class: EducationClass;
    institutionName: string;
    role: EducationClassRole;
  }[];
}> {
  return api.get<{
    items: readonly {
      class: EducationClass;
      institutionName: string;
      role: EducationClassRole;
    }[];
  }>("/education/classes/me");
}

export async function createEducationClassInvite(
  classId: string,
  input: { role: EducationClassRole; maxUses?: number },
): Promise<{ invite: EducationClassInvite; code: string }> {
  return api.post<{ invite: EducationClassInvite; code: string }>(
    `/education/classes/${encodeURIComponent(classId)}/invites`,
    input,
  );
}

export async function fetchEducationClassInvites(
  classId: string,
): Promise<{ items: readonly EducationClassInvite[] }> {
  return api.get<{ items: readonly EducationClassInvite[] }>(
    `/education/classes/${encodeURIComponent(classId)}/invites`,
  );
}

export async function joinEducationClass(code: string): Promise<{
  class: EducationClass;
  member: EducationClassMember;
}> {
  return api.post<{
    class: EducationClass;
    member: EducationClassMember;
  }>("/education/classes/join", { code });
}

export async function fetchEducationClassMembers(
  classId: string,
): Promise<{ items: readonly EducationClassMember[] }> {
  return api.get<{ items: readonly EducationClassMember[] }>(
    `/education/classes/${encodeURIComponent(classId)}/members`,
  );
}

export async function fetchEducationAssignments(
  classId: string,
): Promise<{ items: readonly EducationAssignment[] }> {
  return api.get<{ items: readonly EducationAssignment[] }>(
    `/education/classes/${encodeURIComponent(classId)}/assignments`,
  );
}

export async function createEducationAssignment(
  classId: string,
  input: {
    title: string;
    week: number;
    lessonId?: string | null;
    dueDate?: string;
    notes?: string;
  },
): Promise<{ assignment: EducationAssignment }> {
  return api.post<{ assignment: EducationAssignment }>(
    `/education/classes/${encodeURIComponent(classId)}/assignments`,
    input,
  );
}

export async function submitEducationAssignment(
  assignmentId: string,
  input: { contentRef: string },
): Promise<{ submission: EducationSubmission }> {
  return api.post<{ submission: EducationSubmission }>(
    `/education/assignments/${encodeURIComponent(assignmentId)}/submissions`,
    input,
  );
}

export async function fetchEducationSubmissions(
  assignmentId: string,
): Promise<{ items: readonly EducationSubmission[] }> {
  return api.get<{ items: readonly EducationSubmission[] }>(
    `/education/assignments/${encodeURIComponent(assignmentId)}/submissions`,
  );
}

export async function gradeEducationSubmission(
  submissionId: string,
  input: { scores: EducationRubricScores; feedback?: string },
): Promise<{ submission: EducationSubmission }> {
  return api.post<{ submission: EducationSubmission }>(
    `/education/submissions/${encodeURIComponent(submissionId)}/grades`,
    input,
  );
}

export async function markEducationSubmissionPassed(
  submissionId: string,
): Promise<{ submission: EducationSubmission }> {
  return api.post<{ submission: EducationSubmission }>(
    `/education/submissions/${encodeURIComponent(submissionId)}/pass`,
    {},
  );
}

export async function fetchEducationLessonPlan(
  classId: string,
): Promise<{ plan: EducationLessonPlan | null }> {
  return api.get<{ plan: EducationLessonPlan | null }>(
    `/education/classes/${encodeURIComponent(classId)}/lesson-plan`,
  );
}

export async function saveEducationLessonPlan(
  classId: string,
  document: unknown,
): Promise<{ plan: EducationLessonPlan }> {
  return api.put<{ plan: EducationLessonPlan }>(
    `/education/classes/${encodeURIComponent(classId)}/lesson-plan`,
    { document },
  );
}

export async function fetchEducationLicenses(
  institutionId: string,
): Promise<{ items: readonly EducationLicense[] }> {
  return api.get<{ items: readonly EducationLicense[] }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/licenses`,
  );
}

export async function recordEducationLicense(
  institutionId: string,
  input: { seats: number; amountKrw: number; note?: string },
): Promise<{ license: EducationLicense }> {
  return api.post<{ license: EducationLicense }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/licenses`,
    input,
  );
}

export async function voidEducationLicense(
  institutionId: string,
  licenseId: string,
): Promise<{ license: EducationLicense }> {
  return api.post<{ license: EducationLicense }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/licenses/${encodeURIComponent(licenseId)}/void`,
    {},
  );
}

export interface EducationLtiPlatform {
  readonly id: string;
  readonly institutionId: string;
  readonly name: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly deploymentId: string;
  readonly status: string;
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

export async function fetchEducationLtiPlatforms(
  institutionId: string,
): Promise<{ platforms: readonly EducationLtiPlatform[] }> {
  return api.get<{ platforms: readonly EducationLtiPlatform[] }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/lti-platforms`,
  );
}

export async function registerEducationLtiPlatform(
  institutionId: string,
  input: {
    name: string;
    issuer: string;
    clientId: string;
    authLoginUrl: string;
    authTokenUrl: string;
    keySetUrl: string;
    deploymentId: string;
  },
): Promise<{ platform: EducationLtiPlatform }> {
  return api.post<{ platform: EducationLtiPlatform }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/lti-platforms`,
    input,
  );
}

export async function deleteEducationLtiPlatform(
  platformId: string,
): Promise<{ deleted: boolean }> {
  return api.delete<{ deleted: boolean }>(
    `/education/lti-platforms/${encodeURIComponent(platformId)}`,
  );
}

export interface EducationLtiDeepLinkingLaunch {
  readonly launch: {
    readonly id: string;
    readonly platformId: string;
    readonly platformName: string;
    readonly loginUrl: string;
    readonly returnUrl: string;
    readonly data: string | null;
    readonly acceptTypes: readonly string[];
  };
  readonly institutionId: string;
  readonly classes: readonly { readonly id: string; readonly name: string }[];
}

export async function fetchEducationLtiDeepLinkingLaunch(
  launchId: string,
): Promise<EducationLtiDeepLinkingLaunch> {
  return api.get<EducationLtiDeepLinkingLaunch>(
    `/education/lti/launches/${encodeURIComponent(launchId)}/deep-linking`,
  );
}

export async function createEducationLtiDeepLinkingResponse(
  launchId: string,
  contentItems: readonly { type: "ltiResourceLink"; title: string; url: string }[],
): Promise<{ returnUrl: string; jwt: string }> {
  return api.post<{ returnUrl: string; jwt: string }>(
    `/education/lti/launches/${encodeURIComponent(launchId)}/deep-linking/response`,
    { contentItems },
  );
}

export async function postEducationLtiScore(
  submissionId: string,
): Promise<{
  scoreGiven: number;
  scoreMaximum: number;
  lineitemUrl: string;
  postedAt: string;
}> {
  return api.post<{
    scoreGiven: number;
    scoreMaximum: number;
    lineitemUrl: string;
    postedAt: string;
  }>(`/education/submissions/${encodeURIComponent(submissionId)}/lti-score`, {});
}

export interface EducationCanvasConnection {
  readonly institutionId: string;
  readonly canvasBaseUrl: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface EducationCanvasFeedbackDelivery {
  readonly id: string;
  readonly gradeId: string;
  readonly submissionId: string;
  readonly canvasCourseId: string;
  readonly canvasAssignmentId: string;
  readonly canvasUserId: string;
  readonly status: string;
  readonly canvasCommentId: string | null;
  readonly errorMessage: string;
  readonly attemptedAt: string;
  readonly sentAt: string | null;
  readonly createdAt: string;
}

export async function fetchEducationCanvasConnection(
  institutionId: string,
): Promise<{ connection: EducationCanvasConnection | null }> {
  return api.get<{ connection: EducationCanvasConnection | null }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/canvas-connection`,
  );
}

export async function connectEducationCanvas(
  institutionId: string,
  input: { canvasBaseUrl: string; apiToken: string },
): Promise<{ connection: EducationCanvasConnection }> {
  return api.post<{ connection: EducationCanvasConnection }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/canvas-connection`,
    input,
  );
}

export async function disableEducationCanvasConnection(
  institutionId: string,
): Promise<{ connection: EducationCanvasConnection }> {
  return api.post<{ connection: EducationCanvasConnection }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/canvas-connection/disable`,
    {},
  );
}

export async function sendEducationCanvasFeedback(
  submissionId: string,
  input: {
    canvasCourseId: string;
    canvasAssignmentId: string;
    canvasUserId: string;
  },
): Promise<{ delivery: EducationCanvasFeedbackDelivery }> {
  return api.post<{ delivery: EducationCanvasFeedbackDelivery }>(
    `/education/submissions/${encodeURIComponent(submissionId)}/canvas-feedback`,
    input,
  );
}

export async function fetchEducationCanvasDeliveries(
  submissionId: string,
): Promise<{ items: readonly EducationCanvasFeedbackDelivery[] }> {
  return api.get<{ items: readonly EducationCanvasFeedbackDelivery[] }>(
    `/education/submissions/${encodeURIComponent(submissionId)}/canvas-feedback`,
  );
}
