import { describe, expect, it } from "vitest";
import {
  decryptOrganizationSsoSecret,
  decryptSpSigningPrivateKey,
  encryptOrganizationSsoSecret,
  encryptSpSigningPrivateKey,
  resolveOrganizationSsoEncryptionKey,
} from "./organization-sso-crypto";

const KEY = Buffer.alloc(32, 7);
const OTHER_KEY = Buffer.alloc(32, 8);

describe("organization-sso secret envelope", () => {
  it("암호화·복호화가 왕복한다", () => {
    const ciphertext = encryptOrganizationSsoSecret("client-secret-123", KEY);
    expect(ciphertext.startsWith("v1.")).toBe(true);
    expect(decryptOrganizationSsoSecret(ciphertext, KEY)).toBe("client-secret-123");
  });

  it("같은 시크릿도 매번 다른 봉투가 된다(무작위 IV)", () => {
    const first = encryptOrganizationSsoSecret("same-secret", KEY);
    const second = encryptOrganizationSsoSecret("same-secret", KEY);
    expect(first).not.toBe(second);
    expect(decryptOrganizationSsoSecret(first, KEY)).toBe("same-secret");
    expect(decryptOrganizationSsoSecret(second, KEY)).toBe("same-secret");
  });

  it("위조된 봉투·다른 키로는 열리지 않는다", () => {
    const ciphertext = encryptOrganizationSsoSecret("client-secret-123", KEY);
    const tampered = `${ciphertext.slice(0, -2)}AA`;
    expect(() => decryptOrganizationSsoSecret(tampered, KEY)).toThrow();
    expect(() => decryptOrganizationSsoSecret(ciphertext, OTHER_KEY)).toThrow();
    expect(() => decryptOrganizationSsoSecret("v2.aa.bb.cc", KEY)).toThrow();
    expect(() => decryptOrganizationSsoSecret("not-an-envelope", KEY)).toThrow();
  });

  it("암호화 키는 base64 32바이트만 받는다", () => {
    expect(resolveOrganizationSsoEncryptionKey({ ORGANIZATION_SSO_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64") })?.byteLength).toBe(32);
    expect(resolveOrganizationSsoEncryptionKey({ ORGANIZATION_SSO_ENCRYPTION_KEY: "too-short" })).toBeNull();
    expect(resolveOrganizationSsoEncryptionKey({})).toBeNull();
  });

  it("SP 서명 개인키 봉투도 왕복하고 client_secret 봉투와 바꿔 쓸 수 없다", () => {
    const keyPem = "-----BEGIN PRIVATE KEY-----\nQUJD\n-----END PRIVATE KEY-----";
    const signingCiphertext = encryptSpSigningPrivateKey(keyPem, KEY);
    expect(signingCiphertext.startsWith("v1.")).toBe(true);
    expect(decryptSpSigningPrivateKey(signingCiphertext, KEY)).toBe(keyPem);
    const secretCiphertext = encryptOrganizationSsoSecret("client-secret-123", KEY);
    expect(() => decryptSpSigningPrivateKey(secretCiphertext, KEY)).toThrow();
    expect(() => decryptOrganizationSsoSecret(signingCiphertext, KEY)).toThrow();
    expect(() => decryptSpSigningPrivateKey(signingCiphertext, OTHER_KEY)).toThrow();
  });
});
