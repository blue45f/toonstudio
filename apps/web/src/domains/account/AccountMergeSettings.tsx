import {
  AlertTriangle,
  CheckCircle2,
  Combine,
  Copy,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";

import { api, apiPath } from "@/platform/api";
import { useT } from "@/shared/lib/i18n";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";

import { ensureCollaborationAccountStatusI18n } from "../collaboration/public/collaboration-account-status-i18n";
import { formatNumber } from "@/shared/lib/format";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("account-merge", ko, en);

ensureCollaborationAccountStatusI18n();

type MergeProfilePreview = {
  name: string | null;
  image: string | null;
  avatar: string | null;
  bio: string | null;
};

type MergePreview = {
  source: {
    name: string | null;
    email: string | null;
    providers: string[];
    profile: MergeProfilePreview;
  };
  target: {
    name: string | null;
    email: string | null;
    providers: string[];
    profile: MergeProfilePreview;
  };
  affectedRecordCount: number;
  deduplicatedRecordCount: number;
  expiresAt: string;
  warnings: string[];
};

type ProfilePreference = "target" | "source";

function responseError(payload: unknown, fallback: string): string {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return fallback;
  }
  const error = (payload as { error?: unknown }).error;
  return typeof error === "string" && error.trim() ? error : fallback;
}

function providerLabel(provider: string): string {
  if (provider === "google") return "Google";
  if (provider === "apple") return "Apple";
  if (provider === "kakao") return bi("카카오", "Kakao");
  if (provider === "naver") return bi("네이버", "Naver");
  if (provider === "github") return "GitHub";
  return provider;
}

export function AccountMergeSettings({ userId }: { userId: string | null }) {
  const t = useT();
  const [issuedCode, setIssuedCode] = useState("");
  const [mergeCode, setMergeCode] = useState("");
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [busy, setBusy] = useState<"issue" | "preview" | "confirm" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [profilePreference, setProfilePreference] = useState<ProfilePreference>("target");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const clearFeedback = () => {
    setMessage("");
    setError("");
  };

  const issueCode = async () => {
    clearFeedback();
    setBusy("issue");
    try {
      const response = await api.raw(apiPath("/auth/account-merge/code"), {
        method: "POST",
        cache: "no-store",
        throwHttpErrors: false,
      });
      const payload = await response.json<{
        token?: unknown;
        expiresAt?: unknown;
        error?: unknown;
      } | null>().catch(() => null);
      if (!response.ok || typeof payload?.token !== "string") {
        setError(responseError(payload, t("account.merge.codeCreateFailed", "계정 통합 코드를 만들지 못했어요.")));
        return;
      }
      setIssuedCode(payload.token);
      setMessage(bi("10분 동안 사용할 수 있는 통합 코드를 만들었어요. 코드를 복사한 뒤 주 계정으로 로그인해 주세요.", "Created a merge code valid for 10 minutes. Copy it, then sign in with your primary account."));
    } catch {
      setError(t("account.merge.serverUnavailable", "계정 통합 서버에 접속하지 못했어요."));
    } finally {
      setBusy(null);
    }
  };

  const copyCode = async () => {
    if (!issuedCode) return;
    try {
      await navigator.clipboard.writeText(issuedCode);
      setMessage(bi("통합 코드를 복사했어요.", "Merge code copied."));
    } catch {
      setMessage(bi("코드를 선택해서 직접 복사해 주세요.", "Select the code and copy it manually."));
    }
  };

  const loadPreview = async () => {
    const token = mergeCode.trim();
    if (!token) {
      setError(t("account.merge.codeRequired", "보조 계정에서 만든 통합 코드를 입력해 주세요."));
      return;
    }
    clearFeedback();
    setPreview(null);
    setConfirming(false);
    setBusy("preview");
    try {
      const response = await api.raw(apiPath("/auth/account-merge/preview"), {
        method: "POST",
        cache: "no-store",
        throwHttpErrors: false,
        json: { token },
      });
      const payload = await response.json<(MergePreview & { error?: unknown }) | null>().catch(() => null);
      if (!response.ok || !payload?.source || !payload.target) {
        setError(responseError(payload, t("account.merge.previewFailed", "통합할 계정을 확인하지 못했어요.")));
        return;
      }
      setPreview(payload);
      setProfilePreference("target");
      setMessage(bi("양쪽 계정 확인이 완료됐어요. 남길 프로필과 이전 내용을 확인해 주세요.", "Both accounts verified. Check the profile to keep and what will move."));
    } catch {
      setError(t("account.merge.serverUnavailable", "계정 통합 서버에 접속하지 못했어요."));
    } finally {
      setBusy(null);
    }
  };

  const confirmMerge = async () => {
    if (!preview) return;
    if (!confirming) {
      setConfirming(true);
      setMessage(bi("한 번 더 누르면 계정 통합을 실행해요.", "Press once more to run the merge."));
      return;
    }
    clearFeedback();
    setBusy("confirm");
    try {
      const response = await api.raw(apiPath("/auth/account-merge/confirm"), {
        method: "POST",
        cache: "no-store",
        throwHttpErrors: false,
        json: {
          token: mergeCode.trim(),
          profilePreference,
        },
      });
      const payload = await response.json<{
        transferredRecordCount?: unknown;
        deduplicatedRecordCount?: unknown;
        consolidatedQuotaRecordCount?: unknown;
        error?: unknown;
      } | null>().catch(() => null);
      if (!response.ok) {
        setConfirming(false);
        setError(responseError(payload, t("account.merge.mergeFailed", "계정을 통합하지 못했어요.")));
        return;
      }
      const count = typeof payload?.transferredRecordCount === "number"
        ? payload.transferredRecordCount
        : preview.affectedRecordCount;
      const deduplicated = typeof payload?.deduplicatedRecordCount === "number"
        ? payload.deduplicatedRecordCount
        : preview.deduplicatedRecordCount;
      setMessage(
        bi(`계정 통합을 완료했어요. ${formatNumber(count)}개 데이터를 이전하고 ${formatNumber(deduplicated)}개 중복 관계를 정리했어요.`, `Merge complete. Moved ${formatNumber(count)} records and merged ${formatNumber(deduplicated)} duplicate links.`),
      );
      globalThis.setTimeout(() => {
        globalThis.location.assign("/settings#account-security");
      }, 700);
    } catch {
      setConfirming(false);
      setError(t("account.merge.serverUnavailable", "계정 통합 서버에 접속하지 못했어요."));
    } finally {
      setBusy(null);
    }
  };

  if (!userId) return null;

  return (
    <div className="space-y-4 border-t border-line/60 py-5">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          <Combine size={16} aria-hidden />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-fg">{bi("중복 계정 통합", "Merge duplicate accounts")}</h3>
          <p className="mt-0.5 text-[0.78rem] leading-relaxed text-fg-2">
{bi("없앨 보조 계정에서 통합 코드를 만든 뒤, 유지할 주 계정으로 다시 로그인해서 코드를 입력하세요. 이메일이 같다는 이유만으로 자동 통합하지 않아요.", "Create a merge code in the secondary account you will retire, then sign in with the primary account to keep and enter the code. Accounts are never merged just because the email matches.")}
          </p>
        </div>
      </div>

      {error && (
        <p className="rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-xs text-bad" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="rounded-lg border border-good/30 bg-good/5 px-3 py-2 text-xs text-good" role="status">
          {message}
        </p>
      )}

      <div className="rounded-xl border border-line bg-card/50 p-4">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-fg">{bi("1. 보조 계정에서 코드 만들기", "1. Create a code in the secondary account")}</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-3">
              {bi("코드는 10분 뒤 만료되고 한 번만 쓸 수 있어요. 비밀번호 로그인 계정은 보안을 위해 주 계정으로만 사용할 수 있어요.", "The code expires in 10 minutes and works once. For security, a password account can only be the primary account.")}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => { void issueCode(); }}
                className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50"
              >
                {busy === "issue" && <Loader2 size={14} className="animate-spin" aria-hidden />}
                {bi("통합 코드 만들기", "Create merge code")}
              </button>
              {issuedCode && (
                <button
                  type="button"
                  onClick={() => { void copyCode(); }}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent"
                >
                  <Copy size={14} aria-hidden /> {bi("코드 복사", "Copy code")}
                </button>
              )}
            </div>
            {issuedCode && (
              <code className="mt-3 block overflow-x-auto rounded-lg bg-raised px-3 py-2 text-xs text-fg">
                {issuedCode}
              </code>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-card/50 p-4">
        <p className="text-sm font-semibold text-fg">{bi("2. 주 계정에서 코드 확인", "2. Verify the code in the primary account")}</p>
        <p className="mt-1 text-xs leading-relaxed text-fg-3">
          {bi("유지할 계정으로 로그인한 상태에서 보조 계정의 코드를 붙여 넣으세요.", "While signed in with the account to keep, paste the secondary account code.")}
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            value={mergeCode}
            onChange={(event) => {
              setMergeCode(event.target.value);
              setPreview(null);
              setConfirming(false);
            }}
            autoComplete="off"
            spellCheck={false}
            placeholder={bi("통합 코드", "Merge code")}
            aria-label={bi("계정 통합 코드", "Account merge code")}
            className="h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-sm text-fg outline-none focus:border-accent/60 focus-visible:ring-2 focus-visible:ring-accent/30"
          />
          <button
            type="button"
            disabled={busy !== null || !mergeCode.trim()}
            onClick={() => { void loadPreview(); }}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-50"
          >
            {busy === "preview" && <Loader2 size={14} className="animate-spin" aria-hidden />}
            {bi("통합 내용 확인", "Review merge")}
          </button>
        </div>
      </div>

      {preview && (
        <div className="rounded-xl border border-accent/30 bg-accent-soft/20 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-card/70 p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-fg-3">{bi("보조 계정 · 통합 후 비활성", "Secondary · deactivated after merge")}</p>
              <p className="mt-1 text-sm font-semibold text-fg">{preview.source.name ?? bi("이름 없음", "No name")}</p>
              <p className="mt-0.5 text-xs text-fg-3">{preview.source.email ?? bi("연락 이메일 없음", "No contact email")}</p>
              <p className="mt-2 text-xs text-fg-2">
                {preview.source.providers.map(providerLabel).join(" · ") || bi("소셜 로그인 없음", "No social login")}
              </p>
            </div>
            <div className="rounded-lg border border-good/30 bg-good/5 p-3">
              <p className="text-xs font-bold uppercase tracking-wide text-good">{bi("주 계정 · 유지", "Primary · kept")}</p>
              <p className="mt-1 text-sm font-semibold text-fg">{preview.target.name ?? bi("이름 없음", "No name")}</p>
              <p className="mt-0.5 text-xs text-fg-3">{preview.target.email ?? bi("연락 이메일 없음", "No contact email")}</p>
              <p className="mt-2 text-xs text-fg-2">
                {preview.target.providers.map(providerLabel).join(" · ") || bi("이메일/비밀번호", "Email/password")}
              </p>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-lg border border-line bg-card/60 px-3 py-2 text-xs text-fg-2">
            <CheckCircle2 size={14} className="shrink-0 text-good" aria-hidden />
            {bi(`약 ${formatNumber(preview.affectedRecordCount)}개 사용자 연결 데이터가 주 계정으로 이전 대상이에요.`, `About ${formatNumber(preview.affectedRecordCount)} linked records will move to the primary account.`)}
          </div>

          {preview.deduplicatedRecordCount > 0 && (
            <div className="mt-2 rounded-lg border border-good/30 bg-good/5 px-3 py-2 text-xs text-good">
              {bi(`좋아요·북마크·팔로우 등 ${formatNumber(preview.deduplicatedRecordCount)}개 중복 관계는 하나로 정리돼요.`, `${formatNumber(preview.deduplicatedRecordCount)} duplicate links (likes, bookmarks, follows) will be merged into one.`)}
            </div>
          )}

          <fieldset className="mt-4 rounded-xl border border-line bg-card/60 p-3">
            <legend className="px-1 text-xs font-semibold text-fg">{bi("통합 후 사용할 프로필", "Profile to use after merging")}</legend>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-fg-3">
              {bi("연락 이메일과 로그인 계정은 항상 현재 주 계정을 유지하고, 이름·아바타·소개·창작자 역할 프로필만 선택한 쪽을 사용해요.", "Contact email and sign-in always stay with the current primary account; only the name, avatar, bio and creator profile come from the side you pick.")}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["target", "source"] as const).map((preference) => {
                const account = preference === "target" ? preview.target : preview.source;
                const selected = profilePreference === preference;
                return (
                  <label
                    key={preference}
                    className={
                      selected
                        ? "cursor-pointer rounded-lg border border-accent bg-accent-soft/30 p-3"
                        : "cursor-pointer rounded-lg border border-line bg-panel/60 p-3 hover:bg-raised"
                    }
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="account-merge-profile"
                        value={preference}
                        checked={selected}
                        onChange={() => setProfilePreference(preference)}
                        className="accent-[var(--color-accent)]"
                      />
                      <span className="text-xs font-semibold text-fg">
                        {preference === "target" ? bi("현재 계정 프로필 유지", "Keep current profile") : bi("보조 계정 프로필 사용", "Use secondary profile")}
                      </span>
                    </span>
                    <span className="mt-2 block text-sm font-medium text-fg">
                      {account.profile.name ?? account.name ?? bi("이름 없음", "No name")}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-fg-3">
                      {account.profile.bio?.trim() || bi("소개 없음", "No bio")}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-fg-3">
            {preview.warnings.map((warning) => (
              <li key={warning} className="flex gap-2">
                <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warn" aria-hidden />
                <span>{warning}</span>
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => { void confirmMerge(); }}
              className={
                confirming
                  ? "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-bad px-4 text-xs font-semibold text-on-accent disabled:opacity-50"
                  : "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-accent px-4 text-xs font-semibold text-on-accent disabled:opacity-50"
              }
            >
              {busy === "confirm" && <Loader2 size={14} className="animate-spin" aria-hidden />}
              {confirming ? bi("정말 계정 통합하기", "Yes, merge accounts") : bi("계정 통합", "Merge accounts")}
            </button>
            {confirming && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  setConfirming(false);
                  setMessage("");
                }}
                className="min-h-11 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2"
              >
                {bi("취소", "Cancel")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
