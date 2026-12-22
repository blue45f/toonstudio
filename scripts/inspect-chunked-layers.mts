/**
 * 실원고의 레이어 순서·본문 해시·벡터 목록과 지정한 좌표의 디코드 값을 대조한다.
 * 출력은 로컬 검토용이다. RGBA는 레이어 불투명도·마스크·합성 적용 전의 직선 RGBA8이다.
 */
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";

import { ClipDocumentError, importChunkedSqliteDocument, type ClipDocumentImportResult } from "../packages/studio-format-gateway/src/chunked-sqlite-document.ts";
import { openNodeSqlite } from "../tests/corpus/formats/node-sqlite-clip-reader.ts";

import { describeReadFailure, describeUnexpectedError, isEntryPoint } from "./inspect-chunked-common.mts";

const USAGE = [
  "사용법: node --import tsx scripts/inspect-chunked-layers.mts [--] <원고> [레이어번호 x y]...",
  "번호는 0부터 센다. x, y는 캔버스 왼쪽 위가 (0, 0)인 픽셀 좌표다. 결과는 로컬 전용 JSON이다.",
].join("\n");

interface Probe {
  readonly index: number;
  readonly x: number;
  readonly y: number;
}

class ProbeError extends Error {}

function textHash(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** 레이어 순서는 결과 배열과 같다. 같은 폴더 안에서는 위에서 아래로 읽는다. */
function buildLayerReport(doc: ClipDocumentImportResult, probes: readonly Probe[]) {
  const { width, height, resolution } = doc.canvas;
  const sampled = probes.map(({ index, x, y }) => {
    if (x >= width || y >= height) {
      throw new ProbeError("좌표가 캔버스 밖에 있습니다. 캔버스 안의 좌표로 다시 실행하세요.");
    }
    const layer = doc.layers[index];
    if (!layer?.extent || !layer.pixels) throw new ProbeError(`레이어 ${index}에 판독한 픽셀이 없습니다.`);
    const { extent, pixels } = layer;
    const dx = x - extent.x;
    const dy = y - extent.y;
    if (dx < 0 || dx >= extent.width || dy < 0 || dy >= extent.height) {
      throw new ProbeError(`좌표 (${x}, ${y})가 레이어 ${index}의 픽셀 범위를 벗어났습니다.`);
    }
    const start = (dy * extent.width + dx) * 4;
    return { index, x, y, rgba: Array.from(pixels.subarray(start, start + 4)) };
  });
  const layers = doc.layers.map(layer => ({
    index: layer.index,
    parentIndex: layer.parentIndex,
    kind: layer.kind,
    nameSha256: textHash(layer.name),
    visible: layer.visible,
    effectiveVisible: layer.effectiveVisible,
    timelineHidden: layer.timelineHidden,
    transform: layer.transform,
    maskTransform: layer.maskTransform,
    editLocked: layer.editLocked,
    transparencyLocked: layer.transparencyLocked,
    opacity: layer.opacity,
    clipToBelow: layer.clipToBelow,
    clipBase: layer.clipBase,
    outputAttribute: layer.outputAttribute,
    compositeMode: layer.compositeMode,
    passThrough: layer.passThrough,
    placement: layer.placement,
    extent: layer.extent,
    storedBlocks: layer.storedBlocks,
    mask: layer.mask && { enabled: layer.mask.enabled, extent: layer.mask.extent, hasValues: layer.mask.values !== null },
    textGroups: layer.text?.groups.map(group => ({
      sha256: textHash(group.text), utf16Length: group.text.length, truncated: group.textTruncated,
      fontSizePt: group.fontSizePt, balloonIndex: group.balloonIndex,
    })) ?? null,
    vector: layer.vector && {
      lists: layer.vector.lists.map(list => ({
        role: list.role, objects: list.objects.length, points: list.pointCount, truncated: list.truncated,
      })),
      listsTruncated: layer.vector.listsTruncated,
    },
  }));
  return { sha256: doc.source.sha256, width, height, resolution, timeline: doc.timeline, layers, probes: sampled };
}

async function runLayerInspectCli(argv: readonly string[]): Promise<number> {
  if (argv.length === 1 && (argv[0] === "-h" || argv[0] === "--help")) {
    console.log(USAGE);
    return 0;
  }
  const delimited = argv[0] === "--";
  const [file, ...coordinates] = delimited ? argv.slice(1) : argv;
  if (!file || (!delimited && file.startsWith("-")) || coordinates.length % 3 !== 0 ||
      coordinates.some(arg => !/^-?\d+$/u.test(arg) || !Number.isSafeInteger(Number(arg)) || Number(arg) < 0)) {
    console.error(USAGE);
    return 2;
  }
  const probes: Probe[] = [];
  for (let i = 0; i < coordinates.length; i += 3) {
    probes.push({ index: Number(coordinates[i]), x: Number(coordinates[i + 1]), y: Number(coordinates[i + 2]) });
  }

  let source: Blob;
  try {
    if (!(await stat(file)).isFile()) {
      console.error("일반 파일만 읽을 수 있습니다.");
      return 1;
    }
    // Blob.size로 가져오기 한도를 검사한 뒤에만 판독기가 원고 바이트를 읽는다.
    source = await openAsBlob(file);
  } catch (error) {
    console.error(describeReadFailure(error));
    return 1;
  }
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  try {
    const doc = await importChunkedSqliteDocument(source, { openSqlite: openNodeSqlite, signal: controller.signal });
    console.log(JSON.stringify(buildLayerReport(doc, probes), null, 2));
    return 0;
  } catch (error) {
    if (controller.signal.aborted) {
      console.error("검사를 중단했습니다.");
      return 130;
    }
    if (error instanceof ProbeError) {
      console.error(error.message);
      return 2;
    }
    if (error instanceof ClipDocumentError) {
      console.error(`가져오기 실패 [${error.code}]`);
      return error.code === "source-invalid" ? 1 : 3;
    }
    console.error(describeUnexpectedError(error));
    return 4;
  } finally {
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", interrupt);
  }
}

if (isEntryPoint(import.meta.url, process.argv[1])) {
  process.exitCode = await runLayerInspectCli(process.argv.slice(2));
}
