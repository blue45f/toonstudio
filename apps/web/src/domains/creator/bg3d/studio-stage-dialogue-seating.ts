import { stageSubjectObject } from "./studio-bg3d-camera-composition";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { blockedStageSeatMove, shiftStageSeat } from "./studio-stage-cafe-seating";
import type { resolveStageCast, StageDialogueActor, StudioStageModel } from "./studio-stage-dialogue-pair";
import {
  hasLockedStageGrip, readStageCafeFurniture, stageActorTransformCurrent, stageBackrestBlocksTurn, stageBodySeat,
  stageSeatOrigin, stageSeatedCompanion,
} from "./studio-stage-floor-contact";
import { isStageFloorRise } from "./studio-stage-floor-axis";
import type { StageFormationPatch } from "./studio-stage-formation";
import { stageSeatIsLevel, type StageCafeFixture } from "./studio-stage-seat-fixtures";
import type { StageSeatSupport } from "./studio-stage-seat-support";
import { stageSupportYAt, type SupportRoom } from "./studio-stage-support-surface";

type Cast = ReturnType<typeof resolveStageCast>;
type Host = StudioStageSpawnerHostLike;
type Contact = Exclude<ReturnType<typeof contact>, null | "changed">;

function contact(host: Host, actor: StageDialogueActor) {
  const body = stageSubjectObject(host, actor);
  if (!stageActorTransformCurrent(actor, body, host)) return "changed";
  if (!body || actor.model?.rotation?.[0] || actor.model?.rotation?.[2]) return null;
  const seat = stageBodySeat(body);
  if (!seat) return null;
  const position = [seat.center[0], actor.position[1], seat.center[2]] as const;
  return { body, actor, seat, anchor: { ...actor, position, yaw: seat.rotationY } };
}

function seatHeightChange(seat: StageSeatSupport, x: number, z: number, rooms: readonly SupportRoom[]) {
  if (!rooms.length) return 0;
  const before = stageSupportYAt(rooms, [seat.center[0], seat.floorY, seat.center[2]]);
  if (before === null || Math.abs(before - seat.floorY) > 0.08) return 0;
  const after = stageSupportYAt(rooms, [x, seat.floorY, z]);
  return after !== null && isStageFloorRise(after - before) ? after - before : null;
}

function matches({ actor }: Contact, patch: StageFormationPatch) {
  return patch.sourceType === "sharedCharacter" ? actor.linked?.elementId === patch.nodeId : actor.model?.id === patch.nodeId;
}

/** 두 사람이 서로를 바라보는 기준을 몸의 원점에서 실제 좌판으로 옮겼다가 문서에 쓸 때 되돌린다. */
export function stageDialogueSeating(host: Host, cast: Cast, models: readonly StudioStageModel[]) {
  const contacts: Contact[] = [];
  const ids = new Set(cast.pair.flatMap(actor => actor.model?.id ?? []));
  let ready = !hasLockedStageGrip(models, ids);
  for (const actor of cast.pair) {
    const item = contact(host, actor);
    if (item === "changed") ready = false;
    else if (item) contacts.push(item);
  }
  const anchor = (actor: StageDialogueActor) => contacts.find(item => item.actor === actor)?.anchor ?? actor;
  const projected = contacts.length ? { ...cast, pair: cast.pair.map(anchor), actors: cast.actors.map(anchor) } : cast;

  // 1회 배치 안에서만 가구 경계를 공유한다. 다음 클릭에서는 잠금과 실제 위치를 다시 확인한다.
  let furniture: ReturnType<typeof readStageCafeFurniture> | undefined;
  const fixtures = () => {
    if (furniture === undefined) furniture = readStageCafeFurniture(host, models, "move");
    return furniture;
  };
  function place(patches: readonly StageFormationPatch[], rooms: readonly SupportRoom[]) {
    if (!ready) return null;
    if (!contacts.length) return patches;
    const result: StageFormationPatch[] = [];
    const chairs: StageFormationPatch[] = [];
    const destinations = new Map<string, StageCafeFixture>();
    const moves = [];
    for (const patch of patches) {
      const item = contacts.find(c => matches(c, patch));
      if (!item) { result.push(patch); continue; }
      const { actor, body, seat } = item;
      const [x, , z] = patch.position;
      const dx = x - seat.center[0], dz = z - seat.center[2];
      const rotating = Math.hypot(dx, dz) < 1e-6;
      const rise = rotating ? 0 : seatHeightChange(seat, x, z, rooms);
      if (rise === null) return null;
      const delta = (patch.rotationY ?? seat.rotationY) - seat.rotationY;
      const angle = Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < 1e-8 ? 0 : delta;
      if (angle && stageBackrestBlocksTurn(host, seat, models)) return null;
      const yaw = actor.yaw + angle;
      const origin = angle === 0 ? actor.position : stageSeatOrigin(actor.position, seat.center, angle);
      result.push({
        ...patch, rotationY: angle === 0 ? actor.yaw : Math.atan2(Math.sin(yaw), Math.cos(yaw)),
        position: rotating ? origin : [origin[0] + dx, origin[1] + rise, origin[2] + dz],
      });
      // 회전만 할 때는 잠긴 의자도 그대로 둔다. 평행이동은 양쪽 좌판을 모두 확인한 뒤 한 번에 기록한다.
      if (rotating) continue;
      const chair = stageSeatedCompanion(host, body, models, seat, fixtures());
      if (!chair) continue;
      if (chair === "blocked" || destinations.has(chair.id)) return null;
      const entry = models.find(model => model.id === chair.id);
      if (!entry?.position) return null;
      const [sx, sy, sz] = entry.position;
      chairs.push({ sourceType: "customModel", nodeId: chair.id, position: [sx + dx, sy + rise, sz + dz] });
      const to = shiftStageSeat(chair.fixture, dx, rise, dz);
      if (!stageSeatIsLevel(to, rooms)) return null;
      destinations.set(chair.id, to);
      moves.push({ chair, to, step: angle === 0 ? { x: dx, y: rise, z: dz } : null });
    }
    // 상대가 비운 의자 자리는 쓸 수 있다. 최종 위치가 겹치면 두 사람 모두 그대로 둔다.
    const movingSeatIds = destinations.size > 1 ? new Set(destinations.keys()) : undefined;
    for (const { chair, to, step } of moves) {
      if (chair.others.some(item => blockedStageSeatMove(chair.fixture, to, destinations.get(item.id) ?? item))) return null;
      // 등받이 의자는 회전 요청이 위에서 차단되므로 현재 몸·의상 경계를 평행이동해도 정확하다.
      // 동시 이동하는 동행 의자들은 정적 장애물 검사에서 제외하고 위 destinations 검사로 최종 위치를 확인한다.
      if ("base" in chair.fixture && step && chair.blocksMove(step, movingSeatIds)) return null;
    }
    return result.concat(chairs);
  }

  const anchored = (subject: StageDialogueActor) => contacts.some(c => c.anchor === subject);
  return { cast: projected, ready, seated: contacts.length > 0, anchored, fixtures, place };
}
