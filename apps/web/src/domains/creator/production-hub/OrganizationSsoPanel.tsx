import { Building, Globe, KeyRound, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { SsoAuthFlowDiagram } from "./ProductionVisualCharts";
import { canManageOrganizationSso, type OrganizationSsoProviderSummary } from "@toonstudio/contracts/organization-sso";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  createSsoProvider, deleteSsoProvider, getSamlServiceProviderMetadata, getSsoProvider, listSsoProviders,
  parseSamlIdpMetadata, revokeSsoMember, updateSsoProvider,
} from "./organization-sso-api";
import { getApiErrorMessage } from "@/platform/api";

const inputClass = "min-h-11 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-accent disabled:opacity-50";
const outlineButtonClass = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";
const checkClass = "flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-fg";
const checkboxClass = "size-4 shrink-0 accent-accent";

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
  const [kind, setKind] = useState<"oidc" | "saml">("oidc");
  const [issuer, setIssuer] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [samlSsoUrl, setSamlSsoUrl] = useState("");
  const [samlCertificate, setSamlCertificate] = useState("");
  const [signAuthnRequest, setSignAuthnRequest] = useState(false);
  const [signatureAlgorithm, setSignatureAlgorithm] = useState<"rsa-sha256" | "rsa-sha1">("rsa-sha256");
  const [signingPrivateKey, setSigningPrivateKey] = useState("");
  const [signingCertificate, setSigningCertificate] = useState("");
  const [metadataXml, setMetadataXml] = useState("");
  const [domains, setDomains] = useState("");
  const [autoProvision, setAutoProvision] = useState(false);
  const [requireSso, setRequireSso] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editClientId, setEditClientId] = useState("");
  const [editClientSecret, setEditClientSecret] = useState("");
  const [editSamlSsoUrl, setEditSamlSsoUrl] = useState("");
  const [editSamlCertificate, setEditSamlCertificate] = useState("");
  const [editSignAuthnRequest, setEditSignAuthnRequest] = useState(false);
  const [editSignatureAlgorithm, setEditSignatureAlgorithm] = useState<"rsa-sha256" | "rsa-sha1">("rsa-sha256");
  const [editSigningPrivateKey, setEditSigningPrivateKey] = useState("");
  const [editSigningCertificate, setEditSigningCertificate] = useState("");
  const [spMetadata, setSpMetadata] = useState("");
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
      setEditSamlSsoUrl(result.provider.samlSsoUrl ?? "");
      setEditSamlCertificate("");
      setEditSignAuthnRequest(result.provider.samlSignAuthnRequest);
      setEditSignatureAlgorithm(result.provider.samlSignatureAlgorithm ?? "rsa-sha256");
      setEditSigningPrivateKey("");
      setEditSigningCertificate("");
      setSpMetadata("");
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
    return <p className="text-sm leading-6 text-fg-2 [word-break:keep-all]">{bt("회사 계정 로그인(SSO) 설정은 대표·운영 관리자만 할 수 있어요.", "Only the organization owner or admin can set up company account login (SSO).")}</p>;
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
    if (kind === "oidc") {
      await createSsoProvider(organizationId, {
        kind, displayName, issuer, clientId, clientSecret,
        allowedDomains: splitDomains(domains), autoProvision, requireSso, enabled: true,
      });
    } else {
      await createSsoProvider(organizationId, {
        kind, displayName, issuer, samlSsoUrl, samlCertificate,
        ...(signAuthnRequest ? { samlSignAuthnRequest: true, samlSignatureAlgorithm: signatureAlgorithm } : {}),
        ...(signingPrivateKey.trim() ? { samlSigningPrivateKey: signingPrivateKey } : {}),
        ...(signingCertificate.trim() ? { samlSigningCertificate: signingCertificate } : {}),
        allowedDomains: splitDomains(domains), autoProvision, requireSso, enabled: true,
      });
    }
    setDisplayName(""); setIssuer(""); setClientId(""); setClientSecret("");
    setSamlSsoUrl(""); setSamlCertificate(""); setMetadataXml(""); setDomains("");
    setSignAuthnRequest(false); setSignatureAlgorithm("rsa-sha256");
    setSigningPrivateKey(""); setSigningCertificate("");
    setAutoProvision(false); setRequireSso(false);
  }, bt("SSO 제공자를 등록했어요.", "SSO provider registered."));

  const parseMetadata = () => run(async () => {
    const parsed = await parseSamlIdpMetadata(organizationId, metadataXml);
    if (!parsed.ok) {
      throw new Error(parsed.reason);
    }
    setIssuer(parsed.entityId);
    setSamlSsoUrl(parsed.ssoUrl);
    setSamlCertificate(parsed.certificate);
  }, bt("IdP 메타데이터를 채웠어요. 표시 이름과 허용 도메인을 확인하고 등록해 주세요.", "IdP metadata filled in. Check the display name and allowed domains, then register."));

  const loadSpMetadata = () => {
    if (!selected) return;
    return run(async () => {
      const result = await getSamlServiceProviderMetadata(organizationId, selected.id);
      setSpMetadata(result.metadataXml);
    }, bt("SP 메타데이터를 불러왔어요. IdP에 등록할 때 복사해 쓰세요.", "SP metadata loaded. Copy it when registering this app at your IdP."));
  };

  const selected = detail?.provider;
  const update = () => {
    if (!selected) return;
    return run(async () => {
      if (selected.kind === "oidc") {
        await updateSsoProvider(organizationId, selected.id, {
          kind: "oidc",
          displayName: editDisplayName,
          ...(editClientId.trim() ? { clientId: editClientId.trim() } : {}),
          ...(editClientSecret ? { clientSecret: editClientSecret } : {}),
          allowedDomains: splitDomains(editDomains),
          autoProvision: editAutoProvision, requireSso: editRequireSso, enabled: editEnabled,
        });
      } else {
        await updateSsoProvider(organizationId, selected.id, {
          kind: "saml",
          displayName: editDisplayName,
          ...(editSamlSsoUrl.trim() ? { samlSsoUrl: editSamlSsoUrl.trim() } : {}),
          ...(editSamlCertificate.trim() ? { samlCertificate: editSamlCertificate.trim() } : {}),
          samlSignAuthnRequest: editSignAuthnRequest,
          samlSignatureAlgorithm: editSignatureAlgorithm,
          ...(editSigningPrivateKey.trim() ? { samlSigningPrivateKey: editSigningPrivateKey } : {}),
          ...(editSigningCertificate.trim() ? { samlSigningCertificate: editSigningCertificate } : {}),
          allowedDomains: splitDomains(editDomains),
          autoProvision: editAutoProvision, requireSso: editRequireSso, enabled: editEnabled,
        });
      }
    }, bt("SSO 제공자를 수정했어요.", "SSO provider updated."));
  };

  return (
    <div className="space-y-4 [word-break:keep-all]">
      <SsoAuthFlowDiagram
        protocol={selected?.kind ?? kind}
        providerCount={providers.length}
        linkedMemberCount={providers.reduce((sum, item) => sum + item.linkedMemberCount, 0)}
      />
      <p className="text-sm leading-6 text-fg-2">
        {bt("팀원이 별도 비밀번호 없이 회사 이메일로 바로 로그인하도록 연결해요. 구글 워크스페이스·Entra ID는 OIDC, Okta·OneLogin·ADFS는 SAML 방식을 써요.", "Let members sign in directly with company email instead of a separate password. Use OIDC for Google Workspace or Entra ID, and SAML for Okta, OneLogin, or ADFS.")}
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
              className="min-h-11 w-full rounded-lg border border-line bg-card px-3 py-2.5 text-left text-sm text-fg"
            >
              <span className="inline-flex items-center gap-1.5 font-bold">
                {provider.kind === "saml" ? <Building className="size-3.5 text-accent" aria-hidden="true" /> : <Globe className="size-3.5 text-cool" aria-hidden="true" />}
                {provider.displayName}
              </span>
              {" · "}
              <span>{provider.kind === "saml" ? "SAML" : "OIDC"}</span>
              {" · "}
              <span>{provider.issuerHost}</span>
              {!provider.enabled && <span> · {bt("꺼짐", "Off")}</span>}
              {provider.requireSso && <span> · {bt("회사 계정 필수", "SSO required")}</span>}
              <span className="block text-xs tabular-nums text-fg-3">{provider.allowedDomains.join(", ")} · {formatI18nTemplate(bt("연결된 구성원 {v0}명", "{v0} linked members"), { v0: provider.linkedMemberCount })}</span>
            </button>
          </li>
        ))}
      </ul>

      {selected && detail && (
        <form aria-label={bt("선택한 제공자", "Selected provider")} className="space-y-3 rounded-xl border border-line bg-raised p-4" onSubmit={(event) => { event.preventDefault(); void update(); }}>
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold"><ShieldCheck className="size-4 text-good" aria-hidden="true" />{selected.displayName}</h3>
          <dl className="space-y-1 text-sm text-fg-2">
            <div><dt className="inline font-bold">{bt("제공자", "Provider")}: </dt><dd className="inline">{selected.issuerHost}</dd></div>
            {selected.kind === "oidc" ? (
              <div><dt className="inline font-bold">{bt("Client ID", "Client ID")}: </dt><dd className="inline">{selected.clientIdMasked ?? "—"}</dd></div>
            ) : (
              <>
                <div><dt className="inline font-bold">{bt("SAML SSO URL", "SAML SSO URL")}: </dt><dd className="inline break-all">{selected.samlSsoUrl ?? "—"}</dd></div>
                <div><dt className="inline font-bold">{bt("인증서 지문", "Certificate fingerprint")}: </dt><dd className="inline break-all">{selected.samlCertificateFingerprint ?? "—"}</dd></div>
                <div><dt className="inline font-bold">{bt("AuthnRequest 서명", "AuthnRequest signing")}: </dt><dd className="inline">{selected.samlSignAuthnRequest ? (selected.samlSignatureAlgorithm === "rsa-sha1" ? bt("켜짐 (RSA-SHA1)", "On (RSA-SHA1)") : bt("켜짐 (RSA-SHA256)", "On (RSA-SHA256)")) : bt("꺼짐", "Off")}</dd></div>
                {selected.samlSigningCertificateFingerprint && (
                  <div><dt className="inline font-bold">{bt("SP 서명 인증서 지문", "SP signing certificate fingerprint")}: </dt><dd className="inline break-all">{selected.samlSigningCertificateFingerprint}</dd></div>
                )}
              </>
            )}
            <div><dt className="inline font-bold">{bt("허용 도메인", "Allowed domains")}: </dt><dd className="inline">{selected.allowedDomains.join(", ")}</dd></div>
          </dl>
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-display-name">{bt("표시 이름", "Display name")}</label>
            <input id="sso-edit-display-name" className={inputClass} required value={editDisplayName} onChange={(event) => setEditDisplayName(event.target.value)} />
          </div>
          {selected.kind === "oidc" ? (
            <>
              <div>
                <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-client-id">{bt("Client ID", "Client ID")}</label>
                <input id="sso-edit-client-id" className={inputClass} autoComplete="off" autoCapitalize="none" spellCheck={false} value={editClientId} placeholder={selected.clientIdMasked ?? ""} onChange={(event) => setEditClientId(event.target.value)} />
                <p className="mt-1 text-xs text-fg-3">{bt("앱 식별값(OIDC Client ID)을 바꿀 때만 입력해요. 비워 두면 기존 값을 유지해요.", "Enter only to replace the app identifier (OIDC Client ID). Leave blank to keep current value.")}</p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-client-secret">{bt("Client Secret (바꿀 때만 입력)", "Client secret (only to change)")}</label>
                <input id="sso-edit-client-secret" type="password" autoComplete="off" className={inputClass} value={editClientSecret} onChange={(event) => setEditClientSecret(event.target.value)} />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-saml-sso-url">{bt("SAML SSO URL", "SAML SSO URL")}</label>
                <input id="sso-edit-saml-sso-url" type="url" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} className={inputClass} value={editSamlSsoUrl} onChange={(event) => setEditSamlSsoUrl(event.target.value)} />
                <p className="mt-1 text-xs text-fg-3">{bt("회사 로그인 페이지 진입 주소(SAML SSO URL)예요.", "Company sign-in entry URL (SAML SSO URL).")}</p>
              </div>
              <div>
                <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-saml-certificate">{bt("서명 인증서 (바꿀 때만 입력)", "Signing certificate (only to change)")}</label>
                <textarea id="sso-edit-saml-certificate" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={editSamlCertificate} onChange={(event) => setEditSamlCertificate(event.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
              </div>
              <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={editSignAuthnRequest} onChange={(event) => setEditSignAuthnRequest(event.target.checked)} />{bt("AuthnRequest 서명 켜기 (서명을 요구하는 IdP에서만)", "Sign AuthnRequests (only for IdPs that require it)")}</label>
              {editSignAuthnRequest && (
                <>
                  <div>
                    <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-signature-algorithm">{bt("서명 알고리즘", "Signature algorithm")}</label>
                    <select id="sso-edit-signature-algorithm" className={inputClass} value={editSignatureAlgorithm} onChange={(event) => setEditSignatureAlgorithm(event.target.value === "rsa-sha1" ? "rsa-sha1" : "rsa-sha256")}>
                      <option value="rsa-sha256">RSA-SHA256</option>
                      <option value="rsa-sha1">{bt("RSA-SHA1 (구형 IdP 전용)", "RSA-SHA1 (legacy IdPs only)")}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-signing-private-key">{bt("SP 서명 개인키 (바꿀 때만 입력)", "SP signing private key (only to change)")}</label>
                    <textarea id="sso-edit-signing-private-key" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={editSigningPrivateKey} onChange={(event) => setEditSigningPrivateKey(event.target.value)} placeholder="-----BEGIN PRIVATE KEY-----" />
                    <p className="mt-1 text-xs text-fg-3">{bt("서버에 암호화해서 저장하고, 화면에는 절대 다시 보여 주지 않아요. 인증서와 함께 입력해야 해요.", "Stored encrypted on the server and never shown again. Enter together with the certificate.")}</p>
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-signing-certificate">{bt("SP 서명 인증서 (바꿀 때만 입력)", "SP signing certificate (only to change)")}</label>
                    <textarea id="sso-edit-signing-certificate" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={editSigningCertificate} onChange={(event) => setEditSigningCertificate(event.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
                    <p className="mt-1 text-xs text-fg-3">{bt("이 인증서가 SP 메타데이터에 노출돼 IdP가 서명을 검증해요.", "This certificate is exposed in the SP metadata so the IdP can verify signatures.")}</p>
                  </div>
                </>
              )}
              <div>
                <button type="button" className={outlineButtonClass} disabled={busy} onClick={() => void loadSpMetadata()}>{bt("SP 메타데이터 보기", "Show SP metadata")}</button>
                {spMetadata && (
                  <textarea className={`${inputClass} mt-2 min-h-32 font-mono`} readOnly value={spMetadata} aria-label={bt("SP 메타데이터", "SP metadata")} />
                )}
                <p className="mt-1 text-xs text-fg-3">{bt("이 XML을 IdP에 SP로 등록할 때 쓰세요.", "Use this XML when registering this app as a service provider at your IdP.")}</p>
              </div>
            </>
          )}
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-edit-domains">{bt("허용 도메인 (쉼표로 구분)", "Allowed domains (comma-separated)")}</label>
            <input id="sso-edit-domains" className={inputClass} required autoComplete="off" autoCapitalize="none" spellCheck={false} value={editDomains} onChange={(event) => setEditDomains(event.target.value)} />
            <p className="mt-1 text-xs text-fg-3">{bt("이 도메인 이메일을 쓰는 구성원만 이 회사 로그인으로 접속할 수 있어요.", "Only members whose email matches these domains can sign in through this provider.")}</p>
          </div>
          <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={editAutoProvision} onChange={(event) => setEditAutoProvision(event.target.checked)} />{bt("허용 도메인 계정은 자동으로 구성원으로 받기", "Auto-join accounts from allowed domains as members")}</label>
          <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={editRequireSso} onChange={(event) => setEditRequireSso(event.target.checked)} />{bt("회사 계정 필수 (대표 제외)", "Require company account (except owner)")}</label>
          <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={editEnabled} onChange={(event) => setEditEnabled(event.target.checked)} />{bt("이 제공자 켜기", "Enable this provider")}</label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass} disabled={busy}>{bt("저장", "Save")}</button>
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
        </form>
      )}

      <form aria-label={bt("제공자 등록", "Register a provider")} onSubmit={(event) => { event.preventDefault(); void create(); }} className="space-y-3 rounded-xl border border-line bg-raised p-4">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold"><KeyRound className="size-4 text-accent" aria-hidden="true" />{bt("회사 계정 제공자 등록", "Register a company account provider")}</h3>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-kind">{bt("종류", "Type")}</label>
          <select id="sso-kind" className={inputClass} value={kind} onChange={(event) => setKind(event.target.value === "saml" ? "saml" : "oidc")}>
            <option value="oidc">{bt("OIDC — 구글 워크스페이스·Entra ID", "OIDC — Google Workspace, Entra ID")}</option>
            <option value="saml">{bt("SAML — Okta·OneLogin·ADFS", "SAML — Okta, OneLogin, ADFS")}</option>
          </select>
          <p className="mt-1 text-xs text-fg-3">{bt("구글 워크스페이스·Microsoft Entra ID는 OIDC, Okta·OneLogin·ADFS는 SAML을 골라요.", "Choose OIDC for Google Workspace or Microsoft Entra ID, and SAML for Okta, OneLogin, or ADFS.")}</p>
        </div>
        {kind === "saml" && (
          <div>
            <label className="mb-1 block text-sm font-bold" htmlFor="sso-metadata-xml">{bt("IdP 메타데이터 XML (붙여넣으면 아래가 채워져요)", "IdP metadata XML (paste to fill in below)")}</label>
            <textarea id="sso-metadata-xml" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={metadataXml} onChange={(event) => setMetadataXml(event.target.value)} placeholder="<md:EntityDescriptor …>" />
            <p className="mt-1 text-xs text-fg-3">{bt("사내 인증 콘솔에서 받은 XML 설정 파일을 붙여넣으면 주소와 인증서를 자동으로 채워요.", "Paste the XML setup file from your identity console to fill in the URLs and certificate automatically.")}</p>
            <button type="button" className={`${outlineButtonClass} mt-2`} disabled={busy || !metadataXml.trim()} onClick={() => void parseMetadata()}>{bt("메타데이터에서 채우기", "Fill in from metadata")}</button>
          </div>
        )}
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-display-name">{bt("표시 이름", "Display name")}</label>
          <input id="sso-display-name" className={inputClass} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder={bt("예: 예시 회사 구글 워크스페이스", "e.g. Example company Google Workspace")} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-issuer">{kind === "saml" ? bt("엔티티 ID (IdP Issuer)", "Entity ID (IdP Issuer)") : bt("Issuer URL (https)", "Issuer URL (https)")}</label>
          <input id="sso-issuer" type={kind === "oidc" ? "url" : "text"} inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} required className={inputClass} value={issuer} onChange={(event) => setIssuer(event.target.value)} placeholder={kind === "saml" ? "https://idp.example.com/saml" : "https://accounts.google.com"} />
          {kind === "oidc"
            ? <p className="mt-1 text-xs text-fg-3">{bt("회사 인증 발급 주소(Issuer URL)예요. Entra ID는 https://login.microsoftonline.com/테넌트/v2.0 형태예요.", "Issuer URL of your identity provider. For Entra ID use https://login.microsoftonline.com/<tenant>/v2.0.")}</p>
            : <p className="mt-1 text-xs text-fg-3">{bt("회사 인증 서비스가 발급하는 고유 식별 주소(Entity ID)예요.", "Unique identifier URL (Entity ID) issued by your SAML identity provider.")}</p>}
        </div>
        {kind === "oidc" ? (
          <>
            <div>
              <label className="mb-1 block text-sm font-bold" htmlFor="sso-client-id">{bt("Client ID", "Client ID")}</label>
              <input id="sso-client-id" className={inputClass} required autoComplete="off" autoCapitalize="none" spellCheck={false} value={clientId} onChange={(event) => setClientId(event.target.value)} />
              <p className="mt-1 text-xs text-fg-3">{bt("회사 계정 관리 콘솔에서 앱을 등록하고 받은 공개 식별값(Client ID)을 입력해요.", "Enter the public app identifier (Client ID) issued by your identity console.")}</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold" htmlFor="sso-client-secret">{bt("Client Secret", "Client secret")}</label>
              <input id="sso-client-secret" type="password" autoComplete="off" required className={inputClass} value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} />
              <p className="mt-1 text-xs text-fg-3">{bt("서버에 암호화해서 저장하고, 화면에는 절대 다시 보여 주지 않아요.", "Stored encrypted on the server and never shown again.")}</p>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="mb-1 block text-sm font-bold" htmlFor="sso-saml-sso-url">{bt("SAML SSO URL (https)", "SAML SSO URL (https)")}</label>
              <input id="sso-saml-sso-url" type="url" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} required className={inputClass} value={samlSsoUrl} onChange={(event) => setSamlSsoUrl(event.target.value)} placeholder="https://idp.example.com/sso/saml" />
              <p className="mt-1 text-xs text-fg-3">{bt("구성원이 로그인할 때 이동하는 회사 인증 페이지 주소(SAML SSO URL)예요.", "Company sign-in page URL (SAML SSO URL) where members authenticate.")}</p>
            </div>
            <div>
              <label className="mb-1 block text-sm font-bold" htmlFor="sso-saml-certificate">{bt("서명 인증서 (PEM)", "Signing certificate (PEM)")}</label>
              <textarea id="sso-saml-certificate" required autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={samlCertificate} onChange={(event) => setSamlCertificate(event.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
              <p className="mt-1 text-xs text-fg-3">{bt("IdP 서명 인증서의 공개키만 저장해요. 개인키는 절대 넣지 마세요.", "Only the public signing certificate is stored. Never paste a private key.")}</p>
            </div>
            <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={signAuthnRequest} onChange={(event) => setSignAuthnRequest(event.target.checked)} />{bt("AuthnRequest에 서명하기 (서명을 요구하는 IdP에서만)", "Sign AuthnRequests (only for IdPs that require it)")}</label>
            {signAuthnRequest && (
              <>
                <div>
                  <label className="mb-1 block text-sm font-bold" htmlFor="sso-signature-algorithm">{bt("서명 알고리즘", "Signature algorithm")}</label>
                  <select id="sso-signature-algorithm" className={inputClass} value={signatureAlgorithm} onChange={(event) => setSignatureAlgorithm(event.target.value === "rsa-sha1" ? "rsa-sha1" : "rsa-sha256")}>
                    <option value="rsa-sha256">RSA-SHA256</option>
                    <option value="rsa-sha1">{bt("RSA-SHA1 (구형 IdP 전용)", "RSA-SHA1 (legacy IdPs only)")}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold" htmlFor="sso-signing-private-key">{bt("SP 서명 개인키 (PEM)", "SP signing private key (PEM)")}</label>
                  <textarea id="sso-signing-private-key" required autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={signingPrivateKey} onChange={(event) => setSigningPrivateKey(event.target.value)} placeholder="-----BEGIN PRIVATE KEY-----" />
                  <p className="mt-1 text-xs text-fg-3">{bt("서버에 암호화해서 저장하고, 화면에는 절대 다시 보여 주지 않아요.", "Stored encrypted on the server and never shown again.")}</p>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-bold" htmlFor="sso-signing-certificate">{bt("SP 서명 인증서 (PEM)", "SP signing certificate (PEM)")}</label>
                  <textarea id="sso-signing-certificate" required autoCapitalize="none" autoCorrect="off" spellCheck={false} className={`${inputClass} min-h-24 font-mono`} value={signingCertificate} onChange={(event) => setSigningCertificate(event.target.value)} placeholder="-----BEGIN CERTIFICATE-----" />
                  <p className="mt-1 text-xs text-fg-3">{bt("이 인증서가 SP 메타데이터에 노출돼 IdP가 서명을 검증해요.", "This certificate is exposed in the SP metadata so the IdP can verify signatures.")}</p>
                </div>
              </>
            )}
          </>
        )}
        <div>
          <label className="mb-1 block text-sm font-bold" htmlFor="sso-domains">{bt("허용 도메인 (쉼표로 구분, 최대 10개)", "Allowed domains (comma-separated, max 10)")}</label>
          <input id="sso-domains" className={inputClass} required autoComplete="off" autoCapitalize="none" spellCheck={false} value={domains} onChange={(event) => setDomains(event.target.value)} placeholder="example.com" />
          <p className="mt-1 text-xs text-fg-3">{bt("이 도메인 이메일을 쓰는 구성원만 회사 계정으로 로그인할 수 있어요.", "Only members with email addresses in these domains can sign in with SSO.")}</p>
        </div>
        <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={autoProvision} onChange={(event) => setAutoProvision(event.target.checked)} />{bt("허용 도메인 계정은 자동으로 구성원으로 받기", "Auto-join accounts from allowed domains as members")}</label>
        <label className={checkClass}><input type="checkbox" className={checkboxClass} checked={requireSso} onChange={(event) => setRequireSso(event.target.checked)} />{bt("회사 계정 필수 (대표 제외)", "Require company account (except owner)")}</label>
        <button type="submit" className={buttonClass} disabled={busy || !displayName.trim() || !issuer.trim() || (kind === "oidc" ? !clientId.trim() || !clientSecret : !samlSsoUrl.trim() || !samlCertificate.trim() || (signAuthnRequest && (!signingPrivateKey.trim() || !signingCertificate.trim()))) || !domains.trim()}>{bt("제공자 등록", "Register provider")}</button>
      </form>
    </div>
  );
}
