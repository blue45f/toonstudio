/**
 * 3D 카메라 회전·화각 변화에 따른 선화/말풍선 앵커 실시간 재투영 엔진과
 * 60컷 6역(01 기획·콘티 ~ 06 권리·출고) 지하철 노선도 병목 레이더 · 광장 워프 링크 생성기.
 */

export interface LinkedCameraSpec {
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly fovDeg: number;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
}

export interface LinkedInkAnchorInput {
  readonly id: string;
  readonly kind: "stroke" | "bubble" | "pin";
  readonly screenX: number;
  readonly screenY: number;
  readonly depthZ: number;
  readonly labelKo?: string;
}

export interface ReprojectedInkAnchor {
  readonly id: string;
  readonly kind: "stroke" | "bubble" | "pin";
  readonly labelKo: string;
  readonly screenX: number;
  readonly screenY: number;
  readonly depthZ: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly driftPx: number;
  readonly scaleFactor: number;
  readonly visible: boolean;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function rotateViewToWorld(
  vx: number,
  vy: number,
  vz: number,
  yawRad: number,
  pitchRad: number,
): readonly [number, number, number] {
  // pitch around X, then yaw around Y
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const y1 = vy * cp - vz * sp;
  const z1 = vy * sp + vz * cp;

  const cy = Math.cos(yawRad);
  const sy = Math.sin(yawRad);
  const x2 = vx * cy + z1 * sy;
  const z2 = -vx * sy + z1 * cy;
  return [x2, y1, z2];
}

function rotateWorldToView(
  wx: number,
  wy: number,
  wz: number,
  yawRad: number,
  pitchRad: number,
): readonly [number, number, number] {
  const cy = Math.cos(-yawRad);
  const sy = Math.sin(-yawRad);
  const x1 = wx * cy + wz * sy;
  const z1 = -wx * sy + wz * cy;

  const cp = Math.cos(-pitchRad);
  const sp = Math.sin(-pitchRad);
  const y2 = wy * cp - z1 * sp;
  const z2 = wy * sp + z1 * cp;
  return [x1, y2, z2];
}

/**
 * 이전 3D 카메라에서 다음 3D 카메라(yaw/pitch/fov)로 이동할 때 선화·말풍선 앵커 좌표를 실시간 재투영한다.
 */
export function reprojectLinkedInkAnchors(
  anchors: readonly LinkedInkAnchorInput[],
  prevCamera: LinkedCameraSpec,
  nextCamera: LinkedCameraSpec,
): readonly ReprojectedInkAnchor[] {
  const prevW = prevCamera.viewportWidth ?? 800;
  const prevH = prevCamera.viewportHeight ?? 600;
  const nextW = nextCamera.viewportWidth ?? prevW;
  const nextH = nextCamera.viewportHeight ?? prevH;

  const prevFov = Math.max(15, Math.min(130, prevCamera.fovDeg));
  const nextFov = Math.max(15, Math.min(130, nextCamera.fovDeg));
  const prevFocal = prevH / 2 / Math.tan(degToRad(prevFov / 2));
  const nextFocal = nextH / 2 / Math.tan(degToRad(nextFov / 2));

  const prevYaw = degToRad(prevCamera.yawDeg);
  const prevPitch = degToRad(prevCamera.pitchDeg);
  const nextYaw = degToRad(nextCamera.yawDeg);
  const nextPitch = degToRad(nextCamera.pitchDeg);

  return anchors.map((anchor) => {
    const safeZ = Math.max(0.25, anchor.depthZ);
    const vx = ((anchor.screenX - prevW / 2) / prevFocal) * safeZ;
    const vy = ((anchor.screenY - prevH / 2) / prevFocal) * safeZ;
    const vz = safeZ;

    const [wx, wy, wz] = rotateViewToWorld(vx, vy, vz, prevYaw, prevPitch);
    const [nx, ny, nz] = rotateWorldToView(wx, wy, wz, nextYaw, nextPitch);

    const visible = nz > 0.15;
    const projZ = visible ? nz : 0.15;
    const nextX = nextW / 2 + (nx / projZ) * nextFocal;
    const nextY = nextH / 2 + (ny / projZ) * nextFocal;
    const deltaX = Number((nextX - anchor.screenX).toFixed(2));
    const deltaY = Number((nextY - anchor.screenY).toFixed(2));
    const driftPx = Number(Math.hypot(deltaX, deltaY).toFixed(2));
    const scaleFactor = Number(((nextFocal / prevFocal) * (safeZ / projZ)).toFixed(3));

    return {
      id: anchor.id,
      kind: anchor.kind,
      labelKo: anchor.labelKo?.trim() || anchor.id,
      screenX: Number(nextX.toFixed(2)),
      screenY: Number(nextY.toFixed(2)),
      depthZ: Number(nz.toFixed(3)),
      deltaX,
      deltaY,
      driftPx,
      scaleFactor,
      visible,
    };
  });
}

export type SubwayStationId =
  | "01-story"
  | "02-bg3d"
  | "03-ink"
  | "04-color"
  | "05-lettering"
  | "06-release";

export interface SubwayStationSpec {
  readonly id: SubwayStationId;
  readonly order: number;
  readonly labelKo: string;
  readonly zone: string;
  readonly targetHoursPerCut: number;
}

export const EPISODE_SUBWAY_STATIONS: readonly SubwayStationSpec[] = Object.freeze([
  { id: "01-story", order: 1, labelKo: "01 기획·콘티", zone: "story", targetHoursPerCut: 1.5 },
  { id: "02-bg3d", order: 2, labelKo: "02 3D·배경", zone: "bg3d", targetHoursPerCut: 2.0 },
  { id: "03-ink", order: 3, labelKo: "03 선화·잉킹", zone: "ink", targetHoursPerCut: 3.0 },
  { id: "04-color", order: 4, labelKo: "04 채색·명암", zone: "color", targetHoursPerCut: 2.5 },
  { id: "05-lettering", order: 5, labelKo: "05 식자·리듬", zone: "lettering", targetHoursPerCut: 1.5 },
  { id: "06-release", order: 6, labelKo: "06 권리·출고", zone: "release", targetHoursPerCut: 1.0 },
]);

export interface SubwayRadarCutInput {
  readonly id: string;
  readonly cutNumber: number;
  readonly title?: string;
  readonly stationId: SubwayStationId;
  readonly waitHours?: number;
  readonly openQaPins?: number;
  readonly assigneeName?: string;
  readonly lockedByReview?: boolean;
}

export interface SubwayRadarCutNode {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly title: string;
  readonly stationId: SubwayStationId;
  readonly zone: string;
  readonly isBottleneck: boolean;
  readonly bottleneckReasonKo: string | null;
  readonly waitHours: number;
  readonly openQaPins: number;
  readonly assigneeName: string;
  readonly plazaWarpHref: string;
}

export interface SubwayRadarStationSummary {
  readonly station: SubwayStationSpec;
  readonly cutCount: number;
  readonly bottleneckCount: number;
  readonly health: "smooth" | "watch" | "bottleneck";
  readonly plazaWarpHref: string;
  readonly cuts: readonly SubwayRadarCutNode[];
}

export interface EpisodeSubwayRadarReport {
  readonly totalCuts: number;
  readonly bottleneckCount: number;
  readonly primaryBottleneckStationId: SubwayStationId | null;
  readonly stations: readonly SubwayRadarStationSummary[];
  readonly bottleneckCuts: readonly SubwayRadarCutNode[];
}

export function buildCollaboratePlazaWarpHref(zone: string, cutId: string): string {
  const params = new URLSearchParams({
    view: "plaza",
    zone,
    cut: cutId,
  });
  return `/collaborate?${params.toString()}`;
}

/**
 * 60컷(또는 임의 컷 수)을 6개 제작 노선 역(01 기획·콘티 ~ 06 권리·출고)에 배치하고
 * 지연·QA 핀 병목 컷과 협업 광장 워프 링크(`/collaborate?view=plaza&zone=...&cut=...`)를 생성한다.
 */
export function buildEpisodeSubwayRadar(
  cuts: readonly SubwayRadarCutInput[],
): EpisodeSubwayRadarReport {
  const stationMap = new Map<SubwayStationId, SubwayStationSpec>(
    EPISODE_SUBWAY_STATIONS.map((station) => [station.id, station]),
  );

  const grouped = new Map<SubwayStationId, SubwayRadarCutNode[]>(
    EPISODE_SUBWAY_STATIONS.map((station) => [station.id, []]),
  );

  const allBottlenecks: SubwayRadarCutNode[] = [];

  for (const cut of cuts) {
    const station = stationMap.get(cut.stationId) ?? EPISODE_SUBWAY_STATIONS[0];
    const waitHours = Math.max(0, cut.waitHours ?? 0);
    const openQaPins = Math.max(0, cut.openQaPins ?? 0);
    const exceedsTargetWait = waitHours > station.targetHoursPerCut * 1.5;
    const isBottleneck = Boolean(cut.lockedByReview || openQaPins > 0 || exceedsTargetWait);

    let bottleneckReasonKo: string | null = null;
    if (cut.lockedByReview) {
      bottleneckReasonKo = "검토 잠금 대기 중";
    } else if (openQaPins > 0) {
      bottleneckReasonKo = `미해결 QA 핀 ${openQaPins}건`;
    } else if (exceedsTargetWait) {
      bottleneckReasonKo = `체류 ${waitHours.toFixed(1)}시간 (기준 ${station.targetHoursPerCut}h 초과)`;
    }

    const node: SubwayRadarCutNode = {
      cutId: cut.id,
      cutNumber: cut.cutNumber,
      title: cut.title?.trim() || `${cut.cutNumber}컷`,
      stationId: station.id,
      zone: station.zone,
      isBottleneck,
      bottleneckReasonKo,
      waitHours: Number(waitHours.toFixed(1)),
      openQaPins,
      assigneeName: cut.assigneeName?.trim() || "담당 미지정",
      plazaWarpHref: buildCollaboratePlazaWarpHref(station.zone, cut.id),
    };

    grouped.get(station.id)?.push(node);
    if (isBottleneck) allBottlenecks.push(node);
  }

  let primaryBottleneckStationId: SubwayStationId | null = null;
  let maxStationBottlenecks = 0;

  const stations: SubwayRadarStationSummary[] = EPISODE_SUBWAY_STATIONS.map((station) => {
    const stationCuts = grouped.get(station.id) ?? [];
    const bottleneckCount = stationCuts.filter((item) => item.isBottleneck).length;
    if (bottleneckCount > maxStationBottlenecks) {
      maxStationBottlenecks = bottleneckCount;
      primaryBottleneckStationId = station.id;
    }
    const leadCut =
      stationCuts.find((item) => item.isBottleneck) ?? stationCuts[0];
    const health: SubwayRadarStationSummary["health"] =
      bottleneckCount >= 2 || (stationCuts.length > 14 && bottleneckCount >= 1)
        ? "bottleneck"
        : bottleneckCount === 1 || stationCuts.length > 14
          ? "watch"
          : "smooth";

    return {
      station,
      cutCount: stationCuts.length,
      bottleneckCount,
      health,
      plazaWarpHref: buildCollaboratePlazaWarpHref(
        station.zone,
        leadCut?.cutId ?? `station-${station.order}`,
      ),
      cuts: stationCuts,
    };
  });

  return {
    totalCuts: cuts.length,
    bottleneckCount: allBottlenecks.length,
    primaryBottleneckStationId,
    stations,
    bottleneckCuts: allBottlenecks,
  };
}
