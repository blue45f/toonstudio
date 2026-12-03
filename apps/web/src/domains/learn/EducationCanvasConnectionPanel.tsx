import { useEffect, useState, type FormEvent } from "react";

import {
  connectEducationCanvas,
  disableEducationCanvasConnection,
  fetchEducationCanvasConnection,
  type EducationCanvasConnection,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function errorMessage(
  cause: unknown,
  fallback: string,
): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/**
 * 기관의 Canvas LMS 연결 등록·해제 패널.
 *
 * 기관 소유자만 연다. Canvas 연결을 등록하면 강사가 채점한 피드백을
 * Canvas 과제 제출에 코멘트로 보낼 수 있다. API 토큰은 서버에서
 * AES-256-GCM으로 암호화해 저장하고, 조회 응답에는 토큰이 없다.
 */
export function EducationCanvasConnectionPanel({
  institutionId,
}: {
  readonly institutionId: string;
}) {
  const bt = useBilingual("EducationCanvasConnectionPanel");
  const [connection, setConnection] =
    useState<EducationCanvasConnection | null>(null);
  const [canvasBaseUrl, setCanvasBaseUrl] = useState("");
  const [canvasApiToken, setCanvasApiToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchEducationCanvasConnection(institutionId).then(
      ({ connection: found }) => {
        if (cancelled) return;
        setConnection(found);
        if (found) {
          setCanvasBaseUrl(found.canvasBaseUrl);
        }
      },
      (cause: unknown) => {
        if (!cancelled) {
          setError(
            errorMessage(
              cause,
              bt(
                "Canvas 연결을 불러오지 못했어요.",
                "Could not load the Canvas connection.",
              ),
            ),
          );
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [bt, institutionId]);

  async function handleConnectCanvas(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const { connection: saved } = await connectEducationCanvas(
        institutionId,
        { canvasBaseUrl, apiToken: canvasApiToken },
      );
      setConnection(saved);
      setCanvasApiToken("");
      setMessage(
        bt("Canvas 연결을 등록했어요.", "Canvas connection registered."),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "Canvas 연결을 등록하지 못했어요.",
            "Could not register the Canvas connection.",
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisableCanvas() {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const { connection: saved } =
        await disableEducationCanvasConnection(institutionId);
      setConnection(saved);
      setMessage(bt("Canvas 연결을 해제했어요.", "Canvas connection disabled."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "Canvas 연결을 해제하지 못했어요.",
            "Could not disable the Canvas connection.",
          ),
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="academy-education-canvas">
      <h4>{bt("Canvas LMS 연동", "Canvas LMS integration")}</h4>
      <p className="learn-small">
        {bt(
          "Canvas 연결을 등록하면 강사가 채점한 피드백을 Canvas 과제 제출에 코멘트로 보낼 수 있어요. API 토큰은 암호화해서 저장하고 화면에 다시 보이지 않아요.",
          "After registering a Canvas connection, instructors can send graded feedback as comments to Canvas assignment submissions. API tokens are stored encrypted and never shown again.",
        )}
      </p>
      {error && (
        <p className="learn-caution" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="learn-caution" role="status">
          {message}
        </p>
      )}
      {connection && (
        <p>
          {connection.canvasBaseUrl} ·{" "}
          {connection.status === "active"
            ? bt("연결됨", "Connected")
            : bt("해제됨", "Disabled")}
          {connection.status === "active" && (
            <span className="academy-assignment-top-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDisableCanvas()}
              >
                {bt("연결 해제", "Disconnect")}
              </button>
            </span>
          )}
        </p>
      )}
      <form className="academy-assignment-form" onSubmit={handleConnectCanvas}>
        <label htmlFor="academy-education-canvas-base-url">
          {bt("Canvas 주소", "Canvas URL")}
          <input
            id="academy-education-canvas-base-url"
            maxLength={200}
            required
            value={canvasBaseUrl}
            placeholder={bt(
              "예: https://school.instructure.com",
              "e.g. https://school.instructure.com",
            )}
            onChange={(event) => setCanvasBaseUrl(event.currentTarget.value)}
          />
        </label>
        <label htmlFor="academy-education-canvas-api-token">
          {bt("Canvas API 토큰", "Canvas API token")}
          <input
            id="academy-education-canvas-api-token"
            type="password"
            maxLength={1024}
            required
            value={canvasApiToken}
            placeholder={bt(
              "Canvas 관리자·개발자 키로 발급한 토큰",
              "Token issued with a Canvas admin or developer key",
            )}
            onChange={(event) => setCanvasApiToken(event.currentTarget.value)}
          />
        </label>
        <button
          type="submit"
          className={buttonClass({ variant: "solid" })}
          disabled={busy}
        >
          {connection
            ? bt("Canvas 연결 갱신", "Update Canvas connection")
            : bt("Canvas 연결 등록", "Register Canvas connection")}
        </button>
      </form>
    </div>
  );
}
