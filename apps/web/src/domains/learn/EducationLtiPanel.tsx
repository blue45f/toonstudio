import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  deleteEducationLtiPlatform,
  fetchEducationLtiPlatforms,
  registerEducationLtiPlatform,
  type EducationLtiPlatform,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/**
 * 기관의 LMS(LTI 1.3 플랫폼) 등록·관리 패널.
 *
 * 기관 소유자가 Canvas·Moodle 같은 LMS를 플랫폼으로 등록한다. 등록 뒤
 * LMS에 넣어줄 도구 주소(로그인·런치·JWKS)를 보여준다. 런치는
 * 플랫폼 JWKS로 서명을 검증하고, deployment_id가 등록된 것만 받는다.
 */
export function EducationLtiPanel({ institutionId }: { institutionId: string }) {
  const bt = useBilingual("EducationLtiPanel");
  const [platforms, setPlatforms] = useState<readonly EducationLtiPlatform[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [clientId, setClientId] = useState("");
  const [authLoginUrl, setAuthLoginUrl] = useState("");
  const [authTokenUrl, setAuthTokenUrl] = useState("");
  const [keySetUrl, setKeySetUrl] = useState("");
  const [deploymentId, setDeploymentId] = useState("");
  const [learnerAgeAttested, setLearnerAgeAttested] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { platforms: rows } = await fetchEducationLtiPlatforms(institutionId);
      setPlatforms(rows);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("LMS 플랫폼 목록을 불러오지 못했어요.", "Could not load LMS platforms."),
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [bt, institutionId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const { platform } = await registerEducationLtiPlatform(institutionId, {
        name,
        issuer,
        clientId,
        authLoginUrl,
        authTokenUrl,
        keySetUrl,
        deploymentId,
        learnerAgeAttested,
      });
      setPlatforms((current) => [platform, ...current]);
      setName("");
      setIssuer("");
      setClientId("");
      setAuthLoginUrl("");
      setAuthTokenUrl("");
      setKeySetUrl("");
      setDeploymentId("");
      setLearnerAgeAttested(false);
      setMessage(bt("LMS 플랫폼을 등록했어요.", "LMS platform registered."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("LMS 플랫폼을 등록하지 못했어요.", "Could not register the LMS platform."),
        ),
      );
    }
  }

  async function handleDelete(platformId: string) {
    setError(null);
    setMessage(null);
    setBusyId(platformId);
    try {
      await deleteEducationLtiPlatform(platformId);
      setPlatforms((current) => current.filter((row) => row.id !== platformId));
      setMessage(bt("LMS 플랫폼을 삭제했어요.", "LMS platform deleted."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("LMS 플랫폼을 삭제하지 못했어요.", "Could not delete the LMS platform."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="academy-education-licenses">
      <h4>{bt("LMS 연동 (LTI 1.3)", "LMS integration (LTI 1.3)")}</h4>
      <p className="learn-small">
        {bt(
          "Canvas·Moodle 같은 LMS 안에서 ToonStudio를 도구로 열 수 있게 해요. LMS 관리자에게 아래 도구 주소를 알려주고, LMS에서 발급한 플랫폼 정보를 등록하세요.",
          "Open ToonStudio as a tool inside an LMS like Canvas or Moodle. Share the tool URLs below with your LMS admin and register the platform details issued by the LMS.",
        )}
      </p>
      {error && (
        <p className="learn-caution" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="learn-small" role="status">
          {message}
        </p>
      )}
      <form className="academy-assignment-form" onSubmit={handleRegister}>
        <h5>{bt("LMS 플랫폼 등록", "Register an LMS platform")}</h5>
        <label htmlFor="academy-education-lti-name">
          {bt("플랫폼 이름", "Platform name")}
          <input
            id="academy-education-lti-name"
            maxLength={200}
            required
            value={name}
            placeholder={bt("예: 우리 대학 Canvas", "e.g. Our university Canvas")}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-issuer">
          {bt("발급자 (issuer)", "Issuer")}
          <input
            id="academy-education-lti-issuer"
            maxLength={2048}
            required
            value={issuer}
            placeholder="https://canvas.example.edu"
            onChange={(event) => setIssuer(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-client-id">
          {bt("클라이언트 ID", "Client ID")}
          <input
            id="academy-education-lti-client-id"
            maxLength={512}
            required
            value={clientId}
            onChange={(event) => setClientId(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-login-url">
          {bt("로그인 주소 (auth login URL)", "Login URL (auth login URL)")}
          <input
            id="academy-education-lti-login-url"
            maxLength={2048}
            required
            value={authLoginUrl}
            placeholder="https://canvas.example.edu/api/lti/authorize_redirect"
            onChange={(event) => setAuthLoginUrl(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-token-url">
          {bt("토큰 주소 (auth token URL)", "Token URL (auth token URL)")}
          <input
            id="academy-education-lti-token-url"
            maxLength={2048}
            required
            value={authTokenUrl}
            placeholder="https://canvas.example.edu/login/oauth2/token"
            onChange={(event) => setAuthTokenUrl(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-keyset-url">
          {bt("키 주소 (JWKS URL)", "Key set URL (JWKS URL)")}
          <input
            id="academy-education-lti-keyset-url"
            maxLength={2048}
            required
            value={keySetUrl}
            placeholder="https://canvas.example.edu/api/lti/security/jwks"
            onChange={(event) => setKeySetUrl(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-deployment-id">
          {bt("배포 ID (deployment ID)", "Deployment ID")}
          <input
            id="academy-education-lti-deployment-id"
            maxLength={512}
            required
            value={deploymentId}
            onChange={(event) => setDeploymentId(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-lti-age-attestation">
          <input
            id="academy-education-lti-age-attestation"
            type="checkbox"
            checked={learnerAgeAttested}
            onChange={(event) => setLearnerAgeAttested(event.currentTarget.checked)}
          />
          {bt(
            "이 LMS를 쓰는 학습자가 모두 만 14세 이상임을 기관이 확인해요. 확인이 없으면 런치로 새 계정을 만들지 않아요.",
            "The institution confirms every learner on this LMS is 14 or older. Without this, launches will not create new accounts.",
          )}
        </label>
        <button type="submit" className={buttonClass({ variant: "solid" })}>
          {bt("LMS 플랫폼 등록", "Register LMS platform")}
        </button>
      </form>

      {loading && <p className="learn-small">{bt("불러오는 중…", "Loading…")}</p>}
      {platforms.length === 0 && !loading && (
        <p className="learn-small">{bt("아직 등록된 LMS 플랫폼이 없어요.", "No LMS platforms registered yet.")}</p>
      )}
      <ul className="academy-education-submission-list">
        {platforms.map((platform) => (
          <li key={platform.id} className="academy-assignment-card">
            <div>
              <span>
                {platform.issuer}
                {platform.status !== "active" ? ` · ${bt("사용 중지", "Disabled")}` : ""}
              </span>
              <span className="academy-assignment-top-actions">
                <button
                  type="button"
                  disabled={busyId === platform.id}
                  onClick={() => void handleDelete(platform.id)}
                >
                  {bt("삭제", "Delete")}
                </button>
              </span>
            </div>
            <h5>{platform.name}</h5>
            <p>
              {bt("클라이언트 ID: ", "Client ID: ")}
              {platform.clientId} · {bt("배포 ID: ", "Deployment ID: ")}
              {platform.deploymentId}
            </p>
            <p>
              {platform.learnerAgeAttested
                ? bt("학습자 만 14세 이상 확인됨", "Learners confirmed 14 or older")
                : bt(
                    "학습자 연령 미확인 — 런치로 새 계정을 만들지 않아요",
                    "Learner age not confirmed — launches will not create new accounts",
                  )}
            </p>
            <p>
              {bt("LMS에 등록할 도구 주소", "Tool URLs to register in the LMS")}
            </p>
            <ul>
              <li>
                {bt("로그인: ", "Login: ")}
                <code>{platform.loginUrl}</code>
              </li>
              <li>
                {bt("런치: ", "Launch: ")}
                <code>{platform.launchUrl}</code>
              </li>
              <li>
                {bt("공개 키: ", "Public keys: ")}
                <code>{platform.jwksUrl}</code>
              </li>
              <li>
                {bt("리다이렉트: ", "Redirect: ")}
                <code>{platform.redirectUri}</code>
              </li>
            </ul>
            {!platform.toolBaseUrl && (
              <p className="learn-small">
                {bt(
                  "도구 주소가 상대 경로로 보여요. 운영 API 주소를 앞에 붙여 LMS에 등록하세요.",
                  "Tool URLs are shown as relative paths. Prefix the production API origin when registering them in the LMS.",
                )}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
