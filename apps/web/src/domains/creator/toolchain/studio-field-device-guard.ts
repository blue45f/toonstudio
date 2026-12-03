/**
 * 실시간 기기 성능 적응형 티어 가드 · 6대 최신 웹 API 진단 · 로컬 `.psd` 폴더 감시 브리지.
 *
 * - 기존 `studio-capability-probe.ts` · `studio-capability-tier.ts` 를 그대로 재사용하며,
 *   브라우저 이름·User-Agent 분기 없이 실측 WebGPU 한도·호스트 신호·기능 존재 여부만으로 판정한다.
 * - JSDOM · SSR · 권한 제한 웹뷰에서도 절대 throw 하지 않는다.
 */

import {
  probeStudioCapabilitySnapshot,
  studioCapabilityProbeInputFromGlobals,
  type StudioCapabilityNavigatorLike,
} from "../studio-capability-probe";
import {
  classifyStudioCapabilityTier,
  type StudioCapabilityClassification,
} from "../studio-capability-tier";

import {
  inspectBrowserDroppedAssetHeader,
  type BrowserDroppedAssetInspection,
} from "./studio-psd-handoff-convention";

export type FieldDeviceTierId =
  | "high-performance-pc"
  | "standard-desktop-tablet"
  | "mobile-low-memory-safe";

export type ModernWebApiId =
  | "wasm64"
  | "opfs"
  | "offscreenCanvas"
  | "ink"
  | "fileSystemObserver"
  | "showDirectoryPicker";

export interface ModernWebApiStatus {
  readonly id: ModernWebApiId;
  readonly name: string;
  readonly supported: boolean;
  readonly roleKo: string;
  readonly fallbackKo: string;
}

export interface FieldDeviceTierPolicy {
  readonly id: FieldDeviceTierId;
  readonly labelKo: string;
  readonly badgeKo: string;
  readonly headlineKo: string;
  readonly policiesKo: readonly string[];
  readonly earlyWarnMiB: number;
  readonly directBudgetMiB: number;
  readonly heavy3dDirectLoadLocked: boolean;
}

export const FIELD_DEVICE_TIER_POLICIES: Readonly<Record<FieldDeviceTierId, FieldDeviceTierPolicy>> =
  Object.freeze({
    "high-performance-pc": Object.freeze({
      id: "high-performance-pc",
      labelKo: "고성능 PC (풀파워)",
      badgeKo: "풀파워 · 기능 제한 해제",
      headlineKo: "5패스 툰 셰이더 · 4K 내보내기 · 전체 레이어를 제한 없이 사용할 수 있어요.",
      policiesKo: Object.freeze([
        "5패스 툰 셰이더 · 4K 내보내기 · 전체 레이어 개방(기능 제한 해제)",
        "단일 256 MiB 이하 .skp/.glb/.psd 파일 브라우저 직접 로드 허용",
        "단일 256 MiB 초과 초대형 파일만 `toonstudio stream-pack` 로컬 컴패니언 스트리밍 안내",
      ]),
      earlyWarnMiB: 256,
      directBudgetMiB: 256,
      heavy3dDirectLoadLocked: false,
    }),
    "standard-desktop-tablet": Object.freeze({
      id: "standard-desktop-tablet",
      labelKo: "표준 데스크톱·태블릿",
      badgeKo: "표준 · OPFS 타일 페이징",
      headlineKo: "OPFS 가상 타일 페이징과 3D 텍스처 절감을 자동으로 켜고 128~192 MiB 구간부터 미리 안내해요.",
      policiesKo: Object.freeze([
        "OPFS 가상 타일 페이징 자동 활성화로 장편 원고 RAM 사용량 안정화",
        "3D 배경 텍스처 해상도 자동 절감으로 프레임 드롭 방지",
        "128~192 MiB 구간 조기 경고 및 로컬 컴패니언 분할 로드 권장",
      ]),
      earlyWarnMiB: 128,
      directBudgetMiB: 192,
      heavy3dDirectLoadLocked: false,
    }),
    "mobile-low-memory-safe": Object.freeze({
      id: "mobile-low-memory-safe",
      labelKo: "모바일·저메모리 안전 모드",
      badgeKo: "안전 모드 · Jetsam 방지",
      headlineKo: "탭 강제 종료(Jetsam)를 막기 위해 초대형 .skp/하이폴리 3D 직로딩을 잠그고 PC 핸드오프를 안내해요.",
      policiesKo: Object.freeze([
        "초대형 .skp · 하이폴리 3D 직로딩 잠금(탭 강제 종료 방지 · PC 핸드오프 안내)",
        "검수 · 대사 식자 · 콘티 · 소싱 광장 작업은 지연 없이 쾌적하게 보장",
        "대용량 배경은 데스크톱 `toonstudio stream-pack` 경량 프록시로 인계",
      ]),
      earlyWarnMiB: 48,
      directBudgetMiB: 64,
      heavy3dDirectLoadLocked: true,
    }),
  });

export const FIELD_DEVICE_TIER_ORDER: readonly FieldDeviceTierId[] = Object.freeze([
  "high-performance-pc",
  "standard-desktop-tablet",
  "mobile-low-memory-safe",
]);

export interface FieldDeviceGuardGlobalsLike {
  readonly navigator?: (StudioCapabilityNavigatorLike & {
    readonly storage?: { readonly getDirectory?: unknown } | null;
    readonly ink?: { readonly requestPresenter?: unknown } | null;
    readonly maxTouchPoints?: number;
  }) | null;
  readonly crossOriginIsolated?: boolean;
  readonly SharedArrayBuffer?: unknown;
  readonly WebAssembly?: {
    readonly Memory?: new (descriptor: {
      readonly initial: number | bigint;
      readonly maximum?: number | bigint;
      readonly index?: "i32" | "i64";
    }) => unknown;
  };
  readonly OffscreenCanvas?: unknown;
  readonly FileSystemObserver?: FileSystemObserverConstructorLike;
  readonly showDirectoryPicker?: (options?: {
    readonly mode?: "read" | "readwrite";
  }) => Promise<FileSystemDirectoryHandleLike>;
  readonly matchMedia?: (query: string) => { readonly matches: boolean };
  readonly innerWidth?: number;
}

export interface FileSystemFileHandleLike {
  readonly kind?: "file" | "directory";
  readonly name: string;
  readonly getFile?: () => Promise<File>;
}

export interface FileSystemDirectoryHandleLike {
  readonly kind?: "directory";
  readonly name: string;
}

export interface FileSystemChangeRecordLike {
  readonly type: "appeared" | "disappeared" | "errored" | "modified" | "moved" | "unknown";
  readonly relativePathComponents?: readonly string[];
  readonly changedHandle?: FileSystemFileHandleLike | null;
}

export interface FileSystemObserverInstanceLike {
  observe(
    root: FileSystemDirectoryHandleLike,
    options?: { readonly recursive?: boolean },
  ): Promise<void>;
  disconnect(): void;
}

export type FileSystemObserverConstructorLike = new (
  callback: (records: readonly FileSystemChangeRecordLike[]) => void,
) => FileSystemObserverInstanceLike;

export interface FieldDeviceGuardReport {
  readonly classification: StudioCapabilityClassification;
  readonly deviceTierId: FieldDeviceTierId;
  readonly activePolicy: FieldDeviceTierPolicy;
  readonly webApis: readonly ModernWebApiStatus[];
  readonly supportedApiCount: number;
  readonly folderWatchSupported: boolean;
  readonly folderWatchReasonKo: string;
}

function safely<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/**
 * WASM64(`memory64`) 지원 여부를 안전하게 탐지한다.
 */
export function probeWasm64Support(globals: FieldDeviceGuardGlobalsLike): boolean {
  return safely(() => {
    const MemoryCtor = globals.WebAssembly?.Memory;
    if (typeof MemoryCtor !== "function" || typeof BigInt !== "function") {
      return false;
    }
    // memory64 규격은 index: "i64" 와 BigInt initial 을 수용한다.
    const memory = new MemoryCtor({ initial: BigInt(1), index: "i64" });
    return Boolean(memory);
  }, false);
}

/**
 * 6대 최신 웹 API 지원 여부를 JSDOM·SSR 안전 방식으로 진단한다.
 */
export function probeModernWebApis(
  globals: FieldDeviceGuardGlobalsLike = globalThis as unknown as FieldDeviceGuardGlobalsLike,
): readonly ModernWebApiStatus[] {
  const nav = safely(() => globals.navigator ?? null, null);
  const wasm64 = probeWasm64Support(globals);
  const opfs = safely(() => typeof nav?.storage?.getDirectory === "function", false);
  const offscreenCanvas = safely(() => typeof globals.OffscreenCanvas === "function", false);
  const ink = safely(() => typeof nav?.ink?.requestPresenter === "function", false);
  const fileSystemObserver = safely(() => typeof globals.FileSystemObserver === "function", false);
  const showDirectoryPicker = safely(() => typeof globals.showDirectoryPicker === "function", false);

  return Object.freeze([
    {
      id: "wasm64",
      name: "WASM64 (memory64)",
      supported: wasm64,
      roleKo: "4 GiB 경계를 넘는 대형 브러시·PSD 파서 메모리 주소 공간 지원",
      fallbackKo: "표준 32bit WASM + OPFS 타일 페이징으로 분할 처리",
    },
    {
      id: "opfs",
      name: "OPFS",
      supported: opfs,
      roleKo: "로컬 비공개 파일시스템 기반 타일 캐시·자동 복구 저장소",
      fallbackKo: "IndexedDB / 수동 파일 내보내기 폴백 사용",
    },
    {
      id: "offscreenCanvas",
      name: "OffscreenCanvas",
      supported: offscreenCanvas,
      roleKo: "워커 스레드 백그라운드 렌더링으로 UI 입력 지연 차단",
      fallbackKo: "메인 스레드 프레임 분할 렌더링으로 안전 전환",
    },
    {
      id: "ink",
      name: "navigator.ink",
      supported: ink,
      roleKo: "OS 합성기 직결 펜 궤적(Delegated Ink)으로 필압 지연 최소화",
      fallbackKo: "표준 Pointer Events + 예측 보간 커브 사용",
    },
    {
      id: "fileSystemObserver",
      name: "FileSystemObserver",
      supported: fileSystemObserver,
      roleKo: "외부 툴에서 저장한 .psd/.psb 변경 이벤트를 실시간 감지",
      fallbackKo: "드래그&드롭 또는 파일 선택 버튼으로 즉시 수동 검수",
    },
    {
      id: "showDirectoryPicker",
      name: "showDirectoryPicker",
      supported: showDirectoryPicker,
      roleKo: "작업 폴더 1회 선택으로 에피소드 컷 전체를 로컬에서 연결",
      fallbackKo: "단일·다중 파일 선택 입력창으로 안전하게 대체",
    },
  ]);
}

function isCompactTouchDevice(globals: FieldDeviceGuardGlobalsLike): boolean {
  const coarsePointer = safely(
    () => typeof globals.matchMedia === "function" && globals.matchMedia("(pointer: coarse)").matches,
    false,
  );
  const narrowViewport = safely(
    () => typeof globals.innerWidth === "number" && globals.innerWidth > 0 && globals.innerWidth <= 768,
    false,
  );
  const touchPoints = safely(() => Number(globals.navigator?.maxTouchPoints ?? 0), 0);
  return narrowViewport && (coarsePointer || touchPoints > 0);
}

/**
 * `classifyStudioCapabilityTier` 결과를 3단계 현장 적응형 가드 정책으로 변환한다.
 */
export function resolveFieldDeviceTierId(
  classification: StudioCapabilityClassification,
  options: { readonly compactTouch?: boolean } = {},
): FieldDeviceTierId {
  if (classification.tier === "full") {
    return "high-performance-pc";
  }

  const memGb = classification.snapshot.deviceMemoryGb;
  const cores = classification.snapshot.hardwareConcurrency;
  const lowHostResources =
    (memGb !== null && memGb < 4)
    || (cores !== null && cores <= 2)
    || options.compactTouch === true;

  if (classification.tier === "standard") {
    return lowHostResources ? "mobile-low-memory-safe" : "standard-desktop-tablet";
  }

  if (classification.tier === "lite") {
    return lowHostResources ? "mobile-low-memory-safe" : "standard-desktop-tablet";
  }

  // WebGPU 미지원 / 어댑터 미확인(unsupported): 무거운 3D 직로딩은 안전 모드(fail-closed)로 보호
  return "mobile-low-memory-safe";
}

/**
 * 기존 `studio-capability-probe` + `studio-capability-tier` 조합으로 현재 기기 등급을 비동기 실측한다.
 */
export async function probeStudioCapability(
  globals: FieldDeviceGuardGlobalsLike = globalThis as unknown as FieldDeviceGuardGlobalsLike,
): Promise<StudioCapabilityClassification> {
  const input = studioCapabilityProbeInputFromGlobals({
    navigator: globals.navigator ?? undefined,
    crossOriginIsolated: globals.crossOriginIsolated,
    SharedArrayBuffer: globals.SharedArrayBuffer,
  });
  const snapshot = await probeStudioCapabilitySnapshot(input);
  return classifyStudioCapabilityTier(snapshot);
}

/**
 * 실시간 기기 성능 적응형 티어 가드 + 6대 최신 웹 API 통합 진단을 수행한다.
 */
export async function probeFieldDeviceGuard(
  globals: FieldDeviceGuardGlobalsLike = globalThis as unknown as FieldDeviceGuardGlobalsLike,
): Promise<FieldDeviceGuardReport> {
  const classification = await probeStudioCapability(globals);
  const webApis = probeModernWebApis(globals);
  const deviceTierId = resolveFieldDeviceTierId(classification, {
    compactTouch: isCompactTouchDevice(globals),
  });
  const activePolicy = FIELD_DEVICE_TIER_POLICIES[deviceTierId];
  const hasDirPicker = webApis.find((api) => api.id === "showDirectoryPicker")?.supported === true;
  const hasFsObserver = webApis.find((api) => api.id === "fileSystemObserver")?.supported === true;
  const folderWatchSupported = hasDirPicker && hasFsObserver;

  const folderWatchReasonKo = folderWatchSupported
    ? "로컬 폴더 선택(showDirectoryPicker)과 실시간 변경 감지(FileSystemObserver)를 모두 지원해 .psd 저장 즉시 자동 재검증을 켤 수 있어요."
    : "현재 브라우저는 showDirectoryPicker 또는 FileSystemObserver를 지원하지 않아 드래그&드롭·파일 선택 수동 검수로 안전하게 전환했어요. Chromium 133+ 데스크톱에서는 원클릭 자동 감시를 쓸 수 있어요.";

  return {
    classification,
    deviceTierId,
    activePolicy,
    webApis,
    supportedApiCount: webApis.filter((api) => api.supported).length,
    folderWatchSupported,
    folderWatchReasonKo,
  };
}

export interface DeviceAssetGateVerdict {
  readonly level: "allow" | "warn" | "block";
  readonly headlineKo: string;
  readonly actionKo: string;
}

/**
 * 드롭된 파일 헤더 분석 결과를 현재 기기 티어 정책과 대조해 허용/조기 경고/PC 핸드오프 잠금을 판정한다.
 */
export function evaluateAssetAgainstDeviceTier(
  inspection: BrowserDroppedAssetInspection,
  policy: FieldDeviceTierPolicy,
): DeviceAssetGateVerdict {
  const isHeavy3d = inspection.format === "skp" || inspection.format === "glb";

  if (policy.heavy3dDirectLoadLocked && isHeavy3d) {
    return {
      level: "block",
      headlineKo: "모바일·저메모리 안전 모드에서 대형 3D(.skp/.glb) 직로딩을 잠갔어요.",
      actionKo:
        "탭 강제 종료(Jetsam)를 막기 위해 PC에서 `toonstudio stream-pack`으로 분할·경량화한 뒤 핸드오프하세요. 검수·대사 식자·콘티 작업은 그대로 진행할 수 있어요.",
    };
  }

  if (inspection.fileSizeMiB > policy.directBudgetMiB) {
    return {
      level: "block",
      headlineKo: `파일 크기(${inspection.fileSizeMiB} MiB)가 현재 기기 직접 로드 한도(${policy.directBudgetMiB} MiB)를 넘었어요.`,
      actionKo:
        "`toonstudio stream-pack`으로 64 MiB 단위 청크를 만든 뒤 `toonstudio gpu-pair --serve` 로컬 컴패니언으로 스트리밍 로드하세요.",
    };
  }

  if (inspection.fileSizeMiB >= policy.earlyWarnMiB && policy.earlyWarnMiB < policy.directBudgetMiB) {
    return {
      level: "warn",
      headlineKo: `파일 크기(${inspection.fileSizeMiB} MiB)가 표준 기기 조기 경고 구간(${policy.earlyWarnMiB}~${policy.directBudgetMiB} MiB)에 들었어요.`,
      actionKo:
        "OPFS 가상 타일 페이징과 3D 텍스처 절감을 유지하거나, 편집이 무거워지면 로컬 컴패니언 분할 로드로 전환하세요.",
    };
  }

  return {
    level: "allow",
    headlineKo: `현재 기기(${policy.labelKo})에서 바로 열 수 있는 안전 범위(${inspection.fileSizeMiB} MiB)입니다.`,
    actionKo: "브라우저에서 바로 검수·편집을 이어가도 안정적입니다.",
  };
}

export interface LocalPsdWatchChangeEvent {
  readonly observedAtIso: string;
  readonly changeType: FileSystemChangeRecordLike["type"];
  readonly relativePath: string;
  readonly fileName: string;
  readonly detectedCutId: string | null;
  readonly inspection: BrowserDroppedAssetInspection | null;
}

export interface LocalPsdFolderWatcherHandle {
  readonly supported: true;
  readonly directoryName: string;
  readonly stop: () => void;
}

export interface LocalPsdFolderWatcherUnsupported {
  readonly supported: false;
  readonly reasonKo: string;
}

const CUT_ID_EXTRACT_PATTERN = /(CUT_(?:00[1-9]|0[1-9]\d|[1-9]\d{2}))/u;

/**
 * `showDirectoryPicker` + `FileSystemObserver` 기반 로컬 `.psd`/`.psb` 폴더 감시 브리지를 시작한다.
 * 미지원 환경에서는 예외 없이 정직한 폴백 사유를 반환한다.
 */
export async function startLocalPsdFolderWatch(params: {
  readonly globals?: FieldDeviceGuardGlobalsLike;
  readonly onPsdChanged: (event: LocalPsdWatchChangeEvent) => void;
  readonly onError?: (messageKo: string) => void;
}): Promise<LocalPsdFolderWatcherHandle | LocalPsdFolderWatcherUnsupported> {
  const globals = params.globals ?? (globalThis as unknown as FieldDeviceGuardGlobalsLike);
  const picker = safely(() => globals.showDirectoryPicker, undefined);
  const ObserverCtor = safely(() => globals.FileSystemObserver, undefined);

  if (typeof picker !== "function" || typeof ObserverCtor !== "function") {
    return {
      supported: false,
      reasonKo:
        "현재 브라우저는 showDirectoryPicker 또는 FileSystemObserver를 지원하지 않아요. 아래 드래그&드롭·파일 선택 수동 검수를 이용해 주세요.",
    };
  }

  let dirHandle: FileSystemDirectoryHandleLike;
  try {
    dirHandle = await picker({ mode: "read" });
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      supported: false,
      reasonKo: isAbort
        ? "폴더 선택을 취소했어요. 원할 때 다시 폴더를 지정해 주세요."
        : "로컬 폴더 접근 권한을 얻지 못했어요. 드래그&드롭으로 파일을 직접 올려 검수할 수 있어요.",
    };
  }

  const observer = new ObserverCtor((records) => {
    void (async () => {
      for (const record of records) {
        if (record.type === "errored") {
          params.onError?.("로컬 폴더 감시 중 파일시스템 오류가 발생했어요. 감시를 다시 시작해 주세요.");
          continue;
        }
        if (record.type !== "appeared" && record.type !== "modified" && record.type !== "moved") {
          continue;
        }

        const components = record.relativePathComponents ?? [];
        const fileName = record.changedHandle?.name ?? components.at(-1) ?? "";
        if (!/\.(?:psd|psb)$/iu.test(fileName)) {
          continue;
        }

        const relativePath = components.length > 0 ? components.join("/") : fileName;
        const cutMatch = relativePath.toUpperCase().match(CUT_ID_EXTRACT_PATTERN);
        let inspection: BrowserDroppedAssetInspection | null = null;

        if (record.changedHandle && typeof record.changedHandle.getFile === "function") {
          try {
            const file = await record.changedHandle.getFile();
            const headBuf = await file.slice(0, 65_536).arrayBuffer();
            inspection = inspectBrowserDroppedAssetHeader(
              new Uint8Array(headBuf),
              file.name,
              file.size,
            );
          } catch {
            // 파일이 아직 외부 툴에서 기록 중일 수 있으므로 메타데이터만 전달한다.
          }
        }

        params.onPsdChanged({
          observedAtIso: new Date().toISOString(),
          changeType: record.type,
          relativePath,
          fileName,
          detectedCutId: cutMatch ? cutMatch[1] : null,
          inspection,
        });
      }
    })();
  });

  try {
    await observer.observe(dirHandle, { recursive: true });
  } catch {
    observer.disconnect();
    return {
      supported: false,
      reasonKo: "선택한 폴더에 실시간 변경 감시를 연결하지 못했어요. 수동 드래그&드롭 검수를 사용해 주세요.",
    };
  }

  return {
    supported: true,
    directoryName: dirHandle.name || "선택한 작업 폴더",
    stop: () => {
      try {
        observer.disconnect();
      } catch {
        // 이미 해제된 옵저버는 무시한다.
      }
    },
  };
}
