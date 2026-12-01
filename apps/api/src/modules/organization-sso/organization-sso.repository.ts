import { randomUUID } from "node:crypto";
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import {
  ORGANIZATION_SSO_FREE_POLICY, canManageOrganizationSso, maskSsoClientId,
  normalizeSsoAllowedDomains, normalizeSsoIssuer, ssoAccountProvider, ssoDomainOfEmail, ssoIssuerHost,
  type OrganizationSsoDiscoverResult, type OrganizationSsoProviderDetail, type OrganizationSsoProviderSummary,
} from "@toonstudio/contracts/organization-sso";
import { ORGANIZATION_FREE_POLICY, type OrganizationRole } from "@toonstudio/contracts/production-organization";
import {
  buildOidcAuthorizeUrl, discoverOidcConfiguration, exchangeOidcCode, OrganizationSsoOidcError,
  verifyOidcIdToken, type OidcDiscovery, type VerifiedSsoIdentity,
} from "./organization-sso-oidc";
import { decryptOrganizationSsoSecret, encryptOrganizationSsoSecret, resolveOrganizationSsoEncryptionKey } from "./organization-sso-crypto";
import { createPkceCodeChallenge, issuePkceVerifier } from "../../server/oauth";
import { issueSsoNonce, issueSsoState, readSsoStateProvider, verifyBrowserBoundSsoState } from "./organization-sso-state";
import type { CreateOrganizationSsoProviderInput, UpdateOrganizationSsoProviderInput } from "./organization-sso.dto";

export const ORGANIZATION_SSO_POOL = "ORGANIZATION_SSO_POOL";
export const ORGANIZATION_SSO_FETCH = "ORGANIZATION_SSO_FETCH";

export class OrganizationSsoLoginError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "OrganizationSsoLoginError";
    this.code = code;
  }
}

interface SsoProviderRow {
  id: string; organization_id: string; display_name: string; issuer: string; client_id: string;
  client_secret_ciphertext: string; allowed_domains: string[]; auto_provision: boolean;
  require_sso: boolean; enabled: boolean; created_at: Date; updated_at: Date;
}

interface SsoMemberLinkRow { user_id: string; display_name: string; email: string | null }

const AVATAR_COLORS = ["#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a"];
function avatarFor(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

@Injectable()
export class OrganizationSsoRepository {
  constructor(
    @Inject(ORGANIZATION_SSO_POOL) private readonly pool: Pool,
    @Inject(ORGANIZATION_SSO_FETCH) private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async transaction<T>(action: (client: PoolClient) => Promise<T>, write = false): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (write) await client.query("SELECT pg_advisory_xact_lock(173205, 1103)");
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  private async activeUser(client: PoolClient, actor: string): Promise<void> {
    const result = await client.query(`SELECT id FROM "user" WHERE id=$1 AND status='active' FOR SHARE`, [actor]);
    if (!result.rows[0]) throw new ForbiddenException("유효한 로그인이 필요해요.");
  }

  /** 조직 역할 조회. 구성원이 아니면 NotFound(조직 존재를 흘리지 않음)로 답한다. */
  private async memberRole(client: PoolClient, actor: string, organizationId: string): Promise<OrganizationRole> {
    const result = await client.query<{ role: OrganizationRole }>(
      `SELECT role FROM production_organization_member WHERE organization_id=$1 AND user_id=$2`,
      [organizationId, actor],
    );
    if (!result.rows[0]) throw new NotFoundException("접근 가능한 조직이 없어요.");
    return result.rows[0].role;
  }

  private async managerAccess(client: PoolClient, actor: string, organizationId: string): Promise<OrganizationRole> {
    const role = await this.memberRole(client, actor, organizationId);
    if (!canManageOrganizationSso(role)) throw new ForbiddenException("조직 SSO 설정 권한이 필요해요.");
    return role;
  }

  private async providerRow(client: PoolClient, organizationId: string, providerId: string): Promise<SsoProviderRow> {
    const result = await client.query<SsoProviderRow>(
      `SELECT * FROM organization_sso_provider WHERE id=$1 AND organization_id=$2`,
      [providerId, organizationId],
    );
    if (!result.rows[0]) throw new NotFoundException("SSO 제공자를 찾을 수 없어요.");
    return result.rows[0];
  }

  private async summary(client: PoolClient, row: SsoProviderRow): Promise<OrganizationSsoProviderSummary> {
    const linked = (await client.query<{ count: number }>(
      `SELECT count(*)::int count FROM account WHERE provider=$1`,
      [ssoAccountProvider(row.id)],
    )).rows[0].count;
    return {
      id: row.id,
      organizationId: row.organization_id,
      kind: "oidc",
      displayName: row.display_name,
      issuer: row.issuer,
      issuerHost: ssoIssuerHost(row.issuer),
      clientIdMasked: maskSsoClientId(row.client_id),
      allowedDomains: [...row.allowed_domains],
      autoProvision: row.auto_provision,
      requireSso: row.require_sso,
      enabled: row.enabled,
      linkedMemberCount: linked,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  private async audit(client: PoolClient, organizationId: string, actor: string, action: string, target: string): Promise<void> {
    const revision = (await client.query<{ revision: number }>(
      `SELECT revision FROM production_organization WHERE id=$1`,
      [organizationId],
    )).rows[0]?.revision ?? 0;
    await client.query(
      `INSERT INTO production_organization_audit(organization_id,actor_user_id,action,target_id,revision) VALUES($1,$2,$3,$4,$5)`,
      [organizationId, actor, action, target, revision],
    );
  }

  private requireEncryptionKey(): Buffer {
    const key = resolveOrganizationSsoEncryptionKey();
    if (!key) {
      throw new ServiceUnavailableException("조직 SSO 암호화 키(ORGANIZATION_SSO_ENCRYPTION_KEY)가 설정되지 않았어요.");
    }
    return key;
  }

  async listProviders(actor: string, organizationId: string): Promise<{ providers: OrganizationSsoProviderSummary[] }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      const rows = (await client.query<SsoProviderRow>(
        `SELECT * FROM organization_sso_provider WHERE organization_id=$1 ORDER BY created_at, id`,
        [organizationId],
      )).rows;
      const providers: OrganizationSsoProviderSummary[] = [];
      for (const row of rows) providers.push(await this.summary(client, row));
      return { providers };
    });
  }

  async getProvider(actor: string, organizationId: string, providerId: string): Promise<OrganizationSsoProviderDetail> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      const row = await this.providerRow(client, organizationId, providerId);
      const members = (await client.query<SsoMemberLinkRow>(
        `SELECT a."userId" "user_id", coalesce(u.name,'구성원') "display_name", u.email
         FROM account a JOIN "user" u ON u.id=a."userId"
         WHERE a.provider=$1 ORDER BY u.email, a."userId"`,
        [ssoAccountProvider(providerId)],
      )).rows.map((member) => ({ userId: member.user_id, displayName: member.display_name, email: member.email }));
      return { provider: await this.summary(client, row), members };
    });
  }

  async createProvider(
    actor: string,
    organizationId: string,
    input: CreateOrganizationSsoProviderInput,
  ): Promise<OrganizationSsoProviderSummary> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      const issuer = normalizeSsoIssuer(input.issuer);
      const allowedDomains = normalizeSsoAllowedDomains(input.allowedDomains);
      if (!issuer || !allowedDomains) throw new ConflictException("회사 계정 제공자 주소나 허용 도메인이 올바르지 않아요.");
      const count = (await client.query<{ count: number }>(
        `SELECT count(*)::int count FROM organization_sso_provider WHERE organization_id=$1`,
        [organizationId],
      )).rows[0].count;
      if (count >= ORGANIZATION_SSO_FREE_POLICY.providersPerOrganization) {
        throw new ConflictException(`조직당 SSO 제공자는 최대 ${ORGANIZATION_SSO_FREE_POLICY.providersPerOrganization}개까지 등록할 수 있어요.`);
      }
      const id = randomUUID();
      const ciphertext = encryptOrganizationSsoSecret(input.clientSecret, this.requireEncryptionKey());
      try {
        await client.query(
          `INSERT INTO organization_sso_provider(id,organization_id,display_name,issuer,client_id,client_secret_ciphertext,allowed_domains,auto_provision,require_sso,enabled,created_by)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [id, organizationId, input.displayName, issuer, input.clientId, ciphertext, allowedDomains,
            input.autoProvision, input.requireSso, input.enabled, actor],
        );
      } catch (error: unknown) {
        if ((error as { code?: string }).code === "23505") {
          throw new ConflictException("같은 회사 계정 제공자가 이미 등록되어 있어요.");
        }
        throw error;
      }
      await this.audit(client, organizationId, actor, "organization.sso.provider-created", id);
      const row = await this.providerRow(client, organizationId, id);
      return this.summary(client, row);
    }, true);
  }

  async updateProvider(
    actor: string,
    organizationId: string,
    providerId: string,
    input: UpdateOrganizationSsoProviderInput,
  ): Promise<OrganizationSsoProviderSummary> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      const row = await this.providerRow(client, organizationId, providerId);
      const allowedDomains = normalizeSsoAllowedDomains(input.allowedDomains);
      if (!allowedDomains) throw new ConflictException("허용 도메인이 올바르지 않아요.");
      const ciphertext = input.clientSecret
        ? encryptOrganizationSsoSecret(input.clientSecret, this.requireEncryptionKey())
        : row.client_secret_ciphertext;
      const clientId = input.clientId ?? row.client_id;
      await client.query(
        `UPDATE organization_sso_provider SET display_name=$3,client_id=$4,client_secret_ciphertext=$5,
         allowed_domains=$6,auto_provision=$7,require_sso=$8,enabled=$9,updated_at=now() WHERE id=$1 AND organization_id=$2`,
        [providerId, organizationId, input.displayName, clientId, ciphertext, allowedDomains,
          input.autoProvision, input.requireSso, input.enabled],
      );
      await this.audit(client, organizationId, actor, "organization.sso.provider-updated", providerId);
      const updated = await this.providerRow(client, organizationId, providerId);
      return this.summary(client, updated);
    }, true);
  }

  async deleteProvider(actor: string, organizationId: string, providerId: string): Promise<{ deleted: true }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      await this.providerRow(client, organizationId, providerId);
      await client.query(`DELETE FROM account WHERE provider=$1`, [ssoAccountProvider(providerId)]);
      await client.query(`DELETE FROM organization_sso_provider WHERE id=$1 AND organization_id=$2`, [providerId, organizationId]);
      await this.audit(client, organizationId, actor, "organization.sso.provider-deleted", providerId);
      return { deleted: true as const };
    }, true);
  }

  /**
   * 구성원의 SSO 연결을 해제한다. 구성원 자격 자체는 그대로 두고, 다음 SSO
   * 로그인부터는 이 조직의 IdP로 다시 들어올 수 없게 한다. 구성원 제거
   * (조직 명령 remove-member)와 달리, 로그인 세션 자체는 건드리지 않는다.
   */
  async revokeMemberSsoLinks(
    actor: string,
    organizationId: string,
    userId: string,
  ): Promise<{ revokedCount: number }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      const providers = (await client.query<{ id: string }>(
        `SELECT id FROM organization_sso_provider WHERE organization_id=$1`,
        [organizationId],
      )).rows;
      let revokedCount = 0;
      for (const provider of providers) {
        const removed = await client.query(
          `DELETE FROM account WHERE provider=$1 AND "userId"=$2`,
          [ssoAccountProvider(provider.id), userId],
        );
        revokedCount += removed.rowCount ?? 0;
      }
      await this.audit(client, organizationId, actor, "organization.sso.member-links-revoked", userId);
      return { revokedCount };
    }, true);
  }

  /** 이메일 도메인으로 로그인할 수 있는 SSO 제공자를 찾는다(공개). 시크릿은 내보내지 않는다. */
  async discoverByEmail(email: string): Promise<{ providers: OrganizationSsoDiscoverResult[] }> {
    const domain = ssoDomainOfEmail(email);
    if (!domain) return { providers: [] };
    return this.transaction(async (client) => {
      const rows = (await client.query<{ id: string; organization_id: string; display_name: string; issuer: string }>(
        `SELECT id,organization_id,display_name,issuer FROM organization_sso_provider
         WHERE enabled AND $1 = ANY(allowed_domains) ORDER BY created_at, id`,
        [domain],
      )).rows;
      return {
        providers: rows.map((row) => ({
          providerId: row.id,
          organizationId: row.organization_id,
          displayName: row.display_name,
          issuerHost: ssoIssuerHost(row.issuer),
        })),
      };
    });
  }

  /** SSO 로그인 시작. IdP 인가 URL과 브라우저에 맡길 state·nonce·PKCE verifier를 만든다. */
  async buildLoginStart(
    providerId: string,
    redirectUri: string,
  ): Promise<{ authorizeUrl: string; state: string; nonce: string; codeVerifier: string }> {
    const provider = await this.transaction(async (client) => {
      const rows = (await client.query<SsoProviderRow>(
        `SELECT * FROM organization_sso_provider WHERE id=$1 AND enabled`,
        [providerId],
      )).rows;
      return rows[0] ?? null;
    });
    if (!provider) throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    let discovery: OidcDiscovery;
    try {
      discovery = await discoverOidcConfiguration(provider.issuer, this.fetchImpl);
    } catch (error: unknown) {
      if (error instanceof OrganizationSsoOidcError) throw new OrganizationSsoLoginError(error.code, error.message);
      throw new OrganizationSsoLoginError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    }
    const state = issueSsoState(provider.id);
    const nonce = issueSsoNonce();
    const codeVerifier = issuePkceVerifier();
    const authorizeUrl = buildOidcAuthorizeUrl(discovery, {
      clientId: provider.client_id,
      redirectUri,
      state,
      nonce,
      codeChallenge: createPkceCodeChallenge(codeVerifier),
    });
    return { authorizeUrl, state, nonce, codeVerifier };
  }

  /**
   * SSO 로그인 완료. IdP 코드 교환 → id_token 검증 → 도메인 검사 → 구성원
   * 확인(또는 자동 가입·초대 수락) → 계정 연결 순으로 진행한다.
   * 구성원이 아니면 어떤 행도 만들지 않고 거절한다.
   */
  async completeLogin(
    providerId: string,
    input: { code: string; state: string; expectedState: string; nonce: string; codeVerifier: string; redirectUri: string },
  ): Promise<{ userId: string; email: string; name: string; sessionVersion: number; isNewAccount: boolean; organizationId: string; role: string }> {
    if (!verifyBrowserBoundSsoState(input.state, input.expectedState)
      || readSsoStateProvider(input.state) !== providerId) {
      throw new OrganizationSsoLoginError("bad_state", "로그인 요청이 올바르지 않아요. 처음부터 다시 시도해 주세요.");
    }
    const provider = await this.transaction(async (client) => {
      const rows = (await client.query<SsoProviderRow>(
        `SELECT * FROM organization_sso_provider WHERE id=$1 AND enabled`,
        [providerId],
      )).rows;
      return rows[0] ?? null;
    });
    if (!provider) throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    let discovery: OidcDiscovery;
    try {
      discovery = await discoverOidcConfiguration(provider.issuer, this.fetchImpl);
    } catch (error: unknown) {
      if (error instanceof OrganizationSsoOidcError) throw new OrganizationSsoLoginError(error.code, error.message);
      throw new OrganizationSsoLoginError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    }
    let clientSecret: string;
    try {
      clientSecret = decryptOrganizationSsoSecret(provider.client_secret_ciphertext, this.requireEncryptionKey());
    } catch {
      throw new OrganizationSsoLoginError("sso_not_configured", "회사 계정 로그인이 아직 설정되지 않았어요.");
    }
    let identity: VerifiedSsoIdentity;
    try {
      const exchanged = await exchangeOidcCode({
        tokenEndpoint: discovery.tokenEndpoint,
        clientId: provider.client_id,
        clientSecret,
        code: input.code,
        redirectUri: input.redirectUri,
        codeVerifier: input.codeVerifier,
        fetchImpl: this.fetchImpl,
      });
      identity = await verifyOidcIdToken(exchanged.idToken, {
        issuer: provider.issuer,
        audience: provider.client_id,
        nonce: input.nonce,
        jwksUri: discovery.jwksUri,
        fetchImpl: this.fetchImpl,
      });
    } catch (error: unknown) {
      if (error instanceof OrganizationSsoOidcError) throw new OrganizationSsoLoginError(error.code, error.message);
      throw new OrganizationSsoLoginError("provider_error", "회사 계정 인증을 마치지 못했어요.");
    }
    const domain = ssoDomainOfEmail(identity.email);
    if (!domain || !provider.allowed_domains.includes(domain)) {
      throw new OrganizationSsoLoginError("domain_not_allowed", "이 조직에서 허용하지 않은 회사 계정이에요.");
    }
    return this.transaction(async (client) => {
      const linked = (await client.query<{ user_id: string }>(
        `SELECT "userId" "user_id" FROM account WHERE provider=$1 AND "providerAccountId"=$2`,
        [ssoAccountProvider(provider.id), identity.sub],
      )).rows[0];
      let userId = linked?.user_id ?? null;
      let isNewAccount = false;
      if (!userId) {
        const existing = (await client.query<{ id: string; status: string }>(
          `SELECT id,status FROM "user" WHERE email=$1`,
          [identity.email],
        )).rows[0];
        if (existing) {
          if (existing.status !== "active") throw new OrganizationSsoLoginError("account_blocked", "사용할 수 없는 계정이에요.");
          userId = existing.id;
        }
      }
      // 구성원 여부를 먼저 확정한다. 구성원이 아니면 행을 만들지 않고 거절한다.
      let role: string | null = null;
      if (userId) {
        role = (await client.query<{ role: string }>(
          `SELECT role FROM production_organization_member WHERE organization_id=$1 AND user_id=$2`,
          [provider.organization_id, userId],
        )).rows[0]?.role ?? null;
      }
      if (!role) {
        const invite = (await client.query<{ id: string; role: string }>(
          `SELECT id,role FROM production_organization_invite WHERE organization_id=$1 AND email=$2
           AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at>now() FOR UPDATE`,
          [provider.organization_id, identity.email],
        )).rows[0];
        if (invite) role = invite.role;
      }
      if (!role && provider.auto_provision) role = "member";
      if (!role) {
        throw new OrganizationSsoLoginError("membership_required", "이 조직의 구성원이 아니에요. 조직 관리자에게 초대를 요청해 주세요.");
      }
      if (!userId) {
        userId = randomUUID();
        isNewAccount = true;
        const name = identity.name ?? identity.email.split("@")[0];
        await client.query(
          `INSERT INTO "user"(id,name,email,"emailVerified",image,avatar,role) VALUES($1,$2,$3,now(),$4,$5,'user')`,
          [userId, name, identity.email, identity.picture, avatarFor(identity.email)],
        );
      }
      await client.query(
        `INSERT INTO account("userId",type,provider,"providerAccountId") VALUES($1,'oauth',$2,$3)
         ON CONFLICT DO NOTHING`,
        [userId, ssoAccountProvider(provider.id), identity.sub],
      );
      const member = (await client.query<{ role: string }>(
        `SELECT role FROM production_organization_member WHERE organization_id=$1 AND user_id=$2`,
        [provider.organization_id, userId],
      )).rows[0];
      if (!member) {
        const count = (await client.query<{ count: number }>(
          `SELECT count(*)::int count FROM production_organization_member WHERE organization_id=$1`,
          [provider.organization_id],
        )).rows[0].count;
        if (count >= ORGANIZATION_FREE_POLICY.membersPerOrganization) {
          throw new OrganizationSsoLoginError("membership_required", "조직 구성원 한도에 도달했어요. 조직 관리자에게 문의해 주세요.");
        }
        await client.query(
          `INSERT INTO production_organization_member(organization_id,user_id,role) VALUES($1,$2,$3)`,
          [provider.organization_id, userId, role],
        );
        await client.query(
          `UPDATE production_organization_invite SET accepted_at=now() WHERE organization_id=$1 AND email=$2 AND accepted_at IS NULL`,
          [provider.organization_id, identity.email],
        );
        await client.query(
          `UPDATE production_organization SET revision=revision+1,updated_at=now() WHERE id=$1`,
          [provider.organization_id],
        );
      }
      const session = (await client.query<{ sessionVersion: number }>(
        `SELECT "sessionVersion" "sessionVersion" FROM "user" WHERE id=$1 AND status='active'`,
        [userId],
      )).rows[0];
      if (!session) throw new OrganizationSsoLoginError("account_blocked", "사용할 수 없는 계정이에요.");
      await this.audit(client, provider.organization_id, userId, "organization.sso.login", provider.id);
      return {
        userId,
        email: identity.email,
        name: identity.name ?? identity.email.split("@")[0],
        sessionVersion: session.sessionVersion,
        isNewAccount,
        organizationId: provider.organization_id,
        role: member?.role ?? role,
      };
    }, true);
  }

  /**
   * 비밀번호 로그인 차단 여부. requireSso가 켜진 조직의 구성원(대표 제외)은
   * 비밀번호 로그인을 쓸 수 없다. 마이그레이션 0144가 아직 적용되지 않았으면
   * 차단하지 않는다(기능이 없는 상태와 같다).
   */
  async isPasswordLoginBlockedForUser(userId: string): Promise<boolean> {
    try {
      const result = await this.pool.query(
        `SELECT 1 FROM production_organization_member m
         JOIN organization_sso_provider p ON p.organization_id=m.organization_id
         WHERE m.user_id=$1 AND p.enabled AND p.require_sso AND m.role <> 'owner' LIMIT 1`,
        [userId],
      );
      return (result.rowCount ?? 0) > 0;
    } catch (error: unknown) {
      if ((error as { code?: string }).code === "42P01") return false;
      throw error;
    }
  }
}
