/**
 * 개발자 API 베타 키 카드 — 서버 발급 키의 상태·목록·발급·폐기를 연결한다.
 *
 * 운영자 활성화 전에는 상태만 보여주고 발급 폼을 열지 않는다. 발급된 원문
 * 키는 응답에서 한 번만 보여주며 화면 상태 밖으로 저장하지 않는다.
 * 발급·폐기는 서버가 최근 본인 인증(step-up)을 요구한다.
 */
import type { DeveloperApiScope } from "@toonstudio/contracts/developer-api";
import { KeyRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  fetchDeveloperApiKeys,
  fetchDeveloperApiStatus,
  issueDeveloperApiKey,
  revokeDeveloperApiKey,
  type DeveloperApiKeySummary,
  type DeveloperApiStatus,
} from "./developer-api-key-client";

const INPUT =
  "min-h-11 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent";
const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function DeveloperApiKeyCard() {
  const bt = useBilingual("DeveloperApiKeyCard");
  const [status, setStatus] = useState<DeveloperApiStatus | null>(null);
  const [keys, setKeys] = useState<readonly DeveloperApiKeySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<readonly DeveloperApiScope[]>([]);
  const [expiresInDays, setExpiresInDays] = useState("90");
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    setError(null);
    try {
      const nextStatus = await fetchDeveloperApiStatus();
      if (requestSequence.current !== sequence) return;
      setStatus(nextStatus);
      if (nextStatus.enabled) {
        const nextKeys = await fetchDeveloperApiKeys();
        if (requestSequence.current === sequence) setKeys(nextKeys);
      }
    } catch {
      if (requestSequence.current === sequence) {
        setError(bt("개발자 API 상태를 불러오지 못했어요.", "Could not load developer API status."));
      }
    } finally {
      if (requestSequence.current === sequence) setLoading(false);
    }
  }, [bt]);

  useEffect(() => {
    void refresh();
    return () => {
      requestSequence.current += 1;
    };
  }, [refresh]);

  const expiryDays = Number(expiresInDays);
  const issueReady =
    name.trim().length > 0
    && selectedScopes.length > 0
    && Number.isSafeInteger(expiryDays)
    && expiryDays >= 1
    && expiryDays <= 90;

  async function handleIssue() {
    if (!issueReady) return;
    setBusy(true);
    setError(null);
    setIssuedKey(null);
    try {
      const issued = await issueDeveloperApiKey({
        name: name.trim(),
        scopes: selectedScopes,
        expiresInDays: expiryDays,
      });
      setIssuedKey(issued.apiKey);
      setKeys((current) => [issued.key, ...current]);
      setName("");
      setSelectedScopes([]);
    } catch {
      setError(
        bt(
          "키를 발급하지 못했어요. 최근 본인 인증이 필요할 수 있어요. 다시 로그인한 뒤 시도해 주세요.",
          "Could not issue the key. Recent re-authentication may be required; sign in again and retry.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(keyId: string) {
    setBusy(true);
    setError(null);
    try {
      const revoked = await revokeDeveloperApiKey(keyId);
      setKeys((current) => current.map((key) => (key.id === revoked.id ? revoked : key)));
    } catch {
      setError(
        bt(
          "키를 폐기하지 못했어요. 최근 본인 인증이 필요할 수 있어요.",
          "Could not revoke the key. Recent re-authentication may be required.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="rounded-2xl border border-line bg-card p-5"
      aria-label={bt("개발자 API 베타 키", "Developer API beta keys")}
    >
      <h2 className="flex items-center gap-2 text-base font-bold text-fg">
        <KeyRound size={18} aria-hidden />
        {bt("개발자 API 키 (베타)", "Developer API keys (beta)")}
      </h2>
      <p className="mt-2 text-sm leading-6 text-fg-2 [word-break:keep-all]">
        {bt(
          "읽기 전용 권한 범위만 발급해요. 쓰기·유료 호출은 아직 열리지 않았어요.",
          "Only read-only scopes are issued. Write and paid calls are not open yet.",
        )}
      </p>

      {loading ? (
        <p role="status" className="mt-3 text-sm text-fg-2">
          {bt("개발자 API 상태를 불러오는 중이에요…", "Loading developer API status…")}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-fg [word-break:keep-all]">
          {error}
        </p>
      ) : null}

      {status && !status.enabled ? (
        <p className="mt-3 text-sm text-fg-2 [word-break:keep-all]">
          {bt(
            "운영자 활성화가 필요한 단계라 아직 키를 발급할 수 없어요.",
            "Operator activation is still required, so keys cannot be issued yet.",
          )}
        </p>
      ) : null}

      {status?.enabled ? (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-fg-2">
            {bt(
              `한도: 분당 ${status.limits.perMinute}회 · 하루 ${status.limits.perDay}회 · 활성 키 최대 5개 · 만료 최대 90일`,
              `Limits: ${status.limits.perMinute}/min · ${status.limits.perDay}/day · up to 5 active keys · up to 90 days`,
            )}
          </p>

          {issuedKey ? (
            <div role="status" className="rounded-xl border border-line bg-canvas px-3 py-3">
              <p className="text-sm font-bold text-fg">
                {bt("발급된 키예요. 지금만 보여요.", "Your new key. It is shown only now.")}
              </p>
              <code className="mt-2 block break-all rounded-lg border border-line bg-panel px-3 py-2 text-xs text-fg">
                {issuedKey}
              </code>
              <button type="button" className={`${BUTTON} mt-2`} onClick={() => setIssuedKey(null)}>
                {bt("확인했어요, 숨기기", "Copied, hide it")}
              </button>
            </div>
          ) : null}

          <form
            className="space-y-3"
            aria-label={bt("개발자 API 키 발급", "Issue a developer API key")}
            onSubmit={(event) => {
              event.preventDefault();
              void handleIssue();
            }}
          >
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-fg-2">
                {bt("키 이름", "Key name")}
                <input
                  className={`${INPUT} mt-1 block w-56`}
                  value={name}
                  maxLength={80}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="text-xs text-fg-2">
                {bt("만료(일, 최대 90)", "Expiry (days, max 90)")}
                <input
                  className={`${INPUT} mt-1 block w-32`}
                  inputMode="numeric"
                  value={expiresInDays}
                  onChange={(event) => setExpiresInDays(event.target.value)}
                />
              </label>
            </div>
            <fieldset>
              <legend className="text-xs text-fg-2">{bt("읽기 전용 권한 범위", "Read-only scopes")}</legend>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {status.issuableScopes.map((scope) => {
                  const selected = selectedScopes.includes(scope);
                  return (
                    <button
                      key={scope}
                      type="button"
                      className={BUTTON}
                      aria-pressed={selected}
                      onClick={() =>
                        setSelectedScopes((current) =>
                          selected
                            ? current.filter((entry) => entry !== scope)
                            : [...current, scope],
                        )
                      }
                    >
                      {scope}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <button type="submit" className={BUTTON} disabled={!issueReady || busy}>
              {busy ? bt("발급 중…", "Issuing…") : bt("키 발급", "Issue key")}
            </button>
          </form>

          {keys.length === 0 ? (
            <p className="text-sm text-fg-2">{bt("아직 발급된 키가 없어요.", "No keys issued yet.")}</p>
          ) : (
            <ul className="space-y-2">
              {keys.map((key) => (
                <li
                  key={key.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-fg"
                >
                  <span className="min-w-0">
                    <span className="font-bold">{key.name}</span>
                    <span className="text-fg-2">
                      {` · ${key.displayPrefix}… · ${key.scopes.join(", ")} · ${key.status}`}
                    </span>
                    {key.expiresAt ? (
                      <span className="block text-xs text-fg-2">
                        {bt(`만료 ${key.expiresAt.slice(0, 10)}`, `Expires ${key.expiresAt.slice(0, 10)}`)}
                      </span>
                    ) : null}
                  </span>
                  {key.status === "active" ? (
                    <button
                      type="button"
                      className={BUTTON}
                      disabled={busy}
                      aria-label={bt(`${key.name} 키 폐기`, `Revoke ${key.name}`)}
                      onClick={() => void handleRevoke(key.id)}
                    >
                      {bt("폐기", "Revoke")}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
