import { describe, expect, it, vi } from "vitest";

import {
  computeContentCid,
  extractCidText,
  fetchVerifiedContent,
  parseContentCid,
  toIpfsGatewayUrl,
  toIpfsUri,
  verifyContentBytes,
} from "./ipfs-content-address";

// multiformats 공개 테스트 벡터와 같은 값이다 — 빈 바이트와 "hello world"의 raw CID.
const EMPTY_RAW_CID = "bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku";
const HELLO_WORLD_RAW_CID = "bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e";
// Multiformats 14.0.8의 CID.toString(base58btc) 공개 hello-world 벡터.
const HELLO_WORLD_RAW_BASE58_CID = "zb2rhj7crUKTQYRGCRATFaQ6YFLTde2YzdqbbhAASkL9uRDXn";
// IPFS 공식 문서 예시에 쓰이는 dag-pb 파일 CID.
const DAG_PB_CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";

const encoder = new TextEncoder();

describe("computeContentCid", () => {
  it("빈 바이트는 알려진 raw CID와 일치한다", async () => {
    await expect(computeContentCid(new Uint8Array())).resolves.toBe(EMPTY_RAW_CID);
  });

  it("같은 바이트는 항상 같은 CID, 다른 바이트는 다른 CID", async () => {
    const a = await computeContentCid(encoder.encode("hello world"));
    const b = await computeContentCid(encoder.encode("hello world"));
    const c = await computeContentCid(encoder.encode("hello world!"));
    expect(a).toBe(HELLO_WORLD_RAW_CID);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });
});

describe("parseContentCid / extractCidText", () => {
  it("raw CID를 파싱해 코덱·해시를 알려준다", () => {
    const parsed = parseContentCid(HELLO_WORLD_RAW_CID);
    expect(parsed).toMatchObject({
      cid: HELLO_WORLD_RAW_CID,
      version: 1,
      codecName: "raw",
      hashName: "sha2-256",
    });
  });

  it("dag-pb CID도 코덱을 구분해 파싱한다", () => {
    const parsed = parseContentCid(DAG_PB_CID);
    expect(parsed?.codecName).toBe("dag-pb");
    expect(parsed?.codecCode).toBe(0x70);
  });

  it("ipfs:// URI와 게이트웨이 URL에서도 CID를 뽑는다", () => {
    expect(extractCidText(`ipfs://${HELLO_WORLD_RAW_CID}`)).toBe(HELLO_WORLD_RAW_CID);
    expect(extractCidText(`https://ipfs.io/ipfs/${HELLO_WORLD_RAW_CID}`)).toBe(HELLO_WORLD_RAW_CID);
    expect(parseContentCid(`ipfs://${HELLO_WORLD_RAW_CID}`)?.cid).toBe(HELLO_WORLD_RAW_CID);
  });

  it("CIDv0(Base58btc)와 대문자 Base32 CIDv1도 정규화해 파싱한다", () => {
    const cidV0 = "QmY7Yh4UquoXHLPFo2XbhXkhBvFoPwmQUSa92pxnxjQuPU";
    expect(parseContentCid(cidV0)).toMatchObject({
      cid: cidV0,
      version: 0,
      codecCode: 0x70,
      codecName: "dag-pb",
      hashCode: 0x12,
      hashName: "sha2-256",
    });
    expect(parseContentCid(HELLO_WORLD_RAW_CID.toUpperCase())?.cid).toBe(HELLO_WORLD_RAW_CID);
  });

  it("Base58btc CIDv1을 정본 Base32로 바꾸고 해시도 같은 값으로 검증한다", async () => {
    expect(parseContentCid(HELLO_WORLD_RAW_BASE58_CID)?.cid).toBe(HELLO_WORLD_RAW_CID);
    expect(parseContentCid(`ipfs://${HELLO_WORLD_RAW_BASE58_CID}`)?.version).toBe(1);
    expect(toIpfsUri(HELLO_WORLD_RAW_BASE58_CID)).toBe(`ipfs://${HELLO_WORLD_RAW_CID}`);
    await expect(verifyContentBytes(encoder.encode("hello world"), HELLO_WORLD_RAW_BASE58_CID)).resolves.toBe("match");
    await expect(verifyContentBytes(encoder.encode("goodbye"), HELLO_WORLD_RAW_BASE58_CID)).resolves.toBe("mismatch");
    expect(parseContentCid("zQmY7Yh4UquoXHLPFo2XbhXkhBvFoPwmQUSa92pxnxjQuPU")).toBeNull();
    expect(parseContentCid(HELLO_WORLD_RAW_BASE58_CID.slice(0, -1) + "0")).toBeNull();
    expect(parseContentCid("z1" + HELLO_WORLD_RAW_BASE58_CID.slice(1))).toBeNull();
    expect(parseContentCid("z" + "2".repeat(4096))).toBeNull();
    expect(parseContentCid("b" + "a".repeat(4096))).toBeNull();
    expect(extractCidText("https://ipfs.io/" + "a".repeat(8193))).toBeNull();
    // Base58BTC로 인코딩한 비정규 version varint(0x81,0x00)와 digest-length 불일치.
    expect(parseContentCid("z27Erb7Ssx")).toBeNull();
    expect(parseContentCid(HELLO_WORLD_RAW_BASE58_CID.slice(0, -4))).toBeNull();
  });

  it("깨진 입력은 null이다", () => {
    expect(parseContentCid("not-a-cid")).toBeNull();
    expect(parseContentCid("bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku=")).toBeNull();
    expect(parseContentCid("")).toBeNull();
    expect(extractCidText("   ")).toBeNull();
  });

  it("엄격한 멀티베이스·Base32·Base58btc·varint·퍼센트 인코딩 위반을 거절한다", () => {
    // 비정규 Base32 패딩 비트 (마지막 'u'=10100 → 'v'=10101)
    expect(parseContentCid("bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvykv")).toBeNull();

    // 멀티베이스 대소문자 혼용 금지 ('b'+대문자, 'B'+소문자, 혼합)
    expect(parseContentCid(`b${HELLO_WORLD_RAW_CID.slice(1).toUpperCase()}`)).toBeNull();
    expect(parseContentCid(`B${HELLO_WORLD_RAW_CID.slice(1)}`)).toBeNull();
    expect(parseContentCid(`b${HELLO_WORLD_RAW_CID.slice(1, 10).toUpperCase()}${HELLO_WORLD_RAW_CID.slice(10)}`)).toBeNull();

    // 깨진 % 인코딩 게이트웨이 URL은 URIError를 던지지 않고 null을 돌려준다
    expect(extractCidText("https://ipfs.io/ipfs/%E0%A4%A")).toBeNull();
    expect(parseContentCid("https://ipfs.io/ipfs/%E0%A4%A")).toBeNull();

    // 테스트 전용 로컬 base32lower 인코더로 비정규 varint / 53비트 초과 varint 생성
    const encodeB32 = (bytes: Uint8Array) => {
      const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
      let out = "";
      let bits = 0;
      let val = 0;
      for (const byte of bytes) {
        val = (val << 8) | byte;
        bits += 8;
        while (bits >= 5) {
          out += alphabet[(val >>> (bits - 5)) & 31]!;
          bits -= 5;
        }
      }
      if (bits > 0) out += alphabet[(val << (5 - bits)) & 31]!;
      return `b${out}`;
    };
    // 비정규 varint (codec = 0x80 0x00)
    expect(parseContentCid(encodeB32(new Uint8Array([0x01, 0x80, 0x00, 0x12, 0x00])))).toBeNull();
    // 53비트 초과 varint (8번째 바이트 0x10 = bit 53)
    expect(
      parseContentCid(
        encodeB32(new Uint8Array([0x01, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x10, 0x12, 0x00])),
      ),
    ).toBeNull();

    // Base58btc 금지 문자(0, O, I, l) 및 길이/접두사 위반 CIDv0
    const cidV0 = "QmY7Yh4UquoXHLPFo2XbhXkhBvFoPwmQUSa92pxnxjQuPU";
    for (const bad of ["0", "O", "I", "l"]) {
      expect(parseContentCid(`${cidV0.slice(0, -1)}${bad}`)).toBeNull();
    }
    expect(parseContentCid(cidV0.slice(0, -1))).toBeNull();
    expect(parseContentCid(`${cidV0}1`)).toBeNull();
    expect(parseContentCid(`Zm${cidV0.slice(2)}`)).toBeNull();
  });
});

describe("verifyContentBytes", () => {
  it("내용이 같으면 match", async () => {
    await expect(verifyContentBytes(encoder.encode("hello world"), HELLO_WORLD_RAW_CID))
      .resolves.toBe("match");
  });

  it("내용이 다르면 mismatch", async () => {
    await expect(verifyContentBytes(encoder.encode("goodbye"), HELLO_WORLD_RAW_CID))
      .resolves.toBe("mismatch");
  });

  it("dag-pb는 파일 바이트로 직접 검증할 수 없다고 구분한다", async () => {
    await expect(verifyContentBytes(encoder.encode("hello world"), DAG_PB_CID))
      .resolves.toBe("unsupported-codec");
  });

  it("깨진 CID는 invalid-cid", async () => {
    await expect(verifyContentBytes(new Uint8Array(), "???")).resolves.toBe("invalid-cid");
  });
});

describe("링크 생성", () => {
  it("ipfs URI와 게이트웨이 URL을 만든다", () => {
    expect(toIpfsUri(HELLO_WORLD_RAW_CID)).toBe(`ipfs://${HELLO_WORLD_RAW_CID}`);
    expect(toIpfsGatewayUrl(HELLO_WORLD_RAW_CID)).toBe(
      `https://ipfs.io/ipfs/${HELLO_WORLD_RAW_CID}`,
    );
    expect(toIpfsGatewayUrl(HELLO_WORLD_RAW_CID, "https://dweb.link/")).toBe(
      `https://dweb.link/ipfs/${HELLO_WORLD_RAW_CID}`,
    );
    expect(toIpfsGatewayUrl("junk")).toBeNull();
  });
});

describe("fetchVerifiedContent", () => {
  it("주입된 fetcher에 정규화된 ipfs:// URI로 요청한다", async () => {
    const fetcher = vi.fn(async () => new Response("hello world"));
    const response = await fetchVerifiedContent(`https://ipfs.io/ipfs/${HELLO_WORLD_RAW_CID}`, fetcher);
    expect(fetcher).toHaveBeenCalledWith(`ipfs://${HELLO_WORLD_RAW_CID}`);
    await expect(response.text()).resolves.toBe("hello world");
  });

  it("깨진 CID는 fetcher를 부르기 전에 던진다", async () => {
    const fetcher = vi.fn(async () => new Response(""));
    await expect(fetchVerifiedContent("junk", fetcher)).rejects.toThrow("CID 형식");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
