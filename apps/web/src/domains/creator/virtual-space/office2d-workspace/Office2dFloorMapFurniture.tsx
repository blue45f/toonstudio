import { useMemo } from "react";

import type { Office2dPrivateRoomZone, Office2dPushableProp, Office2dPushablePropKind, Office2dWallAabb } from "./office2d-physics-and-audio-engine";
import { OFFICE2D_FLOOR_SVG_PALETTE as P } from "./office2d-floor-map-palette";
import { STUDIO_SPACE_ART_V16_URLS, useOptionalAssetAvailable } from "./studio-crew-portrait-catalog";
import { Office2dAvatarSvg } from "./Office2dAvatarSvg";
import {
  buildOffice2dRenderQueue,
  OFFICE2D_AVATAR_POSES,
  snapToDevicePixel,
  type Office2dAvatarLook,
  type Office2dAvatarPoseState,
} from "./office2d-avatar-sprite-system";
import { DEFAULT_OFFICE2D_FLOOR_ZONES, OFFICE2D_FLOOR_MATERIAL_SPECS } from "./office2d-footstep-foley";
import type { Office2dTeammateDesk } from "./office2d-work-zones-and-hud";

/**
 * 2D 실무 협업 스튜디오 플로어 맵의 건축적 레이어·가구·인테리어 SVG 요소 모음.
 * 단순 파스텔 박스나 검은 원 플레이스홀더 대신 목재 슬랫, 스튜디오 책상, 라운지 소파, 에스프레소 바를 그린다.
 */
function Office2dFloorSvgDefs() {
  return (
    <defs>
      <linearGradient id="office2d-wood-atelier" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={P.woodLight} />
        <stop offset="55%" stopColor={P.woodMid} />
        <stop offset="100%" stopColor={P.woodDeep} />
      </linearGradient>
      <linearGradient id="office2d-quiet-carpet" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor={P.carpetTop} />
        <stop offset="100%" stopColor={P.carpetBottom} />
      </linearGradient>
      <linearGradient id="office2d-studio-tile" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={P.tileTop} />
        <stop offset="100%" stopColor={P.tileBottom} />
      </linearGradient>
      <linearGradient id="office2d-terrace-grass" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={P.grassTop} />
        <stop offset="100%" stopColor={P.grassBottom} />
      </linearGradient>
      <linearGradient id="office2d-desk-oak" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor={P.oakTop} />
        <stop offset="100%" stopColor={P.oakBottom} />
      </linearGradient>
      <pattern id="office2d-acoustic-slats" width="8" height="8" patternUnits="userSpaceOnUse">
        <rect width="8" height="8" fill={P.slatBg} />
        <rect x="0" y="0" width="3" height="8" fill={P.slatRib} />
      </pattern>
      <filter id="office2d-soft-elevation" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor={P.elevationShadow} />
      </filter>
    </defs>
  );
}

function Office2dFloorZoneBackdropLayer({
  privateRooms,
  teammates,
  spotlightSharing,
  spotlightCutLabel,
}: {
  readonly privateRooms: readonly Office2dPrivateRoomZone[];
  readonly teammates: readonly Office2dTeammateDesk[];
  readonly spotlightSharing: boolean;
  readonly spotlightCutLabel: string;
}) {
  const meetingBackdropReady = useOptionalAssetAvailable(STUDIO_SPACE_ART_V16_URLS.soundproofMeeting);

  return (
    <g aria-hidden="true">
      {/* 중앙 제작 존(콘티·선화·채색·식자) 스튜디오 작업 책상 및 타블렛 모니터 실루엣 */}
      {teammates.filter((mate) => !mate.privateRoomId).map((mate) => (
        <g key={`desk-${mate.memberId}`} transform={`translate(${mate.x} ${mate.y - 24})`} filter="url(#office2d-soft-elevation)">
          <rect x="-26" y="-12" width="52" height="22" rx="5" fill="url(#office2d-desk-oak)" stroke={P.deskStroke} strokeWidth="1" />
          {/* 액정 타블렛 + 스타일러스 */}
          <rect x="-15" y="-9" width="30" height="14" rx="2.5" fill={P.tabletBezelFill} stroke={P.tabletBezelStroke} strokeWidth="0.9" />
          <rect x="-13" y="-7.2" width="26" height="10.4" rx="1.6" fill={P.tabletScreenFill} />
          <line x1="-10" y1="-3" x2="7" y2="-3" stroke={P.tabletInkStroke} strokeWidth="1.4" strokeLinecap="round" />
          <line x1="-10" y1="0.5" x2="2" y2="0.5" stroke={P.tabletGuideStroke} strokeWidth="1.2" strokeLinecap="round" />
          {/* 작은 작업 스탠드 램프 & 머그컵 */}
          <circle cx="20" cy="-6" r="3" fill={P.lampFill} stroke={P.lampStroke} strokeWidth="0.8" />
          <circle cx="-20" cy="-6" r="2.8" fill={P.mugFill} />
        </g>
      ))}

      {/* 좌하단 라운지 소파 & 에스프레소 바 존 */}
      <g transform="translate(88 282)" filter="url(#office2d-soft-elevation)">
        <rect x="-48" y="-16" width="96" height="34" rx="10" fill={P.sofaBodyFill} stroke={P.sofaBodyStroke} strokeWidth="1.1" />
        <rect x="-42" y="-10" width="28" height="20" rx="5" fill={P.cushionLight} />
        <rect x="-10" y="-10" width="28" height="20" rx="5" fill={P.cushionLight} />
        <rect x="22" y="-10" width="20" height="20" rx="5" fill={P.cushionWarm} />
        {/* 커피 테이블 */}
        <ellipse cx="0" cy="30" rx="28" ry="11" fill="url(#office2d-desk-oak)" stroke={P.deskStroke} strokeWidth="1" />
      </g>

      {/* 우하단 에스프레소 & 플랜터 아일랜드 */}
      <g transform="translate(612 288)" filter="url(#office2d-soft-elevation)">
        <rect x="-54" y="-18" width="108" height="32" rx="7" fill="url(#office2d-desk-oak)" stroke={P.espressoStroke} strokeWidth="1.1" />
        <rect x="-42" y="-12" width="24" height="18" rx="3" fill={P.espressoMachineFill} />
        <circle cx="-30" cy="-3" r="4" fill={P.espressoAccent} />
        <circle cx="8" cy="-2" r="4.5" fill={P.cupFill} stroke={P.cupStroke} strokeWidth="0.9" />
        <circle cx="24" cy="-2" r="4.5" fill={P.cupFill} stroke={P.cupStroke} strokeWidth="0.9" />
      </g>

      {/* 보태니컬 화분 악센트 */}
      {[
        { x: 46, y: 184 },
        { x: 432, y: 312 },
        { x: 682, y: 204 },
      ].map((plant, idx) => (
        <g key={`plant-${idx}`} transform={`translate(${plant.x} ${plant.y})`}>
          <circle r="11" fill={P.potFill} stroke={P.potStroke} strokeWidth="1" />
          <ellipse cx="-4" cy="-3" rx="6" ry="3.5" transform="rotate(-24 -4 -3)" fill={P.leafLeft} />
          <ellipse cx="4" cy="-3" rx="6" ry="3.5" transform="rotate(24 4 -3)" fill={P.leafRight} />
          <ellipse cx="0" cy="4" rx="5.5" ry="3.5" fill={P.leafFront} />
        </g>
      ))}

      {/* 방음 회의실 레이어: 고해상도 일러스트 슬롯(가용 시) + 어쿠스틱 우드 슬랫·회의 테이블 */}
      {privateRooms.map((room) => {
        const w = room.maxX - room.minX;
        const h = room.maxY - room.minY;
        const cx = room.minX + w / 2;
        const cy = room.minY + h / 2;
        const clipId = `meeting-clip-${room.id}`;
        return (
          <g key={`interior-${room.id}`}>
            <defs>
              <clipPath id={clipId}>
                <rect x={room.minX} y={room.minY} width={w} height={h} rx={10} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`}>
              <rect x={room.minX} y={room.minY} width={w} height={h} fill="url(#office2d-acoustic-slats)" />
              {meetingBackdropReady ? (
                <image
                  href={STUDIO_SPACE_ART_V16_URLS.soundproofMeeting}
                  x={room.minX}
                  y={room.minY}
                  width={w}
                  height={h}
                  preserveAspectRatio="xMidYMid slice"
                  opacity="0.34"
                />
              ) : null}
              {/* 목재 방음 테이블 & 리뷰 모니터 */}
              <ellipse
                cx={cx}
                cy={cy - 4}
                rx={Math.min(72, w * 0.34)}
                ry={Math.min(28, h * 0.22)}
                fill="url(#office2d-desk-oak)"
                stroke={P.meetingTableStroke}
                strokeWidth="1.2"
                filter="url(#office2d-soft-elevation)"
              />
              <rect
                x={cx - 34}
                y={room.minY + 10}
                width="68"
                height="12"
                rx="3"
                fill={spotlightSharing ? P.spotlightActiveFill : P.spotlightIdleFill}
              />
              {spotlightSharing ? (
                <text x={cx} y={room.minY + 19} textAnchor="middle" fontSize="7.5" fontWeight="700" fill={P.spotlightTextFill}>
                  공유: {spotlightCutLabel.slice(0, 12)}
                </text>
              ) : null}
            </g>
          </g>
        );
      })}
    </g>
  );
}

/**
 * 2D 소품 렌더링: 테스트 호환 반경 <circle r={radius}> 을 베이스 매트로 두고 내부에 정교한 벡터 가구 아이콘을 올린다.
 */
function Office2dFloorPropVector({
  id,
  radius,
  labelKo,
}: {
  readonly id: string;
  readonly radius: number;
  readonly labelKo: string;
}) {
  const kind: Office2dPushablePropKind = id.includes("whiteboard")
    ? "mobile-whiteboard"
    : id.includes("trophy")
      ? "deadline-trophy"
      : id.includes("cushion")
        ? "lounge-cushion"
        : "swivel-chair";

  return (
    <g filter="url(#office2d-soft-elevation)">
      {/* 테스트 계약용 실반경 매트 (<circle r={radius}>) — 검은 점이 아닌 따뜻한 린넨 라운드 매트 */}
      <circle
        r={radius}
        fill={P.propMatFill}
        stroke={P.propMatStroke}
        strokeWidth="1.2"
      />
      {kind === "swivel-chair" ? (
        <g aria-hidden="true">
          <rect x="-8" y="-9" width="16" height="12" rx="4.5" fill={P.chairFill} stroke={P.chairStroke} strokeWidth="1.1" />
          <rect x="-6.5" y="-11" width="13" height="4.5" rx="2.2" fill={P.chairBackFill} />
          <line x1="-7" y1="6" x2="7" y2="6" stroke={P.chairBaseStroke} strokeWidth="1.4" strokeLinecap="round" />
        </g>
      ) : kind === "mobile-whiteboard" ? (
        <g aria-hidden="true">
          <rect x="-12" y="-10" width="24" height="16" rx="2.8" fill={P.boardFill} stroke={P.boardStroke} strokeWidth="1.3" />
          <line x1="-8" y1="-5" x2="6" y2="-5" stroke={P.boardRedMarker} strokeWidth="1.5" strokeLinecap="round" />
          <line x1="-8" y1="-1" x2="9" y2="-1" stroke={P.boardGreenMarker} strokeWidth="1.4" strokeLinecap="round" />
          <rect x="-5" y="2" width="10" height="3" rx="1" fill={P.boardTrayFill} />
        </g>
      ) : kind === "deadline-trophy" ? (
        <g aria-hidden="true">
          <path d="M -5 -7 L 5 -7 L 3.8 1 C 3.4 3 1.8 4 0 4 C -1.8 4 -3.4 3 -3.8 1 Z" fill={P.trophyFill} stroke={P.trophyStroke} strokeWidth="1.1" />
          <rect x="-3.5" y="4" width="7" height="3.2" rx="1" fill={P.trophyBaseFill} />
        </g>
      ) : (
        <g aria-hidden="true">
          <ellipse cx="0" cy="0" rx={Math.max(8, radius - 3)} ry={Math.max(6, radius - 5)} fill={P.pillowFill} stroke={P.pillowStroke} strokeWidth="1.1" />
          <circle cx="0" cy="0" r="2.2" fill={P.pillowButtonFill} />
        </g>
      )}
      <text
        y={radius + 11}
        textAnchor="middle"
        fontSize="8.8"
        fontWeight="600"
        fill={P.propLabelFill}
        stroke={P.propLabelHaloStroke}
        strokeWidth="2.4"
        style={{ paintOrder: "stroke" }}
      >
        {labelKo}
      </text>
    </g>
  );
}

const FLOOR_ZONE_FILLS: Readonly<Record<string, string>> = Object.freeze({
  "wood-atelier": "url(#office2d-wood-atelier)",
  "quiet-carpet": "url(#office2d-quiet-carpet)",
  "studio-tile": "url(#office2d-studio-tile)",
  "terrace-grass": "url(#office2d-terrace-grass)",
});

export function Office2dProFloorMapSvg({
  dpr,
  reducedMotion,
  privateRooms,
  walls,
  propsList,
  teammates,
  selfPoint,
  selfLook,
  selfPoseState,
  activePoseLabelKo,
  spotlightSharing,
  spotlightCutLabel,
  onSelectTeammate,
}: {
  readonly dpr: number;
  readonly reducedMotion: boolean;
  readonly privateRooms: readonly Office2dPrivateRoomZone[];
  readonly walls: readonly Office2dWallAabb[];
  readonly propsList: readonly Office2dPushableProp[];
  readonly teammates: readonly Office2dTeammateDesk[];
  readonly selfPoint: { readonly x: number; readonly y: number };
  readonly selfLook: Office2dAvatarLook;
  readonly selfPoseState: Office2dAvatarPoseState;
  readonly activePoseLabelKo: string;
  readonly spotlightSharing: boolean;
  readonly spotlightCutLabel: string;
  readonly onSelectTeammate: (memberId: string) => void;
}) {
  const poseLabel = OFFICE2D_AVATAR_POSES.find((p) => p.id === selfPoseState.pose)?.labelKo ?? activePoseLabelKo;
  const renderQueue = useMemo(() => {
    const items = [
      ...propsList.map((prop) => ({
        id: prop.id,
        kind: "prop" as const,
        x: prop.x,
        y: prop.y,
        radius: prop.radius,
        footY: prop.y + prop.radius,
        labelKo: prop.labelKo,
      })),
      ...teammates.map((mate) => ({
        id: mate.memberId,
        kind: "avatar" as const,
        x: mate.x,
        y: mate.y,
        footY: mate.y + 14,
        labelKo: mate.displayNameKo,
        teammate: mate,
      })),
      {
        id: "self",
        kind: "avatar" as const,
        x: selfPoint.x,
        y: selfPoint.y,
        footY: selfPoint.y + 14,
        labelKo: "나",
        isSelf: true as const,
      },
    ];
    return buildOffice2dRenderQueue(items, dpr);
  }, [dpr, propsList, selfPoint.x, selfPoint.y, teammates]);

  return (
    <svg viewBox="0 0 720 360" role="img" aria-label="2D 실무 협업 스튜디오 플로어 맵" data-testid="office2d-pro-floor-svg" className="aspect-[2/1] h-auto w-full select-none rounded-lg bg-panel">
      <Office2dFloorSvgDefs />
      {DEFAULT_OFFICE2D_FLOOR_ZONES.slice().reverse().map((zone) => (
        <g key={zone.id}>
          <rect x={zone.minX} y={zone.minY} width={zone.maxX - zone.minX} height={zone.maxY - zone.minY} rx={10} fill={FLOOR_ZONE_FILLS[zone.material] ?? "url(#office2d-wood-atelier)"} stroke={P.zoneOutlineStroke} strokeWidth="1" />
          <text x={zone.minX + 10} y={zone.minY + 18} fontSize="10" fontWeight="600" fill={P.zoneLabelFill}>
            {OFFICE2D_FLOOR_MATERIAL_SPECS[zone.material].labelKo}
          </text>
        </g>
      ))}

      <Office2dFloorZoneBackdropLayer
        privateRooms={privateRooms}
        teammates={teammates}
        spotlightSharing={spotlightSharing}
        spotlightCutLabel={spotlightCutLabel}
      />

      {privateRooms.map((room) => (
        <g key={room.id}>
          <rect x={room.minX} y={room.minY} width={room.maxX - room.minX} height={room.maxY - room.minY} rx={10} fill="none" stroke={P.privateRoomStroke} strokeWidth="2" />
          <text x={room.minX + 10} y={room.maxY - 10} fontSize="10" fontWeight="700" fill={P.privateRoomLabelFill}>
            {room.labelKo} (외부 방음 0%)
          </text>
        </g>
      ))}

      {walls.map((wall) => (
        <rect key={wall.id} x={snapToDevicePixel(wall.minX, dpr)} y={snapToDevicePixel(wall.minY, dpr)} width={Math.max(4, wall.maxX - wall.minX)} height={Math.max(4, wall.maxY - wall.minY)} rx={4} fill={P.wallFill} />
      ))}

      {renderQueue.map((item) => {
        if (item.kind === "prop") {
          return (
            <g key={item.id} transform={`translate(${item.snappedX} ${item.snappedY})`} data-testid={`office2d-pro-prop-${item.id}`}>
              <Office2dFloorPropVector id={item.id} radius={item.radius} labelKo={item.labelKo} />
            </g>
          );
        }
        if ("isSelf" in item) {
          return (
            <g key="self" transform={`translate(${item.snappedX} ${item.snappedY})`} data-testid="office2d-pro-self-avatar">
              <circle r="20" fill="none" stroke="var(--color-accent)" strokeWidth="1.6" strokeDasharray="4 3" />
              <g transform="translate(-20 -28)">
                <Office2dAvatarSvg look={selfLook} pose={selfPoseState.pose} expression={selfPoseState.expression} frameIndex={selfPoseState.frameIndex} reducedMotion={reducedMotion} sizePx={40} />
              </g>
              <text y="24" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--color-accent)">나 ({poseLabel})</text>
            </g>
          );
        }
        const mate = item.teammate;
        return (
          <g key={mate.memberId} transform={`translate(${item.snappedX} ${item.snappedY})`} data-testid={`office2d-pro-mate-${mate.memberId}`} onClick={() => onSelectTeammate(mate.memberId)} className="cursor-pointer">
            <g transform="translate(-19 -26)">
              <Office2dAvatarSvg look={mate.look} pose={mate.pose} expression={mate.expression} reducedMotion={reducedMotion} sizePx={38} />
            </g>
            <text y="22" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--color-fg)">{mate.displayNameKo} · {mate.progressPercent}%</text>
          </g>
        );
      })}
    </svg>
  );
}
