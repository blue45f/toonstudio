import { useEffect, useState } from "react";
import { canManageOrganizationSso, type OrganizationSsoProviderSummary } from "@toonstudio/contracts/organization-sso";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  createSsoProvider, deleteSsoProvider, getSsoProvider, listSsoProviders,
  revokeSsoMember, updateSsoProvider,
} from "./organization-sso-api";
import { getApiErrorMessage } from "@/platform/api";

const inputClass = "min-h-10 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const outlineButtonClass = "min-h-10 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";
const checkClass = "flex min-h-10 items-center gap-2 text-sm text-fg";

function splitDomains(value: string): string[] {
  return value.split(",").map((domain) => domain.trim().toLowerCase()).filter(Boolean);
}

export function OrganizationSsoPanel({ organizationId, myRole }: { organizationId: string; myRole: OrganizationRole }) {
  const bt = useBilingual("OrganizationSsoPanel");
  const canManage = canManageOrganizationSso(myRole);
  const [providers, setProviders] = useState<readonly OrganizationSsoProviderSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof getSsoProvider>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [displayName, setDisplayName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [domains, setDomains] = useState("");
  const [autoProvision, setAutoProvision] = useState(false);
  const [requireSso, setRequireSso] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editClientId, setEditClientId] = useState("");
  const [editClientSecret, setEditClientSecret] = useState("");
  const [editDomains, setEditDomains] = useState("");
  const [editAutoProvision, setEditAutoProvision] = useState(false);
  const [editRequireSso, setEditRequireSso] = useState(false);
  const [editEnabled, setEditEnabled] = useState(true);

  useEffect(() => {
    if (!canManage) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    setError("");
    listSsoProviders(organizationId).then((result) => {
      if (!active) return;
      setProviders(result.providers);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "SSO 제공자 목록을 불러오지 못했어요."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [organizationId, refresh, canManage]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let active = true;
    getSsoProvider(organizationId, selectedId).then((result) => {
      if (!active) return;
      setDetail(result);
      setEditDisplayName(result.provider.displayName);
      setEditClientId("");
      setEditClientSecret("");
      setEditDomains(result.provider.allowedDomains.join(", "));
      setEditAutoProvision(result.provider.autoProvision);
      setEditRequireSso(result.provider.requireSso);
      setEditEnabled(result.provider.enabled);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "SSO 제공자를 불러오지 못했어요."));
    });
    return () => { active = false; };
  }, [organizationId, selectedId, refresh]);

  if (!canManage) {
    return <p className="text-sm leading-6 text-fg-2">{bt("회사 계정 로그인(SSO) 설정은 대표·운영 관리자만 할 수 있어요.", "Only the organization owner or admin can set up company account login (SSO).")}</p>;
  }

  const run = async (task: () => Promise<unknown>, doneMessage: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
      setNotice(doneMessage);
      setRefresh((value) => value + 1);
    } catch (caught: unknown) {
      setError(await getApiErrorMessage(caught, "요청을 마치지 못했어요."));
    } finally {
      setBusy(false);
    }
  };

  const create = () => run(async () => {
    await createSsoProvider(organizationId, {
      displayName, issuer, clientId, clientSecret,
      allowedDomains: splitDomains(domains), autoProvision, requireSso, enabled: true,
    });
    setDisplayName(""); setIssuer(""); setClientId(""); setClientSecret(""); setDomains("");
    setAutoProvision(false); setRequireSso(false);
  }, bt("SSO 제공자를 등록했어요.", "SSO provider registered."));

  const selected = detail?.provider;
  const update = () => {
    if (!selected) return;
    return run(async () => {
      await updateSsoProvider(organizationId, selected.id, {
        displayName: editDisplayName,
        ...(editClientId.trim() ? { clientId: editClientId.trim() } : {}),
        ...(editClientSecret ? { clientSecret: editClientSecret } : {}),
        allowedDomains: splitDomains(editDomains),
        autoProvision: editAutoProvision, requireSso: editRequireSso, enabled: editEnabled,
      });
    }, bt("SSO 제공자를 수정했어요.", "SSO provider updated."));
  };

  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-fg-2">
        {bt("구글 워크스페이스·Entra ID 같은 회사 계정으로 로그인하게 해요. 지금은 OIDC만 지원하고, SAML은 준비 중이에요.", "Let members sign in with a company account such as Google Workspace or Entra ID. OIDC only for now; SAML is coming later.")}
      </p>
      <p className="text-sm leading-6 text-fg-2">
        {bt("“회사 계정 필수”를 켜도 대표는 비밀번호 로그인이 가능해요. 회사 계정 설정이 잘못됐을 때 대표가 설정을 고칠 수 있게 두는 안전장치예요.", "Even with “Require company account” on, the owner can still sign in with a password, so a misconfigured provider never locks the organization out.")}
      </p>
      {loading && <p className="text-sm text-fg-2">{bt("불러오는 중…", "Loading…")}</p>}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {notice && <p role="status" className="text-sm text-fg-2">{notice}</p>}
      {!loading && providers.length === 0 && (
        <p className="text-sm text-fg-2">{bt("등록된 회사 계정 제공자가 없어요. 아래에서 처음 제공자를 등록해 주세요.", "No company account provider registered yet. Register the first one below.")}</p>
      )}
      <ul className="space-y-2">
        {providers.map((provider) => (
          <li key={provider.id}>
            <button
              type="button"
              aria-pressed={selectedId === provider.id}
              onClick={() => setSelectedId(selectedId === provider.id ? null : provider.id)}
              className="w-full rounded-lg border border-line bg-card px-3 py-2 text-left text-sm text-fg"
            >
              <span className="font-bold">{provider.displayName}</span>
              {" · "}
              <span>{provider.issuerHost}</span>
              {!provider.enabled && <span> · {bt("꺼짐", "Off")}</span>}
              {provider.requireSso && <span> · {bt("회사 계정 필수", "SSO required")}</span>}
              <span className="block text-xs text-fg-3">{provider.allowedDomains.join(", ")} · {bt(`연결된 구성원 ${provider.linkedMemberCount}명`, `${provider.linkedMemberCount} linked members`)}</span>
            </button>
          </li>
        ))}
      </ul>

      {selected && detail && (
        <section aria-label={bt("선택한 제공자", "Selected provider")} className="space-y-3 rounded-xl border border-line bg-raised p-4">
          <h3 className="text-sm font-bold">{selected.displayName}</h3>
          <dl className="space-y-1 text-sm text-fg-2">
            <div><dt className="inline font-bold">{bt("제공자", "Provider")}: </dt><dd className="inline">{selected.issuerHost}</dd></div>
            <div><dt className="inline font-bold">{bt("Client ID", "Client ID")}: </dt><dd className="inline">{selected.clientIdMasked}</dd></div>
            <div><dt className="inline font-bold">{bt("허용 도메인", "Allowed domains")}: </dt><dd className="inline">{selected.allowedDomains.join(", ")}</dd></div>
          </dl>
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-display-name">{bt("표시 이름", "Display name")}</label>
            <input id="sso-edit-display-name" className={inputClass} value={editDisplayName} onChange={(event) => setEditDisplayName(event.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-client-id">{bt("Client ID", "Client ID")}</label>
            <input id="sso-edit-client-id" className={inputClass} value={editClientId} placeholder={selected.clientIdMasked} onChange={(event) => setEditClientId(event.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-client-secret">{bt("Client Secret (바꿀 때만 입력)", "Client secret (only to change)")}</label>
            <input id="sso-edit-client-secret" type="password" autoComplete="off" className={inputClass} value={editClientSecret} onChange={(event) => setEditClientSecret(event.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-domains">{bt("허용 도메인 (쉼표로 구분)", "Allowed domains (comma-separated)")}</label>
            <input id="sso-edit-domains" className={inputClass} value={editDomains} onChange={(event) => setEditDomains(event.target.value)} />
          </div>
          <label className={checkClass}><input type="checkbox" checked={editAutoProvision} onChange={(event) => setEditAutoProvision(event.target.checked)} />{bt("허용 도메인 계정은 자동으로 구성원으로 받기", "Auto-join accounts from allowed domains as members")}</label>
          <label className={checkClass}><input type="checkbox" checked={editRequireSso} onChange={(event) => setEditRequireSso(event.target.checked)} />{bt("회사 계정 필수 (대표 제외)", "Require company account (except owner)")}</label>
          <label className={checkClass}><input type="checkbox" checked={editEnabled} onChange={(event) => setEditEnabled(event.target.checked)} />{bt("이 제공자 켜기", "Enable this provider")}</label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void update()}>{bt("저장", "Save")}</button>
            <button type="button" className={outlineButtonClass} disabled={busy} onClick={() => void run(
              async () => { await deleteSsoProvider(organizationId, selected.id); setSelectedId(null); },
              bt("SSO 제공자를 삭제했어요.", "SSO provider deleted."),
            )}>{bt("제공자 삭제", "Delete provider")}</button>
          </div>
          <div>
            <h4 className="text-sm font-bold">{bt("회사 계정으로 연결된 구성원", "Members linked with a company account")}</h4>
            {detail.members.length === 0
              ? <p className="mt-1 text-sm text-fg-2">{bt("아직 없어요.", "None yet.")}</p>
              : (
                <ul className="mt-2 space-y-2">
                  {detail.members.map((member) => (
                    <li key={member.userId} className="flex items-center justify-between gap-2 text-sm">
                      <span>{member.displayName}{member.email ? ` · ${member.email}` : ""}</span>
                      <button type="button" className={outlineButtonClass} disabled={busy} onClick={() => void run(
                        async () => { await revokeSsoMember(organizationId, member.userId); },
                        bt("회사 계정 연결을 해제했어요.", "Company account link revoked."),
                      )}>{bt("연결 해제", "Revoke link")}</button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </section>
      )}

      <section aria-label={bt("제공자 등록", "Register a provider")} className="space-y-3 rounded-xl border border-line bg-raised p-4">
        <h3 className="text-sm font-bold">{bt("회사 계정 제공자 등록", "Register a company account provider")}</h3>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-display-name">{bt("표시 이름", "Display name")}</label>
          <input id="sso-display-name" className={inputClass} value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder={bt("예: 예시 회사 구글 워크스페이스", "e.g. Example company Google Workspace")} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-issuer">{bt("Issuer URL (https)", "Issuer URL (https)")}</label>
          <input id="sso-issuer" className={inputClass} value={issuer} onChange={(event) => setIssuer(event.target.value)} placeholder="https://accounts.google.com" />
          <p className="mt-1 text-xs text-fg-3">{bt("Entra ID는 https://login.microsoftonline.com/테넌트/v2.0 형태예요.", "For Entra ID use https://login.microsoftonline.com/<tenant>/v2.0.")}</p>
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-client-id">{bt("Client ID", "Client ID")}</label>
          <input id="sso-client-id" className={inputClass} value={clientId} onChange={(event) => setClientId(event.target.value)} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-client-secret">{bt("Client Secret", "Client secret")}</label>
          <input id="sso-client-secret" type="password" autoComplete="off" className={inputClass} value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />
          <p className="mt-1 text-xs text-fg-3">{bt("서버에 암호화해서 저장하고, 화면에는 절대 다시 보여 주지 않아요.", "Stored encrypted on the server and never shown again.")}</p>
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-domains">{bt("허용 도메인 (쉼표로 구분, 최대 10개)", "Allowed domains (comma-separated, max 10)")}</label>
          <input id="sso-domains" className={inputClass} value={domains} onChange={(event) => setDomains(event.target.value)} placeholder="example.com" />
        </div>
        <label className={checkClass}><input type="checkbox" checked={autoProvision} onChange={(event) => setAutoProvision(event.target.checked)} />{bt("허용 도메인 계정은 자동으로 구성원으로 받기", "Auto-join accounts from allowed domains as members")}</label>
        <label className={checkClass}><input type="checkbox" checked={requireSso} onChange={(event) => setRequireSso(event.target.checked)} />{bt("회사 계정 필수 (대표 제외)", "Require company account (except owner)")}</label>
        <button type="button" className={buttonClass} disabled={busy || !displayName.trim() || !issuer.trim() || !clientId.trim() || !clientSecret || !domains.trim()} onClick={() => void create()}>{bt("제공자 등록", "Register provider")}</button>
      </section>
    </div>
  );
}
