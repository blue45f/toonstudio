import { randomUUID } from "node:crypto";
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import {
  ORGANIZATION_SSO_FREE_POLICY, canManageOrganizationSso,
  normalizeSamlEntityId, normalizeSamlSsoUrl, normalizeSsoAllowedDomains, normalizeSsoIssuer, ssoAccountProvider, ssoDomainOfEmail, ssoIssuerHost,
  type OrganizationSsoDiscoverResult, type OrganizationSsoProviderDetail, type OrganizationSsoProviderSummary, type SamlSignatureAlgorithm,
} from "@toonstudio/contracts/organization-sso";
import { type OrganizationRole } from "@toonstudio/contracts/production-organization";
import { resolveOrganizationMemberLimit } from "../production-collaboration/organization-seat-limit";
import {
  buildOidcAuthorizeUrl, discoverOidcConfiguration, exchangeOidcCode, OrganizationSsoOidcError,
  verifyOidcIdToken, type OidcDiscovery, type VerifiedSsoIdentity,
} from "./organization-sso-oidc";
import {
  buildSamlClient, buildSamlLoginUrl, buildSamlServiceProviderMetadata, normalizeSamlCertificatePem,
  OrganizationSsoSamlError, parseSamlIdpMetadata, samlBaseUrlFromCallbackUrl,
  verifySamlResponse,
  type VerifiedSamlIdentity,
} from "./organization-sso-saml";
import {
  decryptOrganizationSsoSecret, decryptSpSigningPrivateKey, encryptOrganizationSsoSecret,
  resolveOrganizationSsoEncryptionKey,
} from "./organization-sso-crypto";
import { createPkceCodeChallenge, issuePkceVerifier } from "../../server/oauth";
import { issueSsoNonce, issueSsoState, readSsoStateContext, readSsoStateProvider, verifyBrowserBoundSsoState } from "./organization-sso-state";
import {
  avatarFor, providerKindOf, resolveSamlSigning, toMemberLink, toProviderSummary, toSamlProviderConfig,
  type SsoMemberLinkRow, type SsoProviderRow,
} from "./organization-sso-records";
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
    return toProviderSummary(row, linked);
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
      )).rows.map(toMemberLink);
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
      const allowedDomains = normalizeSsoAllowedDomains(input.allowedDomains);
      if (!allowedDomains) throw new ConflictException("허용 도메인이 올바르지 않아요.");
      let issuer: string | null;
      let clientId: string | null = null;
      let ciphertext: string | null = null;
      let samlSsoUrl: string | null = null;
      let samlCertificate: string | null = null;
      let samlSignAuthnRequest = false;
      let samlSignatureAlgorithm: SamlSignatureAlgorithm = "rsa-sha256";
      let samlSigningPrivateKeyCiphertext: string | null = null;
      let samlSigningCertificate: string | null = null;
      if (input.kind === "oidc") {
        if (!input.clientId || !input.clientSecret) {
          throw new ConflictException("client_id와 client_secret이 필요해요.");
        }
        issuer = normalizeSsoIssuer(input.issuer);
        if (!issuer) throw new ConflictException("회사 계정 제공자 주소가 올바르지 않아요.");
        clientId = input.clientId;
        ciphertext = encryptOrganizationSsoSecret(input.clientSecret, this.requireEncryptionKey());
      } else {
        if (!input.samlSsoUrl || !input.samlCertificate) {
          throw new ConflictException("SAML IdP SSO URL과 서명 인증서가 필요해요.");
        }
        issuer = normalizeSamlEntityId(input.issuer);
        samlSsoUrl = normalizeSamlSsoUrl(input.samlSsoUrl);
        samlCertificate = normalizeSamlCertificatePem(input.samlCertificate);
        if (!issuer || !samlSsoUrl || !samlCertificate) {
          throw new ConflictException("SAML IdP 엔티티 ID·SSO URL·서명 인증서가 올바르지 않아요.");
        }
        const signing = resolveSamlSigning(input, null, () => this.requireEncryptionKey());
        samlSignAuthnRequest = signing.signAuthnRequest;
        samlSignatureAlgorithm = signing.signatureAlgorithm;
        samlSigningPrivateKeyCiphertext = signing.signingPrivateKeyCiphertext;
        samlSigningCertificate = signing.signingCertificate;
      }
      const count = (await client.query<{ count: number }>(
        `SELECT count(*)::int count FROM organization_sso_provider WHERE organization_id=$1`,
        [organizationId],
      )).rows[0].count;
      if (count >= ORGANIZATION_SSO_FREE_POLICY.providersPerOrganization) {
        throw new ConflictException(`조직당 SSO 제공자는 최대 ${ORGANIZATION_SSO_FREE_POLICY.providersPerOrganization}개까지 등록할 수 있어요.`);
      }
      const id = randomUUID();
      try {
        await client.query(
          `INSERT INTO organization_sso_provider(id,organization_id,display_name,issuer,client_id,client_secret_ciphertext,allowed_domains,auto_provision,require_sso,enabled,created_by,kind,saml_sso_url,saml_certificate,saml_sign_authn_request,saml_signature_algorithm,saml_signing_private_key_ciphertext,saml_signing_certificate)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
          [id, organizationId, input.displayName, issuer, clientId, ciphertext, allowedDomains,
            input.autoProvision, input.requireSso, input.enabled, actor, input.kind, samlSsoUrl, samlCertificate,
            samlSignAuthnRequest, samlSignatureAlgorithm, samlSigningPrivateKeyCiphertext, samlSigningCertificate],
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
      if (providerKindOf(row) !== input.kind) {
        throw new ConflictException("제공자 종류는 바꿀 수 없어요. 삭제한 뒤 다시 등록해 주세요.");
      }
      if (input.kind === "oidc") {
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
      } else {
        const samlSsoUrl = input.samlSsoUrl
          ? normalizeSamlSsoUrl(input.samlSsoUrl)
          : row.saml_sso_url;
        const samlCertificate = input.samlCertificate
          ? normalizeSamlCertificatePem(input.samlCertificate)
          : row.saml_certificate;
        if (!samlSsoUrl || !samlCertificate) {
          throw new ConflictException("SAML IdP SSO URL·서명 인증서가 올바르지 않아요.");
        }
        const signing = resolveSamlSigning(input, {
          signAuthnRequest: row.saml_sign_authn_request ?? false,
          signatureAlgorithm: row.saml_signature_algorithm ?? "rsa-sha256",
          signingPrivateKeyCiphertext: row.saml_signing_private_key_ciphertext ?? null,
          signingCertificate: row.saml_signing_certificate ?? null,
        }, () => this.requireEncryptionKey());
        await client.query(
          `UPDATE organization_sso_provider SET display_name=$3,saml_sso_url=$4,saml_certificate=$5,
           allowed_domains=$6,auto_provision=$7,require_sso=$8,enabled=$9,
           saml_sign_authn_request=$10,saml_signature_algorithm=$11,saml_signing_private_key_ciphertext=$12,saml_signing_certificate=$13,updated_at=now() WHERE id=$1 AND organization_id=$2`,
          [providerId, organizationId, input.displayName, samlSsoUrl, samlCertificate, allowedDomains,
            input.autoProvision, input.requireSso, input.enabled,
            signing.signAuthnRequest, signing.signatureAlgorithm, signing.signingPrivateKeyCiphertext, signing.signingCertificate],
        );
      }
      await this.audit(client, organizationId, actor, "organization.sso.provider-updated", providerId);
      const updated = await this.providerRow(client, organizationId, providerId);
      return this.summary(client, updated);
    }, true);
  }

  /** IdP 메타데이터 붙여넣기를 파싱한다. 관리자만 쓸 수 있고, 인증서는 공개키라 응답에 그대로 돌려준다. */
  async parseSamlIdpMetadataForOrganization(
    actor: string,
    organizationId: string,
    metadataXml: string,
  ): Promise<{ ok: true; entityId: string; ssoUrl: string; certificate: string } | { ok: false; reason: string }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      return parseSamlIdpMetadata(metadataXml);
    });
  }

  /** SAML 제공자의 SP 메타데이터 XML. IdP에 SP를 등록할 때 관리자가 복사해 쓴다. */
  async getSamlServiceProviderMetadata(
    actor: string,
    organizationId: string,
    providerId: string,
    callbackUrl: string,
  ): Promise<{ metadataXml: string }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.managerAccess(client, actor, organizationId);
      const row = await this.providerRow(client, organizationId, providerId);
      if (row.kind !== "saml" || !row.saml_sso_url || !row.saml_certificate) {
        throw new NotFoundException("SAML 제공자를 찾을 수 없어요.");
      }
      const baseUrl = samlBaseUrlFromCallbackUrl(callbackUrl);
      if (!baseUrl) throw new NotFoundException("SAML 제공자를 찾을 수 없어요.");
      // node-saml은 privateKey가 있는 클라이언트에서만 서명 인증서를 메타데이터에
      // 넣는다. 서명을 켠 제공자는 개인키를 복호화해 서명 옵션과 함께 만든다.
      let signingPrivateKey: string | undefined;
      if (row.saml_sign_authn_request) {
        if (!row.saml_signing_private_key_ciphertext || !row.saml_signing_certificate) {
          throw new NotFoundException("SAML 제공자를 찾을 수 없어요.");
        }
        signingPrivateKey = decryptSpSigningPrivateKey(
          row.saml_signing_private_key_ciphertext,
          this.requireEncryptionKey(),
        );
      }
      const samlClient = buildSamlClient(
        toSamlProviderConfig({ ...row, saml_sso_url: row.saml_sso_url, saml_certificate: row.saml_certificate }, signingPrivateKey),
        baseUrl,
      );
      return {
        metadataXml: buildSamlServiceProviderMetadata(
          samlClient,
          row.saml_sign_authn_request ? row.saml_signing_certificate : null,
        ),
      };
    });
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

  /** SSO 로그인 시작. IdP 인가 URL과 브라우저에 맡길 state·nonce·PKCE verifier를 만든다. SAML은 nonce·verifier를 쓰지 않아 빈 문자열을 둔다. */
  async buildLoginStart(
    providerId: string,
    redirectUri: string,
    options: { ageConfirmed?: boolean } = {},
  ): Promise<{ authorizeUrl: string; state: string; nonce: string; codeVerifier: string }> {
    const provider = await this.transaction(async (client) => {
      const rows = (await client.query<SsoProviderRow>(
        `SELECT * FROM organization_sso_provider WHERE id=$1 AND enabled`,
        [providerId],
      )).rows;
      return rows[0] ?? null;
    });
    if (!provider) throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    const state = issueSsoState(provider.id, options);
    if (provider.kind === "saml") {
      if (!provider.saml_sso_url || !provider.saml_certificate) {
        throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
      }
      const baseUrl = samlBaseUrlFromCallbackUrl(redirectUri);
      if (!baseUrl) throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
      let authorizeUrl: string;
      try {
        let signingPrivateKey: string | undefined;
        if (provider.saml_sign_authn_request) {
          if (!provider.saml_signing_private_key_ciphertext || !provider.saml_signing_certificate) {
            throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
          }
          try {
            signingPrivateKey = decryptSpSigningPrivateKey(
              provider.saml_signing_private_key_ciphertext,
              this.requireEncryptionKey(),
            );
          } catch {
            throw new OrganizationSsoLoginError("sso_not_configured", "회사 계정 로그인이 아직 설정되지 않았어요.");
          }
        }
        const samlClient = buildSamlClient(
          toSamlProviderConfig({ ...provider, saml_sso_url: provider.saml_sso_url, saml_certificate: provider.saml_certificate }, signingPrivateKey),
          baseUrl,
        );
        authorizeUrl = await buildSamlLoginUrl(samlClient, state);
      } catch (error: unknown) {
        if (error instanceof OrganizationSsoLoginError) throw error;
        if (error instanceof OrganizationSsoSamlError) throw new OrganizationSsoLoginError(error.code, error.message);
        throw new OrganizationSsoLoginError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
      }
      return { authorizeUrl, state, nonce: "", codeVerifier: "" };
    }
    if (!provider.client_id || !provider.client_secret_ciphertext) {
      throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    }
    let discovery: OidcDiscovery;
    try {
      discovery = await discoverOidcConfiguration(provider.issuer, this.fetchImpl);
    } catch (error: unknown) {
      if (error instanceof OrganizationSsoOidcError) throw new OrganizationSsoLoginError(error.code, error.message);
      throw new OrganizationSsoLoginError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    }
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
   * OIDC 로그인 완료. IdP 코드 교환 → id_token 검증 → 도메인 검사 → 구성원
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
    if (!provider || provider.kind === "saml") throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    let discovery: OidcDiscovery;
    try {
      discovery = await discoverOidcConfiguration(provider.issuer, this.fetchImpl);
    } catch (error: unknown) {
      if (error instanceof OrganizationSsoOidcError) throw new OrganizationSsoLoginError(error.code, error.message);
      throw new OrganizationSsoLoginError("provider_unreachable", "회사 계정 제공자에 연결하지 못했어요.");
    }
    let clientSecret: string;
    if (!provider.client_id || !provider.client_secret_ciphertext) {
      throw new OrganizationSsoLoginError("sso_not_configured", "회사 계정 로그인이 아직 설정되지 않았어요.");
    }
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
    return this.completeLoginWithIdentity(provider, identity, readSsoStateContext(input.state)?.ageConfirmed ?? false);
  }

  /**
   * SAML 로그인 완료. SAML Response 서명·발급자·대상·시간을 검증한 뒤
   * OIDC와 같은 멤버십·프로비저닝 트랜잭션으로 이어진다.
   */
  async completeSamlLogin(
    providerId: string,
    input: { samlResponse: string; state: string; expectedState: string; redirectUri: string },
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
    if (!provider || provider.kind !== "saml" || !provider.saml_sso_url || !provider.saml_certificate) {
      throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    }
    const baseUrl = samlBaseUrlFromCallbackUrl(input.redirectUri);
    if (!baseUrl) throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
    let identity: VerifiedSamlIdentity;
    try {
      const samlClient = buildSamlClient(
        { id: provider.id, issuer: provider.issuer, samlSsoUrl: provider.saml_sso_url, samlCertificate: provider.saml_certificate },
        baseUrl,
      );
      identity = await verifySamlResponse(samlClient, input.samlResponse, input.state);
    } catch (error: unknown) {
      if (error instanceof OrganizationSsoSamlError) throw new OrganizationSsoLoginError(error.code, error.message);
      throw new OrganizationSsoLoginError("provider_error", "회사 계정 인증을 마치지 못했어요.");
    }
    return this.completeLoginWithIdentity(provider, {
      sub: identity.nameId,
      email: identity.email,
      name: identity.name,
      picture: null,
      emailTrust: "saml-asserted",
    }, readSsoStateContext(input.state)?.ageConfirmed ?? false);
  }

  /**
   * 검증된 IdP 정체성으로 로그인을 마친다. 도메인 검사 → 구성원 확인(또는
   * 자동 가입·초대 수락) → 계정 연결 순으로 진행한다.
   * 구성원이 아니면 어떤 행도 만들지 않고 거절한다. OIDC·SAML 공용이다.
   */
  private async completeLoginWithIdentity(
    provider: SsoProviderRow,
    identity: VerifiedSsoIdentity,
    ageConfirmed: boolean,
  ): Promise<{ userId: string; email: string; name: string; sessionVersion: number; isNewAccount: boolean; organizationId: string; role: string }> {
    const domain = ssoDomainOfEmail(identity.email);
    if (!domain || !provider.allowed_domains.includes(domain)) {
      throw new OrganizationSsoLoginError("domain_not_allowed", "이 조직에서 허용하지 않은 회사 계정이에요.");
    }
    return this.transaction(async (client) => {
      // 잠금 순서 통일(조직 초대·수락과의 데드락 방지): production_organization FOR UPDATE를
      // 초대 행 잠금·구성원 수 계산·team_subscription FOR SHARE 조회보다 먼저 잡는다.
      const lockedOrg = (await client.query<{ id: string }>(
        `SELECT id FROM production_organization WHERE id=$1 FOR UPDATE`,
        [provider.organization_id],
      )).rows[0];
      if (!lockedOrg) {
        throw new OrganizationSsoLoginError("provider_unavailable", "사용할 수 없는 회사 계정 로그인이에요.");
      }
      const linked = (await client.query<{ user_id: string }>(
        `SELECT "userId" "user_id" FROM account WHERE provider=$1 AND "providerAccountId"=$2`,
        [ssoAccountProvider(provider.id), identity.sub],
      )).rows[0];
      let userId = linked?.user_id ?? null;
      let isNewAccount = false;
      let existingUserId: string | null = null;
      if (!userId) {
        const existing = (await client.query<{ id: string; status: string }>(
          `SELECT id,status FROM "user" WHERE email=$1`,
          [identity.email],
        )).rows[0];
        if (existing) {
          if (existing.status !== "active") throw new OrganizationSsoLoginError("account_blocked", "사용할 수 없는 계정이에요.");
          existingUserId = existing.id;
        }
      }
      // 구성원 여부를 먼저 확정한다. 구성원이 아니면 행을 만들지 않고 거절한다.
      let existingMemberRole: string | null = null;
      const membershipUserId = userId ?? existingUserId;
      if (membershipUserId) {
        existingMemberRole = (await client.query<{ role: string }>(
          `SELECT role FROM production_organization_member WHERE organization_id=$1 AND user_id=$2`,
          [provider.organization_id, membershipUserId],
        )).rows[0]?.role ?? null;
      }
      if (existingUserId && identity.emailTrust === "idp-asserted") {
        // 검증 단언 없는 이메일 주장만으로 기존 계정에 연결하지 않는다.
        throw new OrganizationSsoLoginError(
          "email_verification_required",
          "검증된 회사 계정 이메일이 필요해요. 조직 관리자에게 문의해 주세요.",
        );
      }
      if (existingUserId) {
        // 허용 도메인·초대·자동 가입은 조직 관리자가 임의로 만들 수 있어
        // 기존 계정 연결의 근거가 되지 못한다. 이미 이 조직 구성원인
        // 계정만 이메일 일치로 연결하고, 아니면 기존 로그인 뒤 연결을 요구한다.
        if (!existingMemberRole) {
          throw new OrganizationSsoLoginError(
            "account_link_required",
            "이미 가입된 이메일이에요. 기존 방식으로 로그인한 뒤 조직 초대를 수락해 주세요.",
          );
        }
        userId = existingUserId;
      }
      let role: string | null = existingMemberRole;
      if (existingMemberRole === null && identity.emailTrust === "idp-asserted") {
        // 초대 수락·자동 가입·신규 계정은 검증 단언이 있을 때만 연다.
        throw new OrganizationSsoLoginError(
          "email_verification_required",
          "검증된 회사 계정 이메일이 필요해요. 조직 관리자에게 문의해 주세요.",
        );
      }
      if (existingMemberRole === null) {
        const invite = (await client.query<{ id: string; role: string }>(
          `SELECT id,role FROM production_organization_invite WHERE organization_id=$1 AND lower(email)=lower($2)
           AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at>now() FOR UPDATE`,
          [provider.organization_id, identity.email],
        )).rows[0];
        if (invite) role = invite.role;
        if (!role && provider.auto_provision) role = "member";
        if (!role) {
          throw new OrganizationSsoLoginError("membership_required", "이 조직의 구성원이 아니에요. 조직 관리자에게 초대를 요청해 주세요.");
        }
        // 좌석 상한과 다른 이메일의 유효 대기 초대를 user·account 생성 전에 확인해 고아 행을 남기지 않는다.
        const memberCount = (await client.query<{ count: number }>(
          `SELECT count(*)::int count FROM production_organization_member WHERE organization_id=$1`,
          [provider.organization_id],
        )).rows[0].count;
        const otherPendingInvites = (await client.query<{ count: number }>(
          `SELECT count(*)::int count FROM production_organization_invite WHERE organization_id=$1 AND lower(email)<>lower($2)
           AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at>now()`,
          [provider.organization_id, identity.email],
        )).rows[0].count;
        const limit = await resolveOrganizationMemberLimit(client, provider.organization_id);
        if (memberCount + otherPendingInvites >= limit) {
          throw new OrganizationSsoLoginError("membership_required", "조직 구성원 한도에 도달했어요. 조직 관리자에게 문의해 주세요.");
        }
      }
      if (!role) {
        throw new OrganizationSsoLoginError("membership_required", "이 조직의 구성원이 아니에요. 조직 관리자에게 초대를 요청해 주세요.");
      }
      if (!userId) {
        // 신규 계정 생성은 만 14세 자기확인이 있을 때만. 기존 연결 계정은 위에서 확정됐다.
        if (!ageConfirmed) {
          throw new OrganizationSsoLoginError(
            "age_confirmation_required",
            "만 14세 이상 확인이 필요해요. 로그인 화면에서 확인란을 체크한 뒤 다시 시도해 주세요.",
          );
        }
        userId = randomUUID();
        isNewAccount = true;
        const name = identity.name ?? identity.email.split("@")[0];
        await client.query(
          `INSERT INTO "user"(id,name,email,"emailVerified",image,avatar,role,age_confirmed_at,age_policy_version) VALUES($1,$2,$3,CASE WHEN $6 THEN now() ELSE NULL END,$4,$5,'user',now(),'age-14-beta-draft-1')`,
          [userId, name, identity.email, identity.picture, avatarFor(identity.email), identity.emailTrust !== "idp-asserted"],
        );
      }
      await client.query(
        `INSERT INTO account("userId",type,provider,"providerAccountId") VALUES($1,'oauth',$2,$3)
         ON CONFLICT DO NOTHING`,
        [userId, ssoAccountProvider(provider.id), identity.sub],
      );
      if (existingMemberRole === null) {
        await client.query(
          `INSERT INTO production_organization_member(organization_id,user_id,role) VALUES($1,$2,$3)`,
          [provider.organization_id, userId, role],
        );
        await client.query(
          `UPDATE production_organization_invite SET accepted_at=now() WHERE organization_id=$1 AND lower(email)=lower($2) AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()`,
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
        role: existingMemberRole ?? role,
      };
    }, true);
  }

  /** requireSso 조직의 대표 이외 구성원은 비밀번호를 쓸 수 없다.
   * SSO 테이블이 없는 미마이그레이션 환경에서는 차단하지 않는다. */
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
