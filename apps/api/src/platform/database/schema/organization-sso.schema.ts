import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./auth.schema";
import { productionOrganizations } from "./organization.schema";

const time = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/**
 * 조직 SSO 제공자(OIDC) 설정. v1은 OIDC만 지원하고 SAML은 별도 항목이다.
 * client_secret은 평문이 아니라 AES-256-GCM 봉투(organization-sso-crypto.ts)로
 * 암호화해 저장한다. 시크릿 원문은 어떤 API 응답에도 내보내지 않는다.
 * issuer는 생성 뒤 바꿀 수 없다(바꾸려면 삭제 후 다시 등록). IdP subject는
 * account 행(provider `sso:<제공자 id>`)으로 연결한다.
 */
export const organizationSsoProviders = pgTable("organization_sso_provider", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => productionOrganizations.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  issuer: text("issuer").notNull(),
  clientId: text("client_id").notNull(),
  clientSecretCiphertext: text("client_secret_ciphertext").notNull(),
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
  check("organization_sso_provider_issuer_check", sql`${table.issuer} ~ '^https://[^/?#]+(/[^?#]*)?$'`),
  check("organization_sso_provider_client_id_check", sql`char_length(${table.clientId}) between 1 and 320`),
  check("organization_sso_provider_ciphertext_check", sql`char_length(${table.clientSecretCiphertext}) between 1 and 8000`),
  check("organization_sso_provider_domains_check", sql`cardinality(${table.allowedDomains}) between 1 and 10`),
]);
