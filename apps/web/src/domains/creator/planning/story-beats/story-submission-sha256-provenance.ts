/**
 * 무외부의존성 선할당 TypedArray 기반 NIST FIPS 180-4 표준 SHA-256 암호학적 해시 커널 및
 * 웹툰 플랫폼 출고 마스터 패키지 콘텐츠 출처 증명(Content Provenance & Asset Integrity) 매니페스트 엔진.
 *
 * - 동기(synchronous) 환경에서도 WebCrypto 비동기 대기 없이 모든 출고 산출물(PNG·GLB·ASE·ASS·FCPXML·OTIO 등)의
 *   정확한 256비트 SHA-256 다이제스트와 정렬된 패키지 루트 머클(Root Digest) 서명을 계산·검증한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

// 블록 루프 내부 힙 할당 0B를 위한 재사용 메시지 스케줄 링
const REUSABLE_W = new Uint32Array(64);

const HEX_LUT: readonly string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, "0"),
);

/**
 * NIST FIPS 180-4 표준 SHA-256 32바이트 다이제스트를 선할당 `Uint32Array(64)` 스케줄 위에서 계산한다.
 */
export function computeFips180Sha256Bytes(input: Uint8Array): Uint8Array {
  const byteLen = input.length;
  const bitLenHi = Math.floor((byteLen * 8) / 0x100000000);
  const bitLenLo = (byteLen * 8) >>> 0;

  // byteLen + 1(0x80) + 8(64-bit length) 를 64바이트 배수로 패딩
  const paddedLen = (byteLen + 9 + 63) & ~63;
  const padded = new Uint8Array(paddedLen);
  padded.set(input, 0);
  padded[byteLen] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi >>> 0, false);
  view.setUint32(paddedLen - 4, bitLenLo >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      REUSABLE_W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = REUSABLE_W[i - 15]!;
      const w2 = REUSABLE_W[i - 2]!;
      const s0 = (((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3)) >>> 0;
      const s1 = (((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10)) >>> 0;
      REUSABLE_W[i] = (REUSABLE_W[i - 16]! + s0 + REUSABLE_W[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i]! + REUSABLE_W[i]!) >>> 0;
      const S0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const outView = new DataView(digest.buffer);
  outView.setUint32(0, h0 >>> 0, false);
  outView.setUint32(4, h1 >>> 0, false);
  outView.setUint32(8, h2 >>> 0, false);
  outView.setUint32(12, h3 >>> 0, false);
  outView.setUint32(16, h4 >>> 0, false);
  outView.setUint32(20, h5 >>> 0, false);
  outView.setUint32(24, h6 >>> 0, false);
  outView.setUint32(28, h7 >>> 0, false);
  return digest;
}

export function computeFips180Sha256Hex(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = computeFips180Sha256Bytes(bytes);
  let hex = "";
  for (let i = 0; i < 32; i += 1) {
    hex += HEX_LUT[digest[i]!]!;
  }
  return hex;
}

export interface ProvenanceHashedFileEntry {
  readonly path: string;
  readonly byteLength: number;
  readonly sha256: string;
  readonly aiGenerated: boolean;
}

export interface SubmissionSha256ProvenanceManifest {
  readonly schemaVersion: 1;
  readonly kind: "toonstudio-c2pa-sha256-provenance-manifest";
  readonly hashAlgorithm: "FIPS-180-4-SHA-256";
  readonly projectId: string;
  readonly title: string;
  readonly assetCount: number;
  readonly aiGeneratedCutCount: number;
  readonly humanAuthoredOrLocalCutCount: number;
  readonly files: readonly ProvenanceHashedFileEntry[];
  readonly packageRootSha256: string;
}

/**
 * 마스터 패키지에 수록되는 파일 엔트리 전체의 개별 SHA-256 해시와
 * 사전순 정규화 루트 다이제스트(`packageRootSha256`), AI 생성/수작업 출처 집계를 생성한다.
 */
export function buildSubmissionSha256ProvenanceManifest(
  doc: PlotrDocumentState,
  rawEntries: readonly { readonly path: string; readonly bytes: Uint8Array }[],
): SubmissionSha256ProvenanceManifest {
  const aiGeneratedCutCount = doc.cuts.filter(
    (c) =>
      Boolean(c.generatedImage) &&
      c.generatedImage?.origin !== "imported" &&
      c.generatedImage?.origin !== "rendered" &&
      !c.generatedImage?.model.startsWith("local-"),
  ).length;
  const humanAuthoredOrLocalCutCount = Math.max(0, doc.cuts.length - aiGeneratedCutCount);

  const files: ProvenanceHashedFileEntry[] = [...rawEntries]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((entry) => ({
      path: entry.path,
      byteLength: entry.bytes.length,
      sha256: computeFips180Sha256Hex(entry.bytes),
      aiGenerated: aiGeneratedCutCount > 0 && entry.path.endsWith(".png"),
    }));

  const canonicalRootInput = files
    .map((f) => `${f.sha256}  ${f.byteLength}  ${f.path}`)
    .join("\n");
  const packageRootSha256 = computeFips180Sha256Hex(canonicalRootInput);

  return {
    schemaVersion: 1,
    kind: "toonstudio-c2pa-sha256-provenance-manifest",
    hashAlgorithm: "FIPS-180-4-SHA-256",
    projectId: doc.projectId,
    title: doc.title || "스토리 아틀리에",
    assetCount: files.length,
    aiGeneratedCutCount,
    humanAuthoredOrLocalCutCount,
    files,
    packageRootSha256,
  };
}

/**
 * 매니페스트의 모든 파일 SHA-256과 루트 다이제스트가 실제 바이트 페이로드와 100% 일치하는지 검증한다.
 */
export function verifySubmissionSha256Provenance(
  manifest: SubmissionSha256ProvenanceManifest,
  actualEntries: readonly { readonly path: string; readonly bytes: Uint8Array }[],
): { readonly valid: boolean; readonly mismatchedPaths: readonly string[] } {
  const byPath = new Map(actualEntries.map((e) => [e.path, e.bytes]));
  const mismatched: string[] = [];

  for (const item of manifest.files) {
    const payload = byPath.get(item.path);
    if (!payload || payload.length !== item.byteLength) {
      mismatched.push(item.path);
      continue;
    }
    if (computeFips180Sha256Hex(payload) !== item.sha256) {
      mismatched.push(item.path);
    }
  }

  const expectedRoot = computeFips180Sha256Hex(
    manifest.files.map((f) => `${f.sha256}  ${f.byteLength}  ${f.path}`).join("\n"),
  );
  if (expectedRoot !== manifest.packageRootSha256) {
    mismatched.push("<packageRootSha256>");
  }

  return {
    valid: mismatched.length === 0,
    mismatchedPaths: mismatched,
  };
}

/**
 * 워크벤치 04 출력 단계에서 원고 대본·컷 프롬프트·캐릭터 시트·설정집의 SHA-256 출처 증명서를 단독 JSON으로 직렬화한다.
 */
export function buildStandaloneDocumentProvenanceJson(doc: PlotrDocumentState): string {
  const encoder = new TextEncoder();
  const virtualEntries: { readonly path: string; readonly bytes: Uint8Array }[] = [
    { path: "script/raw-script.txt", bytes: encoder.encode(doc.rawScript) },
    {
      path: "assets/consistency-bible.json",
      bytes: encoder.encode(
        JSON.stringify(
          doc.assets.map((a) => ({
            id: a.id,
            category: a.category,
            name: a.name,
            swatchOklch: a.swatchOklch,
          })),
        ),
      ),
    },
    ...doc.cuts.map((c, idx) => ({
      path: `cuts/cut-${String(idx + 1).padStart(2, "0")}.json`,
      bytes: encoder.encode(
        JSON.stringify({
          id: c.id,
          sceneTitle: c.sceneTitle,
          actionSummary: c.actionSummary,
          dialogues: c.dialogues,
          imageFingerprint: c.generatedImage?.inputFingerprint ?? null,
          imageOrigin: c.generatedImage?.origin ?? null,
        }),
      ),
    })),
  ];

  return (
    JSON.stringify(buildSubmissionSha256ProvenanceManifest(doc, virtualEntries), null, 2) + "\n"
  );
}
