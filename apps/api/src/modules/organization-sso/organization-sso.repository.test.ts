import { createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import * as appConfig from "../../server/app-config";
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { TEST_IDP_CERTIFICATE, TEST_IDP_CERTIFICATE_FINGERPRINT, mintTestSelfSignedCertificate } from "./organization-sso-saml.fixtures";
import { clearSamlRequestCachesForTest, samlCertificateFingerprint, seedSamlRequestIdForTest } from "./organization-sso-saml";
import { decryptSpSigningPrivateKey, encryptSpSigningPrivateKey } from "./organization-sso-crypto";
import { OrganizationSsoRepository } from "./organization-sso.repository";
import { issueSsoState } from "./organization-sso-state";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";

const ORG = "org-1";
const OWNER = "user-owner";
const ADMIN = "user-admin";
const MANAGER = "user-manager";
const MEMBER = "user-member";
const OUTSIDER = "user-outsider";
const ISSUER = "https://login.example.test/tenant-1";
const JWKS_URI = "https://login.example.test/tenant-1/discovery/v2.0/keys";
const CLIENT_ID = "client-123";
const NOW = Date.now();
const NOW_SECONDS = Math.floor(NOW / 1000);
const REDIRECT_URI = "https://toonstudio.cloud/api/auth/sso/provider-1/callback";

const KEY = Buffer.alloc(32, 7);
process.env.ORGANIZATION_SSO_ENCRYPTION_KEY = KEY.toString("base64");

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicJwk = publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };
const KID = "test-key-1";

/** SP 서명 테스트용 키 쌍. 테스트 안에서 생성하고, 개인키는 커밋하지 않는다. */
const { privateKey: SP_PRIVATE_KEY, publicKey: SP_PUBLIC_KEY } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const SP_PRIVATE_KEY_PEM = SP_PRIVATE_KEY.export({ type: "pkcs8", format: "pem" }) as string;
const SP_PUBLIC_KEY_PEM = SP_PUBLIC_KEY.export({ type: "spki", format: "pem" }) as string;
const SP_CERTIFICATE = mintTestSelfSignedCertificate(SP_PRIVATE_KEY, "sp.example.test");
const { privateKey: OTHER_SP_PRIVATE_KEY } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const OTHER_SP_CERTIFICATE = mintTestSelfSignedCertificate(OTHER_SP_PRIVATE_KEY, "other.example.test");

function signJwt(payload: Record<string, unknown>): string {
  const headerPart = Buffer.from(JSON.stringify({ alg: "RS256", kid: KID, typ: "JWT" })).toString("base64url");
  const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createSign("RSA-SHA256").update(`${headerPart}.${payloadPart}`, "ascii").sign(privateKey);
  return `${headerPart}.${payloadPart}.${signature.toString("base64url")}`;
}

function idTokenFor(overrides: Record<string, unknown> = {}): string {
  return signJwt({
    iss: ISSUER, aud: CLIENT_ID, sub: "idp-sub-1", email: "hee@example.com", email_verified: true,
    name: "김희준", iat: NOW_SECONDS - 10, exp: NOW_SECONDS + 300, nonce: "nonce-1", ...overrides,
  });
}

function fakeIdpFetch(idToken: string): typeof fetch {
  return (async (url: unknown, init?: unknown) => {
    const target = String(url);
    if (target.endsWith("/.well-known/openid-configuration")) {
      return new Response(JSON.stringify({
        issuer: ISSUER,
        authorization_endpoint: "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
        token_endpoint: "https://login.example.test/tenant-1/oauth2/v2.0/token",
        jwks_uri: JWKS_URI,
      }), { status: 200 });
    }
    if (target === JWKS_URI) {
      return new Response(JSON.stringify({ keys: [{ ...publicJwk, kid: KID, alg: "RS256", use: "sig" }] }), { status: 200 });
    }
    if (target.endsWith("/oauth2/v2.0/token")) {
      const body = new URLSearchParams(String((init as { body?: unknown })?.body ?? ""));
      if (!body.get("code_verifier")) return new Response(JSON.stringify({ error: "invalid_request" }), { status: 400 });
      return new Response(JSON.stringify({ id_token: idToken, token_type: "Bearer" }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

interface ProviderRow {
  id: string; organization_id: string; kind: string; display_name: string; issuer: string; client_id: string | null;
  client_secret_ciphertext: string | null; saml_sso_url: string | null; saml_certificate: string | null;
  saml_sign_authn_request: boolean; saml_signature_algorithm: string;
  saml_signing_private_key_ciphertext: string | null; saml_signing_certificate: string | null;
  allowed_domains: string[]; auto_provision: boolean;
  require_sso: boolean; enabled: boolean; created_at: Date; updated_at: Date;
}

/** SAML 테스트용 가상 IdP fixture. 인증서는 테스트 전용 자체 서명이다. */
const SAML_FIXTURE = (name: string) =>
  readFileSync(new URL(`./organization-sso-saml.fixtures/${name}`, import.meta.url), "utf8");
const SAML_CERT = TEST_IDP_CERTIFICATE;
const SAML_RESPONSE_IN_RESPONSE_TO = Buffer.from(SAML_FIXTURE("saml-response-in-response-to.xml"), "utf8").toString("base64");
const SAML_RESPONSE_VALID = Buffer.from(SAML_FIXTURE("saml-response-valid.xml"), "utf8").toString("base64");
const SAML_RESPONSE_EXPIRED = Buffer.from(SAML_FIXTURE("saml-response-expired.xml"), "utf8").toString("base64");
const SAML_CERT_FINGERPRINT = TEST_IDP_CERTIFICATE_FINGERPRINT;
const SAML_REDIRECT_URI = "https://toonstudio.test/api/auth/sso/provider-1/callback";

interface FakeState {
  orgRoles: Map<string, OrganizationRole>;
  users: Map<string, { id: string; email: string; status: string; sessionVersion: number; name: string }>;
  providers: Map<string, ProviderRow>;
  accounts: { provider: string; userId: string; providerAccountId: string }[];
  invites: { id: string; organizationId: string; email: string; role: string; acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }[];
  audits: { action: string; target: string }[];
  missingSsoTable: boolean;
  subscription: { status: string; tierId: string | null; seatCount: number } | null;
}

function initialState(): FakeState {
  return {
    orgRoles: new Map([
      [`${ORG}:${OWNER}`, "owner"],
      [`${ORG}:${ADMIN}`, "admin"],
      [`${ORG}:${MANAGER}`, "manager"],
      [`${ORG}:${MEMBER}`, "member"],
    ]),
    users: new Map([
      [OWNER, { id: OWNER, email: "owner@example.com", status: "active", sessionVersion: 3, name: "대표" }],
      [ADMIN, { id: ADMIN, email: "admin@example.com", status: "active", sessionVersion: 1, name: "운영자" }],
      [MEMBER, { id: MEMBER, email: "hee@example.com", status: "active", sessionVersion: 2, name: "구성원" }],
      [OUTSIDER, { id: OUTSIDER, email: "outsider@example.com", status: "active", sessionVersion: 1, name: "외부인" }],
    ]),
    providers: new Map(),
    accounts: [],
    invites: [],
    audits: [],
    missingSsoTable: false,
    subscription: null,
  };
}

const createInput = {
  kind: "oidc" as const,
  displayName: "예시 회사 SSO",
  issuer: ISSUER,
  clientId: CLIENT_ID,
  clientSecret: "client-secret-1",
  allowedDomains: ["example.com"],
  autoProvision: false,
  requireSso: false,
  enabled: true,
};

const samlCreateInput = {
  kind: "saml" as const,
  displayName: "예시 SAML IdP",
  issuer: "https://idp.example.test/saml",
  samlSsoUrl: "https://idp.example.test/sso/saml",
  samlCertificate: SAML_CERT,
  allowedDomains: ["example.com"],
  autoProvision: false,
  requireSso: false,
  enabled: true,
};

function fixture(state: FakeState = initialState(), fetchImpl: typeof fetch = fetch) {
  const query = vi.fn(async (sql: string, values: readonly unknown[] = []) => {
    const has = (fragment: string): boolean => sql.includes(fragment);
    const rowsOf = (rows: unknown[]): { rows: unknown[]; rowCount: number } => ({ rows, rowCount: rows.length });
    if (
      sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK"
      || sql.startsWith("SAVEPOINT ") || sql.startsWith("RELEASE SAVEPOINT ") || sql.startsWith("ROLLBACK TO SAVEPOINT ")
      || has("pg_advisory_xact_lock")
    ) return rowsOf([]);
    if (has('FROM "app_setting"')) return rowsOf([]);
    if (state.missingSsoTable && has("organization_sso_provider")) {
      throw Object.assign(new Error('relation "organization_sso_provider" does not exist'), { code: "42P01" });
    }
    if (has(`FROM "user" WHERE id=$1 AND status='active'`)) {
      const user = state.users.get(String(values[0]));
      if (!user || user.status !== "active") return rowsOf([]);
      return rowsOf([{ id: user.id, sessionVersion: user.sessionVersion }]);
    }
    if (has(`FROM "user" WHERE email=$1`)) {
      const user = [...state.users.values()].find((candidate) => candidate.email === values[0]);
      return rowsOf(user ? [{ id: user.id, status: user.status }] : []);
    }
    if (has(`INSERT INTO "user"`)) {
      state.users.set(String(values[0]), {
        id: String(values[0]), name: String(values[1]), email: String(values[2]),
        status: "active", sessionVersion: 1,
      });
      return rowsOf([]);
    }
    if (has("FROM production_organization_member WHERE organization_id=$1 AND user_id=$2")) {
      const role = state.orgRoles.get(`${values[0]}:${values[1]}`);
      return rowsOf(role ? [{ role }] : []);
    }
    if (has("SELECT count(*)::int count FROM production_organization_member WHERE organization_id=$1")) {
      const count = [...state.orgRoles.keys()].filter((key) => key.startsWith(`${values[0]}:`)).length;
      return rowsOf([{ count }]);
    }
    if (has("INSERT INTO production_organization_member")) {
      state.orgRoles.set(`${values[0]}:${values[1]}`, values[2] as OrganizationRole);
      return rowsOf([]);
    }
    if (has("SELECT revision FROM production_organization WHERE id=$1")) {
      return rowsOf([{ revision: 5 }]);
    }
    if (has("SELECT id FROM production_organization WHERE id=$1 FOR UPDATE")) {
      return rowsOf([{ id: values[0] }]);
    }
    if (has("FROM team_subscription")) {
      return rowsOf(state.subscription ? [state.subscription] : []);
    }
    if (has("INSERT INTO production_organization_audit")) {
      state.audits.push({ action: String(values[2]), target: String(values[3]) });
      return rowsOf([]);
    }
    if (has("UPDATE production_organization SET revision=revision+1")) return rowsOf([]);
    if (has("SELECT id,role FROM production_organization_invite WHERE organization_id=$1 AND lower(email)=lower($2)")) {
      const targetEmail = String(values[1]).toLowerCase();
      const invite = state.invites.find((candidate) =>
        candidate.organizationId === values[0] && candidate.email.toLowerCase() === targetEmail
        && !candidate.revokedAt && !candidate.acceptedAt && candidate.expiresAt.getTime() > Date.now());
      return rowsOf(invite ? [{ id: invite.id, role: invite.role }] : []);
    }
    if (has("SELECT count(*)::int count FROM production_organization_invite WHERE organization_id=$1 AND lower(email)<>lower($2)")) {
      const targetEmail = String(values[1]).toLowerCase();
      const count = state.invites.filter((candidate) =>
        candidate.organizationId === values[0] && candidate.email.toLowerCase() !== targetEmail
        && !candidate.revokedAt && !candidate.acceptedAt && candidate.expiresAt.getTime() > Date.now()).length;
      return rowsOf([{ count }]);
    }
    if (has("UPDATE production_organization_invite SET accepted_at=now()")) {
      const targetEmail = String(values[1]).toLowerCase();
      for (const invite of state.invites) {
        if (invite.organizationId === values[0] && invite.email.toLowerCase() === targetEmail && !invite.acceptedAt) invite.acceptedAt = new Date();
      }
      return rowsOf([]);
    }
    if (has("DELETE FROM organization_sso_provider WHERE id=$1")) {
      state.providers.delete(String(values[0]));
      return rowsOf([]);
    }
    if (has("FROM organization_sso_provider WHERE id=$1 AND organization_id=$2")) {
      const row = state.providers.get(String(values[0]));
      return rowsOf(row && row.organization_id === values[1] ? [row] : []);
    }
    if (has("FROM organization_sso_provider WHERE id=$1 AND enabled")) {
      const row = state.providers.get(String(values[0]));
      return rowsOf(row && row.enabled ? [row] : []);
    }
    if (has("ANY(allowed_domains)")) {
      const rows = [...state.providers.values()].filter((row) => row.enabled && row.allowed_domains.includes(String(values[0])));
      return rowsOf(rows.map((row) => ({ id: row.id, organization_id: row.organization_id, display_name: row.display_name, issuer: row.issuer })));
    }
    if (has("SELECT id FROM organization_sso_provider WHERE organization_id=$1")) {
      return rowsOf([...state.providers.values()].filter((row) => row.organization_id === values[0]).map((row) => ({ id: row.id })));
    }
    if (has("SELECT count(*)::int count FROM organization_sso_provider WHERE organization_id=$1")) {
      return rowsOf([{ count: [...state.providers.values()].filter((row) => row.organization_id === values[0]).length }]);
    }
    if (has("SELECT * FROM organization_sso_provider WHERE organization_id=$1")) {
      return rowsOf([...state.providers.values()].filter((row) => row.organization_id === values[0]));
    }
    if (has("INSERT INTO organization_sso_provider")) {
      const duplicate = [...state.providers.values()].some((row) => row.organization_id === values[1] && row.issuer === values[3]);
      if (duplicate) throw Object.assign(new Error("duplicate key"), { code: "23505" });
      state.providers.set(String(values[0]), {
        id: String(values[0]), organization_id: String(values[1]), display_name: String(values[2]),
        issuer: String(values[3]), client_id: values[4] == null ? null : String(values[4]),
        client_secret_ciphertext: values[5] == null ? null : String(values[5]),
        kind: String(values[11]), saml_sso_url: values[12] == null ? null : String(values[12]),
        saml_certificate: values[13] == null ? null : String(values[13]),
        saml_sign_authn_request: Boolean(values[14]), saml_signature_algorithm: String(values[15]),
        saml_signing_private_key_ciphertext: values[16] == null ? null : String(values[16]),
        saml_signing_certificate: values[17] == null ? null : String(values[17]),
        allowed_domains: values[6] as string[], auto_provision: Boolean(values[7]), require_sso: Boolean(values[8]),
        enabled: Boolean(values[9]), created_at: new Date(), updated_at: new Date(),
      });
      return rowsOf([]);
    }
    if (has("UPDATE organization_sso_provider SET")) {
      const row = state.providers.get(String(values[0]));
      if (row) {
        row.display_name = String(values[2]);
        if (sql.includes("saml_sso_url")) {
          row.saml_sso_url = String(values[3]);
          row.saml_certificate = String(values[4]);
          row.saml_sign_authn_request = Boolean(values[9]);
          row.saml_signature_algorithm = String(values[10]);
          row.saml_signing_private_key_ciphertext = values[11] == null ? null : String(values[11]);
          row.saml_signing_certificate = values[12] == null ? null : String(values[12]);
        } else {
          row.client_id = values[3] == null ? null : String(values[3]);
          row.client_secret_ciphertext = values[4] == null ? null : String(values[4]);
        }
        row.allowed_domains = values[5] as string[];
        row.auto_provision = Boolean(values[6]);
        row.require_sso = Boolean(values[7]);
        row.enabled = Boolean(values[8]);
        row.updated_at = new Date();
      }
      return rowsOf([]);
    }
    if (has(`SELECT "userId" "user_id" FROM account WHERE provider=$1 AND "providerAccountId"=$2`)) {
      const account = state.accounts.find((candidate) => candidate.provider === values[0] && candidate.providerAccountId === values[1]);
      return rowsOf(account ? [{ user_id: account.userId }] : []);
    }
    if (has("SELECT count(*)::int count FROM account WHERE provider=$1")) {
      return rowsOf([{ count: state.accounts.filter((candidate) => candidate.provider === values[0]).length }]);
    }
    if (has(`FROM account a JOIN "user" u ON u.id=a."userId"`)) {
      const rows = state.accounts
        .filter((candidate) => candidate.provider === values[0])
        .map((candidate) => {
          const user = state.users.get(candidate.userId);
          return { user_id: candidate.userId, display_name: user?.name ?? "구성원", email: user?.email ?? null };
        });
      return rowsOf(rows);
    }
    if (has(`INSERT INTO account("userId",type,provider,"providerAccountId")`)) {
      const exists = state.accounts.some((candidate) => candidate.provider === values[1] && candidate.providerAccountId === values[2]);
      if (!exists) state.accounts.push({ userId: String(values[0]), provider: String(values[1]), providerAccountId: String(values[2]) });
      return rowsOf([]);
    }
    if (has(`DELETE FROM account WHERE provider=$1 AND "userId"=$2`)) {
      const before = state.accounts.length;
      state.accounts = state.accounts.filter((candidate) => !(candidate.provider === values[0] && candidate.userId === values[1]));
      return { rows: [], rowCount: before - state.accounts.length };
    }
    if (has("DELETE FROM account WHERE provider=$1")) {
      state.accounts = state.accounts.filter((candidate) => candidate.provider !== values[0]);
      return rowsOf([]);
    }
    if (has("JOIN organization_sso_provider p ON")) {
      const blocked = [...state.orgRoles.entries()].some(([key, role]) => {
        if (!key.endsWith(`:${values[0] as string}`) || role === "owner") return false;
        const orgId = key.split(":")[0];
        return [...state.providers.values()].some((row) => row.organization_id === orgId && row.enabled && row.require_sso);
      });
      return rowsOf(blocked ? [{ "1": 1 }] : []);
    }
    throw new Error(`unexpected query: ${sql.slice(0, 120)}`);
  });
  const client = { query, release: () => undefined };
  const pool = {
    connect: async () => client,
    query: async (sql: string, values: readonly unknown[] = []) => query(sql, values),
  } as unknown as Pool;
  const repository = new OrganizationSsoRepository(pool, fetchImpl);
  return { repository, state, query };
}

async function seedProvider(state: FakeState, overrides: Partial<ProviderRow> = {}): Promise<string> {
  const { repository } = fixture(state);
  const created = await repository.createProvider(OWNER, ORG, createInput);
  const row = state.providers.get(created.id);
  if (!row) throw new Error("seed failed");
  Object.assign(row, overrides);
  return created.id;
}

/**
 * SAML 제공자 행을 직접 심는다. fixture의 ACS URL이 provider-1에 묶여 있어
 * id를 고정한다. 등록 경로(createProvider)는 별도 테스트에서 검증한다.
 */
function seedSamlProvider(state: FakeState, overrides: Partial<ProviderRow> = {}): string {
  state.providers.set("provider-1", {
    id: "provider-1",
    organization_id: ORG,
    kind: "saml",
    display_name: "예시 SAML IdP",
    issuer: "https://idp.example.test/saml",
    client_id: null,
    client_secret_ciphertext: null,
    saml_sso_url: "https://idp.example.test/sso/saml",
    saml_certificate: SAML_CERT,
    saml_sign_authn_request: false,
    saml_signature_algorithm: "rsa-sha256",
    saml_signing_private_key_ciphertext: null,
    saml_signing_certificate: null,
    allowed_domains: ["example.com"],
    auto_provision: false,
    require_sso: false,
    enabled: true,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  });
  return "provider-1";
}

describe("organization-sso repository", () => {
  it("SSO 설정은 대표·운영 관리자만 하고 일반 구성원은 거절된다", async () => {
    const { repository } = fixture();
    await expect(repository.createProvider(MEMBER, ORG, createInput)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(repository.createProvider(OUTSIDER, ORG, createInput)).rejects.toBeInstanceOf(NotFoundException);
    const created = await repository.createProvider(ADMIN, ORG, createInput);
    expect(created.displayName).toBe("예시 회사 SSO");
    expect(created.clientIdMasked).toBe("clie…");
    expect("clientSecret" in created).toBe(false);
  });

  it("잘못된 issuer·도메인은 거절하고 같은 issuer 중복 등록은 충돌한다", async () => {
    const { repository } = fixture();
    await expect(repository.createProvider(OWNER, ORG, { ...createInput, issuer: "http://login.example.test" })).rejects.toBeInstanceOf(ConflictException);
    await expect(repository.createProvider(OWNER, ORG, { ...createInput, allowedDomains: ["not a domain"] })).rejects.toBeInstanceOf(ConflictException);
    await repository.createProvider(OWNER, ORG, createInput);
    await expect(repository.createProvider(OWNER, ORG, createInput)).rejects.toBeInstanceOf(ConflictException);
  });

  it("조직당 제공자 3개까지만 등록할 수 있다", async () => {
    const { repository, state } = fixture();
    await repository.createProvider(OWNER, ORG, createInput);
    await repository.createProvider(OWNER, ORG, { ...createInput, issuer: "https://login2.example.test" });
    await repository.createProvider(OWNER, ORG, { ...createInput, issuer: "https://login3.example.test" });
    expect(state.providers.size).toBe(3);
    await expect(repository.createProvider(OWNER, ORG, { ...createInput, issuer: "https://login4.example.test" })).rejects.toBeInstanceOf(ConflictException);
  });

  it("수정할 때 시크릿을 비우면 기존 시크릿이 유지된다", async () => {
    const { repository, state } = fixture();
    const created = await repository.createProvider(OWNER, ORG, createInput);
    const before = state.providers.get(created.id)?.client_secret_ciphertext;
    const updated = await repository.updateProvider(OWNER, ORG, created.id, {
      kind: "oidc",
      displayName: "바뀐 이름", clientId: CLIENT_ID, allowedDomains: ["example.com"],
      autoProvision: true, requireSso: false, enabled: true,
    });
    expect(updated.displayName).toBe("바뀐 이름");
    expect(state.providers.get(created.id)?.client_secret_ciphertext).toBe(before);
    expect(state.audits.at(-1)?.action).toBe("organization.sso.provider-updated");
  });

  it("제공자를 삭제하면 연결된 SSO 계정도 함께 지워진다", async () => {
    const { repository, state } = fixture();
    const providerId = await seedProvider(state);
    state.accounts.push({ provider: `sso:${providerId}`, userId: MEMBER, providerAccountId: "idp-sub-1" });
    await repository.deleteProvider(OWNER, ORG, providerId);
    expect(state.providers.size).toBe(0);
    expect(state.accounts.length).toBe(0);
  });

  it("구성원의 SSO 연결만 해제할 수 있다", async () => {
    const { repository, state } = fixture();
    const providerId = await seedProvider(state);
    state.accounts.push({ provider: `sso:${providerId}`, userId: MEMBER, providerAccountId: "idp-sub-1" });
    const result = await repository.revokeMemberSsoLinks(ADMIN, ORG, MEMBER);
    expect(result.revokedCount).toBe(1);
    expect(state.accounts.length).toBe(0);
    expect(state.orgRoles.get(`${ORG}:${MEMBER}`)).toBe("member");
    await expect(repository.revokeMemberSsoLinks(MEMBER, ORG, MEMBER)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("이메일 도메인으로 로그인 가능한 제공자를 찾는다", async () => {
    const { repository, state } = fixture();
    const enabledId = await seedProvider(state);
    const disabled = await repository.createProvider(OWNER, ORG, { ...createInput, issuer: "https://login2.example.test", displayName: "꺼진 제공자" });
    await repository.updateProvider(OWNER, ORG, disabled.id, {
      kind: "oidc",
      displayName: "꺼진 제공자", clientId: CLIENT_ID, allowedDomains: ["example.com"],
      autoProvision: false, requireSso: false, enabled: false,
    });
    const found = await repository.discoverByEmail("hee@example.com");
    expect(found.providers.map((provider) => provider.providerId)).toEqual([enabledId]);
    expect((await repository.discoverByEmail("hee@other.com")).providers).toEqual([]);
    expect((await repository.discoverByEmail("not-an-email")).providers).toEqual([]);
    expect(found.providers[0].issuerHost).toBe("login.example.test");
  });

  it("로그인 시작은 IdP 인가 URL을 만들고, 없는 제공자는 거절한다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor()));
    await expect(repository.buildLoginStart("no-such-provider", REDIRECT_URI)).rejects.toMatchObject({ code: "provider_unavailable" });
    const providerId = await seedProvider(state);
    const started = await repository.buildLoginStart(providerId, REDIRECT_URI);
    expect(started.authorizeUrl).toContain("login.example.test/tenant-1/oauth2/v2.0/authorize");
    expect(started.authorizeUrl).toContain(`client_id=${CLIENT_ID}`);
    expect(started.authorizeUrl).toContain("code_challenge_method=S256");
    expect(started.state.length).toBeGreaterThan(20);
    expect(started.nonce.length).toBe(32);
    expect(started.codeVerifier.length).toBeGreaterThanOrEqual(43);
  });

  it("state가 틀리면 콜백을 거절한다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor()));
    const providerId = await seedProvider(state);
    const goodState = issueSsoState(providerId);
    await expect(repository.completeLogin(providerId, {
      code: "code-1", state: "tampered-state", expectedState: goodState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    })).rejects.toMatchObject({ code: "bad_state" });
    await expect(repository.completeLogin(providerId, {
      code: "code-1", state: goodState, expectedState: issueSsoState(providerId),
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    })).rejects.toMatchObject({ code: "bad_state" });
  });

  it("허용 도메인 밖 이메일은 거절하고 행을 만들지 않는다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor({ email: "hee@other.com" })));
    const providerId = await seedProvider(state);
    const loginState = issueSsoState(providerId);
    await expect(repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    })).rejects.toMatchObject({ code: "domain_not_allowed" });
    expect(state.accounts.length).toBe(0);
  });

  it("구성원이 아니면 초대·자동 가입이 없을 때 거절하고 행을 만들지 않는다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor({ email: "newbie@example.com", sub: "idp-sub-9" })));
    const providerId = await seedProvider(state);
    const loginState = issueSsoState(providerId, { ageConfirmed: true });
    await expect(repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    })).rejects.toMatchObject({ code: "membership_required" });
    expect(state.users.has("newbie@example.com")).toBe(false);
    expect(state.accounts.length).toBe(0);
  });

  it("기존 구성원은 SSO 로그인에 성공하고 계정이 연결된다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor()));
    const providerId = await seedProvider(state);
    const loginState = issueSsoState(providerId, { ageConfirmed: true });
    const result = await repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    });
    expect(result.userId).toBe(MEMBER);
    expect(result.email).toBe("hee@example.com");
    expect(result.sessionVersion).toBe(2);
    expect(result.isNewAccount).toBe(false);
    expect(result.role).toBe("member");
    expect(state.accounts).toHaveLength(1);
    expect(state.accounts[0]).toMatchObject({ provider: `sso:${providerId}`, userId: MEMBER, providerAccountId: "idp-sub-1" });
    expect(state.audits.at(-1)?.action).toBe("organization.sso.login");
  });

  it("구성원이 아닌 기존 계정은 자동 가입이 켜져 있어도 이메일만으로 연결하지 않는다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor({ email: "outsider@example.com", sub: "idp-sub-attacker" })));
    const providerId = await seedProvider(state, {});
    const row = state.providers.get(providerId);
    if (row) row.auto_provision = true;
    const loginState = issueSsoState(providerId);
    await expect(repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    })).rejects.toMatchObject({ code: "account_link_required" });
    expect(state.accounts).toHaveLength(0);
    expect(state.orgRoles.has(`${ORG}:${OUTSIDER}`)).toBe(false);
  });

  it("자동 가입이 켜져 있으면 새 사용자를 구성원으로 만들어 로그인한다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor({ email: "newbie@example.com", sub: "idp-sub-9" })));
    const providerId = await seedProvider(state, {});
    const row = state.providers.get(providerId);
    if (row) row.auto_provision = true;
    const loginState = issueSsoState(providerId, { ageConfirmed: true });
    const result = await repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    });
    expect(result.isNewAccount).toBe(true);
    expect(result.role).toBe("member");
    expect(state.orgRoles.get(`${ORG}:${result.userId}`)).toBe("member");
    expect(state.accounts).toHaveLength(1);
  });

  it("초대받은 이메일은 초대의 역할로 구성원이 된다", async () => {
    const { repository, state } = fixture(initialState(), fakeIdpFetch(idTokenFor({ email: "invited@example.com", sub: "idp-sub-10" })));
    state.invites.push({
      id: "invite-1", organizationId: ORG, email: "invited@example.com", role: "manager",
      acceptedAt: null, revokedAt: null, expiresAt: new Date(Date.now() + 86_400_000),
    });
    const providerId = await seedProvider(state);
    const loginState = issueSsoState(providerId, { ageConfirmed: true });
    const result = await repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    });
    expect(result.role).toBe("manager");
    expect(state.orgRoles.get(`${ORG}:${result.userId}`)).toBe("manager");
    expect(state.invites[0].acceptedAt).not.toBeNull();
  });

  it("SSO JIT 프로비저닝은 org FOR UPDATE를 먼저 잠그고 유료 좌석 상한 초과 시 고아 사용자·계정을 만들지 않는다", async () => {
    const spy = vi.spyOn(appConfig, "getAppConfig").mockResolvedValue({
      monetizationEnabled: false,
      billingMode: "paid",
      authKakao: false,
      authNaver: false,
      showCovers: true,
      showPricing: true,
      showAvailability: true,
      showSynopsis: true,
      showRelatedInfo: true,
      maintenanceModeEnabled: false,
      maintenanceMessage: "",
    });
    try {
      const state = initialState();
      const initialUserCount = state.users.size;
      // 현재 구성원 4명 기준 상한 4석이면 JIT 추가 프로비저닝을 차단한다.
      state.subscription = { status: "active", tierId: null, seatCount: 4 };
      const { repository, query } = fixture(state, fakeIdpFetch(idTokenFor({ email: "overflow@example.com", sub: "idp-sub-over" })));
      const providerId = await seedProvider(state, { auto_provision: true });
      const loginState = issueSsoState(providerId);
      await expect(repository.completeLogin(providerId, {
        code: "code-1", state: loginState, expectedState: loginState,
        nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
      })).rejects.toMatchObject({ code: "membership_required" });
      expect(state.users.size).toBe(initialUserCount);
      expect(state.accounts).toHaveLength(0);
      const sqls = query.mock.calls.map((call) => String(call[0]));
      const orgLockIdx = sqls.findIndex((sql) => sql.includes("SELECT id FROM production_organization WHERE id=$1 FOR UPDATE"));
      const inviteLockIdx = sqls.findIndex((sql) => sql.includes("FROM production_organization_invite WHERE organization_id=$1 AND lower(email)=lower($2)"));
      const subLockIdx = sqls.findIndex((sql) => sql.includes("FROM team_subscription"));
      expect(orgLockIdx).toBeGreaterThan(-1);
      expect(inviteLockIdx).toBeGreaterThan(orgLockIdx);
      expect(subLockIdx).toBeGreaterThan(inviteLockIdx);
      expect(sqls.some((sql) => sql.includes('INSERT INTO "user"'))).toBe(false);
      expect(sqls.some((sql) => sql.includes("INSERT INTO account"))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it("다른 이메일의 유효 대기 초대가 마지막 좌석을 예약 중이면 JIT 자동 가입을 차단하고 초대 본인만 통과한다", async () => {
    const spy = vi.spyOn(appConfig, "getAppConfig").mockResolvedValue({
      monetizationEnabled: false,
      billingMode: "paid",
      authKakao: false,
      authNaver: false,
      showCovers: true,
      showPricing: true,
      showAvailability: true,
      showSynopsis: true,
      showRelatedInfo: true,
      maintenanceModeEnabled: false,
      maintenanceMessage: "",
    });
    try {
      const state = initialState();
      // 구성원 4명 + 상한 5석 + 유효 대기 초대 1건 → 남은 좌석 0석.
      state.subscription = { status: "active", tierId: null, seatCount: 5 };
      state.invites.push({
        id: "invite-reserved",
        organizationId: ORG,
        email: "reserved@example.com",
        role: "manager",
        acceptedAt: null,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 86_400_000),
      });
      const providerId = await seedProvider(state, { auto_provision: true });
      const initialUserCount = state.users.size;

      // 초대받지 않은 사용자가 JIT로 마지막 좌석을 가로채려 하면 차단 + 고아 행 0건.
      const { repository: hijackerRepo } = fixture(state, fakeIdpFetch(idTokenFor({ email: "hijacker@example.com", sub: "idp-sub-hijack" })));
      const hijackState = issueSsoState(providerId);
      await expect(hijackerRepo.completeLogin(providerId, {
        code: "code-1", state: hijackState, expectedState: hijackState,
        nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
      })).rejects.toMatchObject({ code: "membership_required" });
      expect(state.users.size).toBe(initialUserCount);
      expect(state.accounts).toHaveLength(0);

      // 대소문자가 다른 초대 본인 이메일은 자기 초대를 제외한 대기 초대 0건으로 계산해 통과한다.
      const { repository: invitedRepo } = fixture(state, fakeIdpFetch(idTokenFor({ email: "Reserved@Example.com", sub: "idp-sub-reserved" })));
      const invitedState = issueSsoState(providerId, { ageConfirmed: true });
      const joined = await invitedRepo.completeLogin(providerId, {
        code: "code-1", state: invitedState, expectedState: invitedState,
        nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
      });
      expect(joined.role).toBe("manager");
      expect(state.invites[0]?.acceptedAt).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("만료된 id_token은 거절한다", async () => {
    const expired = idTokenFor({ exp: NOW_SECONDS - 60 });
    const { repository, state } = fixture(initialState(), fakeIdpFetch(expired));
    const providerId = await seedProvider(state);
    const loginState = issueSsoState(providerId);
    await expect(repository.completeLogin(providerId, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1", redirectUri: REDIRECT_URI,
    })).rejects.toMatchObject({ code: "expired_id_token" });
  });

  it("requireSso 조직의 일반 구성원은 비밀번호 로그인이 차단되고 대표는 면제된다", async () => {
    const { repository, state } = fixture();
    const providerId = await seedProvider(state);
    const row = state.providers.get(providerId);
    if (row) row.require_sso = true;
    expect(await repository.isPasswordLoginBlockedForUser(MEMBER)).toBe(true);
    expect(await repository.isPasswordLoginBlockedForUser(OWNER)).toBe(false);
    expect(await repository.isPasswordLoginBlockedForUser(OUTSIDER)).toBe(false);
    if (row) row.require_sso = false;
    expect(await repository.isPasswordLoginBlockedForUser(MEMBER)).toBe(false);
  });

  it("마이그레이션이 적용되지 않았으면 비밀번호 로그인을 차단하지 않는다", async () => {
    const state = initialState();
    state.missingSsoTable = true;
    const { repository } = fixture(state);
    expect(await repository.isPasswordLoginBlockedForUser(MEMBER)).toBe(false);
  });

  it("SAML 제공자를 등록하면 지문이 보이고 client_id는 없다", async () => {
    const { repository } = fixture();
    const created = await repository.createProvider(OWNER, ORG, samlCreateInput);
    expect(created.kind).toBe("saml");
    expect(created.samlSsoUrl).toBe("https://idp.example.test/sso/saml");
    expect(created.samlCertificateFingerprint).toBe(SAML_CERT_FINGERPRINT);
    expect(created.clientIdMasked).toBeNull();
    expect("clientSecret" in created).toBe(false);
  });

  it("SAML 제공자 등록 때 인증서가 가짜면 거절한다", async () => {
    const { repository } = fixture();
    await expect(repository.createProvider(OWNER, ORG, {
      ...samlCreateInput,
      samlCertificate: "-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----",
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(repository.createProvider(OWNER, ORG, {
      ...samlCreateInput, samlSsoUrl: "http://idp.example.test/sso",
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("SAML 제공자 수정 때 인증서를 비우면 기존 인증서가 유지되고 종류는 바꿀 수 없다", async () => {
    const { repository, state } = fixture();
    const created = await repository.createProvider(OWNER, ORG, samlCreateInput);
    const before = state.providers.get(created.id)?.saml_certificate;
    const updated = await repository.updateProvider(OWNER, ORG, created.id, {
      kind: "saml",
      displayName: "바뀐 SAML IdP", samlSsoUrl: "https://idp.example.test/sso/saml",
      allowedDomains: ["example.com"], autoProvision: true, requireSso: false, enabled: true,
    });
    expect(updated.displayName).toBe("바뀐 SAML IdP");
    expect(state.providers.get(created.id)?.saml_certificate).toBe(before);
    await expect(repository.updateProvider(OWNER, ORG, created.id, {
      kind: "oidc",
      displayName: "바뀐 SAML IdP", clientId: CLIENT_ID, allowedDomains: ["example.com"],
      autoProvision: false, requireSso: false, enabled: true,
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("SAML 로그인 시작은 IdP SSO URL에 SAMLRequest를 붙인다", async () => {
    const { repository, state } = fixture();
    seedSamlProvider(state);
    const started = await repository.buildLoginStart("provider-1", SAML_REDIRECT_URI);
    expect(started.authorizeUrl.startsWith("https://idp.example.test/sso/saml?")).toBe(true);
    expect(started.authorizeUrl).toContain("SAMLRequest=");
    expect(started.nonce).toBe("");
    expect(started.codeVerifier).toBe("");
  });

  it("SAML로 기존 구성원이 로그인에 성공하고 계정이 연결된다", async () => {
    clearSamlRequestCachesForTest();
    await seedSamlRequestIdForTest("provider-1", "_request-1");
    const { repository, state } = fixture();
    seedSamlProvider(state);
    const loginState = issueSsoState("provider-1");
    const result = await repository.completeSamlLogin("provider-1", {
      samlResponse: SAML_RESPONSE_IN_RESPONSE_TO,
      state: loginState,
      expectedState: loginState,
      redirectUri: SAML_REDIRECT_URI,
    });
    expect(result.userId).toBe(MEMBER);
    expect(result.email).toBe("hee@example.com");
    expect(result.sessionVersion).toBe(2);
    expect(result.isNewAccount).toBe(false);
    expect(result.role).toBe("member");
    expect(state.accounts).toHaveLength(1);
    expect(state.accounts[0]).toMatchObject({ provider: "sso:provider-1", userId: MEMBER, providerAccountId: "hee@example.com" });
    expect(state.audits.at(-1)?.action).toBe("organization.sso.login");
  });

  it("SAML 로그인은 InResponseTo가 없거나 만료·변조된 응답을 거부한다", async () => {
    clearSamlRequestCachesForTest();
    const { repository, state } = fixture();
    seedSamlProvider(state);
    const loginState = issueSsoState("provider-1");
    await expect(repository.completeSamlLogin("provider-1", {
      samlResponse: SAML_RESPONSE_VALID,
      state: loginState,
      expectedState: loginState,
      redirectUri: SAML_REDIRECT_URI,
    })).rejects.toMatchObject({ code: "invalid_response" });
    await expect(repository.completeSamlLogin("provider-1", {
      samlResponse: SAML_RESPONSE_EXPIRED,
      state: loginState,
      expectedState: loginState,
      redirectUri: SAML_REDIRECT_URI,
    })).rejects.toMatchObject({ code: "invalid_response" });
    const tampered = Buffer.from(
      SAML_FIXTURE("saml-response-valid.xml").replace("hee@example.com", "evil@example.com"),
      "utf8",
    ).toString("base64");
    await expect(repository.completeSamlLogin("provider-1", {
      samlResponse: tampered,
      state: loginState,
      expectedState: loginState,
      redirectUri: SAML_REDIRECT_URI,
    })).rejects.toMatchObject({ code: "invalid_response" });
    expect(state.accounts.length).toBe(0);
  });

  it("SAML 로그인은 구성원이 아니면 행을 만들지 않고 거절한다", async () => {
    clearSamlRequestCachesForTest();
    await seedSamlRequestIdForTest("provider-1", "_request-1");
    const { repository, state } = fixture();
    seedSamlProvider(state);
    // fixture 이메일(hee@example.com)은 구성원이지만, 조직에서 제거된 상태로 만든다.
    state.orgRoles.delete(`${ORG}:${MEMBER}`);
    const loginState = issueSsoState("provider-1");
    await expect(repository.completeSamlLogin("provider-1", {
      samlResponse: SAML_RESPONSE_IN_RESPONSE_TO,
      state: loginState,
      expectedState: loginState,
      redirectUri: SAML_REDIRECT_URI,
    })).rejects.toMatchObject({ code: "account_link_required" });
    expect(state.accounts.length).toBe(0);
  });

  it("SAML 로그인은 state가 틀리면 거절한다", async () => {
    const { repository, state } = fixture();
    seedSamlProvider(state);
    const loginState = issueSsoState("provider-1");
    await expect(repository.completeSamlLogin("provider-1", {
      samlResponse: SAML_RESPONSE_IN_RESPONSE_TO,
      state: "tampered-state",
      expectedState: loginState,
      redirectUri: SAML_REDIRECT_URI,
    })).rejects.toMatchObject({ code: "bad_state" });
  });

  it("SAML 제공자의 SP 메타데이터를 만든다", async () => {
    const { repository, state } = fixture();
    seedSamlProvider(state);
    const result = await repository.getSamlServiceProviderMetadata(OWNER, ORG, "provider-1", SAML_REDIRECT_URI);
    expect(result.metadataXml).toContain("https://toonstudio.test/api/auth/sso/saml");
    expect(result.metadataXml).toContain("https://toonstudio.test/api/auth/sso/provider-1/callback");
    await expect(repository.getSamlServiceProviderMetadata(MEMBER, ORG, "provider-1", SAML_REDIRECT_URI)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("SAML 제공자를 서명 켜짐으로 등록하면 요약에 서명 상태·지문이 보인다", async () => {
    const { repository, state } = fixture();
    const created = await repository.createProvider(OWNER, ORG, {
      ...samlCreateInput,
      samlSignAuthnRequest: true,
      samlSigningPrivateKey: SP_PRIVATE_KEY_PEM,
      samlSigningCertificate: SP_CERTIFICATE,
    });
    expect(created.samlSignAuthnRequest).toBe(true);
    expect(created.samlSignatureAlgorithm).toBe("rsa-sha256");
    expect(created.samlSigningCertificateFingerprint).toBe(samlCertificateFingerprint(SP_CERTIFICATE));
    // 개인키는 암호화해 저장하고, 원문이 저장되지 않는다.
    const stored = state.providers.get(created.id)?.saml_signing_private_key_ciphertext;
    expect(stored).toBeTruthy();
    expect(stored).not.toContain("PRIVATE KEY");
    expect(decryptSpSigningPrivateKey(stored ?? "", KEY)).toBe(SP_PRIVATE_KEY_PEM.trim());
  });

  it("서명을 켜는데 키·인증서가 없거나 짝이 맞지 않으면 거절한다", async () => {
    const { repository } = fixture();
    await expect(repository.createProvider(OWNER, ORG, {
      ...samlCreateInput, samlSignAuthnRequest: true,
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(repository.createProvider(OWNER, ORG, {
      ...samlCreateInput, samlSignAuthnRequest: true, samlSigningPrivateKey: SP_PRIVATE_KEY_PEM,
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(repository.createProvider(OWNER, ORG, {
      ...samlCreateInput, samlSignAuthnRequest: true,
      samlSigningPrivateKey: SP_PRIVATE_KEY_PEM, samlSigningCertificate: OTHER_SP_CERTIFICATE,
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it("서명을 켠 제공자의 로그인 시작 URL은 서명되고, 끈 제공자는 서명되지 않는다", async () => {
    clearSamlRequestCachesForTest();
    const { repository, state } = fixture();
    seedSamlProvider(state, {
      saml_sign_authn_request: true,
      saml_signing_private_key_ciphertext: encryptSpSigningPrivateKey(SP_PRIVATE_KEY_PEM, KEY),
      saml_signing_certificate: SP_CERTIFICATE,
    });
    const signed = await repository.buildLoginStart("provider-1", SAML_REDIRECT_URI);
    const query = new URL(signed.authorizeUrl).search.slice(1);
    const params = new URLSearchParams(query);
    expect(decodeURIComponent(params.get("SigAlg") ?? "")).toBe(
      "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    );
    const signedPart = query.split("&Signature=")[0] ?? "";
    const signature = Buffer.from(params.get("Signature") ?? "", "base64");
    expect(createVerify("RSA-SHA256").update(signedPart, "utf8").verify(SP_PUBLIC_KEY_PEM, signature)).toBe(true);

    seedSamlProvider(state);
    const unsigned = await repository.buildLoginStart("provider-1", SAML_REDIRECT_URI);
    expect(unsigned.authorizeUrl).not.toContain("Signature=");
  });

  it("SP 메타데이터는 서명을 켠 제공자의 서명 인증서만 포함한다", async () => {
    const { repository, state } = fixture();
    seedSamlProvider(state, {
      saml_sign_authn_request: true,
      saml_signing_private_key_ciphertext: encryptSpSigningPrivateKey(SP_PRIVATE_KEY_PEM, KEY),
      saml_signing_certificate: SP_CERTIFICATE,
    });
    const signed = await repository.getSamlServiceProviderMetadata(OWNER, ORG, "provider-1", SAML_REDIRECT_URI);
    const certBody = SP_CERTIFICATE.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/gu, "");
    expect(signed.metadataXml).toContain(certBody);
    expect(signed.metadataXml).toContain("use=\"signing\"");

    seedSamlProvider(state);
    const unsigned = await repository.getSamlServiceProviderMetadata(OWNER, ORG, "provider-1", SAML_REDIRECT_URI);
    expect(unsigned.metadataXml).not.toContain("KeyDescriptor");
  });

  it("일반 구성원은 서명 설정을 바꿀 수 없다", async () => {
    const { repository, state } = fixture();
    seedSamlProvider(state);
    await expect(repository.updateProvider(MEMBER, ORG, "provider-1", {
      kind: "saml",
      displayName: "예시 SAML IdP", samlSignAuthnRequest: true,
      samlSigningPrivateKey: SP_PRIVATE_KEY_PEM, samlSigningCertificate: SP_CERTIFICATE,
      allowedDomains: ["example.com"], autoProvision: false, requireSso: false, enabled: true,
    })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("getAppConfig(client)가 트랜잭션 SAVEPOINT 안에서 app_setting 오류(42P01)를 복구하고 기본값으로 폴백한다", async () => {
    const queries: string[] = [];
    const missingTableClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FROM "app_setting"')) {
          throw Object.assign(new Error('relation "app_setting" does not exist'), { code: "42P01" });
        }
        return { rows: [], rowCount: 0 };
      }),
    };
    const fallbackConfig = await appConfig.getAppConfig(missingTableClient);
    expect(fallbackConfig.billingMode).toBe("free");
    expect(queries).toEqual([
      "SAVEPOINT sp_app_config",
      'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
      "ROLLBACK TO SAVEPOINT sp_app_config",
      "RELEASE SAVEPOINT sp_app_config",
    ]);

    // 트랜잭션 밖(25P01)에서도 SAVEPOINT 실패를 안전하게 처리하고 일반 조회로 읽는다.
    const outsideTxQueries: string[] = [];
    const outsideTxClient = {
      query: vi.fn(async (sql: string) => {
        outsideTxQueries.push(sql);
        if (sql === "SAVEPOINT sp_app_config") {
          throw Object.assign(new Error("SAVEPOINT can only be used in transaction blocks"), { code: "25P01" });
        }
        return { rows: [{ value: { billingMode: "paid" } }], rowCount: 1 };
      }),
    };
    const paidConfig = await appConfig.getAppConfig(outsideTxClient);
    expect(paidConfig.billingMode).toBe("paid");
    expect(outsideTxQueries).toEqual([
      "SAVEPOINT sp_app_config",
      'SELECT "value" FROM "app_setting" WHERE "key" = $1 LIMIT 1',
    ]);
  });

  it("IdP 메타데이터 파싱은 관리자만 할 수 있다", async () => {
    const { repository, state } = fixture();
    seedSamlProvider(state);
    const metadata = `<?xml version="1.0"?>
<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="https://idp.example.test/saml">
  <md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">
    <md:KeyDescriptor use="signing">
      <ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
        <ds:X509Data><ds:X509Certificate>${SAML_CERT.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s+/gu, "")}</ds:X509Certificate></ds:X509Data>
      </ds:KeyInfo>
    </md:KeyDescriptor>
    <md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="https://idp.example.test/sso/saml"/>
  </md:IDPSSODescriptor>
</md:EntityDescriptor>`;
    const parsed = await repository.parseSamlIdpMetadataForOrganization(OWNER, ORG, metadata);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.entityId).toBe("https://idp.example.test/saml");
      expect(parsed.ssoUrl).toBe("https://idp.example.test/sso/saml");
      expect(parsed.certificate).toBe(SAML_CERT.trim());
    }
    await expect(repository.parseSamlIdpMetadataForOrganization(MEMBER, ORG, metadata)).rejects.toBeInstanceOf(ForbiddenException);
    const bad = await repository.parseSamlIdpMetadataForOrganization(OWNER, ORG, "not xml");
    expect(bad.ok).toBe(false);
  });
});
