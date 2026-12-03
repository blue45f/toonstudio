import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  HardDriveDownload,
  Layers,
  Terminal,
} from "lucide-react";
import {
  useCallback,
  useMemo,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from "react";

import { StudioDialogueCsvExchangeCard } from "./StudioDialogueCsvExchangeCard";
import { StudioFieldDeviceGuardCard } from "./StudioFieldDeviceGuardCard";
import {
  FIELD_DEVICE_TIER_POLICIES,
  evaluateAssetAgainstDeviceTier,
  type FieldDeviceGuardGlobalsLike,
  type FieldDeviceGuardReport,
  type LocalPsdWatchChangeEvent,
} from "./studio-field-device-guard";
import {
  SAMPLE_PROBLEMATIC_PSD_LAYERS,
  SAMPLE_VALID_PSD_LAYERS,
  STUDIO_CANONICAL_PSD_FOLDERS,
  inspectBrowserDroppedAssetHeader,
  validateStudioPsdHandoffLayers,
  type BrowserDroppedAssetInspection,
  type PsdValidationStatus,
} from "./studio-psd-handoff-convention";

export interface StudioFieldCompatibilityAndScriptPanelProps {
  /** 테스트에서 기기 티어·웹 API 환경을 주입할 때 사용 */
  readonly probeGlobals?: FieldDeviceGuardGlobalsLike;
}

const BTN_PRIMARY =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-on-accent transition-[background-color,border-color,color,transform] duration-150 enabled:hover:opacity-90 motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const BTN_SECONDARY =
  "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/50 hover:text-fg motion-safe:enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function psdStatusToneClass(status: PsdValidationStatus): string {
  if (status === "pass") return "border-good/45 bg-good/10 text-good";
  if (status === "warn") return "border-warn/45 bg-warn/10 text-warn";
  return "border-bad/45 bg-bad/10 text-bad";
}

function psdStatusLabel(status: PsdValidationStatus): string {
  if (status === "pass") return "통과 (PASS)";
  if (status === "warn") return "주의 (WARN)";
  return "수정 필요 (FAIL)";
}

function quoteShellPath(value: string): string {
  const trimmed = value.trim() || "./assets/academy-hall.skp";
  return /\s/u.test(trimmed) ? `"${trimmed}"` : trimmed;
}

export function StudioFieldCompatibilityAndScriptPanel({
  probeGlobals,
}: StudioFieldCompatibilityAndScriptPanelProps = {}): ReactElement {
  const [deviceGuardReport, setDeviceGuardReport] = useState<FieldDeviceGuardReport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 표준 .psd 레이어 명명 규약 & .clip -> .psd 검수기 상태
  const [layerListText, setLayerListText] = useState(() => SAMPLE_PROBLEMATIC_PSD_LAYERS.join("\n"));
  const [masterWidthPx, setMasterWidthPx] = useState(1600);
  const [masterDpi, setMasterDpi] = useState(300);
  const [droppedInspection, setDroppedInspection] = useState<BrowserDroppedAssetInspection | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // 초대형 3D(.skp/.glb) · 장편 .psd 로컬 컴패니언 분할 CLI 생성기 상태
  const [cliFilePath, setCliFilePath] = useState("./assets/academy-hall.skp");
  const [cliMaxChunkMb, setCliMaxChunkMb] = useState(64);
  const [cliOutDir, setCliOutDir] = useState("./chunks");
  const [cliDryRun, setCliDryRun] = useState(false);

  const psdValidation = useMemo(() => {
    const lines = layerListText.split(/\r?\n/u);
    return validateStudioPsdHandoffLayers(lines, {
      widthPx: masterWidthPx,
      dpi: masterDpi,
    });
  }, [layerListText, masterWidthPx, masterDpi]);

  const activeDevicePolicy =
    deviceGuardReport?.activePolicy ?? FIELD_DEVICE_TIER_POLICIES["mobile-low-memory-safe"];

  const droppedGateVerdict = useMemo(() => {
    if (!droppedInspection) return null;
    return evaluateAssetAgainstDeviceTier(droppedInspection, activeDevicePolicy);
  }, [droppedInspection, activeDevicePolicy]);

  const streamPackCommand = useMemo(() => {
    const parts = [
      "npx toonstudio stream-pack",
      quoteShellPath(cliFilePath),
      "--max-chunk-mb",
      String(Math.max(1, cliMaxChunkMb)),
      "--out",
      quoteShellPath(cliOutDir),
    ];
    if (cliDryRun) parts.push("--dry-run");
    return parts.join(" ");
  }, [cliFilePath, cliMaxChunkMb, cliOutDir, cliDryRun]);

  const handleCopyText = useCallback(async (text: string, label: string) => {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setNotice(`${label} 내용을 클립보드에 복사했어요.`);
    } catch {
      setNotice(`${label} 내용을 화면에서 직접 선택해 복사해 주세요.`);
    }
  }, []);

  const inspectAssetFile = useCallback(async (file: File) => {
    try {
      const headBuffer = await file.slice(0, 65_536).arrayBuffer();
      const inspection = inspectBrowserDroppedAssetHeader(
        new Uint8Array(headBuffer),
        file.name,
        file.size,
      );
      setDroppedInspection(inspection);
      setCliFilePath(`./assets/${file.name}`);
      if (inspection.widthPx && inspection.widthPx > 0) {
        setMasterWidthPx(inspection.widthPx);
      }
      setNotice(`${file.name} 헤더(앞 64 KiB)와 브라우저 예산(256 MiB)을 점검했어요.`);
    } catch {
      setNotice("파일 헤더를 읽지 못했어요. 파일 접근 권한을 확인해 주세요.");
    }
  }, []);

  const handleAssetInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void inspectAssetFile(file);
    event.target.value = "";
  };

  const handleAssetDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingFile(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void inspectAssetFile(file);
  };

  const handleObservedPsdSave = useCallback((event: LocalPsdWatchChangeEvent) => {
    if (event.inspection) {
      setDroppedInspection(event.inspection);
      if (event.inspection.widthPx && event.inspection.widthPx > 0) {
        setMasterWidthPx(event.inspection.widthPx);
      }
    }
    setCliFilePath(`./${event.relativePath}`);
    if (event.detectedCutId) {
      const cutId = event.detectedCutId;
      setLayerListText((prev) =>
        prev.includes(cutId) ? prev : `${cutId}/06_선화_LINE/${event.fileName}\n${prev}`,
      );
    }
    setNotice(`로컬 폴더 감시: ${event.relativePath} 저장을 감지해 규격을 다시 검증했어요.`);
  }, []);

  return (
    <section
      data-testid="studio-field-compatibility-script-panel"
      aria-label="현장 호환·대사표·초대형 3D 분할 작업대"
      className="flex flex-col gap-5 rounded-2xl border border-line bg-card p-4 text-xs text-fg [word-break:keep-all] sm:p-5"
    >
      {/* 0. 실시간 기기 성능 적응형 티어 가드 · 6대 최신 웹 API · 로컬 .psd 폴더 감시 브리지 */}
      <StudioFieldDeviceGuardCard
        probeGlobals={probeGlobals}
        onGuardResolved={setDeviceGuardReport}
        onObservedPsdSave={handleObservedPsdSave}
      />

      {/* 1. 대사표 CSV/JSON 양방향 일괄 교환 (식자·번역팀) */}
      <StudioDialogueCsvExchangeCard
        onNotify={setNotice}
        onCopyText={handleCopyText}
      />

      {/* 2. 표준 .psd 레이어 명명 규약 & .clip -> .psd 어시스턴트 검수기 */}
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="size-4 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-fg [text-wrap:balance]">
              표준 .psd 레이어 명명 규약 &amp; .clip → .psd 어시스턴트 검수기
            </h3>
          </div>
          <span
            data-testid="psd-validation-status-badge"
            data-status={psdValidation.status}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold tabular-nums ${psdStatusToneClass(psdValidation.status)}`}
          >
            {psdValidation.status === "pass" ? (
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="size-3.5" aria-hidden="true" />
            )}
            {psdStatusLabel(psdValidation.status)} · {psdValidation.score}점
          </span>
        </div>

        {/* .psd / .glb / .skp 드래그&드롭 클라이언트 헤더 검사기 (앞 64 KiB만 읽기) */}
        <div
          data-testid="asset-header-dropzone"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleAssetDrop}
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed p-3 transition-[background-color,border-color] duration-150 ${
            isDraggingFile
              ? "border-accent bg-accent/10"
              : "border-line bg-panel/60"
          }`}
        >
          <div className="min-w-0">
            <p className="font-semibold text-fg">
              실제 .psd / .psb / .glb / .skp 파일 헤더 &amp; 256 MiB 예산 즉시 검사
            </p>
            <p className="mt-0.5 text-[11px] text-fg-3">
              파일을 끌어다 놓거나 선택하면 앞 64 KiB 헤더만 안전하게 읽어 포맷·치수·브라우저 메모리 예산을 판정해요.
            </p>
          </div>
          <label style={{ minHeight: "44px", minWidth: "44px" }} className={BTN_SECONDARY}>
            <HardDriveDownload className="size-3.5" aria-hidden="true" />
            <span>파일 헤더 검사</span>
            <input
              type="file"
              data-testid="asset-header-file-input"
              accept=".psd,.psb,.glb,.skp"
              onChange={handleAssetInputChange}
              className="sr-only"
            />
          </label>
        </div>

        {droppedInspection ? (
          <div
            data-testid="asset-header-inspection-result"
            className={`rounded-xl border p-3 text-[11px] ${
              droppedGateVerdict?.level === "block"
                ? "border-bad/45 bg-bad/10"
                : droppedGateVerdict?.level === "warn" || droppedInspection.exceeds256MiB
                  ? "border-warn/45 bg-warn/10"
                  : "border-good/45 bg-good/10"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-fg">
              <span className="font-mono">{droppedInspection.fileName}</span>
              <span className="tabular-nums">
                {droppedInspection.fileSizeMiB} MiB · {droppedInspection.budgetLabelKo}
              </span>
            </div>
            <p className="mt-1 text-fg-2">{droppedInspection.summaryKo}</p>
            {droppedGateVerdict ? (
              <p className="mt-1 font-medium text-fg">
                기기 가드 판정: {droppedGateVerdict.headlineKo} {droppedGateVerdict.actionKo}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* 레이어 목록 + 가로폭/DPI 입력 */}
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="flex flex-col gap-2 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-fg-2">
                레이어·폴더 경로 목록 (한 줄에 하나, `/` 구분)
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  data-testid="psd-load-valid-sample-btn"
                  onClick={() => setLayerListText(SAMPLE_VALID_PSD_LAYERS.join("\n"))}
                  style={{ minHeight: "44px", minWidth: "44px" }}
                  className={BTN_SECONDARY}
                >
                  표준 8폴더 정상 예시
                </button>
                <button
                  type="button"
                  data-testid="psd-load-problem-sample-btn"
                  onClick={() => setLayerListText(SAMPLE_PROBLEMATIC_PSD_LAYERS.join("\n"))}
                  style={{ minHeight: "44px", minWidth: "44px" }}
                  className={BTN_SECONDARY}
                >
                  병합·누락 오류 예시
                </button>
              </div>
            </div>
            <textarea
              aria-label="PSD 레이어 목록 입력"
              data-testid="psd-layer-list-textarea"
              rows={5}
              value={layerListText}
              onChange={(e) => setLayerListText(e.target.value)}
              className="w-full rounded-xl border border-line bg-panel p-2.5 font-mono text-[11px] text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </div>

          <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel/60 p-3">
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              원고 마스터 가로 폭 (px · 권장 ≥ 1600)
              <input
                type="number"
                aria-label="원고 마스터 가로 폭"
                min={320}
                max={20000}
                value={masterWidthPx}
                onChange={(e) => setMasterWidthPx(Math.max(320, Number(e.target.value) || 320))}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-fg-2">
              원고 해상도 (DPI · 권장 ≥ 300)
              <input
                type="number"
                aria-label="원고 해상도 DPI"
                min={72}
                max={1200}
                value={masterDpi}
                onChange={(e) => setMasterDpi(Math.max(72, Number(e.target.value) || 72))}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
              />
            </label>
            <div className="flex flex-wrap gap-1 pt-1">
              {STUDIO_CANONICAL_PSD_FOLDERS.map((folder) => {
                const present = psdValidation.foundCanonicalFolders.includes(folder.name);
                return (
                  <span
                    key={folder.name}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                      present
                        ? "border-good/45 bg-good/10 text-good"
                        : folder.required
                          ? "border-bad/45 bg-bad/10 text-bad"
                          : "border-line bg-card text-fg-3"
                    }`}
                  >
                    {folder.name}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* 검수 이슈 결과 */}
        {psdValidation.issues.length > 0 ? (
          <ul
            data-testid="psd-validation-issues"
            className="space-y-1.5 rounded-xl border border-line bg-panel/60 p-3 text-[11px]"
          >
            {psdValidation.issues.map((issue, idx) => (
              <li key={`${issue.id}-${issue.target}-${idx}`} className="flex flex-col gap-0.5">
                <div className="flex items-center gap-1.5 font-semibold text-fg">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      issue.severity === "error"
                        ? "bg-bad/15 text-bad"
                        : "bg-warn/15 text-warn"
                    }`}
                  >
                    {issue.severity === "error" ? "필수 수정" : "권장"}
                  </span>
                  <span>{issue.messageKo}</span>
                </div>
                <p className="pl-12 text-fg-3">{issue.fixGuideKo}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-good/40 bg-good/10 px-3 py-2 text-[11px] font-medium text-good">
            표준 8폴더·컷 번호·마스터 해상도 검수를 모두 통과했어요. 어시스턴트 인계 준비 완료입니다.
          </p>
        )}

        {/* .clip 원고를 레이어가 유지되는 파일로 넘기는 체크리스트 */}
        <details className="rounded-xl border border-line bg-panel/50 p-3">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg">
            <span>.clip 원고를 .psd 또는 .psb로 인계하는 체크리스트</span>
            <span className="rounded bg-card px-2 py-0.5 text-[10px] tabular-nums text-fg-2">
              {psdValidation.clipToPsdChecklist.length}단계
            </span>
          </summary>
          <ol className="mt-2.5 space-y-2 text-[11px]">
            {psdValidation.clipToPsdChecklist.map((step) => (
              <li key={step.stepNumber} className="rounded-lg border border-line bg-card p-2.5">
                <div className="font-semibold text-fg">
                  {step.stepNumber}. {step.titleKo}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-accent">
                  {step.stepNumber === 1
                    ? "원본 편집기에서 파일을 복제 저장하고, 레이어를 유지하는 .psd 또는 대형 문서용 .psb를 선택"
                    : step.settingSummaryKo}
                </div>
                <p className="mt-0.5 text-fg-3">{step.whyKo}</p>
              </li>
            ))}
          </ol>
        </details>
      </div>

      {/* 3. 초대형 3D(.skp/.glb) · 장편 .psd 로컬 컴패니언 분할 로드 명령 생성기 */}
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="size-4 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-fg [text-wrap:balance]">
              초대형 3D(.skp/.glb) · 장편 .psd 로컬 컴패니언 분할 로드 명령 생성기
            </h3>
          </div>
          <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-[10px] tabular-nums text-fg-3">
            브라우저 직접 한도 256 MiB · SHA-256 청크 인덱스
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            대상 파일 경로 (.skp / .glb / .psd / .psb)
            <input
              type="text"
              aria-label="분할 대상 파일 경로"
              value={cliFilePath}
              onChange={(e) => setCliFilePath(e.target.value)}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 font-mono text-xs text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            청크 최대 크기 (MiB)
            <input
              type="number"
              aria-label="청크 최대 크기 MiB"
              min={8}
              max={256}
              value={cliMaxChunkMb}
              onChange={(e) => setCliMaxChunkMb(Math.max(1, Number(e.target.value) || 64))}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs tabular-nums text-fg sm:min-h-9"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-fg-2">
            청크 출력 폴더
            <input
              type="text"
              aria-label="청크 출력 폴더"
              value={cliOutDir}
              onChange={(e) => setCliOutDir(e.target.value)}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 font-mono text-xs text-fg sm:min-h-9"
            />
          </label>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-line bg-panel/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-[11px] text-fg-2">
              <input
                type="checkbox"
                checked={cliDryRun}
                onChange={(e) => setCliDryRun(e.target.checked)}
                className="size-4 accent-accent"
              />
              <span>사전 계획만 확인 (`--dry-run`, 파일 쓰기 없음)</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="copy-stream-pack-cmd-btn"
                onClick={() => void handleCopyText(streamPackCommand, "stream-pack CLI 명령")}
                style={{ minHeight: "44px", minWidth: "44px" }}
                className={BTN_PRIMARY}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                분할 명령 복사
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText("npx toonstudio gpu-pair --serve", "로컬 루프백 브리지 명령")
                }
                style={{ minHeight: "44px", minWidth: "44px" }}
                className={BTN_SECONDARY}
              >
                <Copy className="size-3.5" aria-hidden="true" />
                브리지 실행 명령 복사
              </button>
            </div>
          </div>

          <pre
            data-testid="stream-pack-cli-command-output"
            className="overflow-x-auto rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] text-fg"
          >
            {streamPackCommand}
          </pre>
          <p className="text-[11px] text-fg-3">
            분할 완료 후 로컬 터미널에서{" "}
            <code className="rounded bg-card px-1.5 py-0.5 font-mono text-fg">
              npx toonstudio gpu-pair --serve
            </code>
            를 실행하면 127.0.0.1 루프백으로 청크를 스트리밍 로드합니다.
          </p>
        </div>
      </div>

      {notice ? (
        <p data-testid="field-panel-notice" role="status" className="text-xs font-medium text-good">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
