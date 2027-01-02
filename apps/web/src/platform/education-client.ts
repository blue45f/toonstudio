// 교육 기관용 반·과제 관리(/api/education) 전용 타입 + ky 헬퍼.
// 인증은 공유 클라이언트의 HttpOnly 세션 쿠키만 사용하므로 호출부는
// x-user-id나 브라우저 저장 토큰을 별도로 전달하지 않는다.
import { api, apiPath } from "@/platform/api";
import type { ClassroomConversationCreateInput, ClassroomConversationDetail, ClassroomConversationList, ClassroomConversationReviewInput, ClassroomConversationSummary } from "@toonstudio/contracts/classroom-conversation";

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
  readonly canRemove?: boolean;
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

export type EducationPortfolioExportKind = "personal" | "class";

export type EducationPortfolioExportStatus =
  | "pending"
  | "ready"
  | "failed"
  | "expired";

export interface EducationPortfolioExport {
  readonly id: string;
  readonly classId: string;
  readonly studentId: string | null;
  readonly requestedBy: string;
  readonly kind: EducationPortfolioExportKind;
  readonly assignmentIds: readonly string[] | null;
  readonly fromWeek: number | null;
  readonly toWeek: number | null;
  readonly status: EducationPortfolioExportStatus;
  readonly fileSha256: string | null;
  readonly fileSizeBytes: number | null;
  readonly error: string;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function formatEducationKrw(amountKrw: number): string {
  return `${amountKrw.toLocaleString("ko-KR")}원`;
}

function classroomConversationPath(classId: string, id?: string): string {
  return `/education/classes/${encodeURIComponent(classId)}/conversations${id ? `/${encodeURIComponent(id)}` : ""}`;
}

export function shareEducationConversation(classId: string, input: ClassroomConversationCreateInput, signal?: AbortSignal) {
  return api.post<{ conversation: ClassroomConversationDetail }>(classroomConversationPath(classId), input, { signal });
}

export function fetchEducationConversations(classId: string, cursor?: string, signal?: AbortSignal) {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return api.get<ClassroomConversationList>(`${classroomConversationPath(classId)}${query}`, { signal, cache: "no-store" });
}

export function fetchEducationConversation(classId: string, id: string, signal?: AbortSignal) {
  return api.get<{ conversation: ClassroomConversationDetail }>(classroomConversationPath(classId, id), { signal, cache: "no-store" });
}

export function reviewEducationConversation(classId: string, id: string, input: ClassroomConversationReviewInput, signal?: AbortSignal) {
  return api.post<{ conversation: ClassroomConversationDetail }>(`${classroomConversationPath(classId, id)}/review`, input, { signal });
}

export function revokeEducationConversation(classId: string, id: string, signal?: AbortSignal) {
  return api.post<{ conversation: ClassroomConversationSummary }>(`${classroomConversationPath(classId, id)}/revoke`, {}, { signal });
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

export async function fetchMyEducationClasses(signal?: AbortSignal): Promise<{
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
  }>("/education/classes/me", { signal, cache: "no-store" });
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

export type StudentInvite = { invite: EducationClassInvite; code: string };

export function issueStudentInvites(classId: string, count: number, signal: AbortSignal) {
  return api.post<{ items: readonly StudentInvite[] }>(
    `/education/classes/${encodeURIComponent(classId)}/invites/students`, { count }, { signal },
  );
}

export function revokeClassInvite(classId: string, id: string, signal: AbortSignal) {
  return api.post<{ invite: EducationClassInvite }>(
    `/education/classes/${encodeURIComponent(classId)}/invites/${encodeURIComponent(id)}/revoke`, {}, { signal },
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

export interface EducationEnrollment {
  readonly institutionId: string;
  readonly students: number;
  readonly memberships: number;
  readonly recordedSeats: number;
}

export function fetchEducationEnrollment(institutionId: string, signal: AbortSignal) {
  return api.get<EducationEnrollment>(
    `/education/institutions/${encodeURIComponent(institutionId)}/enrollment`, { signal, cache: "no-store" },
  );
}

export function removeEducationStudent(member: EducationClassMember, signal: AbortSignal) {
  return api.post<{ member: EducationClassMember }>(
    `/education/classes/${encodeURIComponent(member.classId)}/members/${encodeURIComponent(member.id)}/remove`,
    { studentId: member.userId, joinedAt: member.joinedAt }, { signal },
  );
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
    learnerAgeAttested: boolean;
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

export async function requestEducationPortfolioExport(
  classId: string,
  input: {
    kind: EducationPortfolioExportKind;
    studentId?: string;
    assignmentIds?: readonly string[];
    fromWeek?: number;
    toWeek?: number;
  },
): Promise<{ export: EducationPortfolioExport }> {
  return api.post<{ export: EducationPortfolioExport }>(
    `/education/classes/${encodeURIComponent(classId)}/portfolio-exports`,
    input,
  );
}

export async function fetchEducationPortfolioExports(
  classId: string,
): Promise<{ items: readonly EducationPortfolioExport[] }> {
  return api.get<{ items: readonly EducationPortfolioExport[] }>(
    `/education/classes/${encodeURIComponent(classId)}/portfolio-exports`,
  );
}

export async function fetchEducationPortfolioExport(
  exportId: string,
): Promise<{ export: EducationPortfolioExport }> {
  return api.get<{ export: EducationPortfolioExport }>(
    `/education/portfolio-exports/${encodeURIComponent(exportId)}`,
  );
}

/** 서버 내보내기 ZIP 다운로드. review-delivery 다운로드와 같은 패턴이다. */
export async function downloadEducationPortfolioExport(
  exportId: string,
): Promise<{ fileName: string; blob: Blob }> {
  const response = await api.raw.get(
    apiPath(`/education/portfolio-exports/${encodeURIComponent(exportId)}/download`),
    { cache: "no-store", credentials: "include", retry: 0, timeout: false },
  );
  if (
    response.headers.get("content-type")?.split(";", 1)[0]?.trim() !==
    "application/zip"
  ) {
    throw new Error("포트폴리오 ZIP 응답을 확인하지 못했어요.");
  }
  const blob = await response.blob();
  if (blob.size <= 0 || blob.size > 20 * 1024 * 1024) {
    throw new Error("포트폴리오 ZIP 크기가 올바르지 않아요.");
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const fileName =
    /filename\*=UTF-8''([^;]+)/u.exec(disposition)?.[1] ??
    /filename="([^"]+)"/u.exec(disposition)?.[1] ??
    "toonstudio-portfolio.zip";
  return { fileName: decodeURIComponent(fileName), blob };
}

/** Blob을 파일로 내려받는다. admin-client의 downloadAdminFile과 같은 방식이다. */
export function saveEducationPortfolioFile(
  fileName: string,
  blob: Blob,
): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // 브라우저가 다운로드 탐색을 마칠 때까지 URL을 유지한다.
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
}

export interface EducationCanvasRubricMapping {
  readonly id: string;
  readonly institutionId: string;
  readonly canvasCourseId: string;
  readonly canvasAssignmentId: string;
  readonly axis: string;
  readonly criterionId: string;
  readonly pointsPossible: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export async function fetchEducationCanvasRubricMappings(
  institutionId: string,
  canvasCourseId: string,
  canvasAssignmentId: string,
): Promise<{ mappings: readonly EducationCanvasRubricMapping[] }> {
  const params = new URLSearchParams({ canvasCourseId, canvasAssignmentId });
  return api.get<{ mappings: readonly EducationCanvasRubricMapping[] }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/canvas-rubric-mappings?${params.toString()}`,
  );
}

export async function setEducationCanvasRubricMappings(
  institutionId: string,
  input: {
    canvasCourseId: string;
    canvasAssignmentId: string;
    mappings: readonly {
      axis: string;
      criterionId: string;
      pointsPossible?: number;
    }[];
  },
): Promise<{ mappings: readonly EducationCanvasRubricMapping[] }> {
  return api.post<{ mappings: readonly EducationCanvasRubricMapping[] }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/canvas-rubric-mappings`,
    input,
  );
}

export async function deleteEducationCanvasRubricMapping(
  institutionId: string,
  mappingId: string,
): Promise<{ deleted: boolean }> {
  return api.delete<{ deleted: boolean }>(
    `/education/institutions/${encodeURIComponent(institutionId)}/canvas-rubric-mappings/${encodeURIComponent(mappingId)}`,
  );
}
