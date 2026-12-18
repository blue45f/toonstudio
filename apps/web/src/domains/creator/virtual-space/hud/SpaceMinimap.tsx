import { List, LocateFixed, Map as MapIcon, Maximize2, Zap } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { STUDIO_VIRTUAL_CAMPUS_COMMONS_ID, studioVirtualCampusZoneMeta } from "../studio-virtual-space-campus-world";
import { buildStudioMapIllustrationPlan } from "../studio-virtual-space-map-illustration";
import { createMinimapViewport, minimapToWorld } from "../studio-virtual-space-minimap";
import type { StudioVirtualSpaceWalkReport } from "../studio-virtual-space-engine-bridge";
import type { StudioVirtualSpacePoint } from "../studio-virtual-space-model";
import { studioVirtualPlaceById, studioVirtualPlaceIdFromPortalHref } from "../studio-virtual-space-place-world";
import { clampStudioWorldPoint } from "../studio-virtual-space-world-pathfinding";
import { studioQuickTravelPointForRoom } from "../studio-virtual-space-locate-stages";
import type { StudioVirtualSpaceWorldManifest } from "../studio-virtual-space-world-manifest";
import { toonHqRoomShortLabel } from "../office2d/hq/toon-hq-blueprint";
import { SPACE_ZONE_FALLBACK_TONE, SPACE_ZONE_TONE_TOKENS } from "./space-zone-visuals";
import { spaceKoParticle } from "./space-korean";
import {
  clusterSpaceMinimapPeople,
  layoutSpaceMinimapLabels,
  spaceMinimapFallbackShortLabel,
  spaceMinimapPeerTarget,
} from "./space-minimap-labels";
import { useStudioMapIllustration } from "./space-minimap-illustration";

import { SpaceMapDestinations, type SpaceMapRoom } from "./SpaceMapDestinations";
import "./space-map-directory.css";

export interface SpaceMinimapPerson {
  readonly id: string;
  readonly name: string;
  readonly point: StudioVirtualSpacePoint;
}

interface MinimapZone extends SpaceMapRoom {
  readonly sign: string;
  /** 좁은 미니맵에서 전체 이름이 들어가지 않을 때 쓰는 짧은 이름. */
  readonly shortSign: string | null;
  readonly tone: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface MinimapGate {
  readonly id: string;
  readonly placeId: string;
  readonly label: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly point: StudioVirtualSpacePoint;
}

/** 캠퍼스 방은 영문 표지판, 그 밖의 방은 방 이름을 라벨로 쓴다. 산책로는 라벨 없이 바닥만 남긴다. */
function minimapZones(manifest: StudioVirtualSpaceWorldManifest, bt: (ko: string, en: string) => string): readonly MinimapZone[] {
  return manifest.rooms.filter((room) => room.id !== STUDIO_VIRTUAL_CAMPUS_COMMONS_ID).map((room) => {
    const meta = studioVirtualCampusZoneMeta(room.id);
    const label = bt(meta?.labelKo ?? room.labelKo, meta?.labelEn ?? room.labelEn);
    const short = toonHqRoomShortLabel(room.id);
    const sign = meta?.signEn ?? label;
    return {
      id: room.id,
      label,
      sign,
      shortSign: short ? bt(short.ko, short.en) : spaceMinimapFallbackShortLabel(sign),
      tone: meta ? SPACE_ZONE_TONE_TOKENS[meta.tone] : SPACE_ZONE_FALLBACK_TONE,
      x: room.x, y: room.y, width: room.width, height: room.height,
      spawn: studioQuickTravelPointForRoom(manifest, room),
    };
  });
}

function minimapGates(manifest: StudioVirtualSpaceWorldManifest, bt: (ko: string, en: string) => string): readonly MinimapGate[] {
  return manifest.portals.flatMap((portal) => {
    const placeId = studioVirtualPlaceIdFromPortalHref(portal.href);
    if (!placeId) return [];
    const place = studioVirtualPlaceById(placeId);
    return [{ id: portal.id, placeId, label: bt(place.labelKo, place.labelEn), labelKo: place.labelKo, labelEn: place.labelEn, point: portal.point }];
  });
}

/**
 * 미니맵: 구역 사각형과 라벨, 내 위치·다른 사람 점, 하위 맵 게이트를 그린다.
 * 지도를 누르면 그 지점으로 걷고, 큰 지도(full)에서는 구역 라벨 버튼으로 그 구역 입구까지 걷는다.
 */
export const SpaceMinimap = memo(function SpaceMinimap({
  manifest, self, people, currentRoomId, variant = "mini", expanded = true, hideFullButton = false, onToggleExpanded, onOpenFull, onMoveTo,
  onRequestWalk, onWalkAccepted, destination = null, onJumpTo, onJumpToPlace, highlightRoomIds = [],
}: {
  readonly manifest: StudioVirtualSpaceWorldManifest;
  readonly self: StudioVirtualSpacePoint;
  readonly people: readonly SpaceMinimapPerson[];
  readonly currentRoomId: string | null;
  readonly variant?: "mini" | "full";
  readonly expanded?: boolean;
  /** 도크에 지도(M) 버튼이 이미 있을 때 미니맵 헤더의 중복 '큰 지도 열기' 버튼을 숨긴다. */
  readonly hideFullButton?: boolean;
  readonly onToggleExpanded?: () => void;
  readonly onOpenFull?: () => void;
  readonly onMoveTo: (point: StudioVirtualSpacePoint) => void;
  readonly onRequestWalk?: (point: StudioVirtualSpacePoint, report: StudioVirtualSpaceWalkReport) => (() => void) | undefined;
  readonly onWalkAccepted?: () => void;
  /** 클릭 이동 목적지 마커 (null이면 숨김). */
  readonly destination?: StudioVirtualSpacePoint | null;
  /** 구역 "바로 가기"(확인 없이 즉시, 큰 지도 전용 작은 버튼). 걷기와 구분해 번개 아이콘으로 표기한다. */
  readonly onJumpTo?: (point: StudioVirtualSpacePoint) => void;
  /** 게이트 칩 "바로 가기"(한 번 더 눌러 확인 후 장소 전환). 없으면 칩은 게이트까지 걷기다. */
  readonly onJumpToPlace?: (placeId: string) => void;
  /** 내 직군 추천 구역 (방 id). 강조 표시만 하며 이동·접근은 제한하지 않는다. */
  readonly highlightRoomIds?: readonly string[];
}) {
  const bt = useBilingual("SpaceMinimap");
  const zones = useMemo(() => minimapZones(manifest, bt), [manifest, bt]);
  const gates = useMemo(() => minimapGates(manifest, bt), [manifest, bt]);

  const highlightRooms = useMemo(() => new Set(highlightRoomIds), [highlightRoomIds]);
  const full = variant === "full";
  const [listView, setListView] = useState(false);
  const listToggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const pendingWalk = useRef<{ cancel?: () => void } | null>(null);
  const [walkFeedback, setWalkFeedback] = useState<{
    readonly point: StudioVirtualSpacePoint;
    readonly status: "pending" | "unreachable" | "already-there";
  } | null>(null);
  const showMap = full ? !listView : expanded;
  // 접힌 미니맵과 목록 보기에서는 지도 이미지를 요청하지 않는다.
  const illustrationUrl = useStudioMapIllustration(showMap ? buildStudioMapIllustrationPlan(manifest) : null);
  const [armedGateId, setArmedGateId] = useState<string | null>(null);
  useEffect(() => {
    if (!armedGateId) return undefined;
    const timeout = globalThis.setTimeout(() => setArmedGateId(null), 3500);
    return () => globalThis.clearTimeout(timeout);
  }, [armedGateId]);
  useLayoutEffect(() => () => {
    const previous = pendingWalk.current;
    pendingWalk.current = null;
    previous?.cancel?.();
  }, []);
  const cancelWalk = () => {
    const previous = pendingWalk.current;
    pendingWalk.current = null;
    previous?.cancel?.();
    setWalkFeedback(null);
  };
  const moveTo = (point: StudioVirtualSpacePoint) => {
    if (!full || !onRequestWalk) {
      onMoveTo(point);
      return;
    }
    const previous = pendingWalk.current;
    const request: { cancel?: () => void } = {};
    pendingWalk.current = request;
    previous?.cancel?.();
    setWalkFeedback({ point, status: "pending" });
    const cancel = onRequestWalk(point, (result) => {
      if (pendingWalk.current !== request) return;
      pendingWalk.current = null;
      const showFeedback = result === "unreachable" || result === "already-there";
      setWalkFeedback(showFeedback ? { point, status: result } : null);
      if (result === "walking" || result === "arrived") onWalkAccepted?.();
    });
    if (cancel) request.cancel = cancel;
  };
  const chooseDestination = () => {
    cancelWalk();
    setListView(true);
    globalThis.requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
  };
  const jumpTo = onJumpTo ? (point: StudioVirtualSpacePoint) => {
    cancelWalk();
    onJumpTo(point);
  } : undefined;
  const currentZone = zones.find((zone) => zone.id === currentRoomId) ?? null;
  const moveFromClick = (event: MouseEvent<HTMLElement>) => {
    // 키보드 Enter·Space가 만드는 합성 클릭은 detail이 0이고 좌표가 없어
    // 지도 왼쪽 위로 걷기 시작한다. 키보드는 큰 지도의 구역 버튼으로 이동한다.
    if (event.detail === 0) {
      if (full) {
        setListView(true);
        listToggle.current?.focus();
      }
      else onOpenFull?.();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const viewport = createMinimapViewport(manifest.width, manifest.height, rect.width, rect.height, 0);
    const rawPoint = minimapToWorld(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    const tappedZone = !full
      ? zones.find((zone) =>
        Math.abs(rawPoint.x - (zone.x + zone.width / 2)) <= zone.width * 0.26
        && Math.abs(rawPoint.y - (zone.y + zone.height / 2)) <= zone.height * 0.26)
      : undefined;
    moveTo(clampStudioWorldPoint(manifest, tappedZone ? tappedZone.spawn : rawPoint));
  };
  // 미니맵 라벨이 232px 폭에서도 11px 이상이 되도록 월드 크기에 비례해 정한다.
  const labelSize = Math.max(manifest.width, manifest.height) / (full ? 48 : 20);
  // 들어가는 라벨만, 겹치지 않게(지금 있는 방 → 넓은 방 순). 생략된 방 이름은 구역 툴팁(title)으로 남는다.
  const placedLabels = useMemo(() => (full ? new Map<string, { readonly text: string; readonly fontSize: number }>() : new Map(
    layoutSpaceMinimapLabels(zones.map((zone) => ({ id: zone.id, x: zone.x, y: zone.y, width: zone.width, height: zone.height, label: zone.sign, shortLabel: zone.shortSign })),
      { fontSize: labelSize, currentId: currentRoomId }).map((label) => [label.id, { text: label.text, fontSize: label.fontSize }] as const),
  )), [full, zones, labelSize, currentRoomId]);
  const clusteredPeople = useMemo(
    () => clusterSpaceMinimapPeople(people, full ? 48 : 84),
    [people, full],
  );
  const stage = !showMap ? null : <div className="space-minimap__stage" data-variant={variant}
    style={{ aspectRatio: `${manifest.width} / ${manifest.height}`, "--map-ratio": manifest.width / manifest.height } as CSSProperties}>
    <button type="button" className="space-minimap__surface" onClick={moveFromClick}
      aria-label={bt("지도에서 걸어갈 곳 선택", "Choose where to walk on the map")} />
    <svg className="space-minimap__svg" viewBox={`0 0 ${manifest.width} ${manifest.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden focusable="false">
      <rect className="space-minimap__ground" x={0} y={0} width={manifest.width} height={manifest.height} rx={labelSize} />
      {illustrationUrl ? <image className="space-minimap__illustration" href={illustrationUrl}
        x={0} y={0} width={manifest.width} height={manifest.height} preserveAspectRatio="none" /> : null}
      {zones.map((zone) => <g key={zone.id} className="space-minimap__zone" data-active={zone.id === currentRoomId || undefined}
        data-role-recommended={highlightRooms.has(zone.id) || undefined}
        style={{ "--space-zone-tone": zone.tone } as CSSProperties}>
        <title>{zone.label}</title>
        <rect x={zone.x} y={zone.y} width={zone.width} height={zone.height} rx={labelSize * 0.35} />
        {highlightRooms.has(zone.id) ? <circle className="space-minimap__role-marker"
          cx={zone.x + zone.width - labelSize * 0.55} cy={zone.y + labelSize * 0.55} r={labelSize * 0.3} /> : null}
        {(() => {
          const placed = placedLabels.get(zone.id);
          return placed ? <text x={zone.x + zone.width / 2} y={zone.y + zone.height / 2} fontSize={placed.fontSize} textAnchor="middle" dominantBaseline="middle">{placed.text}</text> : null;
        })()}
      </g>)}
      {gates.map((gate) => <g key={gate.id} className="space-minimap__gate" transform={`translate(${gate.point.x} ${gate.point.y})`}>
        <rect x={-labelSize * 0.45} y={-labelSize * 0.45} width={labelSize * 0.9} height={labelSize * 0.9} transform="rotate(45)" />
      </g>)}
      {clusteredPeople.map((cluster) => {
        const leadName = cluster.names[0]?.trim() ?? "";
        const badgeText = cluster.count > 1 ? `+${cluster.count}` : leadName.charAt(0);
        return <g key={cluster.id} className="space-minimap__peer-pin" data-count={cluster.count}
          transform={`translate(${cluster.x} ${cluster.y})`}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => {
            event.stopPropagation();
            moveTo(clampStudioWorldPoint(manifest, spaceMinimapPeerTarget({ x: cluster.x, y: cluster.y }, cluster.id)));
          }}>
          <title>{cluster.names.join(", ")}</title>
          <circle className="space-minimap__peer" r={labelSize * (cluster.count > 1 ? 0.48 : 0.38)} />
          {(full && badgeText) || cluster.count > 1 ? <text className="space-minimap__peer-initial" fontSize={labelSize * 0.42}
            textAnchor="middle" dominantBaseline="central" aria-hidden>{badgeText}</text> : null}
        </g>;
      })}
      {destination ? <g className="space-minimap__destination" transform={`translate(${destination.x} ${destination.y})`}>
        <circle className="space-minimap__destination-ring" r={labelSize * 0.95} />
        <rect className="space-minimap__destination-dot" x={-labelSize * 0.32} y={-labelSize * 0.32}
          width={labelSize * 0.64} height={labelSize * 0.64} transform="rotate(45)" />
      </g> : null}
      <circle className="space-minimap__self-ring" cx={self.x} cy={self.y} r={labelSize * 0.95} />
      <circle className="space-minimap__self" cx={self.x} cy={self.y} r={labelSize * 0.5} />
    </svg>
    {/* 구역 버튼 중심을 구역 중심에 두고 바로 가기 마커는 그 버튼의 오른쪽 위 모서리에 붙인다. 얇은 가로 복도(메인 홀·남쪽 홀)는
        위아래 방 버튼과 부딪히므로 지도 위 오버레이 버튼에서는 빼고 구역 목록에서 선택하도록 남긴다. */}
    {full ? zones.filter((zone) => zone.id !== "hq-main-hall" && zone.id !== "hq-south-hall").map((zone) => {
      const displaySign = zone.width <= manifest.width * 0.3 && zone.shortSign ? zone.shortSign : zone.sign;
      return <div key={zone.id} className="space-minimap__zone-actions"
        style={{
          left: `${((zone.x + zone.width / 2) / manifest.width) * 100}%`,
          top: `${((zone.y + zone.height / 2) / manifest.height) * 100}%`,
          maxWidth: `${Math.max(12, (zone.width / manifest.width) * 100 - 1)}%`,
        } as CSSProperties}>
        <button type="button" className="space-minimap__zone-button"
          data-active={zone.id === currentRoomId || undefined}
          data-role-recommended={highlightRooms.has(zone.id) || undefined}
          style={{ "--space-zone-tone": zone.tone } as CSSProperties}
          title={zone.label}
          onClick={() => moveTo(zone.spawn)}
          aria-label={`${displaySign} · ${bt(`${spaceKoParticle(zone.label, "으로")} 걸어가기`, `Walk to ${zone.label}`)}`}>
          <span aria-hidden>{displaySign}</span>
        </button>
        {jumpTo ? <button type="button" className="space-minimap__zone-jump"
          onClick={() => jumpTo(zone.spawn)}
          aria-label={bt(`${spaceKoParticle(zone.label, "으로")} 바로 가기`, `Quick travel to ${zone.label}`)}
          title={bt("바로 가기", "Quick travel")}>
          <Zap size={12} aria-hidden />
        </button> : null}
      </div>;
    }) : null}
  </div>;

  if (full) {
    return <div className="space-minimap space-minimap--full" data-illustrated={illustrationUrl ? true : undefined} data-space-interactive="true">
      <div className="space-map-toolbar">
        <div className="space-map-toolbar__views" role="group" aria-label={bt("지도 보기 방식", "Map view")}>
          <button type="button" aria-pressed={!listView} onClick={() => setListView(false)}>
            <MapIcon size={16} aria-hidden />{bt("공간 지도", "Floor map")}
          </button>
          <button ref={listToggle} type="button" aria-pressed={listView} onClick={() => setListView(true)}>
            <List size={16} aria-hidden />{bt("목적지 목록", "Destinations")}
          </button>
        </div>
        {currentZone ? <span className="space-map-toolbar__location"><LocateFixed size={15} aria-hidden />
          <span className="sr-only">{bt("현재 위치", "Current location")} </span>{currentZone.label}
        </span> : null}
      </div>
      {walkFeedback ? <section className="space-map-walk-feedback" data-status={walkFeedback.status} aria-label={bt("이동 경로", "Walking route")}>
        <p role="status">{{
          pending: bt("경로를 확인하고 있어요.", "Checking the route."),
          unreachable: bt("이 목적지에는 지금 갈 수 없어요.", "This destination is currently unreachable."),
          "already-there": bt("이미 이 목적지에 있어요.", "You are already at this destination."),
        }[walkFeedback.status]}</p>
        {walkFeedback.status === "already-there" ? null : <div>
          <button type="button" onClick={chooseDestination}>{bt("다른 목적지 고르기", "Choose another destination")}</button>
          <button type="button" aria-disabled={walkFeedback.status === "pending"}
            onClick={() => { if (walkFeedback.status === "unreachable") moveTo(walkFeedback.point); }}>
            {bt("경로 다시 확인", "Check route again")}
          </button>
        </div>}
      </section> : null}
      {listView ? <SpaceMapDestinations key={manifest.id} manifest={manifest} rooms={zones} currentRoomId={currentRoomId}
        recommended={highlightRooms} onMoveTo={moveTo} onJumpTo={jumpTo} searchRef={search} /> : stage}
      {!listView && gates.length ? <div className="space-minimap__gates" role="group" aria-label={bt("다른 장소 게이트", "Gates to other places")}>
        {gates.map((gate) => {
          const armed = armedGateId === gate.id;
          const visibleGateText = `${gate.label}${armed ? bt(" · 한 번 더 눌러 이동", " · tap again to go") : ""}`;
          return <button key={gate.id} type="button" className="space-minimap__gate-chip" data-armed={armed || undefined}
            aria-label={onJumpToPlace
              ? (armed
                ? `${visibleGateText} · ${bt(`${gate.labelKo} 바로 가기 확인`, `Confirm quick travel to ${gate.labelEn}`)}`
                : `${visibleGateText} · ${bt(`${spaceKoParticle(gate.labelKo, "으로")} 바로 가기`, `Quick travel to ${gate.labelEn}`)}`)
              : bt(`${gate.labelKo} 게이트까지 걷기`, `Walk to the ${gate.labelEn} gate`)}
            onClick={() => {
              if (!onJumpToPlace) { moveTo(gate.point); return; }
              if (armed) { cancelWalk(); setArmedGateId(null); onJumpToPlace(gate.placeId); }
              else setArmedGateId(gate.id);
            }}>
            {onJumpToPlace ? <Zap size={12} aria-hidden /> : null}
            {visibleGateText}
          </button>;
        })}
      </div> : null}
      {!listView ? <ul className="space-minimap__legend" aria-label={bt("지도 범례", "Map legend")}>
        <li><span className="space-minimap__legend-self" aria-hidden />{bt("나", "You")}</li>
        <li><span className="space-minimap__legend-peer" aria-hidden />{bt("다른 사람", "Others")}</li>
        <li><span className="space-minimap__legend-destination" aria-hidden />{bt("목적지", "Destination")}</li>
        {zones.some((zone) => highlightRooms.has(zone.id)) ? <li><span className="space-minimap__legend-role" aria-hidden />{bt("내 직군 추천 구역", "Recommended for your role")}</li> : null}
        {gates.length ? <li><span className="space-minimap__legend-gate" aria-hidden />{bt("하위 맵 게이트", "Sub-map gate")}</li> : null}
        {illustrationUrl ? <li><span className="space-minimap__legend-path" aria-hidden />{bt("광장으로 가는 길", "Path to the commons")}</li> : null}
      </ul> : null}
    </div>;
  }
  const toggleTitle = bt("지도", "Map");
  const toggleVisible = currentZone ? `${toggleTitle} ${currentZone.label}` : toggleTitle;
  return <section className="space-minimap" data-expanded={expanded || undefined} data-illustrated={illustrationUrl ? true : undefined} data-space-interactive="true"
    aria-label={bt("미니맵", "Minimap")}>
    <header className="space-minimap__header">
      <button type="button" className="space-minimap__toggle" onClick={onToggleExpanded} aria-expanded={expanded}
        aria-label={`${toggleVisible} · ${expanded ? bt("미니맵 접기", "Collapse minimap") : bt("미니맵 펼치기", "Expand minimap")}`}>
        <MapIcon size={15} aria-hidden />
        <span className="space-minimap__title" aria-hidden>{toggleTitle}</span>
        {currentZone ? <>{" "}<span className="space-minimap__current" aria-hidden>{currentZone.label}</span></> : null}
      </button>
      {onOpenFull && !hideFullButton ? <button type="button" className="space-icon-button" onClick={onOpenFull} data-space-toggle="map"
        aria-label={bt("큰 지도 열기 (M)", "Open the large map (M)")} aria-keyshortcuts="M">
        <Maximize2 size={15} aria-hidden />
      </button> : null}
    </header>
    {expanded ? stage : null}
  </section>;
});
