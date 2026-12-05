import { AlertCircle, Check, CheckCircle2, Circle, Eye, EyeOff, FileSpreadsheet, KeyRound, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { api, apiPath } from "@/platform/api";

import { AuthSplitLayout } from "./AuthSplitLayout";

// 확인 API는 사용할 수 없는 토큰을 이 400 오류 문구로 구분한다.
const UNUSABLE_RESET_LINK_ERROR = "만료되었거나 이미 사용된 비밀번호 재설정 링크예요.";

export type PassphraseStrengthLevel = "empty" | "short" | "good" | "strong";

export function evaluatePassphraseStrength(password: string): {
  readonly level: PassphraseStrengthLevel;
  readonly charCount: number;
  readonly varietyCount: number;
} {
  const chars = Array.from(password);
  const charCount = chars.length;
  if (charCount === 0) return { level: "empty", charCount: 0, varietyCount: 0 };
  let varietyCount = 0;
  if (/[a-z]/.test(password)) varietyCount += 1;
  if (/[A-Z]/.test(password)) varietyCount += 1;
  if (/\d/.test(password)) varietyCount += 1;
  if (/[^A-Za-z0-9]/.test(password)) varietyCount += 1;
  if (charCount < 15) return { level: "short", charCount, varietyCount };
  if (charCount >= 20 && varietyCount >= 3) return { level: "strong", charCount, varietyCount };
  return { level: "good", charCount, varietyCount };
}

export function escapeResetReceiptCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 비밀번호나 토큰 원문은 절대 포함하지 않고 보안 변경 증빙 메타데이터만 내보낸다. */
export function buildPasswordResetReceiptCsv(completedAt: string, note = "all-other-sessions-revoked"): string {
  const rows: string[][] = [
    ["field", "value"],
    ["completedAt", completedAt],
    ["minimumLengthPolicy", "15"],
    ["sessionRevocationScope", "all-other-devices"],
    ["auditNote", note],
  ];
  return `\uFEFF${rows.map((cols) => cols.map(escapeResetReceiptCsvCell).join(",")).join("\r\n")}`;
}

function readError(payload: unknown, fallback: string): string {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return fallback;
  }
  const error = (payload as { error?: unknown }).error;
  return typeof error === "string" && error.trim() ? error : fallback;
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  return <ResetPasswordForm key={token} token={token} />;
}

function ResetPasswordForm({ token }: { readonly token: string }) {
  const t = useBilingual("ResetPasswordPage");
  const invalidLinkMessage = t("재설정 링크가 올바르지 않아요.", "This password reset link is not valid.");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [completedAtIso, setCompletedAtIso] = useState("");
  const [linkRejected, setLinkRejected] = useState(false);
  const [error, setError] = useState(token ? "" : invalidLinkMessage);
  const recoveryLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (linkRejected) recoveryLink.current?.focus();
  }, [linkRejected]);

  const strength = evaluatePassphraseStrength(password);
  const lengthOk = strength.charCount >= 15;
  const matchOk = confirmPassword.length > 0 && password === confirmPassword;

  const handleCapsLockCheck = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (typeof event.getModifierState === "function") {
      setCapsLockOn(event.getModifierState("CapsLock"));
    }
  };

  const handleExportReceiptCsv = () => {
    const timestamp = completedAtIso || new Date().toISOString();
    const csv = buildPasswordResetReceiptCsv(timestamp);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-password-reset-receipt-${timestamp.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || linkRejected) return;
    setError("");
    if (!token) {
      setError(invalidLinkMessage);
      return;
    }
    if (Array.from(password).length < 15) {
      setError(t("새 비밀번호는 15자 이상이어야 해요.", "Your new password must be at least 15 characters."));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("새 비밀번호가 서로 일치하지 않아요.", "The new passwords do not match."));
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.raw(apiPath("/auth/password/reset/confirm"), {
        method: "POST",
        throwHttpErrors: false,
        json: { token, password },
      });
      const payload = await response.json<unknown>().catch(() => null);
      if (!response.ok) {
        const message = readError(payload, t("비밀번호를 재설정하지 못했어요.", "Could not reset your password."));
        if (response.status === 400 && message === UNUSABLE_RESET_LINK_ERROR) {
          setPassword("");
          setConfirmPassword("");
          setLinkRejected(true);
        } else {
          setError(message);
        }
        return;
      }
      setPassword("");
      setConfirmPassword("");
      setCompletedAtIso(new Date().toISOString());
      setComplete(true);
    } catch {
      setError(t("재설정 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", "Could not reach the reset server. Please try again later."));
    } finally {
      setSubmitting(false);
    }
  };

  const strengthLabel =
    strength.level === "strong"
      ? t("매우 안전함 (20자 이상·다양한 문자 조합)", "Strong (20+ chars & diverse character types)")
      : strength.level === "good"
        ? t("사용 가능 (15자 이상 충족)", "Good (meets 15+ character policy)")
        : strength.level === "short"
          ? t(`현재 ${strength.charCount}자 · 15자 이상 입력해 주세요`, `${strength.charCount} chars · enter at least 15 characters`)
          : "";

  return (
    <AuthSplitLayout>
      <span className="grid size-12 place-items-center rounded-xl border border-line bg-panel text-fg-2">
        {complete ? (
          <CheckCircle2 className="size-6 text-good" aria-hidden />
        ) : (
          <KeyRound className="size-6" aria-hidden />
        )}
      </span>
      <h1 className="mt-5 font-display text-[1.65rem] font-bold leading-snug tracking-[-0.025em] text-fg">
        {t("비밀번호 재설정", "Reset your password")}
      </h1>
      {complete ? (
        <div className="mt-4">
          <p className="text-sm leading-relaxed text-fg-2" role="status">
            {t("새 비밀번호로 변경했어요. 보안을 위해 기존 기기에서는 모두 로그아웃됐어요.", "Your password has been changed. For security, all other devices have been signed out.")}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Link
              to="/auth/login"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
            >
              {t("로그인하러 가기", "Go to sign in")}
            </Link>
            <Link
              to="/"
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised"
            >
              {t("홈으로 가기", "Go home")}
            </Link>
            <button
              type="button"
              data-testid="reset-export-receipt-csv"
              onClick={handleExportReceiptCsv}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg"
            >
              <FileSpreadsheet className="size-3.5" aria-hidden />
              {t("변경 확인서 CSV", "Security receipt CSV")}
            </button>
          </div>
        </div>
      ) : linkRejected ? (
        <div className="mt-4 space-y-3">
          <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-sm leading-relaxed text-bad">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t("만료되었거나 이미 사용된 비밀번호 재설정 링크예요.", "This password reset link has expired or has already been used.")}
          </p>
          <p className="text-sm leading-relaxed text-fg-2">
            {t("로그인 화면에서 이메일을 입력하고 ‘비밀번호를 잊으셨나요?’를 선택해 주세요.", "Enter your email on the sign-in screen and choose ‘Forgot your password?’")}
          </p>
          <Link
            ref={recoveryLink}
            to="/auth/login"
            replace
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {t("새 재설정 링크 요청하기", "Request a new reset link")}
          </Link>
        </div>
      ) : (
        <form className="mt-4 space-y-3" onSubmit={submit}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm leading-relaxed text-fg-2">
              {t("다른 곳에서 사용하지 않는 15자 이상의 긴 문구를 권장해요.", "We recommend a long phrase of 15+ characters that you don't use anywhere else.")}
            </p>
            <button
              type="button"
              data-testid="reset-toggle-password-visibility"
              aria-pressed={showPassword}
              disabled={!token || submitting}
              onClick={() => setShowPassword((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-45"
            >
              {showPassword ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
              {showPassword ? t("문구 숨기기", "Hide text") : t("문구 보기", "Show text")}
            </button>
          </div>
          <div>
            <label htmlFor="reset-new-password" className="mb-1 block text-xs font-semibold text-fg-2">
              {t("새 비밀번호", "New password")}
            </label>
            <input
              id="reset-new-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={handleCapsLockCheck}
              onKeyUp={handleCapsLockCheck}
              minLength={15}
              maxLength={128}
              disabled={!token || submitting}
              aria-describedby="reset-password-rules"
              className="h-12 min-h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm text-fg outline-none transition-[border-color,box-shadow] focus:border-accent/70 focus:ring-2 focus:ring-accent/15"
            />
          </div>
          <div>
            <label htmlFor="reset-confirm-password" className="mb-1 block text-xs font-semibold text-fg-2">
              {t("새 비밀번호 확인", "Confirm new password")}
            </label>
            <input
              id="reset-confirm-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              onKeyDown={handleCapsLockCheck}
              onKeyUp={handleCapsLockCheck}
              minLength={15}
              maxLength={128}
              disabled={!token || submitting}
              aria-describedby="reset-password-rules"
              className="h-12 min-h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-sm text-fg outline-none transition-[border-color,box-shadow] focus:border-accent/70 focus:ring-2 focus:ring-accent/15"
            />
          </div>
          {strength.level !== "empty" ? (
            <p
              data-testid="reset-password-strength"
              data-strength={strength.level}
              className={`text-xs font-medium ${
                strength.level === "strong" || strength.level === "good" ? "text-good" : "text-fg-3"
              }`}
            >
              {strengthLabel}
            </p>
          ) : null}
          {capsLockOn ? (
            <p data-testid="reset-capslock-warning" className="text-xs font-medium text-warn">
              {t("Caps Lock이 켜져 있어요. 대소문자를 확인해 주세요.", "Caps Lock is on. Please check uppercase and lowercase letters.")}
            </p>
          ) : null}
          <ul id="reset-password-rules" className="space-y-1.5 text-xs leading-relaxed">
            <li className={`flex items-center gap-1.5 ${lengthOk ? "font-semibold text-good" : "text-fg-3"}`}>
              {lengthOk ? <Check size={14} aria-hidden /> : <Circle size={14} aria-hidden />}
              {t("15자 이상", "At least 15 characters")}
            </li>
            <li className={`flex items-center gap-1.5 ${matchOk ? "font-semibold text-good" : "text-fg-3"}`}>
              {matchOk ? <Check size={14} aria-hidden /> : <Circle size={14} aria-hidden />}
              {t("두 비밀번호 일치", "Both passwords match")}
            </li>
          </ul>
          {error && (
            <p
              className="flex items-start gap-1.5 rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-xs leading-relaxed text-bad"
              role="alert"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!token || submitting}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {submitting ? t("변경 중…", "Changing…") : t("새 비밀번호로 변경", "Change to the new password")}
          </button>
          <p className="text-xs leading-relaxed text-fg-3">
            {t("링크가 작동하지 않나요? 로그인 화면에서 비밀번호 재설정 옵션을 확인해 주세요.", "Link not working? Check the password reset options on the sign-in screen.")}
            {" "}
            <Link to="/auth/login" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
              {t("로그인 화면으로", "To the sign-in screen")}
            </Link>
          </p>
        </form>
      )}
    </AuthSplitLayout>
  );
}
