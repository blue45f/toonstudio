import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OrganizationSsoRepository } from "./organization-sso.repository";
import { issueSsoState } from "./organization-sso-state";

const url = process.env.TEST_DATABASE_URL;
const schema = `creco_sso_${randomUUID().replaceAll("-", "")}`;
const migration = (name: string): string => readFileSync(new URL(`../../platform/database/migrations/${name}`, import.meta.url), "utf8").replaceAll("public.", `"${schema}".`);

const ISSUER = "https://login.example.test/tenant-1";
const JWKS_URI = "https://login.example.test/tenant-1/discovery/v2.0/keys";
const CLIENT_ID = "client-123";

/**
 * 조직 SSO 서버 계약을 실제 Postgres에서 확인한다.
 * VM에는 DB가 없어 CI에서만 실행된다 (describe.skipIf(!url)).
 * 다루는 범위: 제공자 등록·조회, SSO 로그인(구성원·자동 가입·도메인 거부),
 * requireSso 비밀번호 차단, 구성원 SSO 연결 해제.
 * IdP는 가짜(테스트용 RSA 키로 서명한 id_token)이며, 실제 구글 워크스페이스·
 * Entra ID 연동은 Mac/실제 환경에서 확인해야 한다.
 */
describe.skipIf(!url)("organization sso server contract actual Postgres", () => {
  let admin: Pool;
  let pool: Pool;
  let repository: OrganizationSsoRepository;
  const orgId = randomUUID();
  const ownerId = randomUUID();
  const memberId = randomUUID();

  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicJwk = publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };

  function signJwt(payload: Record<string, unknown>): string {
    const headerPart = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key-1", typ: "JWT" })).toString("base64url");
    const payloadPart = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = createSign("RSA-SHA256").update(`${headerPart}.${payloadPart}`, "ascii").sign(privateKey);
    return `${headerPart}.${payloadPart}.${signature.toString("base64url")}`;
  }

  function fakeIdpFetch(idToken: string): typeof fetch {
    return (async (target: unknown) => {
      const urlText = String(target);
      if (urlText.endsWith("/.well-known/openid-configuration")) {
        return new Response(JSON.stringify({
          issuer: ISSUER,
          authorization_endpoint: "https://login.example.test/tenant-1/oauth2/v2.0/authorize",
          token_endpoint: "https://login.example.test/tenant-1/oauth2/v2.0/token",
          jwks_uri: JWKS_URI,
        }), { status: 200 });
      }
      if (urlText === JWKS_URI) {
        return new Response(JSON.stringify({ keys: [{ ...publicJwk, kid: "test-key-1", alg: "RS256", use: "sig" }] }), { status: 200 });
      }
      if (urlText.endsWith("/oauth2/v2.0/token")) {
        return new Response(JSON.stringify({ id_token: idToken, token_type: "Bearer" }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
  }

  function idTokenFor(overrides: Record<string, unknown> = {}): string {
    const nowSeconds = Math.floor(Date.now() / 1000);
    return signJwt({
      iss: ISSUER, aud: CLIENT_ID, sub: "idp-sub-1", email: "member@example.com", email_verified: true,
      name: "구성원", iat: nowSeconds - 10, exp: nowSeconds + 300, nonce: "nonce-1", ...overrides,
    });
  }

  beforeAll(async () => {
    validatePostgresIntegrationUrl(url);
    process.env.ORGANIZATION_SSO_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    admin = new Pool({ connectionString: url, max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: url, max: 8, options: `-c search_path=${schema}` });
    await pool.query(`CREATE TABLE "user"(id text PRIMARY KEY,name text,email text UNIQUE,"emailVerified" timestamptz,
      status text NOT NULL DEFAULT 'active',"sessionVersion" integer NOT NULL DEFAULT 1,avatar text,image text,role text NOT NULL DEFAULT 'user');
      CREATE TABLE account("userId" text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,type text NOT NULL,
      provider text NOT NULL,"providerAccountId" text NOT NULL,PRIMARY KEY(provider,"providerAccountId"));`);
    await pool.query(migration("0109_production_organization.sql"));
    await pool.query(migration("0144_organization_sso.sql"));
    await pool.query(`INSERT INTO "user"(id,name,email,"emailVerified") VALUES($1,'대표','owner@example.com',now())`, [ownerId]);
    await pool.query(`INSERT INTO "user"(id,name,email,"emailVerified") VALUES($1,'구성원','member@example.com',now())`, [memberId]);
    await pool.query(`INSERT INTO production_organization(id,name,kind,owner_user_id) VALUES($1,'예시 회사','company',$2)`, [orgId, ownerId]);
    await pool.query(`INSERT INTO production_organization_member(organization_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member')`, [orgId, ownerId, memberId]);
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin?.end();
  });

  it("제공자를 등록하고 조회한다", async () => {
    repository = new OrganizationSsoRepository(pool, fetch);
    const created = await repository.createProvider(ownerId, orgId, {
      kind: "oidc",
      displayName: "예시 회사 SSO", issuer: ISSUER, clientId: CLIENT_ID, clientSecret: "client-secret-1",
      allowedDomains: ["example.com"], autoProvision: false, requireSso: false, enabled: true,
    });
    expect(created.issuer).toBe(ISSUER);
    expect(created.clientIdMasked).toBe("clie…");
    const listed = await repository.listProviders(ownerId, orgId);
    expect(listed.providers).toHaveLength(1);
    const detail = await repository.getProvider(ownerId, orgId, created.id);
    expect(detail.members).toEqual([]);
  });

  it("구성원이 SSO 로그인에 성공하고 계정이 연결된다", async () => {
    const created = (await repository.listProviders(ownerId, orgId)).providers[0];
    const sso = new OrganizationSsoRepository(pool, fakeIdpFetch(idTokenFor()));
    const loginState = issueSsoState(created.id);
    const result = await sso.completeLogin(created.id, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1",
      redirectUri: `https://toonstudio.cloud/api/auth/sso/${created.id}/callback`,
    });
    expect(result.userId).toBe(memberId);
    expect(result.email).toBe("member@example.com");
    expect(result.isNewAccount).toBe(false);
    const detail = await repository.getProvider(ownerId, orgId, created.id);
    expect(detail.members).toHaveLength(1);
    expect(detail.provider.linkedMemberCount).toBe(1);
  });

  it("허용 도메인 밖 이메일은 거절한다", async () => {
    const created = (await repository.listProviders(ownerId, orgId)).providers[0];
    const sso = new OrganizationSsoRepository(pool, fakeIdpFetch(idTokenFor({ email: "hee@other.com", sub: "idp-sub-2" })));
    const loginState = issueSsoState(created.id);
    await expect(sso.completeLogin(created.id, {
      code: "code-1", state: loginState, expectedState: loginState,
      nonce: "nonce-1", codeVerifier: "verifier-1",
      redirectUri: `https://toonstudio.cloud/api/auth/sso/${created.id}/callback`,
    })).rejects.toMatchObject({ code: "domain_not_allowed" });
  });

  it("requireSso를 켜면 일반 구성원의 비밀번호 로그인이 차단된다", async () => {
    const created = (await repository.listProviders(ownerId, orgId)).providers[0];
    await repository.updateProvider(ownerId, orgId, created.id, {
      kind: "oidc",
      displayName: "예시 회사 SSO", clientId: CLIENT_ID, allowedDomains: ["example.com"],
      autoProvision: false, requireSso: true, enabled: true,
    });
    expect(await repository.isPasswordLoginBlockedForUser(memberId)).toBe(true);
    expect(await repository.isPasswordLoginBlockedForUser(ownerId)).toBe(false);
    await repository.updateProvider(ownerId, orgId, created.id, {
      kind: "oidc",
      displayName: "예시 회사 SSO", clientId: CLIENT_ID, allowedDomains: ["example.com"],
      autoProvision: false, requireSso: false, enabled: true,
    });
  });

  it("구성원의 SSO 연결을 해제하면 다시 SSO 로그인을 할 수 없다", async () => {
    const created = (await repository.listProviders(ownerId, orgId)).providers[0];
    const revoked = await repository.revokeMemberSsoLinks(ownerId, orgId, memberId);
    expect(revoked.revokedCount).toBe(1);
    const detail = await repository.getProvider(ownerId, orgId, created.id);
    expect(detail.members).toEqual([]);
  });
});
