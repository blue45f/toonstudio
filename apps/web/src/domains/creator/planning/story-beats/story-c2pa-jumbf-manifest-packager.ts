/**
 * C2PA(Coalition for Content Provenance and Authenticity) · ISO/IEC 19566-5 JUMBF 바이너리 슈퍼박스 직렬화기 및
 * RFC 6962 도메인 분리 이진 SHA-256 머클 해시 트리(Merkle Provenance Tree) 창작 출처 투명성 증명서 엔진.
 *
 * - 컷별 창작 출처(`human-imported`, `procedural-rendered`, `ai-assisted`, `script-authored`)를 전수 집계하고
 *   단일 선할당 `Uint8Array` 위에 빅엔디안 ISO BMFF `jumb` -> (`jumd` + `json`) 슈퍼박스를 직렬화·역파싱 검증한다.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import { computeFips180Sha256Bytes, computeFips180Sha256Hex } from "./story-submission-sha256-provenance";

export type CutProvenanceOriginClass =
  | "human-imported"
  | "procedural-rendered"
  | "ai-assisted"
  | "script-authored";

export interface CutProvenanceLedgerEntry {
  readonly cutNumber: number;
  readonly cutId: string;
  readonly sceneTitle: string;
  readonly originClass: CutProvenanceOriginClass;
  readonly digitalSourceTypeUri: string;
  readonly leafSha256: string;
}

export interface EpisodeAuthorshipDisclosureSummary {
  readonly totalCutCount: number;
  readonly humanImportedCount: number;
  readonly proceduralRenderedCount: number;
  readonly aiAssistedCount: number;
  readonly scriptAuthoredCount: number;
  readonly humanAndProceduralPct: number;
  readonly merkleRootSha256: string;
  readonly entries: readonly CutProvenanceLedgerEntry[];
  readonly badgeLabelKo: string;
}

// ISO/IEC 19566-5 C2PA Manifest Store JUMBF Type UUID: 63327061-0011-0010-8000-00aa00389b71 ("c2pa" prefix)
const C2PA_MANIFEST_JUMBF_UUID = new Uint8Array([
  0x63, 0x32, 0x70, 0x61, 0x00, 0x11, 0x00, 0x10,
  0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
]);

const FOURCC_JUMB = 0x6a756d62; // "jumb"
const FOURCC_JUMD = 0x6a756d64; // "jumd"
const FOURCC_JSON = 0x6a736f6e; // "json"

const IPTC_SOURCE_URIS: Readonly<Record<CutProvenanceOriginClass, string>> = Object.freeze({
  "human-imported": "http://cv.iptc.org/newscodes/digitalsourcetype/humanEdits",
  "procedural-rendered": "http://cv.iptc.org/newscodes/digitalsourcetype/softwareImage",
  "ai-assisted": "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia",
  "script-authored": "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCreation",
});

function classifyCutOrigin(cut: PlotrCutCard): CutProvenanceOriginClass {
  const img = cut.generatedImage;
  if (!img) return cut.contiSketchDataUrl ? "human-imported" : "script-authored";
  if (img.origin === "imported") return "human-imported";
  if (img.origin === "rendered" || img.model.startsWith("local-")) return "procedural-rendered";
  return "ai-assisted";
}

function bytesToLowerHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += (bytes[i] ?? 0).toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * RFC 6962 도메인 분리(`0x00 || leaf`, `0x01 || left || right`) 규약으로
 * 32바이트 리프 다이제스트 배열의 이진 SHA-256 머클 루트를 계산한다.
 */
export function computeRfc6962MerkleRootSha256(leafPayloads: readonly Uint8Array[]): string {
  if (leafPayloads.length === 0) {
    return computeFips180Sha256Hex("toonstudio-empty-merkle-tree");
  }
  const leafBuf = new Uint8Array(65);
  let level: Uint8Array[] = leafPayloads.map((payload) => {
    const pre = new Uint8Array(1 + payload.length);
    pre[0] = 0x00;
    pre.set(payload, 1);
    return computeFips180Sha256Bytes(pre);
  });

  while (level.length > 1) {
    const nextLevel: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i]!;
      const right = level[i + 1];
      if (!right) {
        nextLevel.push(left);
      } else {
        leafBuf[0] = 0x01;
        leafBuf.set(left, 1);
        leafBuf.set(right, 33);
        nextLevel.push(computeFips180Sha256Bytes(leafBuf));
      }
    }
    level = nextLevel;
  }
  return bytesToLowerHex(level[0]!);
}

/**
 * 회차 전 컷의 인간 수작업·절차적 렌더링·AI 보조 비율과 이진 머클 루트를 산출한다.
 */
export function auditEpisodeAuthorshipDisclosure(
  doc: PlotrDocumentState,
): EpisodeAuthorshipDisclosureSummary {
  const encoder = new TextEncoder();
  let humanImportedCount = 0;
  let proceduralRenderedCount = 0;
  let aiAssistedCount = 0;
  let scriptAuthoredCount = 0;

  const leafPayloads: Uint8Array[] = [];
  const entries: CutProvenanceLedgerEntry[] = doc.cuts.map((cut, idx) => {
    const originClass = classifyCutOrigin(cut);
    if (originClass === "human-imported") humanImportedCount += 1;
    else if (originClass === "procedural-rendered") proceduralRenderedCount += 1;
    else if (originClass === "ai-assisted") aiAssistedCount += 1;
    else scriptAuthoredCount += 1;

    const canonical = JSON.stringify({
      projectId: doc.projectId,
      cutNumber: idx + 1,
      cutId: cut.id,
      originClass,
      fingerprint: cut.generatedImage?.inputFingerprint ?? "script-canonical",
      dialogueCount: cut.dialogues.length,
    });
    const payload = encoder.encode(canonical);
    leafPayloads.push(payload);

    return {
      cutNumber: idx + 1,
      cutId: cut.id,
      sceneTitle: cut.sceneTitle,
      originClass,
      digitalSourceTypeUri: IPTC_SOURCE_URIS[originClass],
      leafSha256: computeFips180Sha256Hex(payload),
    };
  });

  const total = doc.cuts.length;
  const nonAiCount = humanImportedCount + proceduralRenderedCount + scriptAuthoredCount;
  const humanAndProceduralPct = total > 0 ? Math.round((nonAiCount / total) * 100) : 100;
  const merkleRootSha256 = computeRfc6962MerkleRootSha256(leafPayloads);

  const badgeLabelKo =
    aiAssistedCount === 0
      ? `수작업·절차렌더 100% (AI 생성 0컷)`
      : `직접·절차 ${humanAndProceduralPct}% · AI 보조 ${aiAssistedCount}컷 공시`;

  return {
    totalCutCount: total,
    humanImportedCount,
    proceduralRenderedCount,
    aiAssistedCount,
    scriptAuthoredCount,
    humanAndProceduralPct,
    merkleRootSha256,
    entries,
    badgeLabelKo,
  };
}

export interface CompiledC2paJumbfResult {
  readonly jumbfBytes: Uint8Array;
  readonly manifestLabel: string;
  readonly disclosure: EpisodeAuthorshipDisclosureSummary;
}

/**
 * 회차 출처 원장과 머클 루트를 ISO/IEC 19566-5 JUMBF 슈퍼박스(`jumb` -> `jumd` + `json`) 바이너리(`.jumbf`)로 직렬화한다.
 */
export function compileEpisodeC2paJumbfManifestBytes(
  doc: PlotrDocumentState,
): CompiledC2paJumbfResult {
  const disclosure = auditEpisodeAuthorshipDisclosure(doc);
  const encoder = new TextEncoder();
  const safeId = (doc.projectId.trim() || "episode").replace(/[^A-Za-z0-9_-]+/gu, "-");
  const manifestLabel = `urn:c2pa:toonstudio:${safeId}`;
  const labelBytes = encoder.encode(manifestLabel);

  const c2paClaimPayload = {
    claim_generator: "ToonStudio_Story_Atelier_C2PA_Engine",
    dc_title: doc.title.trim() || "Story Episode",
    instance_id: `xmp:iid:${safeId}`,
    alg: "sha256",
    merkle_root_sha256: disclosure.merkleRootSha256,
    assertions: [
      {
        label: "c2pa.actions",
        data: {
          actions: disclosure.entries.map((e) => ({
            action: e.originClass === "human-imported" ? "c2pa.opened" : "c2pa.created",
            softwareAgent: "ToonStudio Story Atelier",
            digitalSourceType: e.digitalSourceTypeUri,
            parameters: {
              cutNumber: e.cutNumber,
              cutId: e.cutId,
              leafSha256: e.leafSha256,
            },
          })),
        },
      },
      {
        label: "toonstudio.authorship.summary",
        data: {
          totalCutCount: disclosure.totalCutCount,
          humanImportedCount: disclosure.humanImportedCount,
          proceduralRenderedCount: disclosure.proceduralRenderedCount,
          aiAssistedCount: disclosure.aiAssistedCount,
          scriptAuthoredCount: disclosure.scriptAuthoredCount,
          humanAndProceduralPct: disclosure.humanAndProceduralPct,
        },
      },
    ],
  };

  const jsonBytes = encoder.encode(JSON.stringify(c2paClaimPayload));

  // jumd box: 8B header + 16B UUID + 1B toggles(0x03: requestable + label present) + labelBytes + 1B NUL
  const jumdLen = 8 + 16 + 1 + labelBytes.length + 1;
  // json box: 8B header + jsonBytes
  const jsonBoxLen = 8 + jsonBytes.length;
  // outer jumb superbox: 8B header + jumdLen + jsonBoxLen
  const totalLen = 8 + jumdLen + jsonBoxLen;

  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);

  // 1) Root jumb superbox (Big-Endian per ISO/IEC 19566-5 / ISO BMFF)
  view.setUint32(0, totalLen, false);
  view.setUint32(4, FOURCC_JUMB, false);

  // 2) Child jumd description box
  let cursor = 8;
  view.setUint32(cursor, jumdLen, false);
  view.setUint32(cursor + 4, FOURCC_JUMD, false);
  out.set(C2PA_MANIFEST_JUMBF_UUID, cursor + 8);
  out[cursor + 24] = 0x03;
  out.set(labelBytes, cursor + 25);
  out[cursor + 25 + labelBytes.length] = 0x00;
  cursor += jumdLen;

  // 3) Child json content box
  view.setUint32(cursor, jsonBoxLen, false);
  view.setUint32(cursor + 4, FOURCC_JSON, false);
  out.set(jsonBytes, cursor + 8);

  return {
    jumbfBytes: out,
    manifestLabel,
    disclosure,
  };
}

export interface InspectedC2paJumbfSummary {
  readonly valid: boolean;
  readonly totalByteLength: number;
  readonly manifestLabel: string;
  readonly merkleRootSha256: string;
  readonly assertionCount: number;
  readonly hasC2paUuid: boolean;
}

/** 생성된 `.jumbf` 바이너리 슈퍼박스의 빅엔디안 박스 경계·C2PA UUID·NUL 라벨·JSON 클레임을 역파싱 검증한다. */
export function inspectC2paJumbfSuperbox(jumbfBytes: Uint8Array): InspectedC2paJumbfSummary {
  if (jumbfBytes.byteLength < 42) {
    throw new Error("JUMBF 슈퍼박스 최소 헤더 길이보다 작아요.");
  }
  const view = new DataView(jumbfBytes.buffer, jumbfBytes.byteOffset, jumbfBytes.byteLength);
  const rootLen = view.getUint32(0, false);
  const rootType = view.getUint32(4, false);
  if (rootType !== FOURCC_JUMB || rootLen !== jumbfBytes.byteLength) {
    throw new Error("유효한 ISO 19566-5 jumb 슈퍼박스 헤더가 아니에요.");
  }

  const jumdLen = view.getUint32(8, false);
  const jumdType = view.getUint32(12, false);
  if (jumdType !== FOURCC_JUMD || jumdLen < 26 || 8 + jumdLen >= rootLen) {
    throw new Error("JUMBF jumd 설명 박스가 손상됐어요.");
  }

  let hasC2paUuid = true;
  for (let i = 0; i < 16; i += 1) {
    if (jumbfBytes[16 + i] !== C2PA_MANIFEST_JUMBF_UUID[i]) hasC2paUuid = false;
  }

  const decoder = new TextDecoder();
  const labelSlice = jumbfBytes.subarray(33, 8 + jumdLen - 1);
  const manifestLabel = decoder.decode(labelSlice);

  const jsonOffset = 8 + jumdLen;
  const jsonBoxLen = view.getUint32(jsonOffset, false);
  const jsonBoxType = view.getUint32(jsonOffset + 4, false);
  if (jsonBoxType !== FOURCC_JSON || jsonOffset + jsonBoxLen !== rootLen) {
    throw new Error("JUMBF json 페이로드 박스 길이가 루트 슈퍼박스와 일치하지 않아요.");
  }

  const jsonText = decoder.decode(jumbfBytes.subarray(jsonOffset + 8, jsonOffset + jsonBoxLen));
  const parsed = JSON.parse(jsonText) as {
    merkle_root_sha256?: string;
    assertions?: unknown[];
  };
  const merkleRootSha256 = parsed.merkle_root_sha256 ?? "";
  const assertionCount = Array.isArray(parsed.assertions) ? parsed.assertions.length : 0;

  return {
    valid:
      hasC2paUuid &&
      manifestLabel.startsWith("urn:c2pa:toonstudio:") &&
      /^[0-9a-f]{64}$/u.test(merkleRootSha256) &&
      assertionCount >= 2,
    totalByteLength: rootLen,
    manifestLabel,
    merkleRootSha256,
    assertionCount,
    hasC2paUuid,
  };
}

export function triggerStoryJumbfDownload(filename: string, jumbfBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(jumbfBytes.byteLength);
    copy.set(jumbfBytes);
    const blob = new Blob([copy.buffer], { type: "application/c2pa" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
