import {
  createHash,
  createPrivateKey,
  sign as signPayload,
} from "node:crypto";

/**
 * Sign in with Apple 서버 설정·client secret 생성.
 * 로그인 인가 코드 교환과 refresh token 해지(revoke)가 같은
 * Services ID·Team ID·Key ID·.p8 키 설정을 공유한다.
 * 설정이 없거나 형식이 틀리면 닫힌 상태로 동작한다.
 */

function env(key: string): string | undefined {
  const value = process.env[key];
  return value && value.trim() ? value.trim() : undefined;
}

export function appleClientId(): string | undefined {
  return env("APPLE_SERVICE_ID") ?? env("APPLE_CLIENT_ID");
}

function applePrivateKey(): string | undefined {
  const raw = env("APPLE_PRIVATE_KEY");
  return raw?.replaceAll("\\n", "\n");
}

export function appleAuthorizationConfigured(): boolean {
  const clientId = appleClientId();
  const teamId = env("APPLE_TEAM_ID");
  const keyId = env("APPLE_KEY_ID");
  const privateKey = applePrivateKey();
  if (
    !clientId
    || !/^[A-Za-z0-9.-]{3,255}$/u.test(clientId)
    || !teamId
    || !/^[A-Z0-9]{10}$/u.test(teamId)
    || !keyId
    || !/^[A-Z0-9]{10}$/u.test(keyId)
    || !privateKey
  ) return false;
  try {
    const key = createPrivateKey(privateKey);
    return key.asymmetricKeyType === "ec"
      && key.asymmetricKeyDetails?.namedCurve === "prime256v1";
  } catch {
    return false;
  }
}

export function appleNonceForState(state: string): string {
  return createHash("sha256").update(state, "utf8").digest("base64url");
}

function encodeJwtPart(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

/** Apple token/revoke endpoint용 ES256 client secret(5분 수명). */
export function createAppleClientSecret(now = Date.now()): string {
  const clientId = appleClientId();
  const teamId = env("APPLE_TEAM_ID");
  const keyId = env("APPLE_KEY_ID");
  const privateKey = applePrivateKey();
  if (!clientId || !teamId || !keyId || !privateKey) {
    throw new Error("Apple Sign in is not fully configured");
  }
  const issuedAt = Math.floor(now / 1000);
  const header = encodeJwtPart({ alg: "ES256", kid: keyId, typ: "JWT" });
  const payload = encodeJwtPart({
    iss: teamId,
    iat: issuedAt,
    exp: issuedAt + 5 * 60,
    aud: "https://appleid.apple.com",
    sub: clientId,
  });
  const signingInput = `${header}.${payload}`;
  const signingKey = createPrivateKey(privateKey);
  if (
    signingKey.asymmetricKeyType !== "ec"
    || signingKey.asymmetricKeyDetails?.namedCurve !== "prime256v1"
  ) {
    throw new Error("Apple private key must be a P-256 EC key");
  }
  const signature = signPayload(
    "sha256",
    Buffer.from(signingInput, "ascii"),
    {
      key: signingKey,
      dsaEncoding: "ieee-p1363",
    },
  );
  return `${signingInput}.${signature.toString("base64url")}`;
}
