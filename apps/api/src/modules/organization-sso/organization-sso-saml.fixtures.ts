import { createPublicKey, createSign, type KeyObject } from "node:crypto";

/**
 * SAML 테스트용 가상 IdP 인증서. 테스트 전용 자체 서명 인증서(CN=idp.example.test,
 * 2036-11-28 만료)의 공개 인증서만 내장한다. 개인키는 커밋하지 않는다.
 *
 * 원래 `organization-sso-saml.fixtures/idp-cert.pem` 파일로 두었으나 `*.pem`이
 * .gitignore 대상이라 커밋되지 않아 새 체크아웃에서는 SAML 테스트가 아예
 * 실행되지 않았다. 공개 인증서는 비밀값이 아니므로 TS 상수로 내장한다.
 */
export const TEST_IDP_CERTIFICATE = [
  "-----BEGIN CERTIFICATE-----",
  "MIIDFzCCAf+gAwIBAgIUPyohxwRqoVZcGD+oQToOTEPwIeYwDQYJKoZIhvcNAQEL",
  "BQAwGzEZMBcGA1UEAwwQaWRwLmV4YW1wbGUudGVzdDAeFw0yNjEyMDIwMTA2NTVa",
  "Fw00NjExMjcwMTA2NTVaMBsxGTAXBgNVBAMMEGlkcC5leGFtcGxlLnRlc3QwggEi",
  "MA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCqiwJDrqzaJBNNE1kTLzMNyIA5",
  "w9JRGz03sBsKbZcl6A9sxZm8LibfV+c2o0n8exkC+EnmdGBmWZ2zQQFrTkT/UM24",
  "dzPTzoR2puzSwUgoxIWLh8dOqzEzfVZUBbLkjcg+xkpLiiGwu9a/unuzOg7onl1s",
  "cQ70pTotS+gkXry1aWyHog4Wqx4TV/9oavDzlM61Ah/ZWpmaeGgfJC+AHk6qvh+9",
  "AivLsG8Mc2AH15KivJk4gzUJRkAtuLkjIc4OEHh4orlREnsyDIprfY69CoSgblPk",
  "ZlrZWUFvTPuaJj+RJ8Qh2J/+9cEMOAbDfCrQt0Z483KR4hoD15NLBysVfwqnAgMB",
  "AAGjUzBRMB0GA1UdDgQWBBRM0QXdtHqqytVF/dm0flXmtIBKtTAfBgNVHSMEGDAW",
  "gBRM0QXdtHqqytVF/dm0flXmtIBKtTAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3",
  "DQEBCwUAA4IBAQAi4Yb2lT9uGSzTj9lJlEoxPd+DSV3Pd7qUlVow7QzHa1ZczNWu",
  "JlK1HT5f5rGpIlmePrP9gTTu9NC6WVYWOrkuIsyO7l01YrWL9FaG39Caxi1tL2+e",
  "esWao6How1vwI3FpZ0FfWniSFtrBtHByzcfIE1xLU3XTKUcqKLgGaKmFTa+XWgXT",
  "5CUEWdrB+6qDyFXqfja4sbeBSu2iPxk65HrFbiAS06ObmecNY4nPERj6AYh2MjxL",
  "Pot2A74fesb+Vny8492dWrK1MujFnvpsBgIF3ByNwohQ8arMkrgonfHo5wGQfrni",
  "+gkH7l/1rD8OiUirR66HqbiL2ez581CAua6p",
  "-----END CERTIFICATE-----",
].join("\n");

/** TEST_IDP_CERTIFICATE의 SHA-256 지문. */
export const TEST_IDP_CERTIFICATE_FINGERPRINT =
  "D1:EE:5E:7E:E7:B3:A7:EE:80:29:F8:0D:A0:47:CD:1F:5C:9D:85:48:6A:E9:F5:E6:A4:9C:39:F4:49:47:F4:08";

/*
 * 테스트용 자체 서명 인증서 생성. Node에는 X.509 발급 API가 없어 최소 DER
 * 인코더로 직접 만든다. SP 서명 키 쌍(개인키+인증서) 테스트에만 쓴다.
 * 생성한 인증서는 X509Certificate로 파싱되는지 테스트에서 직접 검증한다.
 */

function derLength(length: number): Buffer {
  if (length < 128) return Buffer.from([length]);
  const bytes: number[] = [];
  let rest = length;
  while (rest > 0) {
    bytes.unshift(rest & 0xff);
    rest >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derInteger(value: number): Buffer {
  const bytes: number[] = [];
  let rest = value;
  do {
    bytes.unshift(rest & 0xff);
    rest >>= 8;
  } while (rest > 0);
  if (bytes[0] & 0x80) bytes.unshift(0);
  return derTlv(0x02, Buffer.from(bytes));
}

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map(Number);
  const first = Buffer.from([(parts[0] ?? 0) * 40 + (parts[1] ?? 0)]);
  const rest: number[] = [];
  for (const part of parts.slice(2)) {
    const groups: number[] = [];
    let value = part;
    do {
      groups.unshift(value & 0x7f);
      value >>= 7;
    } while (value > 0);
    for (let i = 0; i < groups.length - 1; i++) rest.push((groups[i] ?? 0) | 0x80);
    rest.push(groups[groups.length - 1] ?? 0);
  }
  return derTlv(0x06, Buffer.concat([first, Buffer.from(rest)]));
}

function derUtf8(value: string): Buffer {
  return derTlv(0x0c, Buffer.from(value, "utf8"));
}

function derUtcTime(date: Date): Buffer {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const text = `${pad(date.getUTCFullYear() % 100)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
    + `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTlv(0x17, Buffer.from(text, "ascii"));
}

function derBoolean(value: boolean): Buffer {
  return derTlv(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function derOctetString(content: Buffer): Buffer {
  return derTlv(0x04, content);
}

function derBitString(content: Buffer): Buffer {
  return derTlv(0x03, Buffer.concat([Buffer.from([0]), content]));
}

function derSequence(...parts: Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(parts));
}

function derSet(...parts: Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(parts));
}

function derExplicit(tagNumber: number, content: Buffer): Buffer {
  return derTlv(0xa0 + tagNumber, content);
}

/**
 * 주어진 RSA 개인키에 맞는 자체 서명 인증서(PEM)를 만든다. 주체는
 * `CN=<commonName>` 하나만 둔다. 유효기간은 어제부터 365일이다.
 */
export function mintTestSelfSignedCertificate(privateKey: KeyObject, commonName: string): string {
  const publicKeyDer = createPublicKey(privateKey).export({ format: "der", type: "spki" }) as Buffer;
  // Name(RDNSequence)은 SEQUENCE { SET { SEQUENCE { OID, 값 } } } 구조다.
  const name = derSequence(derSet(derSequence(derOid("2.5.4.3"), derUtf8(commonName))));
  const signatureAlgorithm = derSequence(derOid("1.2.840.113549.1.1.11"), derTlv(0x05, Buffer.alloc(0)));
  const validity = derSequence(
    derUtcTime(new Date(Date.now() - 86_400_000)),
    derUtcTime(new Date(Date.now() + 365 * 86_400_000)),
  );
  const basicConstraints = derSequence(
    derSequence(
      derOid("2.5.29.19"),
      derBoolean(true),
      derOctetString(derSequence(derBoolean(false))),
    ),
  );
  const tbsCertificate = derSequence(
    derExplicit(0, derInteger(2)),
    derInteger(1),
    signatureAlgorithm,
    name,
    validity,
    name,
    publicKeyDer,
    derExplicit(3, basicConstraints),
  );
  const signature = createSign("RSA-SHA256").update(tbsCertificate).sign(privateKey);
  const certificateDer = derSequence(tbsCertificate, signatureAlgorithm, derBitString(signature));
  const body = certificateDer.toString("base64");
  return `-----BEGIN CERTIFICATE-----\n${body.match(/.{1,64}/gu)?.join("\n") ?? body}\n-----END CERTIFICATE-----`;
}
