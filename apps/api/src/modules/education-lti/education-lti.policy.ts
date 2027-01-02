/**
 * 교육 LTI 1.3 순수 정책 함수.
 * 플랫폼 등록 입력 검증, LTI 역할→반 역할 매핑, AGS 점수 환산,
 * 딥 링킹 콘텐츠 항목 검증을 한 곳에 둔다.
 */

import { isPublicHttpsUrl } from "@toonstudio/contracts/public-https-url";

export interface LtiPlatformInput {
  readonly name: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly authLoginUrl: string;
  readonly authTokenUrl: string;
  readonly keySetUrl: string;
  readonly deploymentId: string;
  /** 기관이 학습자 전원이 만 14세 이상임을 확인했는지. 새 계정 자동 생성의 전제다. */
  readonly learnerAgeAttested: boolean;
}

const MAX_TEXT_LENGTH = 2_048;
const MAX_ID_LENGTH = 512;

export { isPublicHttpsUrl } from "@toonstudio/contracts/public-https-url";

function isHttpsUrl(value: unknown): value is string {
  return isPublicHttpsUrl(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function trimmedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length === 0 || text.length > maxLength) return null;
  return text;
}

/** 플랫폼 등록 입력을 검증한다. 틀리면 null이다. */
export function validateLtiPlatformInput(body: unknown): LtiPlatformInput | null {
  if (!isRecord(body)) return null;
  const name = trimmedText(body.name, 200);
  const issuer = trimmedText(body.issuer, MAX_TEXT_LENGTH);
  const clientId = trimmedText(body.clientId, MAX_ID_LENGTH);
  const deploymentId = trimmedText(body.deploymentId, MAX_ID_LENGTH);
  if (!name || !issuer || !clientId || !deploymentId) return null;
  if (!isHttpsUrl(issuer)) return null;
  if (!isHttpsUrl(body.authLoginUrl) || !isHttpsUrl(body.authTokenUrl) || !isHttpsUrl(body.keySetUrl)) return null;
  return {
    name,
    issuer,
    clientId,
    authLoginUrl: String(body.authLoginUrl).trim(),
    authTokenUrl: String(body.authTokenUrl).trim(),
    keySetUrl: String(body.keySetUrl).trim(),
    deploymentId,
    learnerAgeAttested: body.learnerAgeAttested === true,
  };
}

/**
 * LTI 역할을 반 역할로 바꾼다. 강사 역할이 하나라도 있으면 강사,
 * 학습자만 있으면 학생, 둘 다 없으면 null이다.
 * LTI 역할은 `http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor`
 * 같은 URI라 마지막 `#`/`/` 뒤 부분으로 판단한다.
 */
export function ltiRolesToClassRole(roles: readonly string[]): "instructor" | "student" | null {
  let hasLearner = false;
  for (const role of roles) {
    const tail = role.split(/[/#]/u).at(-1) ?? role;
    const normalized = tail.trim().toLowerCase();
    if (normalized === "instructor" || normalized === "teacher" || normalized === "contentdeveloper") {
      return "instructor";
    }
    if (normalized === "learner" || normalized === "student") hasLearner = true;
  }
  return hasLearner ? "student" : null;
}

/** 5축 루브릭 합계(5–25점)를 LMS lineitem 만점 기준으로 환산한다. */
export function computeAgsScoreGiven(totalScore: number, scoreMaximum: number): number | null {
  if (!Number.isFinite(totalScore) || totalScore < 5 || totalScore > 25) return null;
  if (!Number.isFinite(scoreMaximum) || scoreMaximum <= 0) return null;
  return Math.round((totalScore / 25) * scoreMaximum * 100) / 100;
}

export interface LtiDeepLinkContentItem {
  readonly type: "ltiResourceLink";
  readonly title: string;
  readonly url: string;
}

/** 딥 링킹 콘텐츠 항목 입력을 검증한다. 틀리면 null이다. */
export function validateDeepLinkContentItems(body: unknown): LtiDeepLinkContentItem[] | null {
  if (!Array.isArray(body) || body.length === 0 || body.length > 10) return null;
  const items: LtiDeepLinkContentItem[] = [];
  for (const entry of body) {
    if (!isRecord(entry)) return null;
    if (entry.type !== "ltiResourceLink") return null;
    const title = trimmedText(entry.title, 200);
    const url = trimmedText(entry.url, MAX_TEXT_LENGTH);
    if (!title || !url) return null;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:") return null;
    } catch {
      return null;
    }
    items.push({ type: "ltiResourceLink", title, url });
  }
  return items;
}

/** AGS 스코프가 점수 전송을 포함하는지 확인한다. */
export function hasAgsScoreScope(scope: readonly string[]): boolean {
  return scope.some(
    (entry) =>
      entry === "https://purl.imsglobal.org/spec/lti-ags/scope/score"
      || entry.endsWith("/scope/score"),
  );
}
