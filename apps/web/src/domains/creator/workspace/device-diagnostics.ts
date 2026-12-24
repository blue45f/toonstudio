/**
 * §15.3 Help ▸ Device/Browser Diagnosis — 실측 전용 진단 조립기.
 *
 * 설계 규칙은 하나다. **측정하지 않은 값은 값이 아니다.** 모든 항목은
 * `measured: boolean` 을 들고 다니고, 측정에 실패했거나 아직 프로브를 돌리지
 * 않았으면 값 대신 그 사실을 적는다. "지원함/지원 안 함"으로 뭉뚱그리지 않고
 * "확인 못 함"을 따로 둔다 — 브라우저가 값을 숨기는 경우(디바이스 메모리,
 * 스토리지 쿼터)가 실제로 흔하기 때문이다.
 *
 * 이 모듈은 **순수 조립기**다. 프로브를 직접 호출하지 않고, 호출자가 모아 온
 * 결과를 받아 표시용 그룹으로 만든다. 그래야 프로브 없이도 표 구조를 테스트할 수
 * 있고, 패널이 어떤 프로브를 언제 돌릴지(비싼 wasm 을 사용자 동의 없이 받지 않는
 * 것 포함)를 패널이 결정할 수 있다.
 */

import {
  formatStudioGpuNextTelemetrySummary,
  type StudioGpuNextDiagnosticsSnapshot,
} from "../render/gpu-acceleration/gpu-next-runtime-bridge";
import { STUDIO_CAPABILITY_TIER_LABELS } from "./capability-messages";
import { capabilityTierName } from "./help-center-names";
import { describeStudioSafeModeReason } from "../studio-reliability-status-store";

import type { StudioGpuFabricCapabilities } from "../render/studio-gpu-fabric";
import type { StudioGpuBackend } from "../render/studio-webgpu-frame-contract";
import type { StudioCapabilityClassification } from "../studio-capability-tier";
import type { StudioSqliteSupportProbe } from "./local-database";
import type { StudioOpfsQuotaEstimate } from "../storage/opfs-asset-store";
import type { StudioReliabilityStatusSnapshot } from "../studio-reliability-status-store";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

/* ------------------------------------------------------------------ types */

export interface StudioDiagnosticsField {
  readonly id: string;
  readonly label: string;
  /** 측정된 값. `measured` 가 false 면 이 문자열은 **왜 못 쟀는지**를 말한다. */
  readonly value: string;
  readonly measured: boolean;
  readonly detail?: string;
}

export interface StudioDiagnosticsGroup {
  readonly id: string;
  readonly label: string;
  readonly fields: readonly StudioDiagnosticsField[];
}

export interface StudioDiagnosticsReport {
  /** 조립 시각(ms). 리포트가 언제 찍힌 스냅샷인지 밝힌다. */
  readonly collectedAt: number;
  readonly groups: readonly StudioDiagnosticsGroup[];
  readonly measuredCount: number;
  readonly unmeasuredCount: number;
}

export interface StudioDiagnosticsBrowserInput {
  readonly name: string;
  readonly version: string;
  readonly os: string;
  readonly isSupported: boolean;
  readonly isLegacy: boolean;
  readonly missingFeatures: readonly string[];
}

/**
 * `probeWebGpu()` 결과. 어댑터 신원(vendor/driver)을 주는 유일한 경로지만 4MB 대
 * wasm 을 받으므로 사용자가 명시적으로 눌렀을 때만 채워진다.
 */
export interface StudioDiagnosticsAdapterInput {
  readonly supported: boolean;
  readonly name?: string;
  readonly backend?: string;
  readonly deviceType?: string;
  readonly driver?: string;
  readonly driverInfo?: string;
  readonly reason?: string;
}

export interface StudioDiagnosticsInput {
  readonly collectedAt: number;
  readonly browser: StudioDiagnosticsBrowserInput | null;
  /** `probeStudioCapabilitySnapshot()` → `classifyStudioCapabilityTier()` 결과. */
  readonly capability: StudioCapabilityClassification | null;
  /** 실제 `GPUDevice` 를 잡은 세션에서만 채워진다. */
  readonly gpuFabric: StudioGpuFabricCapabilities | null;
  readonly adapter: StudioDiagnosticsAdapterInput | null;
  readonly sqlite: StudioSqliteSupportProbe | null;
  readonly storage: StudioOpfsQuotaEstimate | null;
  readonly reliability: StudioReliabilityStatusSnapshot;
  readonly renderBackend: StudioGpuBackend | null;
  readonly appVersion: string;
  /** 하드웨어 동시성 등 `capability` 가 담지 않는 페이지 컨텍스트. */
  readonly secureContext: boolean | null;
  /** 차세대 WebGPU 버퍼 풀·프리웜업·HDR·프레임 버제팅 실측 스냅샷(선택). */
  readonly gpuNext?: StudioGpuNextDiagnosticsSnapshot | null;
}

/* -------------------------------------------------------------- formatting */

type Bilingual = (ko: string, en: string) => string;

/** 진단 항목을 화면 언어로 적는 함수 묶음. 재지 못한 값은 빈칸 대신 그 사실을 적는다. */
function diagnosticsWriter(bt: Bilingual) {
  return {
    bt,
    say: (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values),
    yesNo: (value: boolean) => value ? bt("예", "Yes") : bt("아니오", "No"),
    field: (id: string, label: string, value: string | null | undefined, detail?: string): StudioDiagnosticsField => {
      const measured = typeof value === "string" && value.length > 0;
      return { id, label, value: measured ? value : bt("확인 못 함", "Couldn't check"), measured, ...(detail === undefined ? {} : { detail }) };
    },
    unmeasured: (id: string, label: string, reason: string): StudioDiagnosticsField => ({ id, label, value: reason, measured: false }),
  };
}

type DiagnosticsWriter = ReturnType<typeof diagnosticsWriter>;

export function formatStudioDiagnosticsBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIndex]}`;
}

/* --------------------------------------------------------------- assembly */

function browserGroup(input: StudioDiagnosticsInput, { bt, say, yesNo, field, unmeasured }: DiagnosticsWriter): StudioDiagnosticsGroup {
  const browser = input.browser;
  return {
    id: "browser",
    label: bt("브라우저 · 페이지", "Browser · page"),
    fields: [
      browser
        ? field("browser.name", bt("브라우저", "Browser"), `${browser.name} ${browser.version}`)
        : unmeasured("browser.name", bt("브라우저", "Browser"), bt("브라우저 점검을 아직 하지 않았어요.", "The browser hasn't been checked yet.")),
      browser
        ? field("browser.os", bt("운영체제", "Operating system"), browser.os)
        : unmeasured("browser.os", bt("운영체제", "Operating system"), bt("브라우저 점검을 아직 하지 않았어요.", "The browser hasn't been checked yet.")),
      browser
        ? field(
            "browser.support",
            bt("지원 판정", "Support"),
            browser.isSupported
              ? browser.isLegacy
                ? bt("지원(구버전, 업데이트 권장)", "Supported (old version, please update)")
                : bt("지원", "Supported")
              : bt("미지원", "Not supported"),
            browser.missingFeatures.length > 0
              ? say("없는 기능: {names}", "Missing: {names}", { names: browser.missingFeatures.join(", ") })
              : undefined,
          )
        : unmeasured("browser.support", bt("지원 판정", "Support"), bt("브라우저 점검을 아직 하지 않았어요.", "The browser hasn't been checked yet.")),
      input.secureContext === null
        ? unmeasured("browser.secure-context", bt("보안 컨텍스트", "Secure context"), bt("페이지 컨텍스트를 읽지 못했어요.", "Couldn't read the page context."))
        : field("browser.secure-context", bt("보안 컨텍스트", "Secure context"), yesNo(input.secureContext)),
      field(
        "app.version",
        bt("앱 빌드 모드", "App build mode"),
        input.appVersion,
        bt("빌드 과정에서 버전 식별자가 들어가지 않아 모드만 보여 줘요.", "The build has no version number, so only the mode is shown."),
      ),
    ],
  };
}

function gpuGroup(input: StudioDiagnosticsInput, { bt, say, yesNo, field, unmeasured }: DiagnosticsWriter): StudioDiagnosticsGroup {
  const capability = input.capability;
  const snapshot = capability?.snapshot ?? null;
  const fabric = input.gpuFabric;
  const adapter = input.adapter;

  const fields: StudioDiagnosticsField[] = [];

  if (!capability || !snapshot) {
    fields.push(
      unmeasured("gpu.webgpu", bt("WebGPU 지원", "WebGPU support"), bt("기능 점검을 아직 하지 않았어요.", "Features haven't been checked yet.")),
    );
  } else {
    fields.push(
      field(
        "gpu.webgpu",
        bt("WebGPU 지원", "WebGPU support"),
        snapshot.webgpuAvailable ? bt("navigator.gpu 있음", "navigator.gpu found") : bt("navigator.gpu 없음", "navigator.gpu not found"),
        capability.snapshot.probeFailure === null
          ? undefined
          : say("프로브 결과: {result}", "Check result: {result}", { result: capability.snapshot.probeFailure }),
      ),
      field(
        "gpu.adapter",
        bt("어댑터 확보", "Adapter"),
        snapshot.adapterAvailable ? bt("성공", "OK") : bt("실패", "Failed"),
      ),
      field(
        "gpu.tier",
        bt("능력 티어", "Capability tier"),
        `${capabilityTierName(bt, capability.tier, STUDIO_CAPABILITY_TIER_LABELS[capability.tier])} (${capability.code})`,
        capability.deciding
          ? say("결정 신호: {signal} · 측정 {measured} / 요구 {required}", "Decided by: {signal} · measured {measured} / needed {required}", {
              signal: capability.deciding.signal, measured: String(capability.deciding.measured ?? bt("미확인", "unknown")), required: String(capability.deciding.required),
            })
          : undefined,
      ),
      snapshot.limits.maxTextureDimension2D === undefined
        ? unmeasured(
            "gpu.max-texture",
            bt("최대 2D 텍스처", "Largest 2D texture"),
            snapshot.adapterAvailable
              ? bt("어댑터가 한계값을 알려 주지 않았어요.", "The adapter didn't report its limits.")
              : bt("어댑터를 가져오지 못해서 한계값을 읽지 못했어요.", "There is no adapter, so its limits can't be read."),
          )
        : field(
            "gpu.max-texture",
            bt("최대 2D 텍스처", "Largest 2D texture"),
            `${snapshot.limits.maxTextureDimension2D} px`,
          ),
      field(
        "gpu.features",
        bt("확인한 기능", "Features found"),
        snapshot.features.length > 0 ? snapshot.features.join(", ") : bt("없음", "None"),
        `timestamp-query ${yesNo(capability.supportsTimestampQuery)} · float32-filterable ${yesNo(
          capability.supportsFloat32Filterable,
        )} · shader-f16 ${yesNo(capability.supportsShaderF16)}`,
      ),
      field("gpu.cross-origin-isolated", "crossOriginIsolated", yesNo(snapshot.crossOriginIsolated)),
      field(
        "gpu.shared-array-buffer",
        "SharedArrayBuffer",
        yesNo(snapshot.sharedArrayBufferAvailable),
      ),
      snapshot.hardwareConcurrency === null
        ? unmeasured("gpu.cores", bt("논리 코어", "CPU cores"), bt("브라우저가 값을 알려 주지 않았어요.", "The browser didn't say."))
        : field("gpu.cores", bt("논리 코어", "CPU cores"), say("{count}개", "{count}", { count: snapshot.hardwareConcurrency })),
      snapshot.deviceMemoryGb === null
        ? unmeasured("gpu.device-memory", bt("기기 메모리", "Device memory"), bt("브라우저가 값을 알려 주지 않았어요.", "The browser didn't say."))
        : field("gpu.device-memory", bt("기기 메모리", "Device memory"), `${snapshot.deviceMemoryGb} GB`),
    );
  }

  fields.push(
    input.renderBackend === null
      ? unmeasured(
          "gpu.render-backend",
          bt("현재 래스터 백엔드", "Current render engine"),
          bt("이 세션에서는 아직 백엔드 전환 보고가 없어요.", "No engine has been reported in this session."),
        )
      : field("gpu.render-backend", bt("현재 래스터 백엔드", "Current render engine"), input.renderBackend),
    fabric === null
      ? unmeasured(
          "gpu.device",
          bt("GPU 디바이스", "GPU device"),
          bt("이 세션에서 GPUDevice를 연 적이 없어서 디바이스 한계를 잴 수 없어요.", "No GPU device was opened in this session, so its limits can't be measured."),
        )
      : field(
          "gpu.device",
          bt("GPU 디바이스", "GPU device"),
          say("epoch {epoch} · 최대 텍스처 {size}px", "epoch {epoch} · largest texture {size} px", { epoch: fabric.deviceEpoch, size: fabric.maxTextureDimension2D }),
          say("timestamp-query {timestamps} · 최대 버퍼 {size}", "timestamp-query {timestamps} · largest buffer {size}", {
            timestamps: yesNo(fabric.timestampQuery), size: formatStudioDiagnosticsBytes(fabric.maxBufferSize) ?? "?",
          }),
        ),
    adapter === null
      ? unmeasured(
          "gpu.adapter-identity",
          bt("어댑터 신원", "Adapter name"),
          bt("조회하지 않았어요. 4MB 정도 되는 WebGPU 점검 모듈을 내려받아야 해요.", "Not looked up. It needs a WebGPU check module of about 4 MB."),
        )
      : adapter.supported
        ? field(
            "gpu.adapter-identity",
            bt("어댑터 신원", "Adapter name"),
            [adapter.name, adapter.backend, adapter.deviceType]
              .filter((part): part is string => Boolean(part))
              .join(" · "),
            [adapter.driver, adapter.driverInfo]
              .filter((part): part is string => Boolean(part && part.length > 0))
              .join(" · ") || undefined,
          )
        : field(
            "gpu.adapter-identity",
            bt("어댑터 신원", "Adapter name"),
            say("조회 실패: {reason}", "Lookup failed: {reason}", { reason: adapter.reason ?? bt("이유 없음", "no reason given") }),
          ),
  );

  if (input.gpuNext) {
    const next = input.gpuNext;
    fields.push(
      field(
        "gpu.next-pipeline",
        "차세대 WebGPU 파이프라인",
        formatStudioGpuNextTelemetrySummary(next),
        `누수 버퍼 ${next.bufferPool.leakedGpuBuffers}건 · 회수 타일 ${next.tileResidency.totalEvictedTiles}개 · EMA ${next.frameBudget.emaFrameMs.toFixed(1)}ms`,
      ),
    );
  }

  return { id: "gpu", label: bt("GPU · 렌더링", "GPU · rendering"), fields };
}

function storageGroup(input: StudioDiagnosticsInput, { bt, say, field, unmeasured }: DiagnosticsWriter): StudioDiagnosticsGroup {
  const sqlite = input.sqlite;
  const storage = input.storage;
  return {
    id: "storage",
    label: bt("저장소", "Storage"),
    fields: [
      sqlite === null
        ? unmeasured("storage.sqlite", "SQLite(wasm)", bt("점검을 아직 하지 않았어요.", "Not checked yet."))
        : field(
            "storage.sqlite",
            "SQLite(wasm)",
            sqlite.wasm ? bt("사용 가능", "Available") : bt("사용 불가", "Not available"),
            sqlite.reason,
          ),
      sqlite === null
        ? unmeasured("storage.opfs", bt("OPFS 동기 접근", "OPFS sync access"), bt("점검을 아직 하지 않았어요.", "Not checked yet."))
        : field("storage.opfs", bt("OPFS 동기 접근", "OPFS sync access"), sqlite.opfs ? bt("사용 가능", "Available") : bt("사용 불가", "Not available")),
      storage === null
        ? unmeasured("storage.usage", bt("저장소 사용량", "Storage used"), bt("저장 공간 추정을 아직 하지 않았어요.", "Storage hasn't been estimated yet."))
        : storage.usage === null
          ? unmeasured(
              "storage.usage",
              bt("저장소 사용량", "Storage used"),
              bt("브라우저가 사용량을 알려 주지 않았어요.", "The browser didn't report usage."),
            )
          : field(
              "storage.usage",
              bt("저장소 사용량", "Storage used"),
              `${formatStudioDiagnosticsBytes(storage.usage) ?? "?"} / ${
                formatStudioDiagnosticsBytes(storage.quota) ?? "?"
              }`,
              storage.usedRatio === null
                ? undefined
                : say("사용률 {percent}% · 판정 {level}", "{percent}% used · {level}", { percent: (storage.usedRatio * 100).toFixed(1), level: storage.level }),
            ),
      storage === null || storage.message === null
        ? field("storage.pressure", bt("쿼터 경고", "Storage warning"), bt("없음", "None"))
        : field("storage.pressure", bt("쿼터 경고", "Storage warning"), storage.message),
    ],
  };
}

function reliabilityGroup(input: StudioDiagnosticsInput, { bt, say, yesNo, field }: DiagnosticsWriter): StudioDiagnosticsGroup {
  const { gpu, save, storage, safeMode } = input.reliability;
  const signal = (
    id: string,
    label: string,
    value: (typeof input.reliability)["gpu"],
  ): StudioDiagnosticsField =>
    value === null
      ? field(`reliability.${id}`, label, bt("이상 없음", "No problems"))
      : field(`reliability.${id}`, label, `${value.level} · ${value.title}`, value.detail);

  return {
    id: "reliability",
    label: bt("신뢰성 채널 · 안전 모드", "Status · safe mode"),
    fields: [
      signal("save", bt("저장", "Saving"), save),
      signal("gpu", "GPU", gpu),
      signal("storage", bt("저장소", "Storage"), storage),
      field(
        "reliability.safe-mode",
        bt("안전 모드", "Safe mode"),
        safeMode.active
          ? say("켜짐 — {reasons}", "On — {reasons}", { reasons: safeMode.reasons.map((reason) => describeStudioSafeModeReason(reason, bt)).join(" · ") })
          : bt("꺼짐", "Off"),
        safeMode.active
          ? say("GPU 레인 차단 {gpu} · 리빙 잉크 중단 {ink}", "GPU drawing blocked: {gpu} · living ink paused: {ink}", {
              gpu: yesNo(safeMode.quality.gpuLanesDisabled), ink: yesNo(safeMode.quality.livingInkSuspended),
            })
          : undefined,
      ),
    ],
  };
}

export function buildStudioDiagnosticsReport(
  input: StudioDiagnosticsInput,
  bt: Bilingual = (ko) => ko,
): StudioDiagnosticsReport {
  const writer = diagnosticsWriter(bt);
  const groups = [browserGroup, gpuGroup, storageGroup, reliabilityGroup].map((build) => build(input, writer));
  let measuredCount = 0;
  let unmeasuredCount = 0;
  for (const group of groups) {
    for (const entry of group.fields) {
      if (entry.measured) measuredCount += 1;
      else unmeasuredCount += 1;
    }
  }
  return { collectedAt: input.collectedAt, groups, measuredCount, unmeasuredCount };
}

/** 사람이 읽고 붙여 넣을 수 있는 평문. 버그 리포트 패키지도 이 형식을 쓴다. */
export function formatStudioDiagnosticsText(report: StudioDiagnosticsReport, bt: Bilingual = (ko) => ko): string {
  const lines: string[] = [];
  for (const group of report.groups) {
    lines.push(`## ${group.label}`);
    for (const entry of group.fields) {
      const marker = entry.measured ? "" : bt(" (미측정)", " (not measured)");
      lines.push(`- ${entry.label}: ${entry.value}${marker}`);
      if (entry.detail) lines.push(`  - ${entry.detail}`);
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}
