import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  INITIAL_SHOTGRID_CUT_MATRIX,
  INITIAL_SHOTGRID_MEDIA_VERSIONS,
  INITIAL_SHOTGRID_PUBLISHED_ASSETS,
  SHOTGRID_PIPELINE_STEPS,
  buildBurnInSlateOverlay,
  compareMediaVersionSpecs,
  computePipelineMatrixSummary,
  evaluateVersionLineageHealth,
  getShotGridStatusMeta,
  getShotGridStepMeta,
  syncVersionToLatestUpstream,
  transitionCutStepWithAutoHandoff,
  type ShotGridCutMatrixRow,
  type ShotGridMediaVersion,
  type ShotGridPipelineStep,
  type ShotGridPublishedAsset,
  type ShotGridStatusCode,
} from "./production-shotgrid-media-matrix-model";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { hubText } from "./production-hub-text";

const STATUS_CYCLE_OPTIONS: readonly ShotGridStatusCode[] = [
  "wtg",
  "rdy",
  "ip",
  "rev",
  "cbb",
  "apr",
  "fin",
  "omt",
];

function badgeClassForTone(tone: "neutral" | "info" | "warning" | "success" | "danger"): string {
  switch (tone) {
    case "success":
      return "border-good/40 bg-good/10 text-good";
    case "warning":
      return "border-warn/40 bg-warn/10 text-warn";
    case "danger":
      return "border-bad/40 bg-bad/10 text-bad";
    case "info":
      return "border-cool/40 bg-cool/10 text-cool";
    default:
      return "border-line bg-raised text-fg-2";
  }
}

export function ProductionShotGridMediaMatrixSuite() {
  const [publishedAssets, setPublishedAssets] =
    useState<readonly ShotGridPublishedAsset[]>(INITIAL_SHOTGRID_PUBLISHED_ASSETS);
  const [versions, setVersions] =
    useState<readonly ShotGridMediaVersion[]>(INITIAL_SHOTGRID_MEDIA_VERSIONS);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(
    INITIAL_SHOTGRID_MEDIA_VERSIONS[1]!.versionId,
  );
  const [compareVersionAId, setCompareVersionAId] = useState<string>(
    INITIAL_SHOTGRID_MEDIA_VERSIONS[0]!.versionId,
  );
  const [compareVersionBId, setCompareVersionBId] = useState<string>(
    INITIAL_SHOTGRID_MEDIA_VERSIONS[1]!.versionId,
  );
  const [matrixRows, setMatrixRows] =
    useState<readonly ShotGridCutMatrixRow[]>(INITIAL_SHOTGRID_CUT_MATRIX);
  const [handoffBanner, setHandoffBanner] = useState<string | null>(null);

  const matrixCaptionId = useId();
  const slateDialogTitleId = useId();
  const slateDialogRef = useRef<HTMLDialogElement | null>(null);

  // `<dialog closedby="any">` 미지원 브라우저용 light-dismiss 폴백 (modern-web-guidance: light-dismiss-a-dialog)
  useEffect(() => {
    const dialog = slateDialogRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      dialog.close();
    };

    dialog.addEventListener("click", handleBackdropClick);
    return () => dialog.removeEventListener("click", handleBackdropClick);
  }, []);

  const selectedVersion = useMemo(
    () => versions.find((v) => v.versionId === selectedVersionId) ?? versions[0]!,
    [versions, selectedVersionId],
  );

  const lineageHealth = useMemo(
    () => evaluateVersionLineageHealth(selectedVersion, publishedAssets),
    [selectedVersion, publishedAssets],
  );

  const burnInSlate = useMemo(
    () => buildBurnInSlateOverlay(selectedVersion, "북부 대공의 비밀 성채", publishedAssets),
    [selectedVersion, publishedAssets],
  );

  const matrixSummary = useMemo(
    () => computePipelineMatrixSummary(matrixRows),
    [matrixRows],
  );

  const versionA = useMemo(
    () => versions.find((v) => v.versionId === compareVersionAId) ?? versions[0]!,
    [versions, compareVersionAId],
  );
  const versionB = useMemo(
    () => versions.find((v) => v.versionId === compareVersionBId) ?? versions[1] ?? versions[0]!,
    [versions, compareVersionBId],
  );
  const versionComparisonDiff = useMemo(
    () => compareMediaVersionSpecs(versionA, versionB),
    [versionA, versionB],
  );

  const handleSyncUpstreamPins = (versionId: string) => {
    setVersions((prev) =>
      prev.map((item) =>
        item.versionId === versionId
          ? syncVersionToLatestUpstream(item, publishedAssets, "2026-10-26T06:45:00Z")
          : item,
      ),
    );
    setHandoffBanner(
      "선택한 컷의 공용 소재 연결을 최신 버전으로 일괄 업데이트하고 검수 중 상태로 올렸어요.",
    );
  };

  const handlePublishNewAssetRevision = (assetId: string) => {
    setPublishedAssets((prev) =>
      prev.map((asset) =>
        asset.assetId === assetId
          ? {
              ...asset,
              latestRevision: asset.latestRevision + 1,
              publishedAtIso: "2026-10-26T06:50:00Z",
            }
          : asset,
      ),
    );
    setHandoffBanner("공용 소재의 새 버전을 등록했어요. 하위 컷의 이전 소재 알림을 확인하세요.");
  };

  const handleMatrixStatusChange = (
    cutCode: string,
    step: ShotGridPipelineStep,
    nextStatus: ShotGridStatusCode,
  ) => {
    const result = transitionCutStepWithAutoHandoff(matrixRows, cutCode, step, nextStatus);
    setMatrixRows(result.updatedRows);
    if (result.autoPromotedStep) {
      const promotedMeta = getShotGridStepMeta(result.autoPromotedStep);
      setHandoffBanner(
        `${cutCode}의 ${getShotGridStepMeta(step).labelKo} 공정이 승인/확정되어 후속 공정 '${promotedMeta.labelKo}' 상태가 자동으로 [대기 → 작업 가능]으로 이어졌어요.`,
      );
    } else {
      setHandoffBanner(
        resolveJosa(`${cutCode} · ${getShotGridStepMeta(step).labelKo} 상태가 [${getShotGridStatusMeta(nextStatus).labelKo}](으)로 변경됐어요.`),
      );
    }
  };

  return (
    <section
      aria-label={hubText("컷 버전 이력 및 공용 소재 최신 반영 현황")}
      data-testid="shotgrid-version-lineage-suite"
      className="rounded-2xl border border-line bg-card p-5 shadow-xs space-y-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent">
              {hubText("컷 버전 이력 · 공용 소재 최신 반영 현황")}
            </span>
            <span className="text-xs text-fg-3">
              {hubText("컷별 완성본 · 공용 배경·캐릭터 연결 · 컷 정보 표기판")}
            </span>
          </div>
          <h3 className="mt-1 text-base font-bold text-fg">
            {hubText("컷 버전 이력 & 공용 소재 최신 반영 현황")}
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            data-testid="shotgrid-overall-progress"
            className="rounded-lg border border-line bg-raised px-3 py-1.5 font-semibold text-fg"
          >
            {formatI18nTemplate(hubText("전체 파이프라인 공정률: {v0}%"), { v0: matrixSummary.overallProgressPercent })}
          </span>
          <span className="rounded-lg border border-line bg-raised px-2.5 py-1.5 text-fg-2">
            {formatI18nTemplate(hubText("작업 가능 {v0} · 검수 중 {v1} · 보완 권장 {v2}"), { v0: matrixSummary.readyToStartCount, v1: matrixSummary.pendingReviewCount, v2: matrixSummary.cbbCount })}
          </span>
          <button
            type="button"
            data-testid="open-burnin-slate-modal-btn"
            onClick={() => slateDialogRef.current?.showModal()}
            className="rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 font-semibold text-accent hover:bg-accent/20"
          >
            {hubText("컷 정보 표기판 상세 보기")}
          </button>
        </div>
      </header>

      {handoffBanner ? (
        <div
          role="status"
          data-testid="shotgrid-handoff-banner"
          className="rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-2.5 text-xs font-medium text-fg"
        >
          {handoffBanner}
        </div>
      ) : null}

      {/* 1. 컷 버전 선택 & 공용 소재 최신 여부 검사 */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-3 rounded-xl border border-line bg-panel p-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-fg-2">
              {formatI18nTemplate(hubText("Screening Room 검수 플레이리스트 ({v0} Versions)"), { v0: versions.length })}
            </h4>
          </div>
          <div className="space-y-2">
            {versions.map((ver) => {
              const statusMeta = getShotGridStatusMeta(ver.status);
              const verHealth = evaluateVersionLineageHealth(ver, publishedAssets);
              const isSelected = ver.versionId === selectedVersion.versionId;
              return (
                <button
                  key={ver.versionId}
                  type="button"
                  data-testid={`shotgrid-version-card-${ver.versionId}`}
                  onClick={() => setSelectedVersionId(ver.versionId)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? "border-accent bg-accent-soft"
                      : "border-line bg-card hover:border-fg-3"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-fg">{ver.versionCode}</span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-xs font-bold ${badgeClassForTone(statusMeta.badgeTone)}`}
                    >
                      {statusMeta.shortCode} · {statusMeta.labelKo}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-fg">
                    {ver.cutCode} · {ver.cutTitle}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
                    <span>
                      {ver.sourceSpec.fileFormat} · {ver.sourceSpec.widthPx}×{ver.sourceSpec.heightPx}px · {ver.sourceSpec.colorSpace}
                    </span>
                    <span
                      className={
                        verHealth.isUpToDate
                          ? "font-semibold text-good"
                          : "font-semibold text-warn"
                      }
                    >
                      {verHealth.isUpToDate
                        ? hubText("소재 리비전 최신")
                        : formatI18nTemplate(hubText("구버전 소재 {v0}건"), { v0: verHealth.outdatedAssets.length })}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 선택된 버전의 컷 정보 표기판 및 연결 공용 소재 현황 */}
        <div className="lg:col-span-7 space-y-3 rounded-xl border border-line bg-panel p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-fg-2">
                {hubText("선택 버전 공용 소재 연결 현황 & 컷 정보 표기판")}
              </h4>
              <p className="text-xs text-fg-3">
                {hubText("3D 배경·캐릭터 시트 공용 소재가 새로 바뀌면 바로 감지해 최신 버전으로 맞춰요.")}
              </p>
            </div>
            {!lineageHealth.isUpToDate ? (
              <button
                type="button"
                data-testid="shotgrid-sync-upstream-btn"
                onClick={() => handleSyncUpstreamPins(selectedVersion.versionId)}
                className="rounded-lg bg-warn px-3 py-1.5 text-xs font-bold text-canvas hover:opacity-90"
              >
                {formatI18nTemplate(hubText("최신 공용 소재로 한 번에 맞추기 (+v00{v0})"), { v0: selectedVersion.revisionNumber + 1 })}
              </button>
            ) : null}
          </div>

          {/* 컷 정보 표기판 미니 프리뷰 */}
          <div
            data-testid="shotgrid-burnin-slate-preview"
            className="rounded-xl border border-line bg-canvas p-3.5 font-mono text-xs text-fg space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-1.5">
              <span>{burnInSlate.topLeft}</span>
              <span className="text-accent">{burnInSlate.topRight}</span>
            </div>
            {burnInSlate.lineageWarningBanner ? (
              <div
                data-testid="shotgrid-lineage-warning-banner"
                className="rounded-md bg-warn/15 px-2.5 py-1 text-warn font-sans font-semibold"
              >
                {burnInSlate.lineageWarningBanner}
              </div>
            ) : (
              <div className="rounded-md bg-good/15 px-2.5 py-1 text-good font-sans font-semibold">
                {lineageHealth.summaryLabel}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-1.5 text-fg-2">
              <span>{burnInSlate.bottomLeft}</span>
              <span>{burnInSlate.bottomRight}</span>
            </div>
          </div>

          {/* 연결된 공용 소재 목록 */}
          <div className="grid gap-2 sm:grid-cols-2">
            {publishedAssets.map((asset) => {
              const pin = selectedVersion.upstreamPins.find((p) => p.assetId === asset.assetId);
              const isOutdated = pin !== undefined && pin.pinnedRevision < asset.latestRevision;
              return (
                <div
                  key={asset.assetId}
                  data-testid={`shotgrid-asset-node-${asset.assetId}`}
                  className={`rounded-lg border p-2.5 text-xs ${
                    isOutdated
                      ? "border-warn/50 bg-warn/10"
                      : "border-line bg-card"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-fg">{asset.assetCode}</span>
                    <button
                      type="button"
                      data-testid={`publish-asset-rev-btn-${asset.assetId}`}
                      onClick={() => handlePublishNewAssetRevision(asset.assetId)}
                      className="rounded border border-line bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg-2 hover:text-fg"
                    >
                      {formatI18nTemplate(hubText("+새 버전 배포(v{v0})"), { v0: asset.latestRevision + 1 })}
                    </button>
                  </div>
                  <p className="mt-0.5 font-medium text-fg">{asset.assetName}</p>
                  <p className="mt-1 text-xs text-fg-2">
                    {hubText("최신:")}{" "}<strong>v{asset.latestRevision}</strong> ({asset.fileFormat}) ·{" "}
                    {pin
                      ? isOutdated
                        ? formatI18nTemplate(hubText("현재 컷 참조: v{v0} (구버전 -{v1})"), { v0: pin.pinnedRevision, v1: asset.latestRevision - pin.pinnedRevision })
                        : formatI18nTemplate(hubText("현재 컷 참조: v{v0} (일치)"), { v0: pin.pinnedRevision })
                      : hubText("이 컷에서 미참조")}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. A/B 버전 사양 비교기 */}
      <div className="rounded-xl border border-line bg-panel p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-fg-2">
            {hubText("A/B 버전 사양 비교기")}
          </h4>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1 text-fg-2">
              <span>{hubText("기준 버전(A):")}</span>
              <select
                aria-label={hubText("기준 버전 A 선택")}
                data-testid="shotgrid-compare-select-a"
                value={compareVersionAId}
                onChange={(e) => setCompareVersionAId(e.target.value)}
                className="rounded border border-line bg-card px-2 py-1 text-xs text-fg"
              >
                {versions.map((v) => (
                  <option key={v.versionId} value={v.versionId}>
                    {v.versionCode}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1 text-fg-2">
              <span>{hubText("비교 버전(B):")}</span>
              <select
                aria-label={hubText("비교 버전 B 선택")}
                data-testid="shotgrid-compare-select-b"
                value={compareVersionBId}
                onChange={(e) => setCompareVersionBId(e.target.value)}
                className="rounded border border-line bg-card px-2 py-1 text-xs text-fg"
              >
                {versions.map((v) => (
                  <option key={v.versionId} value={v.versionId}>
                    {v.versionCode}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div
          data-testid="shotgrid-ab-diff-summary"
          className="grid gap-2 sm:grid-cols-4 text-xs"
        >
          <div className="rounded-lg border border-line bg-card p-2.5">
            <span className="text-fg-3">{hubText("리비전 격차")}</span>
            <p className="mt-0.5 font-bold text-fg">
              {versionComparisonDiff.versionACode} → {versionComparisonDiff.versionBCode} (
              {versionComparisonDiff.revisionGap >= 0
                ? `+${versionComparisonDiff.revisionGap}`
                : versionComparisonDiff.revisionGap}
              )
            </p>
          </div>
          <div className="rounded-lg border border-line bg-card p-2.5">
            <span className="text-fg-3">{hubText("캔버스 세로 픽셀 변화")}</span>
            <p className="mt-0.5 font-bold text-fg">
              {versionComparisonDiff.heightDeltaPx >= 0
                ? `+${versionComparisonDiff.heightDeltaPx}px`
                : `${versionComparisonDiff.heightDeltaPx}px`}
            </p>
          </div>
          <div className="rounded-lg border border-line bg-card p-2.5">
            <span className="text-fg-3">{hubText("레이어 수 / 용량 편차")}</span>
            <p className="mt-0.5 font-bold text-fg">
              {versionComparisonDiff.layerCountDelta >= 0
                ? `+${versionComparisonDiff.layerCountDelta}`
                : versionComparisonDiff.layerCountDelta}{" "}
              Layers /{" "}
              {versionComparisonDiff.fileSizeDeltaMb >= 0
                ? `+${versionComparisonDiff.fileSizeDeltaMb}`
                : versionComparisonDiff.fileSizeDeltaMb}
              MB
            </p>
          </div>
          <div className="rounded-lg border border-line bg-card p-2.5">
            <span className="text-fg-3">{hubText("미해결 감독 노트")}</span>
            <p className="mt-0.5 font-bold text-fg">
              {formatI18nTemplate(hubText("A: {v0}건 → B: {v1}건"), { v0: versionComparisonDiff.unresolvedNotesA, v1: versionComparisonDiff.unresolvedNotesB })}
            </p>
          </div>
        </div>
      </div>

      {/* 3. 파이프라인 스텝 상태 매트릭스 (modern-web-guidance: responsive-table 적용) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-fg-2">
            {hubText("컷 × 공정 단계 상태 표 (선행 공정 승인 시 다음 단계 대기 → 작업 가능 자동 전환)")}
          </h4>
        </div>
        <div
          role="region"
          aria-labelledby={matrixCaptionId}
          className="overflow-auto max-w-full rounded-xl border border-line bg-card"
        >
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <caption id={matrixCaptionId} className="sr-only">
              {hubText("컷별 파이프라인 스텝 진행 상태 및 공정률 매트릭스 표")}
            </caption>
            <thead className="sticky top-0 z-10 bg-raised text-fg-2">
              <tr>
                <th scope="col" className="sticky left-0 z-20 border-b border-line bg-raised px-3 py-2 font-bold">
                  {hubText("컷 코드 / 장면명")}
                </th>
                {SHOTGRID_PIPELINE_STEPS.map((stepMeta) => (
                  <th key={stepMeta.step} scope="col" className="border-b border-line px-2.5 py-2 font-bold">
                    <div>{stepMeta.labelKo}</div>
                    <div className="text-xs font-normal text-fg-3">
                      {formatI18nTemplate(hubText("평균 {v0}%"), { v0: matrixSummary.stepProgressByKey[stepMeta.step] })}
                    </div>
                  </th>
                ))}
                <th scope="col" className="border-b border-line px-3 py-2 font-bold text-right">
                  {hubText("컷 공정률")}
                </th>
              </tr>
            </thead>
            <tbody>
              {matrixRows.map((row) => (
                <tr key={row.cutCode} className="hover:bg-panel">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-b border-line bg-card px-3 py-2.5 font-semibold text-fg"
                  >
                    <div className="font-mono text-xs">{row.cutCode}</div>
                    <div className="text-xs font-normal text-fg-2">{row.cutTitle}</div>
                  </th>
                  {SHOTGRID_PIPELINE_STEPS.map((stepMeta) => {
                    const currentStatus = row.stepStatuses[stepMeta.step];
                    const statusMeta = getShotGridStatusMeta(currentStatus);
                    return (
                      <td key={stepMeta.step} className="border-b border-line px-2.5 py-2">
                        <select
                          aria-label={formatI18nTemplate(hubText("{v0} {v1} 상태"), { v0: row.cutCode, v1: String(stepMeta.labelKo) })}
                          data-testid={`shotgrid-matrix-cell-${row.cutCode}-${stepMeta.step}`}
                          value={currentStatus}
                          onChange={(e) =>
                            handleMatrixStatusChange(
                              row.cutCode,
                              stepMeta.step,
                              e.target.value as ShotGridStatusCode,
                            )
                          }
                          className={`rounded-md border px-2 py-1 text-xs font-bold ${badgeClassForTone(statusMeta.badgeTone)}`}
                        >
                          {STATUS_CYCLE_OPTIONS.map((code) => {
                            const optMeta = getShotGridStatusMeta(code);
                            return (
                              <option key={code} value={code}>
                                {optMeta.labelKo}
                              </option>
                            );
                          })}
                        </select>
                      </td>
                    );
                  })}
                  <td
                    data-testid={`shotgrid-cut-progress-${row.cutCode}`}
                    className="border-b border-line px-3 py-2 text-right font-mono font-bold text-fg"
                  >
                    {matrixSummary.cutProgressByCode[row.cutCode] ?? 0}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Burn-in Slate 상세 다이얼로그 (modern-web-guidance: light-dismiss-a-dialog) */}
      <dialog
        ref={slateDialogRef}
        {...({ closedby: "any" } as Record<string, string>)}
        aria-labelledby={slateDialogTitleId}
        data-testid="shotgrid-burnin-slate-dialog"
        className="m-auto w-full max-w-xl rounded-2xl border border-line bg-card p-5 text-fg shadow-xl backdrop:bg-canvas/70"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h4 id={slateDialogTitleId} className="text-sm font-bold text-fg">
              {hubText("컷 정보 표기판 상세 규격")}
            </h4>
            <button
              type="button"
              onClick={() => slateDialogRef.current?.close()}
              className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-fg-2 hover:text-fg"
            >
              {hubText("닫기 (Esc)")}
            </button>
          </div>
          <div className="space-y-2 rounded-xl border border-line bg-canvas p-4 font-mono text-xs text-fg">
            <p className="text-accent">{burnInSlate.topLeft}</p>
            <p>{burnInSlate.topRight}</p>
            <p className="text-fg-2">{burnInSlate.bottomLeft}</p>
            <p className="text-fg-2">{burnInSlate.bottomRight}</p>
            <p className="text-xs text-fg-3">{formatI18nTemplate(hubText("워터마크: {v0}"), { v0: burnInSlate.watermarkText })}</p>
          </div>
          <div className="space-y-1.5">
            <h5 className="text-xs font-bold text-fg-2">{hubText("타임코드 / 스크롤 Y축 감독 노트")}</h5>
            {selectedVersion.directorNotes.map((note) => (
              <div
                key={note.noteId}
                className="rounded-lg border border-line bg-raised px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-fg">
                  <span>
                    {note.author} (Y={note.scrollYOrFrame}px)
                  </span>
                  <span className={note.resolved ? "text-good" : "text-warn"}>
                    {note.resolved ? hubText("해결됨") : hubText("미해결")}
                  </span>
                </div>
                <p className="mt-1 text-fg-2">{note.body}</p>
              </div>
            ))}
          </div>
        </div>
      </dialog>
    </section>
  );
}
