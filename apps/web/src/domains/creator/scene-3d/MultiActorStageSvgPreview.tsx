/**
 * 다중 캐릭터 3D 스테이지 실시간 평면도(Top-Down) 및 정면 비율·스프링 물리(Front Elevation) SVG 프리뷰.
 */

import type { ReactElement } from "react";

import {
  buildActorAnatomyGuide,
  degToRad,
  type CutLightingSyncResult,
  type MultiActorStageState,
  type SpringChainKind,
  type SpringSimulationResult,
  type StageActor,
} from "./multi-actor-physics-compositor";

export interface MultiActorStageSvgPreviewProps {
  readonly isKo: boolean;
  readonly stage: MultiActorStageState;
  readonly springPhysics: SpringSimulationResult;
  readonly lighting: CutLightingSyncResult;
  readonly anatomyGuideEnabled: boolean;
  readonly onSelectActor: (actorId: string) => void;
}

const VIEW_W = 320;
const VIEW_H = 220;
const TOP_CENTER_X = VIEW_W / 2;
const TOP_CENTER_Y = VIEW_H / 2;
const TOP_SCALE = 76; // 1m -> 76px

const ELEV_CENTER_X = VIEW_W / 2;
const ELEV_FLOOR_Y = 194;
const ELEV_SCALE = 84; // 1m -> 84px

function toTopX(worldX: number): number {
  return Math.round((TOP_CENTER_X + worldX * TOP_SCALE) * 10) / 10;
}

function toTopY(worldZ: number): number {
  return Math.round((TOP_CENTER_Y + worldZ * TOP_SCALE) * 10) / 10;
}

function toElevX(worldX: number): number {
  return Math.round((ELEV_CENTER_X + worldX * ELEV_SCALE) * 10) / 10;
}

function toElevY(worldY: number): number {
  return Math.round((ELEV_FLOOR_Y - worldY * ELEV_SCALE) * 10) / 10;
}

function chainStrokeToken(kind: SpringChainKind): string {
  if (kind === "hair") return "var(--ui-palette-accent)";
  if (kind === "cape") return "var(--ui-palette-accent-2)";
  return "var(--color-good)";
}

function renderElevationActor(
  actor: StageActor,
  isKo: boolean,
  isSelected: boolean,
  anatomyGuideEnabled: boolean,
  shadowOffsetX: number,
  onSelectActor: (actorId: string) => void,
): ReactElement {
  const guide = buildActorAnatomyGuide(actor);
  const cx = toElevX(actor.position[0]);
  const headY = toElevY(guide.headCenterY);
  const headR = Math.max(6, guide.headRadiusM * ELEV_SCALE);
  const neckY = toElevY(guide.clavicleY);
  const shoulderHalf = Math.max(10, guide.shoulderHalfWidthM * ELEV_SCALE);
  const pelvisY = toElevY(guide.pelvisY);
  const pelvisHalf = Math.max(7, guide.pelvisHalfWidthM * ELEV_SCALE);
  const kneeY = toElevY(guide.kneeY);
  const elbowY = toElevY(guide.elbowY);
  const facingSign = actor.yawDeg >= 0 ? 1 : -1;

  const rightArmEndX =
    actor.posture === "reaching"
      ? cx + facingSign * (shoulderHalf + 26)
      : actor.posture === "combat"
        ? cx + facingSign * (shoulderHalf + 18)
        : cx + shoulderHalf + 6;
  const rightArmEndY =
    actor.posture === "reaching"
      ? neckY + 4
      : actor.posture === "combat"
        ? neckY - 8
        : pelvisY + 8;

  const legSpread = actor.posture === "combat" ? 13 : actor.posture === "seated" ? 10 : 7;
  const strokeColor = isSelected ? "var(--ui-palette-accent)" : "var(--ui-palette-fg-2)";
  const fillSoft = isSelected ? "var(--ui-palette-accent-soft)" : "var(--ui-palette-raised)";

  return (
    <g
      key={actor.id}
      data-testid={`elevation-actor-${actor.id}`}
      role="button"
      tabIndex={0}
      aria-label={
        isKo
          ? `${actor.labelKo} (${actor.proportion.headCount.toFixed(1)}등신)`
          : `${actor.labelEn} (${actor.proportion.headCount.toFixed(1)} heads)`
      }
      onClick={() => onSelectActor(actor.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelectActor(actor.id);
        }
      }}
      className="cursor-pointer focus:outline-none"
    >
      {/* 바닥 그림자 */}
      <ellipse
        cx={cx + shadowOffsetX}
        cy={ELEV_FLOOR_Y + 2}
        rx={shoulderHalf * 1.05}
        ry={4.5}
        fill="var(--ui-palette-line-strong)"
        opacity={0.28}
      />
      {/* 몸통 실루엣 */}
      <polygon
        points={`${cx - shoulderHalf},${neckY} ${cx + shoulderHalf},${neckY} ${cx + pelvisHalf},${pelvisY} ${cx - pelvisHalf},${pelvisY}`}
        fill={fillSoft}
        stroke={strokeColor}
        strokeWidth={isSelected ? 2 : 1.4}
        strokeLinejoin="round"
      />
      {/* 머리 */}
      <ellipse
        cx={cx}
        cy={headY}
        rx={headR * 0.86}
        ry={headR}
        fill={fillSoft}
        stroke={strokeColor}
        strokeWidth={isSelected ? 2 : 1.4}
      />
      {/* 양팔 */}
      <polyline
        points={`${cx - shoulderHalf},${neckY + 2} ${cx - shoulderHalf - 5},${elbowY} ${cx - shoulderHalf - 3},${pelvisY + 10}`}
        fill="none"
        stroke={strokeColor}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={`${cx + shoulderHalf},${neckY + 2} ${cx + (rightArmEndX - cx) * 0.55},${(neckY + rightArmEndY) * 0.5} ${rightArmEndX},${rightArmEndY}`}
        fill="none"
        stroke={strokeColor}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* 양다리 (Y=0 바닥 접지) */}
      <polyline
        points={`${cx - pelvisHalf * 0.65},${pelvisY} ${cx - legSpread},${kneeY} ${cx - legSpread},${ELEV_FLOOR_Y}`}
        fill="none"
        stroke={strokeColor}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <polyline
        points={`${cx + pelvisHalf * 0.65},${pelvisY} ${cx + legSpread},${kneeY} ${cx + legSpread},${ELEV_FLOOR_Y}`}
        fill="none"
        stroke={strokeColor}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {anatomyGuideEnabled ? (
        <g data-testid={`anatomy-guide-overlay-${actor.id}`} opacity={0.9}>
          <line
            x1={cx}
            y1={headY - headR}
            x2={cx}
            y2={pelvisY + 6}
            stroke="var(--color-cool)"
            strokeWidth={1.1}
            strokeDasharray="3 2"
          />
          <line
            x1={cx - shoulderHalf}
            y1={neckY}
            x2={cx + shoulderHalf}
            y2={neckY}
            stroke="var(--color-cool)"
            strokeWidth={1.6}
          />
          <ellipse
            cx={cx}
            cy={(toElevY(guide.ribcageTopY) + toElevY(guide.ribcageBottomY)) * 0.5}
            rx={shoulderHalf * 0.72}
            ry={Math.max(6, (toElevY(guide.ribcageBottomY) - toElevY(guide.ribcageTopY)) * 0.5)}
            fill="none"
            stroke="var(--color-cool)"
            strokeWidth={1.1}
          />
          {[
            [cx - shoulderHalf, neckY],
            [cx + shoulderHalf, neckY],
            [cx - pelvisHalf * 0.65, pelvisY],
            [cx + pelvisHalf * 0.65, pelvisY],
            [cx - legSpread, kneeY],
            [cx + legSpread, kneeY],
          ].map(([jx, jy], idx) => (
            <circle
              key={idx}
              cx={jx}
              cy={jy}
              r={2.4}
              fill="var(--ui-palette-card)"
              stroke="var(--color-cool)"
              strokeWidth={1.3}
            />
          ))}
        </g>
      ) : null}

      <text
        x={cx}
        y={ELEV_FLOOR_Y + 15}
        textAnchor="middle"
        fontSize={10}
        fill={isSelected ? "var(--ui-palette-accent)" : "var(--ui-palette-fg-2)"}
        fontWeight={isSelected ? 700 : 500}
      >
        {isKo ? actor.labelKo : actor.labelEn}
      </text>
    </g>
  );
}

export function MultiActorStageSvgPreview({
  isKo,
  stage,
  springPhysics,
  lighting,
  anatomyGuideEnabled,
  onSelectActor,
}: MultiActorStageSvgPreviewProps): ReactElement {
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const selectedActor =
    stage.actors.find((actor) => actor.id === stage.selectedActorId) ?? stage.actors[0];
  const keyLight = lighting.lights[0];
  const fillLight = lighting.lights[1];
  const rimLight = lighting.lights[2];

  const windRad = degToRad(springPhysics.params.windAngleDeg);
  const windArrowLen = 10 + (springPhysics.params.windSpeedMs / 18) * 18;
  const windOriginX = 34;
  const windOriginY = 34;
  const windTipX = roundCoord(windOriginX + Math.cos(windRad) * windArrowLen);
  const windTipY = roundCoord(windOriginY + Math.sin(windRad) * windArrowLen);

  const centroidTopX = toTopX(lighting.stageCentroid[0]);
  const centroidTopY = toTopY(lighting.stageCentroid[2]);

  const lightNodePoint = (azimuthDeg: number, radiusPx: number): readonly [number, number] => {
    const rad = degToRad(azimuthDeg);
    return [
      roundCoord(centroidTopX + Math.sin(rad) * radiusPx),
      roundCoord(centroidTopY + Math.cos(rad) * radiusPx),
    ];
  };

  const [keyTopX, keyTopY] = lightNodePoint(keyLight.azimuthDeg, 88);
  const [fillTopX, fillTopY] = lightNodePoint(fillLight.azimuthDeg, 78);
  const [rimTopX, rimTopY] = lightNodePoint(rimLight.azimuthDeg, 84);

  const shadowOffsetX = Math.round(
    Math.sin(degToRad(lighting.actorSync[0]?.shadowAzimuthDeg ?? -140)) *
      Math.min(18, (lighting.actorSync[0]?.shadowLengthRatio ?? 1) * 10),
  );

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {/* 1. 평면 배치도 (Top-Down) */}
      <figure className="flex flex-col gap-1.5 rounded-xl border border-line bg-panel p-2.5">
        <figcaption className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>{pickLang("평면 스테이지 배치도 (XZ · m)", "Top-Down Stage Plan (XZ · m)")}</span>
          <span className="font-mono text-xs tabular-nums text-fg-3">
            {pickLang(
              `바람 ${springPhysics.params.windSpeedMs.toFixed(1)}m/s`,
              `Wind ${springPhysics.params.windSpeedMs.toFixed(1)}m/s`,
            )}
          </span>
        </figcaption>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={pickLang(
            "다중 캐릭터 평면 배치도, 소품 경계, 3점 조명 방향 및 바람 벡터",
            "Top-down multi-actor stage layout, prop bounds, 3-point light rays, and wind vector",
          )}
          data-testid="multi-actor-topdown-svg"
          className="h-auto w-full rounded-lg border border-line bg-card"
        >
          {/* 1m 간격 기준 그리드 */}
          {[-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((m) => (
            <line
              key={`vx-${m}`}
              x1={toTopX(m)}
              y1={8}
              x2={toTopX(m)}
              y2={VIEW_H - 8}
              stroke="var(--ui-palette-line)"
              strokeWidth={m === 0 ? 1.1 : 0.6}
              strokeDasharray={m === 0 ? undefined : "2 3"}
              opacity={m === 0 ? 0.65 : 0.45}
            />
          ))}
          {[-1, -0.5, 0, 0.5, 1].map((m) => (
            <line
              key={`vz-${m}`}
              x1={8}
              y1={toTopY(m)}
              x2={VIEW_W - 8}
              y2={toTopY(m)}
              stroke="var(--ui-palette-line)"
              strokeWidth={m === 0 ? 1.1 : 0.6}
              strokeDasharray={m === 0 ? undefined : "2 3"}
              opacity={m === 0 ? 0.65 : 0.45}
            />
          ))}

          {/* 3점 조명 방향 레이 */}
          <line
            data-testid="light-ray-key"
            x1={keyTopX}
            y1={keyTopY}
            x2={centroidTopX}
            y2={centroidTopY}
            stroke="var(--color-warn)"
            strokeWidth={2}
            opacity={0.85}
          />
          <circle cx={keyTopX} cy={keyTopY} r={6} fill="var(--color-warn)" />
          <text x={keyTopX} y={keyTopY + 3.5} textAnchor="middle" fontSize={9} fill="var(--ui-palette-card)" fontWeight={700}>
            K
          </text>

          <line
            data-testid="light-ray-fill"
            x1={fillTopX}
            y1={fillTopY}
            x2={centroidTopX}
            y2={centroidTopY}
            stroke="var(--color-cool)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            opacity={0.75}
          />
          <circle cx={fillTopX} cy={fillTopY} r={5} fill="var(--color-cool)" />

          <line
            data-testid="light-ray-rim"
            x1={rimTopX}
            y1={rimTopY}
            x2={centroidTopX}
            y2={centroidTopY}
            stroke="var(--ui-palette-accent)"
            strokeWidth={1.5}
            strokeDasharray="2 3"
            opacity={0.75}
          />
          <circle cx={rimTopX} cy={rimTopY} r={5} fill="var(--ui-palette-accent)" />

          {/* 바람 벡터 나침반 */}
          <g data-testid="wind-vector-indicator">
            <circle cx={windOriginX} cy={windOriginY} r={22} fill="var(--ui-palette-panel)" stroke="var(--ui-palette-line)" strokeWidth={1} />
            <line
              x1={windOriginX}
              y1={windOriginY}
              x2={windTipX}
              y2={windTipY}
              stroke="var(--ui-palette-accent)"
              strokeWidth={2.2}
              strokeLinecap="round"
            />
            <circle cx={windTipX} cy={windTipY} r={2.8} fill="var(--ui-palette-accent)" />
          </g>

          {/* 3D 소품 AABB 풋프린트 */}
          {stage.props.map((prop) => {
            const x = toTopX(prop.position[0] - prop.halfExtents[0]);
            const y = toTopY(prop.position[2] - prop.halfExtents[2]);
            const w = Math.max(8, prop.halfExtents[0] * 2 * TOP_SCALE);
            const h = Math.max(8, prop.halfExtents[2] * 2 * TOP_SCALE);
            return (
              <g key={prop.id} data-testid={`stage-prop-box-${prop.id}`}>
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx={prop.catalogId === "cafe-round-table" ? w * 0.5 : 3}
                  fill="var(--ui-palette-raised)"
                  stroke="var(--color-good)"
                  strokeWidth={1.5}
                  strokeDasharray={prop.snapSlot === "floorSnap" ? undefined : "3 2"}
                />
              </g>
            );
          })}

          {/* 다중 캐릭터 평면 풋프린트 */}
          {stage.actors.map((actor) => {
            const cx = toTopX(actor.position[0]);
            const cy = toTopY(actor.position[2]);
            const rx = Math.max(12, actor.halfExtents[0] * TOP_SCALE);
            const ry = Math.max(9, actor.halfExtents[2] * TOP_SCALE);
            const isSelected = actor.id === stage.selectedActorId;
            const yawRad = degToRad(actor.yawDeg);
            const noseX = cx + Math.sin(yawRad) * (rx + 7);
            const noseY = cy + Math.cos(yawRad) * (ry + 7);
            return (
              <g
                key={actor.id}
                data-testid={`topdown-actor-${actor.id}`}
                role="button"
                tabIndex={0}
                aria-label={isKo ? actor.labelKo : actor.labelEn}
                onClick={() => onSelectActor(actor.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectActor(actor.id);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  transform={`rotate(${-actor.yawDeg} ${cx} ${cy})`}
                  fill={isSelected ? "var(--ui-palette-accent-soft)" : "var(--ui-palette-raised)"}
                  stroke={isSelected ? "var(--ui-palette-accent)" : "var(--ui-palette-fg-2)"}
                  strokeWidth={isSelected ? 2.2 : 1.4}
                />
                <line x1={cx} y1={cy} x2={noseX} y2={noseY} stroke="var(--ui-palette-accent)" strokeWidth={1.8} strokeLinecap="round" />
                <circle cx={cx} cy={cy} r={4.5} fill={isSelected ? "var(--ui-palette-accent)" : "var(--ui-palette-fg-2)"} />
                <text x={cx} y={cy - ry - 5} textAnchor="middle" fontSize={10} fill="var(--ui-palette-fg)" fontWeight={600}>
                  {isKo ? actor.labelKo : actor.labelEn}
                </text>
              </g>
            );
          })}
        </svg>
      </figure>

      {/* 2. 정면 비율 · 스프링 물리 프리뷰 (Front Elevation) */}
      <figure className="flex flex-col gap-1.5 rounded-xl border border-line bg-panel p-2.5">
        <figcaption className="flex items-center justify-between gap-2 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>{pickLang("정면 비율 · 스프링 물리 (XY)", "Front Elevation & Spring Physics (XY)")}</span>
          <span className="font-mono text-xs tabular-nums text-fg-3">
            {`${lighting.lights[0].kelvin}K · ${lighting.lights[0].elevationDeg}°`}
          </span>
        </figcaption>
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={pickLang(
            "캐릭터 등신 비율, 해부학 가이드 및 머리카락·망토·스커트 스프링 물리 시뮬레이션",
            "Actor proportions, anatomical guide, and hair/cape/skirt spring physics curves",
          )}
          data-testid="multi-actor-elevation-svg"
          className="h-auto w-full rounded-lg border border-line bg-card"
        >
          {/* 높이 기준선 */}
          {[0.5, 1.0, 1.5, 2.0].map((m) => (
            <g key={`hy-${m}`}>
              <line
                x1={26}
                y1={toElevY(m)}
                x2={VIEW_W - 8}
                y2={toElevY(m)}
                stroke="var(--ui-palette-line)"
                strokeWidth={0.6}
                strokeDasharray="2 3"
                opacity={0.5}
              />
              <text x={4} y={toElevY(m) + 3} fontSize={9} fill="var(--ui-palette-fg-3)">
                {`${m.toFixed(1)}m`}
              </text>
            </g>
          ))}
          {/* 바닥선 Y = 0 */}
          <line x1={8} y1={ELEV_FLOOR_Y} x2={VIEW_W - 8} y2={ELEV_FLOOR_Y} stroke="var(--ui-palette-line-strong)" strokeWidth={1.4} />

          {/* 정면 3D 소품 */}
          {stage.props.map((prop) => {
            const x = toElevX(prop.position[0] - prop.halfExtents[0]);
            const topY = toElevY(prop.position[1] + prop.halfExtents[1] * 2);
            const w = Math.max(7, prop.halfExtents[0] * 2 * ELEV_SCALE);
            const h = Math.max(7, prop.halfExtents[1] * 2 * ELEV_SCALE);
            return (
              <rect
                key={`ep-${prop.id}`}
                x={x}
                y={topY}
                width={w}
                height={h}
                rx={2}
                fill="var(--ui-palette-raised)"
                stroke="var(--color-good)"
                strokeWidth={1.4}
              />
            );
          })}

          {/* 다중 캐릭터 정면 실루엣 + 해부학 가이드 */}
          {stage.actors.map((actor) =>
            renderElevationActor(
              actor,
              isKo,
              actor.id === stage.selectedActorId,
              anatomyGuideEnabled,
              shadowOffsetX,
              onSelectActor,
            ),
          )}

          {/* 선택 캐릭터 몸통 캡슐 충돌 경계 */}
          {selectedActor ? (
            <rect
              data-testid="spring-torso-capsule"
              x={toElevX(selectedActor.torsoCapsule.centerTop[0] - selectedActor.torsoCapsule.radiusM)}
              y={toElevY(selectedActor.torsoCapsule.centerTop[1])}
              width={selectedActor.torsoCapsule.radiusM * 2 * ELEV_SCALE}
              height={Math.max(
                14,
                (selectedActor.torsoCapsule.centerTop[1] - selectedActor.torsoCapsule.centerBottom[1]) * ELEV_SCALE,
              )}
              rx={selectedActor.torsoCapsule.radiusM * ELEV_SCALE}
              fill="none"
              stroke="var(--ui-palette-line-strong)"
              strokeWidth={1}
              strokeDasharray="2 2"
              opacity={0.55}
            />
          ) : null}

          {/* Verlet 스프링 머리카락 · 망토 · 스커트 체인 */}
          {springPhysics.chains.map((chain) => {
            const pts = chain.nodes.map((node) => `${toElevX(node.x)},${toElevY(node.y)}`).join(" ");
            const stroke = chainStrokeToken(chain.kind);
            return (
              <g
                key={chain.id}
                data-testid={`spring-chain-${chain.kind}`}
                data-tip-displacement={String(chain.tipDisplacementM)}
              >
                <polyline
                  points={pts}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={2.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {chain.nodes.map((node) => (
                  <circle
                    key={node.index}
                    cx={toElevX(node.x)}
                    cy={toElevY(node.y)}
                    r={node.index === 0 ? 3 : 2.1}
                    fill={node.index === 0 ? "var(--ui-palette-card)" : stroke}
                    stroke={stroke}
                    strokeWidth={1.1}
                  />
                ))}
              </g>
            );
          })}
        </svg>
      </figure>
    </div>
  );
}

function roundCoord(value: number): number {
  return Math.round(value * 10) / 10;
}
