import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { assertGeneratedVideoActive, openGeneratedVideo } from "../generated-video-media";
import { assertCreativeReferenceTotal, creativeReferenceBlob, decodeCreativeImage } from "./creative-input";
import type { CreativeReference } from "./creative-provider-schema";
import { seekCreativeVideoMaskFrame } from "./creative-video-mask-frame";
import { assertMaskTravel, normalizeMaskPixels, type MaskOffset, type MaskPosition, type MaskTravel } from "./creative-video-mask-motion";
import { CREATIVE_VIDEO_MASK_LIMITS, planCreativeVideoMask, type CreativeVideoMaskRange } from "./creative-video-mask-plan";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.videoMask", ko, en);
const MAX_EDGE = 256;
const SAMPLE_US = 125_000;
const RADIUS = 14;
const MIN_CONFIDENCE = 0.6;

interface Sample { readonly pixel: number; readonly gray: number }
interface MaskPattern {
  readonly pixels: readonly Sample[];
  readonly width: number;
  readonly height: number;
  readonly travel: MaskTravel;
}
interface MaskMatch extends MaskOffset { readonly confidence: number }

function uncertain(): Error {
  return new Error(t("무늬가 약하거나 이동 위치를 확실히 구분하기 어려워요. 이전 위치를 유지했어요. 시각별로 직접 맞추거나 무늬가 선명한 영역을 선택해 주세요.", "The pattern or movement is ambiguous. Your positions were kept. Adjust them manually or select a more distinct pattern."));
}

function gray(data: Uint8ClampedArray, pixel: number): number {
  const index = pixel * 4;
  return ((data[index] ?? 0) * 77 + (data[index + 1] ?? 0) * 150 + (data[index + 2] ?? 0) * 29) >> 8;
}

/** 배경은 표본에서 제외하고, 기준 프레임의 특징을 고정해 프레임마다 오차가 누적되지 않게 한다. */
export function maskPattern(frame: ImageData, mask: ImageData): MaskPattern {
  const { width, height } = frame;
  if (width !== mask.width || height !== mask.height || width > MAX_EDGE || height > MAX_EDGE) throw uncertain();
  const travel = normalizeMaskPixels(mask);
  const selected: number[] = [];
  for (let pixel = 0; pixel < width * height; pixel += 1) if (mask.data[4 * pixel]) selected.push(pixel);
  if (selected.length < 24) throw uncertain();
  const pixels: Sample[] = [];
  const stride = Math.max(1, selected.length / 320);
  for (let index = 0; index < selected.length; index += stride) {
    const pixel = selected[Math.floor(index)];
    if (pixel !== undefined) pixels.push({ pixel, gray: gray(frame.data, pixel) });
  }
  const mean = pixels.reduce((sum, value) => sum + value.gray, 0) / pixels.length;
  const variance = pixels.reduce((sum, value) => sum + (value.gray - mean) ** 2, 0) / pixels.length;
  if (variance < 12 ** 2) throw uncertain();
  return { pixels, width, height, travel };
}

/** 신뢰도는 밝기 차이와 차선 위치와의 구별 정도로 매긴 값이다. 가림·반복무늬 때 임의로 이동하지 않는다. */
export function matchMask(pattern: MaskPattern, frame: ImageData, previous: MaskOffset): MaskMatch {
  const { width, height, pixels, travel } = pattern;
  if (width !== frame.width || height !== frame.height) throw uncertain();
  const candidates: Array<{ x: number; y: number; error: number }> = [];
  for (let y = Math.max(previous.y - RADIUS, travel.minY); y <= Math.min(previous.y + RADIUS, travel.maxY); y += 1) {
    for (let x = Math.max(previous.x - RADIUS, travel.minX); x <= Math.min(previous.x + RADIUS, travel.maxX); x += 1) {
      let sum = 0;
      const delta = y * width + x;
      for (const sample of pixels) sum += Math.abs(gray(frame.data, sample.pixel + delta) - sample.gray);
      candidates.push({ x, y, error: sum / pixels.length });
    }
  }
  candidates.sort((a, b) => a.error - b.error);
  const best = candidates[0];
  if (!best) throw uncertain();
  const runnerUp = candidates.find((item) => Math.max(Math.abs(item.x - best.x), Math.abs(item.y - best.y)) > 2);
  if (!runnerUp) throw uncertain();
  const confidence = Math.min(1 - best.error / 64, (runnerUp.error - best.error) / 12);
  if (confidence < MIN_CONFIDENCE) throw uncertain();
  return { x: best.x, y: best.y, confidence };
}

async function withArea<T>(source: CreativeReference, area: CreativeReference, signal: AbortSignal, read: (image: HTMLImageElement) => T): Promise<T> {
  assertGeneratedVideoActive(signal);
  if (area.kind !== "image" || area.role !== "mask" || area.width !== source.width || area.height !== source.height) throw uncertain();
  assertCreativeReferenceTotal([source, area]);
  const image = await decodeCreativeImage(area, signal);
  try {
    assertGeneratedVideoActive(signal);
    if (image.naturalWidth !== source.width || image.naturalHeight !== source.height) throw uncertain();
    return read(image);
  } finally { image.removeAttribute("src"); }
}

function contextFor(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error(t("이 브라우저에서 마스크 위치를 확인할 수 없어요.", "This browser cannot inspect mask positions."));
  return context;
}

export async function inspectMaskTravel(source: CreativeReference, area: CreativeReference, signal: AbortSignal): Promise<MaskTravel> {
  return withArea(source, area, signal, (image) => {
    const canvas = document.createElement("canvas");
    try {
      const context = contextFor(canvas, image.naturalWidth, image.naturalHeight);
      context.drawImage(image, 0, 0);
      return normalizeMaskPixels(context.getImageData(0, 0, canvas.width, canvas.height));
    } finally { canvas.width = 0; canvas.height = 0; }
  });
}

/** 양방향으로 초당 8번 비교한다. 수동 보정과 내보내기는 원본 픽셀 좌표를 사용한다. */
export async function trackMaskPositions(
  source: CreativeReference, area: CreativeReference, range: CreativeVideoMaskRange, anchorUs: number,
  travel: MaskTravel, signal: AbortSignal, progress: (ratio: number) => void,
): Promise<{ positions: readonly MaskPosition[]; confidence: number }> {
  const plan = planCreativeVideoMask(source, range);
  if (!Number.isSafeInteger(anchorUs) || anchorUs < plan.startUs || anchorUs >= plan.endUs) throw uncertain();
  const work = new AbortController();
  const abort = () => work.abort();
  assertGeneratedVideoActive(signal);
  signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, CREATIVE_VIDEO_MASK_LIMITS.timeoutMs);
  const canvas = document.createElement("canvas");
  let opened: Awaited<ReturnType<typeof openGeneratedVideo>> | undefined;
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(plan.width, plan.height));
    const width = Math.max(1, Math.round(plan.width * scale));
    const height = Math.max(1, Math.round(plan.height * scale));
    const context = contextFor(canvas, width, height);
    const sample = (input: HTMLVideoElement | HTMLImageElement) => {
      context.drawImage(input, 0, 0, width, height);
      return context.getImageData(0, 0, width, height);
    };
    const mask = await withArea(source, area, work.signal, sample);
    opened = await openGeneratedVideo(creativeReferenceBlob(source), work.signal);
    const { video, source: decoded } = opened;
    if (decoded.width !== plan.width || decoded.height !== plan.height || Math.abs(decoded.durationSec - plan.durationSec) > 0.001) throw uncertain();
    await seekCreativeVideoMaskFrame(video, anchorUs / 1_000_000, work.signal);
    const pattern = maskPattern(sample(video), mask);
    const results: MaskPosition[] = [{ timeUs: anchorUs, x: 0, y: 0 }];
    let confidence = 1;
    const lastUs = Math.max(anchorUs, plan.endUs - 1000);
    const count = Math.ceil((anchorUs - plan.startUs) / SAMPLE_US) + Math.ceil((lastUs - anchorUs) / SAMPLE_US);
    if (!count) throw uncertain();
    for (const boundary of [plan.startUs, lastUs]) {
      let previous: MaskOffset = { x: 0, y: 0 };
      let timeUs = anchorUs;
      while (timeUs !== boundary) {
        timeUs += Math.sign(boundary - timeUs) * Math.min(SAMPLE_US, Math.abs(boundary - timeUs));
        await seekCreativeVideoMaskFrame(video, timeUs / 1_000_000, work.signal);
        const match = matchMask(pattern, sample(video), previous);
        const point = { timeUs, x: Math.round(match.x * plan.width / width), y: Math.round(match.y * plan.height / height) };
        assertMaskTravel(travel, [point]);
        results.push(point);
        previous = match;
        confidence = Math.min(confidence, match.confidence);
        progress((results.length - 1) / count);
      }
    }
    assertGeneratedVideoActive(work.signal);
    return { positions: results.sort((a, b) => a.timeUs - b.timeUs), confidence };
  } catch (cause) {
    assertGeneratedVideoActive(signal);
    if (work.signal.aborted) throw new Error(t("추적 시간이 60초를 넘었어요. 구간을 줄이거나 직접 위치를 맞춰 주세요.", "Tracking exceeded 60 seconds. Shorten the interval or adjust positions manually."), { cause });
    throw cause;
  } finally {
    signal.removeEventListener("abort", abort); clearTimeout(timeout); opened?.dispose();
    canvas.width = 0; canvas.height = 0;
  }
}
