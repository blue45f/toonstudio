import { useEffect, useRef, useState } from "react";

import { adminFetch } from "../../../platform/http/admin-console-client";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "../../../shared/lib/i18n";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("AdminMembersPage", ko, en);

export function AdminMemberTestAccountBadge({ value }: { value: boolean | null | undefined }) {
  useBilingualI18nRevision();
  return (
    <span className="inline-flex rounded-full border border-line bg-raised px-2 py-0.5 text-xs text-fg-2">
      {value === true
        ? bi("테스트 계정 · 관리자 전용", "Test account · admins only")
        : value === false
          ? bi("일반 계정", "Regular account")
          : bi("계정 구분 확인 불가", "Classification unavailable")}
    </span>
  );
}

interface TestAccountEditorProps {
  actorId: string;
  targetId: string;
  targetName: string;
  value: boolean | null | undefined;
  canManage: boolean;
  onUpdated: (targetId: string, value: boolean) => void;
}

export function AdminMemberTestAccountPanel(props: TestAccountEditorProps) {
  return <TestAccountEditor key={`${props.targetId}:${String(props.value)}`} {...props} />;
}

function TestAccountEditor({ actorId, targetId, targetName, value, canManage, onUpdated }: TestAccountEditorProps) {
  useBilingualI18nRevision();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(false);
  const activeRef = useRef(true);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);
  const available = typeof value === "boolean";

  async function save() {
    if (!canManage || !available || !reason.trim() || !confirmed || pendingRef.current) return;
    pendingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await adminFetch<{ ok: boolean; id: string; isTestAccount: boolean }>(
        `/users/${encodeURIComponent(targetId)}/test-account`,
        actorId,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isTestAccount: !value, expectedIsTestAccount: value, reason: reason.trim() }),
        },
      );
      if (!activeRef.current) return;
      if (!result.ok || result.id !== targetId || result.isTestAccount !== !value) {
        throw new Error(bi("저장 결과를 확인하지 못했어요.", "Unable to confirm the saved result."));
      }
      onUpdated(targetId, result.isTestAccount);
    } catch (failure) {
      if (activeRef.current) setError(failure instanceof Error ? failure.message : bi("계정 구분을 저장하지 못했어요.", "Unable to save classification."));
    } finally {
      pendingRef.current = false;
      if (activeRef.current) setBusy(false);
    }
  }

  return (
    <section aria-label={bi("내부 테스트 계정 관리", "Internal test account management")} className="space-y-3 rounded-2xl border border-line bg-canvas/40 p-4">
      <h3 className="font-semibold text-fg">{bi("내부 품질 검증 계정", "Internal QA account")}</h3>
      <AdminMemberTestAccountBadge value={value} />
      <p className="text-xs leading-relaxed text-fg-3">
        {bi("이 구분은 관리자 화면에서만 표시돼요. 공개 프로필과 권한은 바뀌지 않아요.", "Visible only in admin views. Public profiles and permissions stay unchanged.")}
      </p>
      {!available && <p role="status" className="text-xs text-fg-3">{bi("API 배포·마이그레이션 상태를 확인해 주세요.", "Check the API deployment status.")}</p>}
      {canManage && available && (
        <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="space-y-3">
          <label className="block text-sm text-fg-2">
            {bi("변경 사유", "Reason for change")}
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required disabled={busy} className="mt-1 min-h-20 w-full rounded-xl border border-line bg-panel p-3 text-sm text-fg" placeholder={bi("검증 범위와 목적을 입력하세요.", "Describe the verification scope.")} />
          </label>
          <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={(e) => setConfirmed(e.target.checked)} />
            {formatI18nTemplate(bi("{name} 회원을 {kind} 계정으로 구분하고 감사 기록에 남겨요.", "Classify {name} as {kind} in the audit log."), { name: targetName, kind: value ? bi("일반", "regular") : bi("테스트", "test") })}
          </label>
          <button type="submit" disabled={busy || !confirmed || !reason.trim()} className="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent disabled:opacity-50">
            {busy ? bi("계정 구분 저장 중...", "Saving...") : value ? bi("일반 계정으로 변경", "Mark as regular account") : bi("테스트 계정으로 지정", "Mark as test account")}
          </button>
        </form>
      )}
      {!canManage && <p className="text-xs text-fg-3">{bi("계정 구분 변경은 관리자만 실행할 수 있어요.", "Only administrators can change this classification.")}</p>}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    </section>
  );
}
