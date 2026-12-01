import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * 조직 SSO client_secret 봉투. 운영 통합(구글 워크스페이스) 자격 증명과 같은
 * AES-256-GCM v1 봉투(`v1.<iv>.<tag>.<ciphertext>`)를 쓴다. 키는 환경변수
 * ORGANIZATION_SSO_ENCRYPTION_KEY(base64 32바이트)에서만 읽는다.
 * 시크릿 원문은 로그·응답·fixture에 넣지 않는다.
 */

const AUTH_TAG_LENGTH = 16;

export function resolveOrganizationSsoEncryptionKey(
  env: Partial<Record<string, string | undefined>> = process.env,
): Buffer | null {
  const raw = env.ORGANIZATION_SSO_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  try {
    const key = Buffer.from(raw, "base64");
    return key.byteLength === 32 ? key : null;
  } catch {
    return null;
  }
}

export function encryptOrganizationSsoSecret(secret: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify({ clientSecret: secret }), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptOrganizationSsoSecret(ciphertext: string, key: Buffer): string {
  const [version, ivRaw, tagRaw, bodyRaw, ...extra] = ciphertext.split(".");
  if (version !== "v1" || !ivRaw || !tagRaw || !bodyRaw || extra.length > 0) {
    throw new Error("invalid organization sso secret envelope");
  }
  const tag = Buffer.from(tagRaw, "base64url");
  if (tag.length !== AUTH_TAG_LENGTH) {
    throw new Error("invalid organization sso secret envelope");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivRaw, "base64url"),
    { authTagLength: AUTH_TAG_LENGTH },
  );
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(bodyRaw, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext) as unknown;
  } catch {
    throw new Error("invalid organization sso secret payload");
  }
  if (!parsed || typeof parsed !== "object" || typeof (parsed as { clientSecret?: unknown }).clientSecret !== "string") {
    throw new Error("invalid organization sso secret payload");
  }
  return (parsed as { clientSecret: string }).clientSecret;
}
