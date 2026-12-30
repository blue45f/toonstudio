/**
 * 확장 도구 서랍 엔진 15종의 예시 실행 어댑터(REA 14회차).
 *
 * 각 어댑터는 동적으로 불러온 실제 엔진 모듈의 함수를 고정된 예시 데이터(예시 컷·예시 레이어, 12×12 합성 그림 같은 것)로
 * 부르고 결과를 돌려줄 뿐이다. 사용자 문서·작업 사본(localStorage)·`toonstudio:expanded-tool-commit` 이벤트에는 아무것도
 * 쓰지 않는다. 예전에는 같은 예시 실행을 "작업공간에 적용"이라 부르며 사용자의 컷·레이어에 반영했다고 알리고 기록을
 * 남겼다. 그 기록은 studio-expanded-tool-live-adapters.ts의 `engineCommits`에 남아 있어, 실행 화면이 "이전 기록(문서에는
 * 반영되지 않았어요)"으로만 보이고 지울 수 있게 한다.
 *
 * 화면 문구는 [키, 한국어 기본 문구] 표로 두고 실행 화면이 t()로 옮긴다(ko/en 등록은 studio-expanded-tool-sample-i18n.ts).
 * 조절 항목 이름(labelKo)은 예전 문구를 그대로 옮겨 와 아직 한국어만 있다.
 */
import { safeJsonPreview, summarizeValue } from "./studio-expanded-tool-engine-runner";

import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";

export type ExpandedSampleParamValue = string | number | boolean;
export type ExpandedSampleParamMap = Readonly<Record<string, ExpandedSampleParamValue>>;
/** [i18n 키, 한국어 기본 문구]. 자리표시는 `{이름}`이다. */
export type ExpandedSampleCopy = readonly [key: string, ko: string];
export type ExpandedSampleCopyValues = Readonly<Record<string, string | number>>;

export type ExpandedSampleControlSpec =
  | { readonly key: string; readonly labelKo: string; readonly kind: "select"; readonly options: readonly { readonly value: string; readonly labelKo: string }[] }
  | { readonly key: string; readonly labelKo: string; readonly kind: "range"; readonly min: number; readonly max: number; readonly step: number; readonly unitKo?: string }
  | { readonly key: string; readonly labelKo: string; readonly kind: "toggle" }
  | { readonly key: string; readonly labelKo: string; readonly kind: "text"; readonly placeholderKo: string };

export interface ExpandedSampleRunOutput {
  readonly invokedExportName: string;
  readonly result: unknown;
  readonly summary: ExpandedSampleCopy;
  readonly summaryValues: ExpandedSampleCopyValues;
}

export interface ExpandedSampleAdapterDefinition {
  readonly loaderId: StudioEcosystemLoaderId;
  readonly title: ExpandedSampleCopy;
  readonly description: ExpandedSampleCopy;
  readonly controls: readonly ExpandedSampleControlSpec[];
  readonly defaultParams: ExpandedSampleParamMap;
  readonly run: (mod: Record<string, unknown>, params: ExpandedSampleParamMap) => ExpandedSampleRunOutput;
}

/** 예시 실행 결과. 문서·작업 사본에는 아무것도 쓰지 않았다. */
export interface ExpandedSampleRunReport {
  readonly status: "ok" | "error";
  readonly invokedExportName: string | null;
  readonly elapsedMs: number;
  readonly resultType: string;
  readonly jsonPreview: string;
  readonly summary: ExpandedSampleCopy | null;
  readonly summaryValues: ExpandedSampleCopyValues;
  readonly errorMessage?: string;
}

type CallableFn = (...args: readonly unknown[]) => unknown;
type ConstructableFn = new (...args: readonly unknown[]) => unknown;
const asFn = (value: unknown): CallableFn => value as CallableFn;
const asCtor = (value: unknown): ConstructableFn => value as ConstructableFn;
const readNum = (p: ExpandedSampleParamMap, k: string, fb: number): number => (typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : fb);
const readStr = (p: ExpandedSampleParamMap, k: string, fb: string): string => (typeof p[k] === "string" ? (p[k] as string) : fb);
const readBool = (p: ExpandedSampleParamMap, k: string, fb: boolean): boolean => (typeof p[k] === "boolean" ? (p[k] as boolean) : fb);

const selectCtrl = (key: string, labelKo: string, pairs: readonly (readonly [string, string])[]): ExpandedSampleControlSpec => ({
  key, labelKo, kind: "select", options: pairs.map(([value, label]) => ({ value, labelKo: label })),
});
const rangeCtrl = (key: string, labelKo: string, min: number, max: number, step: number, unitKo?: string): ExpandedSampleControlSpec => ({
  key, labelKo, kind: "range", min, max, step, unitKo,
});
const toggleCtrl = (key: string, labelKo: string): ExpandedSampleControlSpec => ({ key, labelKo, kind: "toggle" });
const textCtrl = (key: string, labelKo: string, placeholderKo: string): ExpandedSampleControlSpec => ({ key, labelKo, kind: "text", placeholderKo });

/** 예시 데이터의 컷·레이어 ID. 사용자 문서의 컷·레이어가 아니다. */
const SAMPLE_CUT_ID = "sample-cut";
const SAMPLE_LAYER_ID = "sample-layer";

// 동적으로 불러온 모듈의 함수 이름과 인수는 각 엔진의 실제 계약으로 확인한다.
type DrawingSampleFunctions =
  & Pick<typeof import("../filter/studio-patchmatch-inpaint-worker"), "runPatchMatchInpaint">
  & Pick<typeof import("../layer/studio-vector-mask-engine"), "createRectVectorMaskSubpath" | "createVectorMask" | "rasterizeVectorMaskForViewport">
  & Pick<typeof import("../vector/studio-vector-surgery-pointer-session"), "simplifyDrawElStrokeRegion">
  & Pick<typeof import("../vector/studio-variable-width-tool"), "applyWidthProfilePreset">
  & Pick<typeof import("../vector/studio-planar-shape-builder"), "buildPlanarArrangement">
  & Pick<typeof import("../screentone/studio-screentone-live-mask"), "createLiveScreentoneMaskLayer" | "renderLiveScreentoneToRgba">
  & Pick<typeof import("../motion-webtoon/studio-live-performing-recorder"), "compilePerformingSamplesToTrack">
  & Pick<typeof import("../companion/studio-reference-overlay"), "createDefaultClickThroughState" | "computeClickThroughCssProjection">;

function sampleFunction<K extends keyof DrawingSampleFunctions>(mod: Record<string, unknown>, name: K): DrawingSampleFunctions[K] {
  const fn = mod[name];
  if (typeof fn !== "function") throw new TypeError(`${name} 함수를 불러오지 못했어요. 예시를 다시 열어 주세요.`);
  return fn as DrawingSampleFunctions[K];
}

const MASK_OPERATIONS = [["union", "합치기"], ["subtract", "빼기"], ["intersect", "교차"], ["exclude", "배타"]] as const;
const WIDTH_PRESETS = [
  ["g-pen-taper", "G펜 테이퍼"], ["brush-calligraphy", "붓펜 캘리"],
  ["focus-line", "만화 집중선"], ["blade-asymmetric", "칼날 비대칭"],
] as const;
const TONE_PATTERNS = [["circle", "원형 망점"], ["line", "평행선 톤"], ["noise", "모래 노이즈"]] as const;

function selectedValue<T extends string>(value: ExpandedSampleParamValue | undefined, options: readonly (readonly [T, string])[]): T {
  const choice = options.find(([id]) => id === value);
  if (!choice) throw new RangeError("예시 목록에서 항목을 다시 골라 주세요.");
  return choice[0];
}

// 일반 JSON 미리보기는 배열 앞 8바이트만 남기므로, 16×16 마스크는 행 순서로 한 픽셀당 두 자리만 담는다.
function encodeSampleAlpha(alpha: Uint8ClampedArray): string {
  if (alpha.length !== 16 * 16) throw new RangeError("예시 크기가 달라요. 예시를 다시 열어 주세요.");
  return Array.from(alpha, byte => byte.toString(16).padStart(2, "0")).join("");
}

const SAMPLE_ADAPTER_ENTRIES: readonly ExpandedSampleAdapterDefinition[] = [
  {
    loaderId: "smart-object-runtime-engine",
    title: ["studio.expandedToolSample.smartObject.title", "스마트 오브젝트 배치"],
    description: ["studio.expandedToolSample.smartObject.description", "예시 원본 문서로 비파괴 서브문서 인스턴스와 워프 격자를 만들어 봐요."],
    controls: [rangeCtrl("gridDivs", "워프 격자 분할", 2, 6, 1, "칸")], defaultParams: { gridDivs: 3 },
    // 두 분기의 summaryValues 모양이 달라 반환 형식을 밝힌다(추론에 맡기면 instanceId?: undefined가 붙어 형식 검사에 걸린다).
    run: (mod, params): ExpandedSampleRunOutput => {
      const divs = readNum(params, "gridDivs", 3);
      const warpMesh = typeof mod["createIdentityWarpMesh"] === "function" ? asFn(mod["createIdentityWarpMesh"])(divs, divs) : { rows: divs, cols: divs };
      if (typeof mod["StudioSmartObjectRuntime"] === "function") {
        const rt = new (asCtor(mod["StudioSmartObjectRuntime"]))() as {
          createSubDocument: (input: Record<string, unknown>) => { subDocId: string; contentHash: string };
          placeInstance: (input: Record<string, unknown>) => { instanceId: string; layerId: string };
        };
        const subDoc = rt.createSubDocument({ name: "예시 스마트 원본", width: 800, height: 1200, payloadBase64: "dG9vbnN0dWRpbw==" });
        const instance = rt.placeInstance({ layerId: SAMPLE_LAYER_ID, subDocId: subDoc.subDocId, warpMesh });
        return { invokedExportName: "StudioSmartObjectRuntime", result: { subDoc, instance, warpMesh }, summary: ["studio.expandedToolSample.smartObject.summary", "예시 원본으로 스마트 오브젝트 인스턴스({instanceId})와 {divs}×{divs} 워프 격자를 만들어 봤어요."], summaryValues: { instanceId: instance.instanceId, divs } };
      }
      return { invokedExportName: "createIdentityWarpMesh", result: warpMesh, summary: ["studio.expandedToolSample.smartObject.summaryGrid", "예시 원본으로 {divs}×{divs} 워프 격자를 만들어 봤어요."], summaryValues: { divs } };
    },
  },
  {
    loaderId: "patchmatch-inpaint-engine",
    title: ["studio.expandedToolSample.patchmatch.title", "로컬 내용 인식 채우기 (PatchMatch)"],
    description: ["studio.expandedToolSample.patchmatch.description", "12×12 예시 그림의 빈 픽셀 2개를 정한 패치 반경과 반복 횟수로 채워 봐요."],
    controls: [rangeCtrl("iterations", "단계별 반복 횟수", 1, 6, 1, "회"), rangeCtrl("patchRadius", "패치 반경", 1, 2, 1, "px")],
    defaultParams: { iterations: 2, patchRadius: 1 },
    run: (mod, params) => {
      const iterations = readNum(params, "iterations", 2);
      const patchRadius = readNum(params, "patchRadius", 1);
      const size = 12;
      const holeMask = new Uint8Array(size * size);
      holeMask[65] = 1; holeMask[66] = 1;
      const data = new Uint8ClampedArray(size * size * 4).fill(210);
      data.fill(0, 65 * 4, 67 * 4);
      let iterationsPerLevel = 0;
      const { imageData, stats } = sampleFunction(mod, "runPatchMatchInpaint")(
        { width: size, height: size, data }, holeMask, undefined,
        { iterationsPerLevel: iterations, patchRadius, onProgress: event => { iterationsPerLevel = event.iteration; } },
      );
      return {
        invokedExportName: "runPatchMatchInpaint",
        result: { iterationsPerLevel, stats, filledRgba: Array.from(imageData.data.slice(65 * 4, 67 * 4)) },
        summary: ["studio.expandedToolSample.patchmatch.summary", "12×12 예시 그림에서 빈 픽셀 2개를 채웠어요. 단계마다 반경 {patchRadius}px로 {iterations}회 반복했어요."],
        summaryValues: { iterations: iterationsPerLevel, patchRadius: stats.patchRadius },
      };
    },
  },
  {
    loaderId: "vector-mask-engine",
    title: ["studio.expandedToolSample.vectorMask.title", "비파괴 불리언 벡터 마스크"],
    description: ["studio.expandedToolSample.vectorMask.description", "겹친 예시 사각형 두 개를 합치거나 빼고 페더로 경계를 조절해 보세요."],
    controls: [selectCtrl("operation", "불리언 연산", MASK_OPERATIONS), rangeCtrl("featherPx", "경계 페더", 0, 4, 1, "px")],
    defaultParams: { operation: "union", featherPx: 2 },
    run: (mod, params) => {
      const operation = selectedValue(params.operation, MASK_OPERATIONS);
      const featherPx = readNum(params, "featherPx", 2);
      const rect = sampleFunction(mod, "createRectVectorMaskSubpath");
      const mask = sampleFunction(mod, "createVectorMask")({
        id: `mask-${SAMPLE_LAYER_ID}`, featherPx,
        subpaths: [
          rect({ id: "rect-a", x: 2, y: 2, width: 8, height: 8 }),
          rect({ id: "rect-b", x: 6, y: 6, width: 8, height: 8, operation }),
        ],
      });
      const { alpha } = sampleFunction(mod, "rasterizeVectorMaskForViewport")(mask, {
        originX: 0, originY: 0, widthPx: 16, heightPx: 16, zoomScale: 1,
      });
      return {
        invokedExportName: "rasterizeVectorMaskForViewport",
        result: { operation, featherPx: mask.featherPx, alphaHex: encodeSampleAlpha(alpha) },
        summary: ["studio.expandedToolSample.vectorMask.summary", "예시 사각형 두 개로 16×16 마스크를 만들었어요. 경계 페더는 {featherPx}px예요."],
        summaryValues: { operation, featherPx: mask.featherPx },
      };
    },
  },
  {
    loaderId: "vector-surgery-engine",
    title: ["studio.expandedToolSample.vectorSurgery.title", "벡터 선 단순화"],
    description: ["studio.expandedToolSample.vectorSurgery.description", "허용 오차를 바꾸며 예시 선에 남는 점을 비교해 보세요."],
    controls: [rangeCtrl("tolerancePx", "단순화 허용 오차", 1, 8, 1, "px")],
    defaultParams: { tolerancePx: 2 },
    run: (mod, params) => {
      const tolerancePx = readNum(params, "tolerancePx", 2);
      const originalPoints = [0, 0, 12, 3, 24, 1, 36, 4, 48, 0, 60, 2];
      const { stroke, removedVertices } = sampleFunction(mod, "simplifyDrawElStrokeRegion")(
        { id: `stroke-${SAMPLE_CUT_ID}`, type: "draw", points: [...originalPoints], stroke: "currentColor", strokeWidth: 3 },
        { wholeLine: true, tolerancePx },
      );
      return {
        invokedExportName: "simplifyDrawElStrokeRegion",
        result: { originalPoints, simplifiedPoints: stroke.points, removedVertices },
        summary: ["studio.expandedToolSample.vectorSurgery.summary", "허용 오차 {tolerancePx}px에서 예시 선의 점 {originalCount}개 중 {remainingCount}개가 남았어요."],
        summaryValues: { tolerancePx, removedVertices, originalCount: originalPoints.length / 2, remainingCount: stroke.points.length / 2 },
      };
    },
  },
  {
    loaderId: "variable-width-tool-engine",
    title: ["studio.expandedToolSample.variableWidth.title", "비대칭 가변 선폭 프로필"],
    description: ["studio.expandedToolSample.variableWidth.description", "펜과 기준 선폭을 골라 예시 선의 굵기가 어떻게 달라지는지 살펴보세요."],
    controls: [selectCtrl("presetId", "선폭 프로필", WIDTH_PRESETS), rangeCtrl("baseWidthPx", "기준 선폭", 1, 14, 1, "px")],
    defaultParams: { presetId: "g-pen-taper", baseWidthPx: 5 },
    run: (mod, params) => {
      const presetId = selectedValue(params.presetId, WIDTH_PRESETS);
      const baseWidthPx = readNum(params, "baseWidthPx", 5);
      const profile = sampleFunction(mod, "applyWidthProfilePreset")(presetId, baseWidthPx);
      const samples = profile.map(({ t, leftWidthPx, rightWidthPx }) => ({ t, leftWidthPx, rightWidthPx }));
      return {
        invokedExportName: "applyWidthProfilePreset", result: { presetId, baseWidthPx, samples },
        summary: ["studio.expandedToolSample.variableWidth.summary", "기준 선폭 {baseWidthPx}px로 예시 선의 좌우 폭을 계산했어요."],
        summaryValues: { presetId, baseWidthPx },
      };
    },
  },
  {
    loaderId: "planar-shape-builder-engine",
    title: ["studio.expandedToolSample.planarShape.title", "평면 도형 빌더"],
    description: ["studio.expandedToolSample.planarShape.description", "겹친 예시 사각형 한쪽에 4px 틈이 있어요. 틈을 닫는 거리에 따라 색을 채울 수 있는 영역이 몇 개인지 확인해 보세요."],
    controls: [selectCtrl("gapClosePx", "틈새 자동 닫기", [["0", "0px (끄기)"], ["2", "2px"], ["5", "5px"], ["12", "12px"]])],
    defaultParams: { gapClosePx: "5" },
    run: (mod, params) => {
      const gapClosePx = Number(readStr(params, "gapClosePx", "5"));
      if (gapClosePx !== 0 && gapClosePx !== 2 && gapClosePx !== 5 && gapClosePx !== 12) {
        throw new RangeError("틈새를 닫을 거리를 목록에서 다시 골라 주세요.");
      }
      const arrangement = sampleFunction(mod, "buildPlanarArrangement")(
        [
          { id: "rect-a", closed: true, points: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 80 }, { x: 0, y: 80 }] },
          { id: "rect-b", closed: false, points: [
            { x: 120, y: 100 }, { x: 40, y: 100 }, { x: 40, y: 20 }, { x: 120, y: 20 }, { x: 120, y: 96 },
          ] },
        ],
        { gapClosePx },
      );
      const polygons = arrangement.faces.filter(face => !face.isUnbounded)
        .map(face => face.polygon.flatMap(({ x, y }) => [x, y]));
      const faceCount = polygons.length;
      return {
        invokedExportName: "buildPlanarArrangement",
        result: { gapClosePx, faceCount, edgeCount: arrangement.edges.length, polygons },
        summary: ["studio.expandedToolSample.planarShape.summary", "틈새 닫기를 {gapClosePx}px로 설정해 닫힌 영역 {faceCount}개를 찾았어요."],
        summaryValues: { faceCount, gapClosePx },
      };
    },
  },
  {
    loaderId: "screentone-live-mask-engine",
    title: ["studio.expandedToolSample.screentone.title", "스크린톤 마스크 레이어"],
    description: ["studio.expandedToolSample.screentone.description", "예시 영역에 넣을 톤의 선 수와 농도, 무늬를 고르고 모아레 위험을 확인해 보세요."],
    controls: [rangeCtrl("lpi", "망점 선 수", 40, 60, 5, "LPI"), rangeCtrl("densityPct", "톤 농도", 10, 80, 5, "%"), selectCtrl("spotShape", "톤 무늬", TONE_PATTERNS)],
    defaultParams: { lpi: 60, densityPct: 30, spotShape: "circle" },
    run: (mod, params) => {
      const spotShape = selectedValue(params.spotShape, TONE_PATTERNS);
      const kind = spotShape === "line" ? "line" : spotShape === "noise" ? "sand" : "dot";
      const tone = sampleFunction(mod, "createLiveScreentoneMaskLayer")({
        id: `tone-${SAMPLE_CUT_ID}`,
        params: { kind, lines: readNum(params, "lpi", 60), density: readNum(params, "densityPct", 30) },
        selection: { kind: "rect", x: 0, y: 0, width: 16, height: 16, canvasWidth: 16, canvasHeight: 16 },
      });
      const { data, moire, meanCoverage } = sampleFunction(mod, "renderLiveScreentoneToRgba")(tone);
      const alphaHex = encodeSampleAlpha(data.filter((_, index) => index % 4 === 3));
      const { lines: lpi, density: densityPct } = tone.layer;
      return {
        invokedExportName: "renderLiveScreentoneToRgba",
        result: { id: tone.id, lpi, densityPct, spotShape, moire, meanCoverage, alphaHex },
        summary: ["studio.expandedToolSample.screentone.summary", "16×16 예시에 {lpi}LPI, 농도 {densityPct}%로 톤을 넣었어요. 톤이 덮은 면적은 약 {coveragePct}%예요."],
        summaryValues: { lpi, densityPct, spotShape, coveragePct: Math.round(meanCoverage * 100) },
      };
    },
  },
  {
    loaderId: "viewport-wrap-around-engine",
    title: ["studio.expandedToolSample.wrapAround.title", "무한 랩어라운드 타일 캔버스"],
    description: ["studio.expandedToolSample.wrapAround.description", "양축·가로·세로 랩어라운드 뷰포트 상태를 예시로 계산해 봐요. 캔버스 보기는 바뀌지 않아요."],
    controls: [selectCtrl("axisMode", "랩어라운드 축", [["both", "가로·세로 양축"], ["horizontal", "가로 전용"], ["vertical", "세로 전용"]]), toggleCtrl("enabled", "랩어라운드 활성화")],
    defaultParams: { axisMode: "both", enabled: true },
    run: (mod, params) => {
      const axisMode = readStr(params, "axisMode", "both");
      const enabled = readBool(params, "enabled", true);
      const base = asFn(mod["createViewportWrapAroundState"])({ enabled, axisMode });
      const chip = typeof mod["formatViewportWrapStatusChip"] === "function" ? String(asFn(mod["formatViewportWrapStatusChip"])(base)) : `랩어라운드 ${axisMode}`;
      const summary: ExpandedSampleCopy = enabled
        ? ["studio.expandedToolSample.wrapAround.summaryOn", "랩어라운드 뷰포트 상태({axisMode}, 켜짐)를 계산해 봤어요."]
        : ["studio.expandedToolSample.wrapAround.summaryOff", "랩어라운드 뷰포트 상태({axisMode}, 꺼짐)를 계산해 봤어요."];
      return { invokedExportName: "createViewportWrapAroundState", result: { state: base, statusChip: chip }, summary, summaryValues: { axisMode } };
    },
  },
  {
    loaderId: "pochade-blockin-engine",
    title: ["studio.expandedToolSample.pochade.title", "포샤드 팬 · 올가미 색면 블록인"],
    description: ["studio.expandedToolSample.pochade.description", "예시 바탕색과 색 지터 시드로 블록인 색을 계산하고 세션을 시작해 봐요."],
    controls: [selectCtrl("mode", "블록인 방식", [["lasso-fill", "올가미 색면"], ["fan-fill", "부채꼴 팬 채우기"], ["line-blend", "라인 블렌드"]]), rangeCtrl("strokeIndex", "색 지터 시드", 1, 12, 1)],
    defaultParams: { mode: "lasso-fill", strokeIndex: 3 },
    run: (mod, params) => {
      const mode = readStr(params, "mode", "lasso-fill");
      const strokeIndex = readNum(params, "strokeIndex", 3);
      const resolvedColor = asFn(mod["computeDeterministicPochadeColor"])({ r: 196, g: 148, b: 124 }, strokeIndex);
      const session = typeof mod["beginPochadeBlockInSession"] === "function"
        ? asFn(mod["beginPochadeBlockInSession"])({ mode, start: { x: 24, y: 24 }, baseColor: { r: 196, g: 148, b: 124 }, strokeIndex })
        : null;
      return { invokedExportName: session ? "beginPochadeBlockInSession" : "computeDeterministicPochadeColor", result: { mode, strokeIndex, resolvedColor, sessionPhase: (session as { phase?: string } | null)?.phase ?? "active" }, summary: ["studio.expandedToolSample.pochade.summary", "예시 바탕색으로 블록인 색을 계산해 봤어요({mode}, 시드 {strokeIndex})."], summaryValues: { mode, strokeIndex } };
    },
  },
  {
    loaderId: "planned-rive-state-machine",
    title: ["studio.expandedToolSample.stateMachine.title", "Rive 상태머신 · 2D 조이스틱 · ViewModel · SFX"],
    description: ["studio.expandedToolSample.stateMachine.description", "예시 상태머신에 2D 조이스틱 시선(X/Y)·ViewModel(스크롤·음성 진폭)·SFX 트리거를 넣고 한 프레임을 계산해 봐요. 소리는 내지 않아요."],
    controls: [
      rangeCtrl("joystickX", "2D 조이스틱 X", -100, 100, 10, "%"), rangeCtrl("joystickY", "2D 조이스틱 Y", -100, 100, 10, "%"),
      rangeCtrl("scrollPct", "ViewModel 스크롤", 0, 100, 5, "%"), rangeCtrl("voicePct", "ViewModel 음성 진폭", 0, 100, 10, "%"),
      selectCtrl("sfxTrigger", "SFX 이벤트 트리거", [["cut_enter_sfx", "컷 진입 효과음"], ["impact_sfx", "임팩트 타격음"], ["sparkle_sfx", "반짝임 연출음"]]),
    ],
    defaultParams: { joystickX: 30, joystickY: -20, scrollPct: 60, voicePct: 50, sfxTrigger: "cut_enter_sfx" },
    run: (mod, params) => {
      const joyX = readNum(params, "joystickX", 30) / 100;
      const joyY = readNum(params, "joystickY", -20) / 100;
      const scroll01 = readNum(params, "scrollPct", 60) / 100;
      const voice01 = readNum(params, "voicePct", 50) / 100;
      const sfxTrigger = readStr(params, "sfxTrigger", "cut_enter_sfx");
      const pose = asFn(mod["evaluateAutoAnimatePose"])({ headAngleX: -15, headAngleY: -10, mouthOpen: 0.1 }, { headAngleX: 15, headAngleY: 10, mouthOpen: 0.9 }, scroll01);
      let runtimeValues: Record<string, unknown> = {};
      const hasRuntime = typeof mod["RiveStateMachineRuntime"] === "function" && typeof mod["WebtoonReactiveRigBinder"] === "function";
      if (hasRuntime) {
        const def = {
          id: `sm-${SAMPLE_CUT_ID}`, name: "예시 반응형 리깅",
          inputs: [
            { kind: "number", name: "scroll", defaultValue: 0, min: 0, max: 1 },
            { kind: "number", name: "voiceAmp", defaultValue: 0, min: 0, max: 1 },
            { kind: "number", name: "joystickX", defaultValue: joyX, min: -1, max: 1 },
            { kind: "number", name: "joystickY", defaultValue: joyY, min: -1, max: 1 },
            { kind: "trigger", name: sfxTrigger },
          ],
          clips: [
            { id: "idle", name: "기본", durationSeconds: 1, loopMode: "loop", tracks: { "param.angleX": [{ timeSeconds: 0, value: joyX * 25 }], "param.angleY": [{ timeSeconds: 0, value: joyY * 20 }] } },
            { id: "react", name: "반응", durationSeconds: 0.5, loopMode: "one-shot", tracks: { "param.angleX": [{ timeSeconds: 0, value: joyX * 30 }], "param.mouth": [{ timeSeconds: 0, value: voice01 }] } },
          ],
          layers: [{
            id: "main", name: "메인 레이어", blendMode: "override", weight: 1, entryStateId: "st-idle",
            states: [{ kind: "entry", id: "entry" }, { kind: "animation", id: "st-idle", name: "대기", clipId: "idle" }, { kind: "animation", id: "st-react", name: "반응", clipId: "react" }],
            transitions: [{ id: "tr-sfx", fromStateId: "st-idle", toStateId: "st-react", conditions: [{ kind: "trigger", inputName: sfxTrigger }], blendDurationSeconds: 0.1 }],
          }],
        };
        const rt = new (asCtor(mod["RiveStateMachineRuntime"]))(def) as { setNumber: (n: string, v: number) => void; fireTrigger: (n: string) => void; step: (dt: number) => Record<string, number> };
        const binder = new (asCtor(mod["WebtoonReactiveRigBinder"]))([
          { source: "scroll-progress", targetInput: "scroll", minOut: 0, maxOut: 1 },
          { source: "voice-amplitude", targetInput: "voiceAmp" },
          { source: "cut-enter-trigger", targetInput: sfxTrigger },
        ]) as { apply: (runtime: unknown, signals: Record<string, unknown>, dt: number) => void };
        rt.setNumber("joystickX", joyX); rt.setNumber("joystickY", joyY);
        binder.apply(rt, { scrollProgress: scroll01, voiceAmplitude01: voice01, cutEntered: true }, 0.016);
        rt.fireTrigger(sfxTrigger);
        runtimeValues = rt.step(0.016);
      }
      return {
        invokedExportName: hasRuntime ? "RiveStateMachineRuntime" : "evaluateAutoAnimatePose",
        result: { joystick2d: { x: joyX, y: joyY }, viewModel: { scroll01, voice01 }, sfxTrigger, autoAnimatePose: pose, runtimeValues },
        summary: ["studio.expandedToolSample.stateMachine.summary", "예시 상태머신을 한 프레임 계산해 봤어요: 조이스틱({x}, {y}) · 스크롤 {scrollPct}% · SFX {sfxTrigger}"],
        summaryValues: { x: joyX.toFixed(1), y: joyY.toFixed(1), scrollPct: Math.round(scroll01 * 100), sfxTrigger },
      };
    },
  },
  {
    loaderId: "planned-live2d-artmesh-rig",
    title: ["studio.expandedToolSample.artMesh.title", "2D ArtMesh 리깅 · 진자 물리"],
    description: ["studio.expandedToolSample.artMesh.description", "240×320 예시 그리드로 ArtMesh를 만들고 머리카락 2단 진자 물리를 한 단계 계산해 봐요."],
    controls: [rangeCtrl("gridSize", "ArtMesh 분할", 2, 6, 1, "칸"), rangeCtrl("windX", "진자 바람 세기", 0, 10, 1)],
    defaultParams: { gridSize: 4, windX: 4 },
    run: (mod, params) => {
      const gridSize = readNum(params, "gridSize", 4);
      const windX = readNum(params, "windX", 4);
      const mesh = asFn(mod["createGridArtMesh"])({ id: `artmesh-${SAMPLE_CUT_ID}`, originX: 0, originY: 0, width: 240, height: 320, cols: gridSize, rows: gridSize }) as { vertices?: readonly unknown[]; triangles?: readonly unknown[] };
      let pendulumOutput = 0;
      if (typeof mod["createPendulumChainState"] === "function" && typeof mod["stepPendulumChain"] === "function") {
        const spec = { id: "hair-chain", outputParamId: "param.hairSway", outputScale: 1, segments: [{ length: 0.3, mass: 1, damping: 1.5, stiffness: 8, gravityScale: 1, maxAngleDeg: 45 }, { length: 0.25, mass: 0.8, damping: 1.2, stiffness: 6, gravityScale: 1, maxAngleDeg: 60 }] };
        const st1 = asFn(mod["stepPendulumChain"])(spec, asFn(mod["createPendulumChainState"])(spec), { accelX: 1.2, accelY: 0, windX }, 0.033) as { outputValue?: number };
        pendulumOutput = Number((st1.outputValue ?? 0).toFixed(4));
      }
      const vertexCount = mesh.vertices?.length ?? 0;
      return { invokedExportName: "createGridArtMesh", result: { gridSize, vertexCount, triangleCount: mesh.triangles?.length ?? 0, windX, pendulumOutput }, summary: ["studio.expandedToolSample.artMesh.summary", "예시 ArtMesh({vertexCount}정점)와 진자 물리(바람 {windX})를 한 단계 계산해 봤어요."], summaryValues: { vertexCount, windX } };
    },
  },
  {
    loaderId: "live-performing-recorder-engine",
    title: ["studio.expandedToolSample.performing.title", "60Hz 퍼포밍 키프레임 변환"],
    description: ["studio.expandedToolSample.performing.description", "트랙 이름을 고르고 예시 움직임의 위치와 회전 각도를 키프레임으로 바꿔 봐요."],
    controls: [selectCtrl("trackKind", "트랙 이름", [["camera-pan", "카메라 패닝"], ["actor-motion", "인물 움직임"], ["sfx-shake", "화면 흔들림"]])],
    defaultParams: { trackKind: "camera-pan" },
    run: (mod, params) => {
      const trackKind = readStr(params, "trackKind", "camera-pan");
      const samples = [
        { timeSeconds: 0, values: { x: 0, y: 0, scale: 1, rotationDeg: 0, opacity: 1 } },
        { timeSeconds: 0.25, values: { x: 24, y: -6, scale: 1.04, rotationDeg: 1.2, opacity: 1 } },
        { timeSeconds: 0.6, values: { x: 64, y: -14, scale: 1.08, rotationDeg: -0.8, opacity: 1 } },
        { timeSeconds: 1.0, values: { x: 96, y: 0, scale: 1.02, rotationDeg: 0, opacity: 1 } },
      ];
      const track = sampleFunction(mod, "compilePerformingSamplesToTrack")(`${SAMPLE_CUT_ID}:${trackKind}`, samples, { sampleRateHz: 60 });
      const motionKeyframes = track.motionKeyframes.map(({ atSeconds, values }) => ({ atSeconds, values }));
      return {
        invokedExportName: "compilePerformingSamplesToTrack",
        result: { trackId: track.trackId, sampleRateHz: track.sampleRateHz, durationSeconds: track.durationSeconds, motionKeyframes },
        summary: ["studio.expandedToolSample.performing.summary", "예시 움직임을 키프레임 {keyCount}개로 기록했어요."],
        summaryValues: { keyCount: motionKeyframes.length, trackKind },
      };
    },
  },
  {
    loaderId: "neural-voice-lipsync-engine",
    title: ["studio.expandedToolSample.lipsync.title", "한국어 대사 입모양(립싱크) 시간표"],
    description: ["studio.expandedToolSample.lipsync.description", "적은 대사와 감정 태그로 예시 시간표를 만들어 봐요. 말하는 시간을 어림하고 한글 자모로 입모양 7종(Viseme) 키프레임을 만들어요. 소리는 만들지 않고 외부 서비스도 부르지 않아요."],
    controls: [textCtrl("line", "대사·감정 태그", "[속삭임] 처음부터 알고 있었어."), rangeCtrl("speakingRate", "발화 속도", 70, 140, 10, "%")],
    defaultParams: { line: "[속삭임] 처음부터 알고 있었어.", speakingRate: 100 },
    run: (mod, params) => {
      const rawLine = readStr(params, "line", "[속삭임] 처음부터 알고 있었어.").trim() || "처음부터 알고 있었어.";
      const speakingRate = readNum(params, "speakingRate", 100) / 100;
      const parsed = asFn(mod["parseInlineVoiceTags"])(rawLine) as { cleanText: string; inlineTags?: readonly unknown[] };
      const duration = typeof mod["predictKoreanDialogueDurationMs"] === "function"
        ? (asFn(mod["predictKoreanDialogueDurationMs"])(parsed.cleanText, parsed.inlineTags ?? [], { speakingRate, engineKind: "local-onnx" }) as { predictedDurationMs: number })
        : { predictedDurationMs: 1400 };
      const visemes = typeof mod["extractKoreanVisemeTrack"] === "function" ? (asFn(mod["extractKoreanVisemeTrack"])(parsed.cleanText, 0, duration.predictedDurationMs) as readonly unknown[]) : [];
      return { invokedExportName: typeof mod["extractKoreanVisemeTrack"] === "function" ? "extractKoreanVisemeTrack" : "parseInlineVoiceTags", result: { parsed, duration, visemeCount: visemes.length, headVisemes: visemes.slice(0, 6) }, summary: ["studio.expandedToolSample.lipsync.summary", "대사 길이를 {durationMs}ms로 어림하고 입모양 키프레임 {visemeCount}개를 만들어 봤어요. 소리는 만들지 않았어요."], summaryValues: { durationMs: duration.predictedDurationMs, visemeCount: visemes.length } };
    },
  },
  {
    loaderId: "timelapse-export-engine",
    title: ["studio.expandedToolSample.timelapse.title", "작업 과정 타임랩스 계획"],
    description: ["studio.expandedToolSample.timelapse.description", "빈 예시 획 기록에서 취소된 획을 정리하고 목표 길이에 맞춘 프레임 수를 계산해 봐요. 파일은 만들지 않아요."],
    controls: [selectCtrl("targetSeconds", "목표 길이", [["15", "15초 숏폼"], ["30", "30초 표준"], ["60", "60초 풀버전"]])],
    defaultParams: { targetSeconds: "30" },
    run: (mod, params) => {
      const targetSeconds = Number(readStr(params, "targetSeconds", "30"));
      const pruned = asFn(mod["pruneUndoneTimelapseStrokes"])({ version: 1, canvasWidth: 800, canvasHeight: 1920, strokes: [] }, []);
      const plannedFrames = targetSeconds * 30;
      return { invokedExportName: "pruneUndoneTimelapseStrokes", result: { targetSeconds, fps: 30, plannedFrames, pruned }, summary: ["studio.expandedToolSample.timelapse.summary", "타임랩스 {targetSeconds}초 · 30fps에 필요한 프레임 {plannedFrames}개를 계산해 봤어요."], summaryValues: { targetSeconds, plannedFrames } };
    },
  },
  {
    loaderId: "reference-pro-overlay-engine",
    title: ["studio.expandedToolSample.referenceOverlay.title", "클릭-스루 레퍼런스 오버레이"],
    description: ["studio.expandedToolSample.referenceOverlay.description", "트레이싱 불투명도와 흑백 명도 점검으로 예시 오버레이 CSS 값을 계산해 봐요. 캔버스에는 오버레이를 띄우지 않아요."],
    controls: [rangeCtrl("opacityPct", "오버레이 불투명도", 20, 85, 5, "%"), toggleCtrl("grayscale", "흑백 명도 점검"), toggleCtrl("clickThrough", "클릭 통과(Alt+T)")],
    defaultParams: { opacityPct: 45, grayscale: false, clickThrough: true },
    run: (mod, params) => {
      const opacity = readNum(params, "opacityPct", 45) / 100;
      const grayscale = readBool(params, "grayscale", false);
      const clickThrough = readBool(params, "clickThrough", true);
      const doc = asFn(mod["createReferenceProOverlayDocument"])() as { version?: number };
      const baseState = {
        ...sampleFunction(mod, "createDefaultClickThroughState")(SAMPLE_CUT_ID),
        enabled: clickThrough, opacity, grayscaleValueCheck: grayscale,
      };
      const projection = sampleFunction(mod, "computeClickThroughCssProjection")(baseState, { opacity, grayscale });
      const summary: ExpandedSampleCopy = clickThrough
        ? ["studio.expandedToolSample.referenceOverlay.summaryClickThrough", "레퍼런스 오버레이 CSS 값({opacityPct}%, 클릭 통과)을 계산해 봤어요."]
        : ["studio.expandedToolSample.referenceOverlay.summaryInteractive", "레퍼런스 오버레이 CSS 값({opacityPct}%, 조작 가능)을 계산해 봤어요."];
      return {
        invokedExportName: "computeClickThroughCssProjection",
        result: { documentSchema: doc.version ?? 1, state: baseState, cssProjection: projection },
        summary, summaryValues: { opacityPct: Math.round(projection.opacity * 100) },
      };
    },
  },
];
const SAMPLE_ADAPTER_LIST: readonly ExpandedSampleAdapterDefinition[] = Object.freeze(SAMPLE_ADAPTER_ENTRIES);

export const EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS: readonly StudioEcosystemLoaderId[] = Object.freeze(SAMPLE_ADAPTER_LIST.map((item) => item.loaderId));
const ADAPTER_BY_LOADER_ID = new Map<StudioEcosystemLoaderId, ExpandedSampleAdapterDefinition>(SAMPLE_ADAPTER_LIST.map((item) => [item.loaderId, item]));
export const getExpandedEngineSampleAdapter = (loaderId: StudioEcosystemLoaderId): ExpandedSampleAdapterDefinition | undefined => ADAPTER_BY_LOADER_ID.get(loaderId);

const elapsedSince = (started: number): number => Math.max(0, Math.round((performance.now() - started) * 100) / 100);

/** 어댑터를 예시 데이터로 실행한다. 문서·작업 사본·commit 이벤트에는 아무것도 쓰지 않는다. */
export function runExpandedEngineSampleAdapter(
  loaderId: StudioEcosystemLoaderId,
  loadedModule: Record<string, unknown>,
  params?: ExpandedSampleParamMap,
): ExpandedSampleRunReport {
  const adapter = ADAPTER_BY_LOADER_ID.get(loaderId);
  if (!adapter) {
    return { status: "error", invokedExportName: null, elapsedMs: 0, resultType: "-", jsonPreview: "{}", summary: null, summaryValues: {}, errorMessage: `no sample adapter for ${loaderId}` };
  }
  const started = performance.now();
  try {
    const outcome = adapter.run(loadedModule, { ...adapter.defaultParams, ...(params ?? {}) });
    return {
      status: "ok", invokedExportName: outcome.invokedExportName, elapsedMs: elapsedSince(started),
      resultType: summarizeValue(outcome.result), jsonPreview: safeJsonPreview(outcome.result),
      summary: outcome.summary, summaryValues: outcome.summaryValues,
    };
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    return { status: "error", invokedExportName: null, elapsedMs: elapsedSince(started), resultType: "-", jsonPreview: message, summary: null, summaryValues: {}, errorMessage: message };
  }
}
