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
