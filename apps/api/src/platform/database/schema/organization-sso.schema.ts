import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./auth.schema";
import { productionOrganizations } from "./organization.schema";

const time = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * 조직 SSO 제공자(OIDC·SAML) 설정.
 * client_secret은 평문이 아니라 AES-256-GCM 봉투(organization-sso-crypto.ts)로
 * 암호화해 저장한다. 시크릿 원문은 어떤 API 응답에도 내보내지 않는다.
 * issuer는 생성 뒤 바꿀 수 없다(바꾸려면 삭제 후 다시 등록). OIDC는 issuer URL,
 * SAML은 IdP 엔티티 ID다. IdP subject는 account 행(provider `sso:<제공자 id>`)으로
 * 연결한다.
 */
export const organizationSsoProviders = pgTable("organization_sso_provider", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => productionOrganizations.id, { onDelete: "cascade" }),
  kind: text("kind").notNull().default("oidc"),
  displayName: text("display_name").notNull(),
  issuer: text("issuer").notNull(),
  /** OIDC 전용. SAML 제공자는 null이다. */
  clientId: text("client_id"),
  /** OIDC 전용. SAML 제공자는 null이다. */
  clientSecretCiphertext: text("client_secret_ciphertext"),
  /** SAML 전용 IdP SSO 엔드포인트. OIDC 제공자는 null이다. */
  samlSsoUrl: text("saml_sso_url"),
  /** SAML 전용 IdP 서명 인증서(PEM). OIDC 제공자는 null이다. */
  samlCertificate: text("saml_certificate"),
  allowedDomains: text("allowed_domains").array().notNull().default(sql`'{}'::text[]`),
  autoProvision: boolean("auto_provision").notNull().default(false),
  requireSso: boolean("require_sso").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: time("created_at").notNull().defaultNow(),
  updatedAt: time("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("organization_sso_provider_org_issuer").on(table.organizationId, table.issuer),
  index("organization_sso_provider_org").on(table.organizationId, table.createdAt),
  check("organization_sso_provider_display_name_check", sql`char_length(btrim(${table.displayName})) between 1 and 80`),
  check("organization_sso_provider_kind_check", sql`${table.kind} in ('oidc', 'saml')`),
  check("organization_sso_provider_issuer_kind_check", sql`(${table.kind} = 'oidc' and ${table.issuer} ~ '^https://[^/?#]+(/[^?#]*)?$') or (${table.kind} = 'saml' and ${table.issuer} ~ '^[^[:space:][:cntrl:]]{1,320}$')`),
  check("organization_sso_provider_client_id_check", sql`${table.clientId} is null or char_length(${table.clientId}) between 1 and 320`),
  check("organization_sso_provider_ciphertext_check", sql`${table.clientSecretCiphertext} is null or char_length(${table.clientSecretCiphertext}) between 1 and 8000`),
  check("organization_sso_provider_oidc_fields_check", sql`${table.kind} <> 'oidc' or (${table.clientId} is not null and ${table.clientSecretCiphertext} is not null)`),
  check("organization_sso_provider_saml_fields_check", sql`${table.kind} <> 'saml' or (${table.samlSsoUrl} is not null and ${table.samlCertificate} is not null)`),
  check("organization_sso_provider_saml_sso_url_check", sql`${table.samlSsoUrl} is null or ${table.samlSsoUrl} ~ '^https://[^/?#]+(/[^?#]*)?(\\?[^#]*)?$'`),
  check("organization_sso_provider_saml_certificate_check", sql`${table.samlCertificate} is null or (char_length(${table.samlCertificate}) between 1 and 8192 and ${table.samlCertificate} ~ '^-----BEGIN CERTIFICATE-----')`),
  check("organization_sso_provider_domains_check", sql`cardinality(${table.allowedDomains}) between 1 and 10`),
]);
