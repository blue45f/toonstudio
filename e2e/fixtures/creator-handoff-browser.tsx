/** 실제 컴포넌트·미디어 코덱 검증용. 공급자 작업 목록만 합성 원본으로 대체한다. */
import React, { Component, Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";

import { drawMovingPattern, measureMovingMask } from "./creator-handoff-browser-tracking";
import { creatorWorkflowBrowser } from "./creator-handoff-workflow";

import type { CreativeArtifact, CreativeReference } from "@/domains/creator/generative/creative-tools/creative-provider-schema";
import type { WorkbenchDocumentState } from "@/domains/creator/generative/layered-stage-canvas-engine";
import type { WebmFrameInput } from "@/domains/creator/studio-webcodecs-webm";

import { CreativeLayerTransferActions } from "@/domains/creator/generative/creative-tools/CreativeLayerTransferActions";
import { useTheme } from "@/shared/lib/theme";
import "@/app/styles/globals.css";
import "@/app/styles/design-themes.css";
import "@/app/styles/unified-theme-contract.css";

const Composer = lazy(() => import("@/domains/creator/planning/plotr/StoryMultimodalComposerBar").then((module) => ({ default: module.StoryMultimodalComposerBar })));
const VideoMaskEditor = lazy(() => import("@/domains/creator/generative/creative-tools/CreativeVideoMaskEditor").then((module) => ({ default: module.CreativeVideoMaskEditor })));
const AiAssistDock = lazy(() => import("@/domains/creator/ai-assist/AiAssistDock").then((module) => ({ default: module.AiAssistDock })));
type ImageFixture = { name: string; base64: string; rgba: number[]; width: number; height: number; sha256: string };
type FixtureInputs = { images: ImageFixture[] };
let inputPromise: Promise<FixtureInputs> | undefined;
let artifactPromise: Promise<CreativeArtifact[]> | undefined;
let videoSource: CreativeReference | null = null;
let updateVideo: ((source: CreativeReference) => void) | undefined;
let uiMask: CreativeReference | null = null;
let manuscriptText = "";
let ready = false;

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
async function digest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes).buffer);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function inputs(): Promise<FixtureInputs> {
  inputPromise ??= fetch("/__creator-handoff-inputs").then(async (response) => {
    if (!response.ok) throw new Error("검증용 합성 PNG 입력을 읽지 못했어요.");
    return response.json() as Promise<FixtureInputs>;
  });
  return inputPromise;
}
async function artifacts(): Promise<CreativeArtifact[]> {
  artifactPromise ??= inputs().then((value) => value.images.map((image, index) => ({
    kind: "image", name: image.name, layerIndex: index,
    blob: new Blob([bytesOf(image.base64)], { type: "image/png" }),
  })));
  return artifactPromise;
}

async function verifyLayerPixels() {
  const [{ createCreativeLayerPsd }, { decodeLayeredPsdOrPsb }, source, specifications] = await Promise.all([
    import("@/domains/creator/generative/creative-tools/creative-layer-document"),
    import("@toonstudio/studio-format-gateway/layered-psd-roundtrip"), artifacts(), inputs(),
  ]);
  const before = await Promise.all(source.map(async (item) => digest(new Uint8Array(await item.blob.arrayBuffer()))));
  const outputs = [];
  for (const order of ["first-at-top", "first-at-bottom"] as const) {
    // 디코더를 주입하지 않고 제품의 PNG 디코더와 PSD 변환을 그대로 실행한다.
    const file = await createCreativeLayerPsd(source, order, new AbortController().signal);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const document = decodeLayeredPsdOrPsb(bytes);
    const expected = order === "first-at-top" ? specifications.images : [...specifications.images].reverse();
    const layers = document.layers.filter((layer) => layer.kind === "raster").map((layer, index) => {
      const original = expected[index];
      if (!original) throw new Error("예상보다 많은 PSD 레이어가 생겼어요.");
      const differences = [...layer.rgba].flatMap((actual, offset) => actual === original.rgba[offset] ? [] : [{ offset, expected: original.rgba[offset], actual }]);
      return { name: layer.name, expectedName: original.name, width: layer.width, height: layer.height,
        expectedRgba: original.rgba, actualRgba: [...layer.rgba], differences,
        alphaExact: differences.every(({ offset }) => offset % 4 !== 3), rgbaExact: differences.length === 0 };
    });
    outputs.push({ order, size: file.size, sha256: await digest(bytes), layers,
      orderExact: layers.length === expected.length && layers.every((layer) => layer.name === layer.expectedName),
      dimensionsExact: document.canvasWidth === 2 && document.canvasHeight === 2 && layers.every((layer) => layer.width === 2 && layer.height === 2) });
  }
  // PNG의 straight RGBA 보존과 별개로 WebP의 실제 bitmap 경로도 통과시킨다.
  const canvas = document.createElement("canvas"); canvas.width = 2; canvas.height = 2;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("WebP 검증 캔버스를 열지 못했어요.");
  context.fillStyle = "#115599"; context.fillRect(0, 0, 2, 2);
  const webp = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob?.type === "image/webp" ? resolve(blob) : reject(new Error("검증 WebP 원본을 만들지 못했어요.")), "image/webp", 1));
  const webpBefore = await digest(new Uint8Array(await webp.arrayBuffer()));
  const image = new window.Image(); const url = URL.createObjectURL(webp);
  let nativeBitmap;
  try {
    image.src = url; await image.decode(); context.drawImage(image, 0, 0);
    const reference = [...context.getImageData(0, 0, 2, 2).data];
    const file = await createCreativeLayerPsd([{ blob: webp, name: "합성-불투명.webp", kind: "image", layerIndex: 0 }], "first-at-top", new AbortController().signal);
    const document = decodeLayeredPsdOrPsb(new Uint8Array(await file.arrayBuffer()));
    const raster = document.layers.find((layer) => layer.kind === "raster");
    if (!raster) throw new Error("WebP에서 만든 PSD 래스터가 없어요.");
    const originalHashExact = webpBefore === await digest(new Uint8Array(await webp.arrayBuffer()));
    nativeBitmap = { format: "image/webp", referenceDecoder: "실제 HTMLImageElement", expectedRgba: reference, actualRgba: [...raster.rgba], originalHashExact,
      rgbaExact: originalHashExact && raster.rgba.length === reference.length && reference.every((value, index) => raster.rgba[index] === value) };
  } finally { image.removeAttribute("src"); URL.revokeObjectURL(url); canvas.width = 0; canvas.height = 0; }
  const after = await Promise.all(source.map(async (item) => digest(new Uint8Array(await item.blob.arrayBuffer()))));
  return { before, after, originalHashesExact: before.every((hash, index) => hash === after[index] && hash === specifications.images[index]?.sha256), outputs, nativeBitmap,
    alphaExact: outputs.every((output) => output.layers.every((layer) => layer.alphaExact)),
    rgbaExact: outputs.every((output) => output.layers.every((layer) => layer.rgbaExact)),
    orderExact: outputs.every((output) => output.orderExact), dimensionsExact: outputs.every((output) => output.dimensionsExact) };
}

async function artworkSnapshot(document: WorkbenchDocumentState | null) {
  if (!document) return null;
  return { title: document.title, documentId: document.documentId, width: document.canvasWidth, height: document.canvasHeight,
    layers: await Promise.all(document.layers.map(async (layer) => ({ id: layer.id, parentId: layer.parentId, kind: layer.kind, name: layer.name,
      ...(layer.kind === "raster" ? { width: layer.width, height: layer.height, sha256: await digest(layer.rgba) } : {}) }))) };
}
async function seedArtwork() {
  const [{ createInitialWorkbenchState }, { saveWorkbenchToLocalDb }] = await Promise.all([
    import("@/domains/creator/generative/layered-stage-canvas-engine"), import("@/domains/creator/generative/layered-stage-storage-and-psd"),
  ]);
  const { layeredProjectDocumentId } = await import("@/domains/creator/generative/use-layered-stage-document");
  const original = createInitialWorkbenchState(4, 4);
  await saveWorkbenchToLocalDb({ ...original, title: "기본 원고 보존" }, null);
  const initial = { ...original, documentId: layeredProjectDocumentId("handoff-browser") };
  const document = { ...initial, title: "기존 원고 보존 검증", layers: initial.layers.map((layer) => {
    if (layer.kind === "folder") return layer;
    const rgba = layer.rgba.slice(); rgba.set([36, 85, 142, 255]); return { ...layer, rgba };
  }) };
  await saveWorkbenchToLocalDb(document, null);
  return artworkSnapshot(document);
}
async function readArtwork() {
  const { loadWorkbenchFromLocalDb } = await import("@/domains/creator/generative/layered-stage-storage-and-psd");
  const { layeredProjectDocumentId } = await import("@/domains/creator/generative/use-layered-stage-document");
  const legacy = await loadWorkbenchFromLocalDb(null);
  if (legacy?.title !== "기본 원고 보존") throw new Error("작품의 레이어 인계가 계정 기본 원고를 바꿨어요.");
  return artworkSnapshot(await loadWorkbenchFromLocalDb(null, layeredProjectDocumentId("handoff-browser")));
}

async function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("검증 PNG를 만들지 못했어요.")), "image/png"));
}
async function prepareVideoSource(moving = false) {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") throw new Error("실제 WebCodecs VideoEncoder/VideoFrame을 사용할 수 없어요.");
  const [{ muxWebm }, { readCreativeReference }] = await Promise.all([
    import("@/domains/creator/studio-webcodecs-webm"), import("@/domains/creator/generative/creative-tools/creative-input"),
  ]);
  const [width, height, framerate] = moving ? [256, 144, 16] as const : [320, 180, 20] as const;
  const durationUs = 1_000_000 / framerate;
  const config: VideoEncoderConfig = { codec: "vp8", width, height, framerate, bitrate: moving ? 1_000_000 : 500_000, latencyMode: "quality" };
  if (!(await VideoEncoder.isConfigSupported(config)).supported) throw new Error("검증용 VP8 원본을 인코딩할 수 없어요.");
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("검증 영상 캔버스를 열지 못했어요.");
  const frames: WebmFrameInput[] = []; let failure: Error | null = null;
  const encoder = new VideoEncoder({ output(chunk) {
    const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
    frames.push({ data, timestampUs: chunk.timestamp, durationUs, keyFrame: chunk.type === "key" });
  }, error(error) { failure = error; } });
  try {
    encoder.configure(config);
    for (let index = 0; index < 2 * framerate; index += 1) {
      if (moving) drawMovingPattern(context, index);
      else { context.fillStyle = index < 20 ? "#24558e" : "#b56323"; context.fillRect(0, 0, width, height); }
      const frame = new VideoFrame(canvas, { timestamp: index * durationUs, duration: durationUs });
      try { encoder.encode(frame, { keyFrame: moving || index % framerate === 0 }); } finally { frame.close(); }
      if (encoder.encodeQueueSize > 4) await encoder.flush();
    }
    await encoder.flush(); if (failure) throw failure;
    const muxed = muxWebm({ track: { codecId: "V_VP8", width, height, defaultDurationNs: durationUs * 1000 }, frames });
    videoSource = { ...await readCreativeReference(new File([Uint8Array.from(muxed.bytes).buffer], "합성-원본.webm", { type: "video/webm" }), "reference", new AbortController().signal), role: "source" };
    uiMask = null; updateVideo?.(videoSource);
    return { width: videoSource.width, height: videoSource.height, durationSec: videoSource.durationSec, bytes: muxed.bytes.length, frames: frames.length, sha256: await digest(muxed.bytes), hasAudioTrack: muxed.hasAudioTrack };
  } finally { if (encoder.state !== "closed") encoder.close(); canvas.width = 0; canvas.height = 0; }
}

/** 테스트 출력의 실제 EBML Tracks를 읽어 오디오 트랙 부재를 독립 확인한다. */
function trackTypes(bytes: Uint8Array): number[] {
  const vint = (at: number, marker: boolean) => {
    const first = bytes[at]; if (first === undefined || first === 0) throw new Error("WebM 길이 헤더가 잘렸어요.");
    let width = 1; while (width <= 8 && !(first & (0x80 >> (width - 1)))) width += 1;
    if (width > 8 || at + width > bytes.length) throw new Error("WebM 정수 길이가 올바르지 않아요.");
    let value = marker ? first : first & ((0x80 >> (width - 1)) - 1);
    for (let index = 1; index < width; index += 1) value = value * 256 + (bytes[at + index] ?? 0);
    return { value, width };
  };
  const elements = (start: number, end: number) => {
    const found = []; let offset = start;
    while (offset < end) {
      const id = vint(offset, true); const size = vint(offset + id.width, false);
      const body = offset + id.width + size.width; const next = body + size.value;
      if (!Number.isSafeInteger(next) || next > end || next <= offset) throw new Error("WebM 구획 범위가 올바르지 않아요.");
      found.push({ id: id.value, start: body, end: next }); offset = next;
    }
    return found;
  };
  const segment = elements(0, bytes.length).find((item) => item.id === 0x18538067);
  if (!segment) throw new Error("WebM Segment가 없어요.");
  const tracks = elements(segment.start, segment.end).find((item) => item.id === 0x1654ae6b);
  if (!tracks) throw new Error("WebM Tracks가 없어요.");
  return elements(tracks.start, tracks.end).filter((item) => item.id === 0xae).map((entry) => {
    const type = elements(entry.start, entry.end).find((item) => item.id === 0x83);
    if (!type) throw new Error("WebM 트랙 종류가 없어요.");
    return [...bytes.subarray(type.start, type.end)].reduce((value, byte) => value * 256 + byte, 0);
  });
}
async function inspectMask(mask: CreativeReference, moving = false) {
  const [{ creativeReferenceBlob }, { openGeneratedVideo, seekGeneratedVideoFrame }] = await Promise.all([
    import("@/domains/creator/generative/creative-tools/creative-input"), import("@/domains/creator/generative/generated-video-media"),
  ]);
  const blob = creativeReferenceBlob(mask); const bytes = new Uint8Array(await blob.arrayBuffer());
  const opened = await openGeneratedVideo(blob, new AbortController().signal);
  const canvas = document.createElement("canvas"); canvas.width = opened.source.width; canvas.height = opened.source.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) { opened.dispose(); throw new Error("출력 마스크 픽셀을 읽지 못했어요."); }
  try {
    const samples = [];
    for (const time of moving ? [0.1, 0.26, 0.51, 1.01, 1.51, 1.76, 1.93] : [0.25, 1, 1.75]) {
      await seekGeneratedVideoFrame(opened.video, time, new AbortController().signal);
      context.drawImage(opened.video, 0, 0);
      if (moving) { samples.push(measureMovingMask(context, time)); continue; }
      const center = [...context.getImageData(160, 90, 1, 1).data];
      const corner = [...context.getImageData(5, 5, 1, 1).data];
      samples.push({ time, center, corner });
    }
    return { ...opened.source, bytes: bytes.length, sha256: await digest(bytes), tracks: trackTypes(bytes), samples };
  } finally { opened.dispose(); canvas.width = 0; canvas.height = 0; }
}

/** 무음 fixture에만 자막 규칙의 수동 판정 근거를 제공한다. 제품 영상 전체를 제외하지 않는다. */
async function inspectVideoCaptionRequirement(selector: string) {
  const nodes = document.querySelectorAll(selector);
  if (nodes.length !== 1 || !(nodes[0] instanceof HTMLVideoElement)) throw new Error("자막 검토 대상 영상 한 개를 확인하지 못했어요.");
  const node = nodes[0];
  if (!node.closest('[data-testid="handoff-video-ui"]')) throw new Error("합성 검증 영상 이외의 자막 규칙은 직접 검토해야 해요.");
  const reference = [videoSource, uiMask].find((candidate) => candidate && candidate.dataUrl === node.currentSrc && candidate.dataUrl === node.src);
  if (!reference) throw new Error("화면 영상과 합성 원본의 연결을 확인하지 못했어요.");
  const { creativeReferenceBlob } = await import("@/domains/creator/generative/creative-tools/creative-input");
  const bytes = new Uint8Array(await creativeReferenceBlob(reference).arrayBuffer());
  const tracks = trackTypes(bytes);
  return { selector, name: reference.name, sha256: await digest(bytes), tracks,
    resolved: tracks.length === 1 && tracks[0] === 1,
    reason: "실제 WebM Tracks에 영상 트랙 하나만 있으며 자막으로 전달할 오디오가 없는 합성 검증 영상" };
}
async function verifyVideoMask() {
  if (!videoSource) throw new Error("검증 원본 영상을 먼저 준비해 주세요.");
  const [{ createCreativeVideoMask }, { creativeBlobDataUrl, creativeReferenceBlob }] = await Promise.all([
    import("@/domains/creator/generative/creative-tools/creative-video-mask-export"), import("@/domains/creator/generative/creative-tools/creative-input"),
  ]);
  const source = videoSource; const before = await digest(new Uint8Array(await creativeReferenceBlob(source).arrayBuffer()));
  const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 180;
  const context = canvas.getContext("2d"); if (!context) throw new Error("검증 영역을 그리지 못했어요.");
  context.fillStyle = "#000000"; context.fillRect(0, 0, 320, 180);
  context.fillStyle = "#ffffff"; context.fillRect(80, 45, 160, 90);
  const area: CreativeReference = { id: "synthetic-area", name: "합성-영역.png", kind: "image", role: "mask", width: 320, height: 180, dataUrl: await creativeBlobDataUrl(await canvasPng(canvas)) };
  canvas.width = 0; canvas.height = 0;
  const progress: number[] = [];
  const mask = await createCreativeVideoMask(source, area, { startSec: 0.5, endSec: 1.5 }, new AbortController().signal, (ratio) => progress.push(ratio));
  return { output: await inspectMask(mask), sourceDuration: source.durationSec, sourceBefore: before,
    sourceAfter: await digest(new Uint8Array(await creativeReferenceBlob(source).arrayBuffer())), progress };
}

class Boundary extends Component<{ children: React.ReactNode; name: string }, { error: string }> {
  override state = { error: "" };
  static getDerivedStateFromError(error: unknown) { return { error: errorText(error) }; }
  override render() { return this.state.error ? <p role="alert" data-handoff-fixture-error={this.props.name}>{this.state.error}</p> : this.props.children; }
}

/** Page의 onLayers를 그대로 받으며 공급자 접수·결과를 가장하지 않는다. */
export default function CreativeMediaWorkbench({ onLayers }: { onLayers?: (file: File, signal: AbortSignal) => Promise<void> }) {
  const [source, setSource] = useState<CreativeArtifact[]>([]); const [error, setError] = useState("");
  useEffect(() => { let current = true; void artifacts().then((value) => { if (current) setSource(value); }, (cause: unknown) => { if (current) setError(errorText(cause)); }); return () => { current = false; }; }, []);
  return <section data-testid="handoff-tool-fixture" className="space-y-3 [word-break:keep-all]">
    <p className="text-sm text-fg-2">검증용 합성 PNG 원본입니다. 공급자 생성·실계정 작업 목록은 검증하지 않습니다.</p>
    {error ? <p role="alert">{error}</p> : source.length ? <CreativeLayerTransferActions artifacts={source} onLayers={onLayers} /> : <p role="status">합성 원본 준비 중</p>}
    {new URLSearchParams(location.search).has("handoff-modeler") ? <div data-testid="handoff-modeler-entry">
      <p className="text-sm text-fg-2">모델러 진입 위치만 검증용입니다. 실제 도크·프롬프트 준비·SPA 이동·이미지 입력을 사용합니다.</p>
      <Boundary name="modeler-entry"><Suspense fallback={<p role="status">모델러 불러오는 중</p>}><AiAssistDock /></Suspense></Boundary>
    </div> : null}
  </section>;
}
function Fixture() {
  const [source, setSource] = useState<CreativeReference | null>(null);
  const [text, setText] = useState("");
  useEffect(() => { updateVideo = setSource; ready = true; return () => { updateVideo = undefined; ready = false; }; }, []);
  return <main data-testid="creator-handoff-fixture" className="mx-auto min-w-0 max-w-5xl space-y-6 p-4 text-fg [word-break:keep-all]">
    <h1 className="text-xl font-bold">원본 파일과 로컬 인계 검증</h1>
    <p className="text-sm text-fg-2">게스트 오프라인 fixture입니다. PDF는 읽기만 확인하며 원고에 적용하지 않습니다. 영상·PNG는 이 검증에서 만든 합성 원본입니다.</p>
    <section data-testid="handoff-pdf-ui" className="space-y-3">
      <h2 className="text-lg font-semibold">텍스트 PDF 읽기</h2>
      <Boundary name="pdf-composer"><Suspense fallback={<p role="status">원고 입력 불러오는 중</p>}><Composer
        onAttachManuscript={(value, _name, guard) => { if (guard()) { manuscriptText = value; setText(value); } return false; }}
        onAttachReferenceImage={() => false} onVoiceTranscript={() => undefined} speechPreviewText="" attachmentScope={{ ownerId: "local", projectId: "handoff-browser" }}
      /></Suspense></Boundary>
      <pre data-testid="handoff-pdf-text" className="whitespace-pre-wrap break-words text-sm">{text}</pre>
    </section>
    <section data-testid="handoff-layer-ui" className="space-y-3"><h2 className="text-lg font-semibold">분리 레이어 파일</h2><CreativeMediaWorkbench /></section>
    <section data-testid="handoff-video-ui" className="space-y-3"><h2 className="text-lg font-semibold">영상 구간과 영역</h2>
      <Boundary name="video-mask"><Suspense fallback={<p role="status">영상 마스크 입력 불러오는 중</p>}><VideoMaskEditor source={source} onMaskChange={(mask) => { uiMask = mask; }} /></Suspense></Boundary>
    </section>
  </main>;
}

const api = {
  mode: "synthetic-local-fixture" as const, get ready() { return ready; }, get manuscriptText() { return manuscriptText; },
  verifyLayerPixels, prepareVideoSource, verifyVideoMask, seedArtwork, readArtwork, inspectVideoCaptionRequirement,
  hasUiMask: () => uiMask !== null,
  inspectUiMask: (moving = false) => { if (!uiMask) throw new Error("UI가 아직 영상 마스크를 반환하지 않았어요."); return inspectMask(uiMask, moving); },
};
Object.assign(window, { creatorHandoffBrowser: api, creatorWorkflowBrowser });
export function mountCreatorHandoffFixture(theme: "light" | "dark" | "contrast") {
  useTheme.getState().setPreference(theme); useTheme.getState().setStudioPreference(theme);
  const element = document.getElementById("root"); if (!element) throw new Error("검증 화면의 root가 없어요.");
  createRoot(element).render(<MemoryRouter><Fixture /></MemoryRouter>);
}
