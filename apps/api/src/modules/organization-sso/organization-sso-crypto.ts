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
  return encryptSsoEnvelope({ clientSecret: secret }, key);
}

export function decryptOrganizationSsoSecret(ciphertext: string, key: Buffer): string {
  const parsed = decryptSsoEnvelope(ciphertext, key);
  if (!parsed || typeof parsed !== "object" || typeof (parsed as { clientSecret?: unknown }).clientSecret !== "string") {
    throw new Error("invalid organization sso secret payload");
  }
  return (parsed as { clientSecret: string }).clientSecret;
}

/**
 * SP 서명 개인키 봉투. client_secret과 같은 AES-256-GCM v1 봉투를 쓰되
 * 페이로드 키를 달리해(`spSigningPrivateKey`) 두 종류의 봉투를 서로
 * 바꿔 쓸 수 없게 한다. 개인키 원문은 로그·응답·fixture에 넣지 않는다.
 */
export function encryptSpSigningPrivateKey(privateKeyPem: string, key: Buffer): string {
  return encryptSsoEnvelope({ spSigningPrivateKey: privateKeyPem }, key);
}

export function decryptSpSigningPrivateKey(ciphertext: string, key: Buffer): string {
  const parsed = decryptSsoEnvelope(ciphertext, key);
  if (
    !parsed || typeof parsed !== "object"
    || typeof (parsed as { spSigningPrivateKey?: unknown }).spSigningPrivateKey !== "string"
  ) {
    throw new Error("invalid organization sso secret payload");
  }
  return (parsed as { spSigningPrivateKey: string }).spSigningPrivateKey;
}

function encryptSsoEnvelope(payload: Record<string, string>, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

function decryptSsoEnvelope(ciphertext: string, key: Buffer): unknown {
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
  try {
    return JSON.parse(plaintext) as unknown;
  } catch {
    throw new Error("invalid organization sso secret payload");
  }
}
