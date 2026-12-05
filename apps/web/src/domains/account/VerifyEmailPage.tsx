import { AlertCircle, CheckCircle2, FileSpreadsheet, Loader2, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { api, apiPath } from "@/platform/api";

import { AuthSplitLayout } from "./AuthSplitLayout";

type Phase = "working" | "done" | "error";

export function sanitizeVerifyReturnPath(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (trimmed.startsWith("/auth/")) return null;
  return trimmed;
}

export function escapeVerifyCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 인증 토큰 원문은 포함하지 않고 완료 시각·상태·이동 경로만 기록한다. */
export function buildEmailVerificationReceiptCsv(
  verifiedAt: string,
  nextDestination: string,
): string {
  const rows: string[][] = [
    ["field", "value"],
    ["verifiedAt", verifiedAt],
    ["status", "verified"],
    ["nextDestination", nextDestination],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeVerifyCsvCell).join(",")).join("\r\n")}`;
}

function readError(payload: unknown, fallback: string): string {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return fallback;
  }
  const error = (payload as { error?: unknown }).error;
  return typeof error === "string" && error.trim() ? error : fallback;
}

export function VerifyEmailPage() {
  const t = useBilingual("VerifyEmailPage");
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const safeNext = sanitizeVerifyReturnPath(searchParams.get("next"));
  const signInHref = safeNext ? `/auth/login?next=${encodeURIComponent(safeNext)}` : "/auth/login";

  const [phase, setPhase] = useState<Phase>("working");
  const [verifiedAtIso, setVerifiedAtIso] = useState("");
  const [message, setMessage] = useState(() => t("이메일 주소를 확인하고 있어요.", "Verifying your email address."));
  const requestedTokenRef = useRef<string | null>(null);

  const runVerification = useCallback(
    (targetToken: string) => {
      if (!targetToken) {
        setPhase("error");
        setMessage(t("인증 링크가 올바르지 않아요.", "This verification link is not valid."));
        return;
      }
      setPhase("working");
      setMessage(t("이메일 주소를 확인하고 있어요.", "Verifying your email address."));

      void api
        .raw(apiPath("/auth/email/verify"), {
          method: "POST",
          throwHttpErrors: false,
          json: { token: targetToken },
        })
        .then(async (response) => {
          const payload = await response.json<unknown>().catch(() => null);
          if (!response.ok) {
            setPhase("error");
            setMessage(readError(payload, t("이메일 인증을 완료하지 못했어요.", "Could not complete email verification.")));
            return;
          }
          setVerifiedAtIso(new Date().toISOString());
          setPhase("done");
          setMessage(t("이메일 인증이 완료됐어요. 이제 로그인할 수 있어요.", "Your email is verified. You can now sign in."));
        })
        .catch(() => {
          setPhase("error");
          setMessage(t("인증 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not reach the verification server. Please try again later."));
        });
    },
    [t],
  );

  useEffect(() => {
    if (requestedTokenRef.current === token) return;
    requestedTokenRef.current = token;
    runVerification(token);
  }, [runVerification, token]);

  const handleExportReceiptCsv = () => {
    const nowIso = verifiedAtIso || new Date().toISOString();
    const csv = buildEmailVerificationReceiptCsv(nowIso, signInHref);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-email-verified-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <AuthSplitLayout>
      <span className="grid size-12 place-items-center rounded-xl border border-line bg-panel text-fg-2">
        {phase === "working" ? (
          <Loader2 className="size-6 animate-spin" aria-hidden />
        ) : phase === "done" ? (
          <CheckCircle2 className="size-6 text-good" aria-hidden />
        ) : (
          <AlertCircle className="size-6 text-bad" aria-hidden />
        )}
      </span>
      <h1 className="mt-5 font-display text-[1.65rem] font-bold leading-snug tracking-[-0.025em] text-fg">
        {t("이메일 주소 확인", "Verify your email")}
      </h1>
      <p
        className={`mt-3 text-sm leading-relaxed ${phase === "error" ? "text-bad" : "text-fg-2"}`}
        role={phase === "error" ? "alert" : "status"}
      >
        {message}
      </p>
      {phase === "error" && (
        <p className="mt-2 text-xs leading-relaxed text-fg-3">
          {t("링크가 만료됐거나 이미 사용됐다면, 로그인 화면에서 이메일 인증 메일을 다시 보낼 수 있어요.", "If the link expired or was already used, you can resend the verification email from the sign-in screen.")}
        </p>
      )}
      {phase !== "working" && (
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            to={signInHref}
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
          >
            {phase === "error"
              ? t("로그인 화면에서 다시 받기", "Resend from the sign-in screen")
              : t("로그인하러 가기", "Go to sign in")}
          </Link>
          {phase === "error" && token ? (
            <button
              type="button"
              data-testid="verify-email-retry"
              onClick={() => runVerification(token)}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            >
              <RotateCw className="size-4" aria-hidden />
              {t("인증 다시 시도", "Try again")}
            </button>
          ) : null}
          <Link
            to="/"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised"
          >
            {t("홈으로 이동", "Go home")}
          </Link>
          {phase === "done" ? (
            <button
              type="button"
              data-testid="verify-email-export-csv"
              onClick={handleExportReceiptCsv}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            >
              <FileSpreadsheet className="size-3.5" aria-hidden />
              {t("인증 확인서 CSV", "Verification receipt CSV")}
            </button>
          ) : null}
        </div>
      )}
    </AuthSplitLayout>
  );
}
