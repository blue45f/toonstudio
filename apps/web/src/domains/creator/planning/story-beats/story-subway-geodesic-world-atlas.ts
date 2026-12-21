/**
 * 이중 지하철 타임라인 × 세계 지도 핀 시공간 민코프스키 광원뿔(Minkowski Travel-Cone) 물리 이동 타당성 감사기 ·
 * 순간이동(공간 이동 거리 > 시대 이동수단 최고속도 × 경과 시간) 알리바이 모순 탐지 및 1클릭 시간 간격 자동 이완기 ·
 * QGIS · Mapbox · Leaflet 표준 IETF RFC 7946 GeoJSON 세계관 아틀라스(`.geojson`) 출고 엔진.
 */
import type {
  DualSubwayTimelineDocument,
  WorldMapPin,
} from "../studio-dual-subway-timeline";

export type WorldTransportRegimeId =
  | "fantasy-carriage"
  | "steam-industrial"
  | "modern-transit";

export interface WorldTransportRegimeSpec {
  readonly id: WorldTransportRegimeId;
  readonly labelKo: string;
  /** 지도 전체 대각선 가로폭 기준 대륙 스케일 (km) */
  readonly mapSpanKm: number;
  /** 작중 chronologicalOrder 1단위(예: 반나절/1구간)당 최대 물리 이동 가능 거리 (km) */
  readonly maxKmPerChronoUnit: number;
}

export const WORLD_TRANSPORT_REGIMES: Readonly<
  Record<WorldTransportRegimeId, WorldTransportRegimeSpec>
> = Object.freeze({
  "fantasy-carriage": Object.freeze({
    id: "fantasy-carriage",
    labelKo: "로판·무협 기마/마차 (단위당 최대 65km)",
    mapSpanKm: 600,
    maxKmPerChronoUnit: 65,
  }),
  "steam-industrial": Object.freeze({
    id: "steam-industrial",
    labelKo: "근대 증기열차·선박 (단위당 최대 220km)",
    mapSpanKm: 900,
    maxKmPerChronoUnit: 220,
  }),
  "modern-transit": Object.freeze({
    id: "modern-transit",
    labelKo: "현대·헌터 고속이동 (단위당 최대 550km)",
    mapSpanKm: 1200,
    maxKmPerChronoUnit: 550,
  }),
});

export interface ImpossibleTravelFinding {
  readonly trackId: string;
  readonly trackLabel: string;
  readonly fromEventId: string;
  readonly fromEventTitle: string;
  readonly toEventId: string;
  readonly toEventTitle: string;
  readonly fromPinLabel: string;
  readonly toPinLabel: string;
  readonly distanceKm: number;
  readonly elapsedChronoUnits: number;
  readonly requiredMinChronoUnits: number;
  readonly messageKo: string;
}

export interface SubwayGeodesicTravelReport {
  readonly regime: WorldTransportRegimeSpec;
  readonly pinnedEventCount: number;
  readonly totalTrackTravelKm: number;
  readonly violations: readonly ImpossibleTravelFinding[];
  readonly physicsClean: boolean;
  readonly summaryKo: string;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

function buildEventToPinLookup(
  pins: readonly WorldMapPin[],
): ReadonlyMap<string, WorldMapPin> {
  const map = new Map<string, WorldMapPin>();
  for (const pin of pins) {
    for (const evId of pin.linkedEventIds) {
      if (!map.has(evId)) map.set(evId, pin);
    }
  }
  return map;
}

/**
 * 각 인물·플롯 노선(Track)이 시대순(`chronologicalOrder`)으로 방문하는 세계 지도 핀 사이 유클리드 측지 거리(km)와
 * 경과 시간(`ΔchronologicalOrder`)을 비교해 물리적으로 불가능한 순간이동 모순을 선할당 루프로 탐지한다.
 */
export function auditSubwayWorldTravelPhysics(
  timeline: DualSubwayTimelineDocument,
  regimeId: WorldTransportRegimeId = "fantasy-carriage",
): SubwayGeodesicTravelReport {
  const regime = WORLD_TRANSPORT_REGIMES[regimeId];
  const eventToPin = buildEventToPinLookup(timeline.mapPins);
  const pinnedEventCount = timeline.events.filter((e) => eventToPin.has(e.id)).length;

  if (timeline.events.length <= 1 || timeline.mapPins.length <= 1 || pinnedEventCount <= 1) {
    return {
      regime,
      pinnedEventCount,
      totalTrackTravelKm: 0,
      violations: [],
      physicsClean: true,
      summaryKo: `지도 연결 사건 ${pinnedEventCount}건 · 시공간 이동 속도 충돌 없음`,
    };
  }

  const chronoSorted = [...timeline.events].sort(
    (a, b) => a.chronologicalOrder - b.chronologicalOrder || a.narrativeEpisodeOrder - b.narrativeEpisodeOrder,
  );

  const violations: ImpossibleTravelFinding[] = [];
  let totalTrackTravelKm = 0;

  for (const track of timeline.tracks) {
    const trackEvents = chronoSorted.filter(
      (ev) => ev.participantTrackIds.includes(track.id) && eventToPin.has(ev.id),
    );
    for (let i = 1; i < trackEvents.length; i += 1) {
      const prevEv = trackEvents[i - 1]!;
      const currEv = trackEvents[i]!;
      const pinA = eventToPin.get(prevEv.id)!;
      const pinB = eventToPin.get(currEv.id)!;
      if (pinA.id === pinB.id) continue;

      const distNorm = Math.hypot(pinB.u - pinA.u, pinB.v - pinA.v);
      const distanceKm = round2(distNorm * regime.mapSpanKm);
      totalTrackTravelKm += distanceKm;

      const elapsed = Math.max(0, currEv.chronologicalOrder - prevEv.chronologicalOrder);
      const minRequired = round2(distanceKm / regime.maxKmPerChronoUnit);

      if (elapsed + 1e-6 < minRequired) {
        violations.push({
          trackId: track.id,
          trackLabel: track.label,
          fromEventId: prevEv.id,
          fromEventTitle: prevEv.title,
          toEventId: currEv.id,
          toEventTitle: currEv.title,
          fromPinLabel: pinA.label,
          toPinLabel: pinB.label,
          distanceKm,
          elapsedChronoUnits: round2(elapsed),
          requiredMinChronoUnits: Math.ceil(minRequired),
          messageKo: `'${track.label}' 노선이 '${pinA.label}'→'${pinB.label}'(${distanceKm}km) 구간을 시점 차 ${round2(elapsed)}만에 주파해요(최소 +${Math.ceil(minRequired)} 필요).`,
        });
      }
    }
  }

  const physicsClean = violations.length === 0;
  return {
    regime,
    pinnedEventCount,
    totalTrackTravelKm: round2(totalTrackTravelKm),
    violations,
    physicsClean,
    summaryKo: physicsClean
      ? `총 여정 ${round2(totalTrackTravelKm)}km 시공간 이동 타당성 통과`
      : `시공간 순간이동 모순 ${violations.length}건 감지 (총 여정 ${round2(totalTrackTravelKm)}km)`,
  };
}

/**
 * 물리 이동 속도를 초과한 후행 사건들의 `chronologicalOrder`를 최소 필요 이동 시간만큼 순차 지연시켜
 * 모든 캐릭터 트랙의 시공간 알리바이를 무모순 상태로 복원한다.
 */
export function relaxSubwayImpossibleTravelDelays(
  timeline: DualSubwayTimelineDocument,
  regimeId: WorldTransportRegimeId = "fantasy-carriage",
): {
  readonly nextDocument: DualSubwayTimelineDocument;
  readonly beforeReport: SubwayGeodesicTravelReport;
  readonly afterReport: SubwayGeodesicTravelReport;
} {
  const beforeReport = auditSubwayWorldTravelPhysics(timeline, regimeId);
  if (beforeReport.physicsClean) {
    return { nextDocument: timeline, beforeReport, afterReport: beforeReport };
  }

  const regime = WORLD_TRANSPORT_REGIMES[regimeId];
  const eventToPin = buildEventToPinLookup(timeline.mapPins);
  const sorted = [...timeline.events].sort(
    (a, b) => a.chronologicalOrder - b.chronologicalOrder || a.narrativeEpisodeOrder - b.narrativeEpisodeOrder,
  );
  const nextChrono = new Float64Array(sorted.length);
  sorted.forEach((ev, idx) => {
    nextChrono[idx] = ev.chronologicalOrder;
  });

  // 8회 고정점 이완 스윕으로 다중 트랙 동시 만족 최소 시점 산출
  for (let sweep = 0; sweep < 8; sweep += 1) {
    // 전체 시간 순서 비감소 제약 유지
    for (let i = 1; i < sorted.length; i += 1) {
      if (nextChrono[i]! < nextChrono[i - 1]!) {
        nextChrono[i] = nextChrono[i - 1]!;
      }
    }

    for (const track of timeline.tracks) {
      let lastPinnedIdx = -1;
      for (let i = 0; i < sorted.length; i += 1) {
        const ev = sorted[i]!;
        if (!ev.participantTrackIds.includes(track.id) || !eventToPin.has(ev.id)) continue;
        if (lastPinnedIdx >= 0) {
          const pinA = eventToPin.get(sorted[lastPinnedIdx]!.id)!;
          const pinB = eventToPin.get(ev.id)!;
          if (pinA.id !== pinB.id) {
            const distKm = Math.hypot(pinB.u - pinA.u, pinB.v - pinA.v) * regime.mapSpanKm;
            const reqDelta = Math.ceil(distKm / regime.maxKmPerChronoUnit);
            const targetMin = nextChrono[lastPinnedIdx]! + reqDelta;
            if (nextChrono[i]! < targetMin) {
              nextChrono[i] = targetMin;
            }
          }
        }
        lastPinnedIdx = i;
      }
    }
  }

  const chronoById = new Map<string, number>();
  sorted.forEach((ev, idx) => {
    chronoById.set(ev.id, Math.round(nextChrono[idx]!));
  });

  const nextDocument: DualSubwayTimelineDocument = {
    ...timeline,
    events: timeline.events.map((ev) => ({
      ...ev,
      chronologicalOrder: chronoById.get(ev.id) ?? ev.chronologicalOrder,
    })),
  };

  return {
    nextDocument,
    beforeReport,
    afterReport: auditSubwayWorldTravelPhysics(nextDocument, regimeId),
  };
}

/**
 * 정규화 세계 지도 좌표 (u, v ∈ [0..1])를 가상 대륙 경위도(lon ∈ [124..132°E], lat ∈ [33..39°N])로 투영하여
 * IETF RFC 7946 표준 GeoJSON `FeatureCollection`(거점 `Point` + 인물 이동 궤적 `LineString`)을 직렬화한다.
 */
export function exportSubwayWorldAtlasGeoJson(
  timeline: DualSubwayTimelineDocument,
): string {
  const toLonLat = (u: number, v: number): readonly [number, number] => [
    Number((124 + Math.max(0, Math.min(1, u)) * 8).toFixed(5)),
    Number((39 - Math.max(0, Math.min(1, v)) * 6).toFixed(5)),
  ];

  const eventToPin = buildEventToPinLookup(timeline.mapPins);
  const chronoSorted = [...timeline.events].sort(
    (a, b) => a.chronologicalOrder - b.chronologicalOrder,
  );

  const features: Record<string, unknown>[] = timeline.mapPins.map((pin) => ({
    type: "Feature",
    id: pin.id,
    geometry: {
      type: "Point",
      coordinates: toLonLat(pin.u, pin.v),
    },
    properties: {
      featureKind: "world-landmark",
      label: pin.label,
      category: pin.category,
      activeFromOrder: pin.activeFromOrder,
      activeUntilOrder: pin.activeUntilOrder,
      linkedEventCount: pin.linkedEventIds.length,
    },
  }));

  for (const track of timeline.tracks) {
    const coords: (readonly [number, number])[] = [];
    const visitedEvents: string[] = [];
    for (const ev of chronoSorted) {
      if (!ev.participantTrackIds.includes(track.id)) continue;
      const pin = eventToPin.get(ev.id);
      if (!pin) continue;
      coords.push(toLonLat(pin.u, pin.v));
      visitedEvents.push(ev.title);
    }
    if (coords.length >= 2) {
      features.push({
        type: "Feature",
        id: `route-${track.id}`,
        geometry: {
          type: "LineString",
          coordinates: coords,
        },
        properties: {
          featureKind: "character-trajectory",
          trackId: track.id,
          trackLabel: track.label,
          strokeOklch: track.toneToken,
          visitedEvents,
        },
      });
    }
  }

  return (
    JSON.stringify(
      {
        type: "FeatureCollection",
        generator: "ToonStudio Story Atelier Geodesic World Atlas",
        title: timeline.title,
        features,
      },
      null,
      2,
    ) + "\n"
  );
}
