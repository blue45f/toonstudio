/**
 * 반복 로케이션 뱅크 탭 — 장소 수동 등록, 역세계관 빈도표 가져오기, 3D 배경 카메라 핸드오프.
 */

import { Camera, Trash2 } from "lucide-react";
import { useState, type ReactElement } from "react";

import type { SerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import type { NamedFrequencyEntry } from "../storyworld/reverse-analysis/reverse-analysis-types";
import {
  deleteRecurringLocation,
  persistImportedLocationsFromReverseWorldview,
  upsertRecurringLocation,
  type RecurringLocationRecord,
  type RecurringLocationStore,
} from "./recurring-location-bank-store";
import {
  describePerspectiveEstimateKo,
  stageBg3dCameraHandoff,
} from "./reverse-perspective-estimator";

function parseLocationFrequencyJson(raw: string): readonly NamedFrequencyEntry[] {
  const parsed: unknown = JSON.parse(raw);
  const candidate = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { locations?: unknown }).locations)
      ? (parsed as { locations: unknown[] }).locations
      : null;
  if (!candidate) {
    throw new Error("역세계관 locations 배열 또는 JSON 보고서 형식을 붙여 넣어 주세요.");
  }
  const entries: NamedFrequencyEntry[] = [];
  for (const row of candidate) {
    if (typeof row !== "object" || row === null) continue;
    const rec = row as Partial<NamedFrequencyEntry>;
    if (typeof rec.name !== "string" || !rec.name.trim()) continue;
    entries.push({
      id: typeof rec.id === "string" ? rec.id : rec.name,
      name: rec.name,
      kind: rec.kind === "faction" || rec.kind === "prop" ? rec.kind : "location",
      count: typeof rec.count === "number" && Number.isFinite(rec.count) ? Math.max(0, Math.floor(rec.count)) : 1,
      episodeNumbers: Array.isArray(rec.episodeNumbers)
        ? rec.episodeNumbers.filter((n): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0)
        : [],
      basis: rec.basis === "measured" ? "measured" : "inferred",
      evidence: Array.isArray(rec.evidence) ? rec.evidence : [],
    });
  }
  return entries;
}

export interface StudioReverseLocationsTabProps {
  readonly locations: readonly RecurringLocationRecord[];
  readonly serialBgAssets: readonly SerialReverseAssetMetadata[];
  readonly locationStore?: RecurringLocationStore;
  readonly onLocationsChange: (next: readonly RecurringLocationRecord[]) => void;
  readonly onOpenBg3dHref?: (href: string) => void;
  readonly onStatusMessage?: (message: string | null) => void;
  readonly onErrorMessage?: (message: string | null) => void;
}

export function StudioReverseLocationsTab({
  locations,
  serialBgAssets,
  locationStore,
  onLocationsChange,
  onOpenBg3dHref,
  onStatusMessage,
  onErrorMessage,
}: StudioReverseLocationsTabProps): ReactElement {
  const [locName, setLocName] = useState("");
  const [locEpisodes, setLocEpisodes] = useState("");
  const [locLighting, setLocLighting] = useState("");
  const [locPalette, setLocPalette] = useState("");
  const [locSceneRef, setLocSceneRef] = useState("");
  const [locImportJson, setLocImportJson] = useState("");

  async function handleAddLocation(): Promise<void> {
    onErrorMessage?.(null);
    try {
      const appearances = locEpisodes
        .split(/[,\s]+/u)
        .map((token) => Number.parseInt(token, 10))
        .filter((n) => Number.isSafeInteger(n) && n > 0);
      const paletteHex = locPalette
        .split(/[,\s]+/u)
        .map((s) => s.trim())
        .filter(Boolean);
      const saved = await upsertRecurringLocation(
        {
          nameKo: locName,
          appearances,
          lightingNote: locLighting,
          paletteHex,
          bg3dSceneRef: locSceneRef || undefined,
        },
        locationStore,
      );
      onLocationsChange([saved, ...locations.filter((item) => item.locationId !== saved.locationId)]);
      setLocName("");
      setLocEpisodes("");
      setLocLighting("");
      setLocPalette("");
      setLocSceneRef("");
      onStatusMessage?.(`"${saved.nameKo}" 장소를 로케이션 뱅크에 저장했어요.`);
    } catch (cause) {
      onErrorMessage?.(cause instanceof Error ? cause.message : "장소를 저장하지 못했어요.");
    }
  }

  async function handleImportLocations(): Promise<void> {
    onErrorMessage?.(null);
    try {
      const entries = parseLocationFrequencyJson(locImportJson);
      const next = await persistImportedLocationsFromReverseWorldview(entries, {
        serialBgAssets,
        store: locationStore,
      });
      onLocationsChange(next);
      setLocImportJson("");
      onStatusMessage?.(`역세계관 로케이션 ${entries.filter((e) => e.kind === "location").length}건을 병합했어요.`);
    } catch (cause) {
      onErrorMessage?.(cause instanceof Error ? cause.message : "로케이션 빈도표를 불러오지 못했어요.");
    }
  }

  return (
    <div role="tabpanel" aria-label="로케이션 뱅크" className="space-y-3 [word-break:keep-all]">
      <div className="grid gap-2 sm:grid-cols-2">
        <input type="text" value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="장소 이름 (예: 학교 옥상)" aria-label="장소 이름"
          className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
        <input type="text" value={locEpisodes} onChange={(e) => setLocEpisodes(e.target.value)} placeholder="등장 회차 (예: 1, 3, 7)" aria-label="등장 회차"
          className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
        <input type="text" value={locLighting} onChange={(e) => setLocLighting(e.target.value)} placeholder="조명 메모 (예: 노을 역광)" aria-label="조명 메모"
          className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
        <input type="text" value={locPalette} onChange={(e) => setLocPalette(e.target.value)} placeholder="팔레트 (#d97757, #2c3e50)" aria-label="팔레트 색상"
          className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <input type="text" value={locSceneRef} onChange={(e) => setLocSceneRef(e.target.value)} placeholder="3D 배경 장면 ID(선택)" aria-label="3D 배경 장면 ID"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-xs text-fg focus:border-accent focus:outline-none" />
        <button type="button" onClick={() => void handleAddLocation()}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-3 text-xs font-bold text-on-accent hover:bg-accent-2">
          장소 저장
        </button>
      </div>
      <div className="space-y-1.5 border-t border-line pt-2.5">
        <textarea rows={2} value={locImportJson} onChange={(e) => setLocImportJson(e.target.value)}
          placeholder="역세계관 분석 JSON의 locations 빈도표를 붙여 넣어 가져와요" aria-label="역세계관 로케이션 JSON"
          className="w-full rounded-lg border border-line bg-card p-2 text-xs text-fg focus:border-accent focus:outline-none" />
        <button type="button" onClick={() => void handleImportLocations()} disabled={!locImportJson.trim()}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-45">
          역세계관 빈도표 가져오기 (배경 자산 자동 연결)
        </button>
      </div>
      <ul className="divide-y divide-line border-t border-line" aria-label="반복 로케이션 목록">
        {locations.length === 0 ? (
          <li className="py-4 text-center text-fg-3">아직 등록된 반복 로케이션이 없어요.</li>
        ) : locations.map((loc) => (
          <li key={loc.locationId} className="flex items-start justify-between gap-2 py-2.5">
            <div className="min-w-0 space-y-1">
              <p className="font-bold text-fg">
                {loc.nameKo} <span className="font-normal text-fg-3">({loc.basis === "measured" ? "실측" : loc.basis === "inferred" ? "추정" : "직접"} · {loc.appearanceCount}회)</span>
              </p>
              <p className="text-fg-2">회차: {loc.appearances.join(", ") || "미지정"} · 배경 연결 {loc.bgAssetIds.length}건</p>
              {loc.lightingNote ? <p className="text-fg-3">조명: {loc.lightingNote}</p> : null}
              {loc.cameraEstimate ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-fg-3">{describePerspectiveEstimateKo(loc.cameraEstimate)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window === "undefined" || !loc.cameraEstimate) return;
                      const staged = stageBg3dCameraHandoff(window.sessionStorage, {
                        labelKo: loc.nameKo,
                        estimate: loc.cameraEstimate,
                      });
                      if (onOpenBg3dHref) onOpenBg3dHref(staged.href);
                      else window.location.assign(staged.href);
                    }}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg hover:bg-raised"
                  >
                    <Camera size={12} aria-hidden />3D 배경 카메라 맞추기
                  </button>
                </div>
              ) : null}
              <p className="text-fg-3">{loc.sourceRightsSummary}</p>
            </div>
            <button type="button" aria-label={`${loc.nameKo} 삭제`} onClick={async () => {
              await deleteRecurringLocation(loc.locationId, locationStore);
              onLocationsChange(locations.filter((item) => item.locationId !== loc.locationId));
            }} className="grid size-11 shrink-0 place-items-center rounded-lg border border-line text-fg-2 hover:bg-raised hover:text-bad">
              <Trash2 size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
