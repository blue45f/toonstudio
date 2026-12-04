/**
 * 보조 기기 1종 안내 + 라이브 테스트 패드 + 가상 샌드박스 카드.
 *
 * - Calm Atelier OKLCH 시맨틱 토큰과 명시적 전환 속성만 사용한다.
 * - 3단계 쉬운 한국어 연결 가이드, 3줄 '안 될 때' 해결, 원클릭 프리셋,
 *   눌린 버튼 점등·입력 지연(ms)·실시간 단축키 매핑 드롭다운을 제공한다.
 */

import { useId, useState, type ReactElement } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

import type { DeviceBrowserCompatibility } from "./browser-hardware-capability-probe";
import {
  QR_PALETTE_OKLCH_SWATCHES,
  type MultiDeviceGuideCardSpec,
} from "./multi-device-guide-catalog";
import {
  PERIPHERAL_STUDIO_ACTIONS,
  type AdaptiveTriggerDescriptor,
  type EinkStrokeDeltaPacket,
  type FootPedalClutchState,
  type FootPedalSwitchId,
  type GamepadStickOutput,
  type PeripheralActionMap,
  type PeripheralControlSlotId,
  type PeripheralPresetId,
  type PeripheralStudioActionId,
  type QrPhonePairingSession,
  type SmartwatchDeadlineHapticTick,
} from "./peripheral-bus-adapters";

export interface MultiDeviceTestPadCardProps {
  readonly spec: MultiDeviceGuideCardSpec;
  readonly compactMobile?: boolean;
  readonly compatibility: DeviceBrowserCompatibility;
  readonly bindings: PeripheralActionMap;
  readonly activePresetId: PeripheralPresetId;
  readonly litControlIds: readonly string[];
  readonly lastLatencyMs: number | null;
  readonly lastFeedbackKo: string;
  readonly qrSession: QrPhonePairingSession;
  readonly selectedSwatchCssOklch: string;
  readonly lightRigSummaryKo: string;
  readonly footPedalState: FootPedalClutchState;
  readonly midiCcValue: number;
  readonly midiMappedSummaryKo: string;
  readonly gamepadStickOutput: GamepadStickOutput;
  readonly triggerDescriptor: AdaptiveTriggerDescriptor;
  readonly watchDeadlineHaptic: SmartwatchDeadlineHapticTick | null;
  readonly einkUrl: string;
  readonly einkPacket: EinkStrokeDeltaPacket;
  readonly onApplyPreset: (presetId: PeripheralPresetId) => void;
  readonly onChangeBinding: (slotId: PeripheralControlSlotId, action: PeripheralStudioActionId) => void;
  readonly onRefreshQr: () => void;
  readonly onTriggerQrSwatch: (swatch: (typeof QR_PALETTE_OKLCH_SWATCHES)[number]) => void;
  readonly onNudgeQrLight: (deltaAzimuthDeg: number) => void;
  readonly onVirtualPedalDown: (switchId: FootPedalSwitchId) => void;
  readonly onVirtualPedalUp: (switchId: FootPedalSwitchId) => void;
  readonly onForceReleaseClutches: () => void;
  readonly onVirtualMidiDialChange: (rawCcValue: number) => void;
  readonly onVirtualStickTilt: (axisX: number, axisY: number) => void;
  readonly onVirtualWatchCrownTick: (deltaTicks: number) => void;
  readonly onVirtualWatchDeadlinePulse: () => void;
  readonly onRunEinkRedlineSample: () => void;
}

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const BTN_PRIMARY = `${BTN_BASE} border-accent bg-accent text-on-accent hover:bg-accent-2`;
const BTN_OUTLINE = `${BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const BTN_LIT = `${BTN_BASE} border-accent bg-accent-soft text-accent`;

function badgeClassForStatus(compatibility: DeviceBrowserCompatibility): string {
  if (compatibility.experimental && !compatibility.worksInCurrentBrowser) {
    return "border-line bg-warning-soft text-warn";
  }
  if (compatibility.worksInAllBrowsers || compatibility.worksInCurrentBrowser) {
    return "border-good bg-good-soft text-good";
  }
  return "border-line bg-warning-soft text-warn";
}

export function MultiDeviceTestPadCard({
  spec,
  compactMobile = false,
  compatibility,
  bindings,
  activePresetId,
  litControlIds,
  lastLatencyMs,
  lastFeedbackKo,
  qrSession,
  selectedSwatchCssOklch,
  lightRigSummaryKo,
  footPedalState,
  midiCcValue,
  midiMappedSummaryKo,
  gamepadStickOutput,
  triggerDescriptor,
  watchDeadlineHaptic,
  einkUrl,
  einkPacket,
  onApplyPreset,
  onChangeBinding,
  onRefreshQr,
  onTriggerQrSwatch,
  onNudgeQrLight,
  onVirtualPedalDown,
  onVirtualPedalUp,
  onForceReleaseClutches,
  onVirtualMidiDialChange,
  onVirtualStickTilt,
  onVirtualWatchCrownTick,
  onVirtualWatchDeadlinePulse,
  onRunEinkRedlineSample,
}: MultiDeviceTestPadCardProps): ReactElement {
  const uid = useId();
  const inRouter = useInRouterContext();
  const [copiedUrlKind, setCopiedUrlKind] = useState<"qr" | "eink" | null>(null);
  const isPresetActive = activePresetId === spec.recommendedPresetId;
  const qrSize = qrSession.qrMatrixCells.length;
  const qrPathD = qrSession.qrMatrixCells
    .flatMap((row, r) => row.map((cell, c) => (cell === 1 ? `M${c} ${r}h1v1h-1z` : "")))
    .join("");

  const copyPairingLink = (kind: "qr" | "eink", url: string): void => {
    setCopiedUrlKind(kind);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).catch(() => undefined);
    }
  };

  return (
    <article
      data-device-card={spec.id}
      className="rounded-2xl border border-line bg-card p-5 shadow-sm"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
              {spec.difficultyBadgeKo}
            </span>
            <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${badgeClassForStatus(compatibility)}`}>
              {compatibility.badgeTextKo}
            </span>
            <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${compatibility.worksInCurrentBrowser ? "border-good/50 bg-good-soft text-good" : "border-line bg-panel text-fg-2"}`}>
              {compatibility.worksInCurrentBrowser ? "실시간 연결 가능" : "현재 환경 미지원 (연습용 패드)"}
            </span>
            {spec.experimental ? (
              <span className="inline-flex items-center rounded-md border border-line bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warn">
                실험적
              </span>
            ) : null}
          </div>
          <h2 className="text-lg font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all]">
            {spec.titleKo}
          </h2>
          <p className="text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {spec.subtitleKo}
          </p>
        </div>

        <button
          type="button"
          className={isPresetActive ? BTN_LIT : BTN_OUTLINE}
          onClick={() => onApplyPreset(spec.recommendedPresetId)}
        >
          {isPresetActive ? `적용됨 · ${spec.recommendedPresetLabelKo}` : `원클릭 적용 · ${spec.recommendedPresetLabelKo}`}
        </button>
      </header>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <details
          open={!compactMobile}
          data-device-guide-disclosure={spec.id}
          className="rounded-xl border border-line bg-panel p-3.5"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-bold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
            <span>3단계 연결 방법 · 안 될 때 점검</span>
            <span className="text-xs font-semibold text-fg-3">6개 항목</span>
          </summary>
          <div className="mt-3 space-y-3 border-t border-line pt-3">
            <div>
              <h3 className="text-xs font-bold text-fg">3단계 연결 방법</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                {spec.connectionStepsKo.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <div className="rounded-lg border border-line bg-canvas p-3">
              <h3 className="text-xs font-bold text-fg">안 될 때 3줄 점검</h3>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                {spec.troubleshootingKo.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          </div>
        </details>

        <div className="space-y-3 rounded-xl border border-line bg-panel p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-fg">라이브 테스트 패드 · 가상 샌드박스</h3>
            <span className="inline-flex items-center rounded-md border border-line bg-card px-2 py-1 text-xs font-semibold tabular-nums text-fg-2">
              {lastLatencyMs === null ? "지연 측정 대기" : `입력 지연 ${lastLatencyMs.toFixed(1)} ms`}
            </span>
          </div>

          {spec.id === "qr-phone-palette" ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <svg
                  role="img"
                  aria-label="QR 페어링 코드"
                  data-testid="qr-pairing-svg"
                  data-qr-modules={qrSize}
                  viewBox={`-2 -2 ${qrSize + 4} ${qrSize + 4}`}
                  shapeRendering="crispEdges"
                  className="size-24 shrink-0 rounded-lg border border-line bg-card p-1"
                >
                  <rect x={-2} y={-2} width={qrSize + 4} height={qrSize + 4} className="fill-card" />
                  <path d={qrPathD} className="fill-fg" />
                </svg>
                <div className="min-w-0 flex-1 space-y-1.5 text-xs text-fg-2">
                  <p className="font-semibold text-fg [word-break:keep-all]">
                    QR 리모컨 활성 · {Math.max(1, Math.round(qrSession.ttlSeconds / 60))}분마다 자동 갱신
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={qrSession.pairingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="qr-pairing-url-link"
                      title={qrSession.pairingUrl}
                      className={`inline-flex min-h-11 max-w-full items-center rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-accent underline underline-offset-2 hover:border-accent ${FOCUS_RING}`}
                    >
                      모바일 리모컨 열기
                    </a>
                    <button
                      type="button"
                      data-testid="qr-pairing-copy-btn"
                      className={BTN_OUTLINE}
                      onClick={() => copyPairingLink("qr", qrSession.pairingUrl)}
                    >
                      {copiedUrlKind === "qr" ? "복사됨" : "링크 복사"}
                    </button>
                  </div>
                  <p className="text-xs text-fg-2 [word-break:keep-all]">{lightRigSummaryKo}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {QR_PALETTE_OKLCH_SWATCHES.map((swatch) => {
                  const isActive = selectedSwatchCssOklch === swatch.cssOklch;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      className={isActive ? BTN_LIT : BTN_OUTLINE}
                      onClick={() => onTriggerQrSwatch(swatch)}
                    >
                      <span
                        aria-hidden="true"
                        className="inline-block h-3.5 w-3.5 rounded-full border border-line"
                        style={{ backgroundColor: swatch.cssOklch }}
                      />
                      {swatch.labelKo}
                    </button>
                  );
                })}
                <button type="button" className={BTN_OUTLINE} onClick={() => onNudgeQrLight(30)}>
                  조명 각도 +30°
                </button>
                <button type="button" className={BTN_PRIMARY} onClick={onRefreshQr}>
                  QR 새로 발급
                </button>
              </div>
            </div>
          ) : null}

          {spec.id === "foot-pedal-clutch" ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
                <span className="rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg">
                  현재 도구: {footPedalState.activeTool === "eraser" ? "지우개(임시)" : "펜(기본)"}
                </span>
                <span className="rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg">
                  스포이드: {footPedalState.eyedropperClutchActive ? "켜짐" : "대기"}
                </span>
                <span className="rounded-md border border-line bg-card px-2 py-1 font-semibold text-fg">
                  음성 디렉터: {footPedalState.voiceDirectorPttActive ? "말하는 중" : "대기"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "pedal-left", label: "왼발 (F13)", hint: "누른 동안 클러치" },
                  { id: "pedal-middle", label: "가운데 (F14)", hint: "탭 실행" },
                  { id: "pedal-right", label: "오른발 (F15)", hint: "음성 PTT" },
                ] as const).map((pedal) => {
                  const pressed =
                    footPedalState.pressedSwitches.includes(pedal.id) || litControlIds.includes(pedal.id);
                  return (
                    <button
                      key={pedal.id}
                      type="button"
                      aria-pressed={pressed}
                      data-virtual-pedal={pedal.id}
                      className={pressed ? BTN_LIT : BTN_OUTLINE}
                      onPointerDown={() => onVirtualPedalDown(pedal.id)}
                      onPointerUp={() => onVirtualPedalUp(pedal.id)}
                      onPointerLeave={() => {
                        if (footPedalState.pressedSwitches.includes(pedal.id)) {
                          onVirtualPedalUp(pedal.id);
                        }
                      }}
                      onClick={(event) => {
                        if (event.detail === 0 && !footPedalState.pressedSwitches.includes(pedal.id)) {
                          onVirtualPedalDown(pedal.id);
                          onVirtualPedalUp(pedal.id);
                        }
                      }}
                    >
                      <span className="flex flex-col items-center text-center leading-tight">
                        <span>{pedal.label}</span>
                        <span className="text-[11px] opacity-80">{pedal.hint}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <button type="button" className={BTN_OUTLINE} onClick={onForceReleaseClutches}>
                창 밖 클릭 시 안전 해제 시험
              </button>
            </div>
          ) : null}

          {spec.id === "gamepad-webmidi-dial" ? (
            <div className="space-y-2.5">
              <div className="space-y-1">
                <label htmlFor={`${uid}-midi-dial`} className="flex items-center justify-between text-xs font-semibold text-fg">
                  <span>가상 MIDI 다이얼 (CC 0~127)</span>
                  <span className="tabular-nums text-fg-2">CC {midiCcValue} · {midiMappedSummaryKo}</span>
                </label>
                <input
                  id={`${uid}-midi-dial`}
                  type="range"
                  min={0}
                  max={127}
                  value={midiCcValue}
                  onChange={(event) => onVirtualMidiDialChange(Number(event.target.value))}
                  className="min-h-11 w-full cursor-pointer accent-accent"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={litControlIds.includes("stick-left") ? BTN_LIT : BTN_OUTLINE}
                  onClick={() => onVirtualStickTilt(-0.8, 0.1)}
                >
                  스틱 왼쪽 회전 (-18°)
                </button>
                <button
                  type="button"
                  className={litControlIds.includes("stick-center") ? BTN_LIT : BTN_OUTLINE}
                  onClick={() => onVirtualStickTilt(0.05, 0.04)}
                >
                  중립 데드존 시험
                </button>
                <button
                  type="button"
                  className={litControlIds.includes("stick-right") ? BTN_LIT : BTN_OUTLINE}
                  onClick={() => onVirtualStickTilt(0.85, -0.1)}
                >
                  스틱 오른쪽 회전 (+18°)
                </button>
              </div>
              <p className="text-xs tabular-nums text-fg-2 [word-break:keep-all]">
                스틱 출력: 회전 {gamepadStickOutput.rotateDeg}° · 팬({gamepadStickOutput.panX}, {gamepadStickOutput.panY}) · {triggerDescriptor.summaryKo}
              </p>
            </div>
          ) : null}

          {spec.id === "smartwatch-ble-bridge" ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={litControlIds.includes("watch-crown-down") ? BTN_LIT : BTN_OUTLINE}
                  onClick={() => onVirtualWatchCrownTick(-2)}
                >
                  크라운 아래로 (-4px)
                </button>
                <button
                  type="button"
                  className={litControlIds.includes("watch-crown-up") ? BTN_LIT : BTN_OUTLINE}
                  onClick={() => onVirtualWatchCrownTick(2)}
                >
                  크라운 위로 (+4px)
                </button>
                <button
                  type="button"
                  className={litControlIds.includes("watch-haptic") ? BTN_LIT : BTN_PRIMARY}
                  onClick={onVirtualWatchDeadlinePulse}
                >
                  마감 타이머 알림 진동 테스트
                </button>
                {inRouter ? (
                  <Link href="/watch" className={BTN_OUTLINE}>
                    워치 전용 화면 열기
                  </Link>
                ) : (
                  <a href="/watch" className={BTN_OUTLINE}>
                    워치 전용 화면 열기
                  </a>
                )}
              </div>
              <p className="text-xs text-fg-2 [word-break:keep-all]">
                {watchDeadlineHaptic ? watchDeadlineHaptic.labelKo : "마감 타이머 대기 (비의료 알림 전용)"}
              </p>
            </div>
          ) : null}

          {spec.id === "eink-redline-board" ? (
            <div className="space-y-2.5">
              <div className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs">
                <p className="font-semibold text-fg">무애니메이션 흑백 교정 주소</p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={einkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="eink-redline-url-link"
                    className={`inline-flex min-h-11 max-w-full flex-1 items-center break-all rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs font-medium text-accent underline underline-offset-2 hover:border-accent ${FOCUS_RING}`}
                  >
                    {einkUrl}
                  </a>
                  <button
                    type="button"
                    data-testid="eink-redline-copy-btn"
                    className={BTN_OUTLINE}
                    onClick={() => copyPairingLink("eink", einkUrl)}
                  >
                    {copiedUrlKind === "eink" ? "복사됨" : "링크 복사"}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  className={litControlIds.includes("eink-redline") ? BTN_LIT : BTN_PRIMARY}
                  onClick={onRunEinkRedlineSample}
                >
                  교정 레드라인 패킷 압축 시험
                </button>
                <span className="text-xs font-semibold tabular-nums text-good">
                  {einkPacket.kilobytesPerSecond.toFixed(2)} KB/s ({einkPacket.withinBandwidthGuard ? "15 KB/s 이하 통과" : "상한 초과"})
                </span>
              </div>
            </div>
          ) : null}

          <details
            open={!compactMobile}
            data-device-mapping-disclosure={spec.id}
            className="border-t border-line pt-2.5"
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-3 [word-break:keep-all] [&::-webkit-details-marker]:hidden">
              <span>실시간 단축키 매핑 (중복 시 자동 맞교환)</span>
              <span className="tabular-nums">{spec.mappingSlots.length}개</span>
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {spec.mappingSlots.map((slot) => {
                const selectId = `${uid}-${spec.id}-${slot.slotId}`;
                return (
                  <label key={slot.slotId} htmlFor={selectId} className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-fg-2">
                      {slot.labelKo} <span className="text-fg-3">({slot.physicalCueKo})</span>
                    </span>
                    <select
                      id={selectId}
                      value={bindings[slot.slotId]}
                      onChange={(event) =>
                        onChangeBinding(slot.slotId, event.target.value as PeripheralStudioActionId)
                      }
                      className={`min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg ${FOCUS_RING}`}
                    >
                      {PERIPHERAL_STUDIO_ACTIONS.map((action) => (
                        <option key={action.id} value={action.id}>
                          {action.labelKo}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
          </details>

          <p className="text-xs text-fg-2 tabular-nums [word-break:keep-all]" aria-live="polite">
            최근 동작: {lastFeedbackKo}
          </p>
        </div>
      </div>
    </article>
  );
}
