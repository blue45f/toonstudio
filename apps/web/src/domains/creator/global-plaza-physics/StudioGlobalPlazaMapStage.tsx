import {
  Compass,
  DoorClosed,
  DoorOpen,
  MessageCircle,
  MoveDown,
  MoveLeft,
  MoveRight,
  MoveUp,
  Send,
  Sparkles,
} from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";

import {
  renderDynamicCreatorSpriteDataUri,
  type DynamicSpriteDirection,
  type DynamicSpriteExpressionId,
  type DynamicSpriteExtendedActionId,
  type DynamicSpriteVfxId,
  type StudioFullSpritePersonaId,
} from "../virtual-space/studio-virtual-space-dynamic-sprite-engine";

import {
  PLAZA_GUILD_ZONES,
  type PlazaFreelancerAvatar,
  type PlazaGuildZoneId,
  type VisibleCrowdAvatarItem,
} from "./mmorpg-global-outsourcing-plaza";
import type { PlazaChatMessage, PlazaLanguageCode } from "./realtime-meeting-voice-chat-engine";
import {
  ACOUSTIC_ROOMS,
  STUDIO_WORLD_HEIGHT,
  STUDIO_WORLD_WIDTH,
  type AcousticRoomId,
  type StudioInteractiveObject,
  type StudioPhysicsWorldState,
  type Vec2,
} from "./vspace-physics-interactions-engine";

const STAGE_BACKDROPS = [
  {
    id: "creator-plaza",
    labelKo: "크리에이터 광장",
    assetUrl: "/assets/virtual-studio/imagegen25-v7/places/creator-plaza.webp",
  },
  {
    id: "seoul-editorial",
    labelKo: "서울 편집 스튜디오",
    assetUrl: "/assets/virtual-studio/studio-art-v11/themes/seoul-editorial-hq.webp",
  },
  {
    id: "cyber-neon",
    labelKo: "네온 이펙트 랩",
    assetUrl: "/assets/virtual-studio/studio-art-v11/themes/cyber-neon-lab.webp",
  },
  {
    id: "interview-conservatory",
    labelKo: "면접 유리 온실",
    assetUrl: "/assets/virtual-studio/studio-art-v14/rooms/recruit-interview-conservatory.webp",
  },
] as const;

type BackdropId = (typeof STAGE_BACKDROPS)[number]["id"];

const PLAYER_EMOTE_PRESETS: readonly {
  readonly id: string;
  readonly labelKo: string;
  readonly actionId: DynamicSpriteExtendedActionId;
  readonly expressionId: DynamicSpriteExpressionId;
  readonly vfxId: DynamicSpriteVfxId;
  readonly shoutKo: string;
}[] = [
  {
    id: "focus",
    labelKo: "불꽃 각성",
    actionId: "awakening-skill-burst",
    expressionId: "focused-flame",
    vfxId: "fever-lightning-flames",
    shoutKo: "이번 회차 마감 화력 집중합니다!",
  },
  {
    id: "slash",
    labelKo: "펜슬래시",
    actionId: "tablet-combo-draw",
    expressionId: "caffeine-overdrive",
    vfxId: "crimson-ink-slash",
    shoutKo: "선화·펜터치 즉시 투입 가능하신 분 찾아요!",
  },
  {
    id: "coffee",
    labelKo: "라떼 건배",
    actionId: "espresso-power-charge",
    expressionId: "bright-smile",
    vfxId: "biophilic-sakura-wind",
    shoutKo: "모닥불 라운지에서 커피챗으로 단가 이야기 나눠요!",
  },
  {
    id: "synergy",
    labelKo: "하트 시너지",
    actionId: "highfive-team-sync",
    expressionId: "collab-heart",
    vfxId: "collab-tether-beam",
    shoutKo: "장기 연재 호흡 맞추실 파트너 환영해요!",
  },
  {
    id: "cheer",
    labelKo: "만세 점프",
    actionId: "victory-jump-cheer",
    expressionId: "sparkle-star",
    vfxId: "prism-stardust-burst",
    shoutKo: "3컷 시안 통과! 본 작업 계약 인계 진행해요!",
  },
];

function personaForGuild(zoneId: PlazaGuildZoneId): StudioFullSpritePersonaId {
  switch (zoneId) {
    case "lineart-storyboard":
      return "line-artist";
    case "color-retouch":
      return "colorist";
    case "bg3d-unreal":
      return "cgi-director";
    case "typeset-localization":
      return "sound-letterer";
    default:
      return "line-artist";
  }
}

function resolveFacing(vx: number, vy: number): DynamicSpriteDirection {
  if (Math.abs(vx) < 0.5 && Math.abs(vy) < 0.5) return "down";
  if (Math.abs(vx) >= Math.abs(vy)) return vx < 0 ? "left" : "right";
  return vy < 0 ? "up" : "down";
}

export interface StudioGlobalPlazaMapStageProps {
  readonly world: StudioPhysicsWorldState;
  readonly visibleCrowd: readonly VisibleCrowdAvatarItem[];
  readonly totalCrowdCount: number;
  readonly selectedGuildZone: PlazaGuildZoneId | "all";
  readonly selectedFreelancerId: string | null;
  readonly nearestObject: StudioInteractiveObject | null;
  readonly recentMessages?: readonly PlazaChatMessage[];
  readonly viewerLang?: PlazaLanguageCode;
  readonly onSelectGuildZone: (zone: PlazaGuildZoneId | "all") => void;
  readonly onClickFloor: (point: Vec2) => void;
  readonly onStepDirection: (dx: number, dy: number) => void;
  readonly onEnterRoom: (roomId: AcousticRoomId) => void;
  readonly onInteractObject: (objectId: string) => void;
  readonly onSelectFreelancer: (freelancer: PlazaFreelancerAvatar) => void;
  readonly onSendPlazaShout?: (text: string) => void;
}

export function StudioGlobalPlazaMapStage({
  world,
  visibleCrowd,
  totalCrowdCount,
  selectedGuildZone,
  selectedFreelancerId,
  nearestObject,
  recentMessages = [],
  viewerLang = "ko",
  onSelectGuildZone,
  onClickFloor,
  onStepDirection,
  onEnterRoom,
  onInteractObject,
  onSelectFreelancer,
  onSendPlazaShout,
}: StudioGlobalPlazaMapStageProps) {
  const [backdropId, setBackdropId] = useState<BackdropId>("creator-plaza");
  const [activeEmoteIndex, setActiveEmoteIndex] = useState<number>(0);
  const [playerBubble, setPlayerBubble] = useState<string>("광장에서 아바타를 클릭해 바로 구인 대화를 시작해 보세요!");
  const [shoutInput, setShoutInput] = useState<string>("");

  const activeBackdrop = STAGE_BACKDROPS.find((b) => b.id === backdropId) ?? STAGE_BACKDROPS[0];
  const activeEmote = PLAYER_EMOTE_PRESETS[activeEmoteIndex] ?? PLAYER_EMOTE_PRESETS[0];
  const playerFacing = resolveFacing(world.player.vx, world.player.vy);

  const playerSpriteUri = useMemo(
    () =>
      renderDynamicCreatorSpriteDataUri({
        personaId: "chief-pd",
        actionId: Math.hypot(world.player.vx, world.player.vy) > 4 ? "walk-stride" : activeEmote.actionId,
        expressionId: activeEmote.expressionId,
        vfxId: activeEmote.vfxId,
        frameIndex: Math.abs(Math.round(world.player.x + world.player.y)) % 8,
        facing: playerFacing,
        showVfx: true,
      }),
    [world.player.vx, world.player.vy, world.player.x, world.player.y, activeEmote, playerFacing],
  );

  const guildSpriteCache = useMemo(() => {
    const out: Record<PlazaGuildZoneId, string> = {
      "lineart-storyboard": renderDynamicCreatorSpriteDataUri({
        personaId: personaForGuild("lineart-storyboard"),
        actionId: "tablet-combo-draw",
        expressionId: "focused-flame",
        vfxId: "crimson-ink-slash",
        frameIndex: 2,
      }),
      "color-retouch": renderDynamicCreatorSpriteDataUri({
        personaId: personaForGuild("color-retouch"),
        actionId: "idle-breathe",
        expressionId: "sparkle-star",
        vfxId: "prism-stardust-burst",
        frameIndex: 1,
      }),
      "bg3d-unreal": renderDynamicCreatorSpriteDataUri({
        personaId: personaForGuild("bg3d-unreal"),
        actionId: "dcc-3d-sculpt",
        expressionId: "smug-grin",
        vfxId: "holo-floating-monitors",
        frameIndex: 3,
      }),
      "typeset-localization": renderDynamicCreatorSpriteDataUri({
        personaId: personaForGuild("typeset-localization"),
        actionId: "wave-greet",
        expressionId: "joyful-wink",
        vfxId: "neon-magic-circle",
        frameIndex: 4,
      }),
    };
    return out;
  }, []);

  const latestChatLine = useMemo(() => {
    const last = recentMessages.at(-1);
    if (!last) return null;
    return last.translations[viewerLang] || last.originalText;
  }, [recentMessages, viewerLang]);

  const openDoorIds = new Set(
    world.objects.filter((obj) => obj.kind === "meeting-door" && obj.active).map((obj) => obj.id),
  );

  const handleSvgClick = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * STUDIO_WORLD_WIDTH;
    const y = ((event.clientY - rect.top) / rect.height) * STUDIO_WORLD_HEIGHT;
    onClickFloor({ x: Math.round(x), y: Math.round(y) });
  };

  const triggerPlayerEmote = (index: number) => {
    const preset = PLAYER_EMOTE_PRESETS[index] ?? PLAYER_EMOTE_PRESETS[0];
    setActiveEmoteIndex(index);
    setPlayerBubble(preset.shoutKo);
    onSendPlazaShout?.(preset.shoutKo);
  };

  const submitShout = () => {
    const clean = shoutInput.trim();
    if (clean.length < 2) return;
    setPlayerBubble(clean);
    onSendPlazaShout?.(clean);
    setShoutInput("");
  };

  // LOD 분포 통계 (60fps 공간 컬링 상태 확인용)
  let fullBubbleCount = 0;
  let compactCount = 0;
  let dotCount = 0;
  for (const item of visibleCrowd) {
    if (item.lod === "full-bubble") fullBubbleCount += 1;
    else if (item.lod === "compact-badge") compactCount += 1;
    else dotCount += 1;
  }

  return (
    <div className="space-y-3" data-testid="gpp-map-stage">
      {/* 회의실 빠른 입장 & 길드 존 필터 바 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="회의실 바로 이동">
          {ACOUSTIC_ROOMS.map((room) => {
            const isCurrent = world.activeRoomId === room.id;
            const doorObj = room.doorObjectId
              ? world.objects.find((obj) => obj.id === room.doorObjectId)
              : null;
            return (
              <button
                key={room.id}
                type="button"
                className="gpp-chip-btn"
                aria-pressed={isCurrent}
                data-testid={`gpp-enter-room-${room.id}`}
                onClick={() => onEnterRoom(room.id)}
              >
                {doorObj ? (
                  doorObj.active ? (
                    <DoorOpen className="size-3.5 text-good" aria-hidden="true" />
                  ) : (
                    <DoorClosed className="size-3.5 text-bad" aria-hidden="true" />
                  )
                ) : (
                  <Compass className="size-3.5 text-accent" aria-hidden="true" />
                )}
                <span>{room.nameKo}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="gpp-pill" data-tone="accent" data-testid="gpp-lod-summary">
            <span className="gpp-pill-dot" />
            군중 {visibleCrowd.length}/{totalCrowdCount}명 · LOD({fullBubbleCount}/{compactCount}/{dotCount})
          </span>
          <span className="gpp-pill" data-tone="good">
            스태미나 {Math.round(world.stamina)}%
          </span>
        </div>
      </div>

      {/* 길드 존 필터 칩 + 가상 스튜디오 광장 배경 테마 선택 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="광장 길드 존 필터">
          <button
            type="button"
            className="gpp-chip-btn"
            aria-pressed={selectedGuildZone === "all"}
            onClick={() => onSelectGuildZone("all")}
          >
            전체 길드 광장 (4존)
          </button>
          {PLAZA_GUILD_ZONES.map((zone) => (
            <button
              key={zone.id}
              type="button"
              className="gpp-chip-btn"
              aria-pressed={selectedGuildZone === zone.id}
              data-testid={`gpp-guild-filter-${zone.id}`}
              onClick={() => onSelectGuildZone(zone.id)}
            >
              {zone.nameKo}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs text-fg-2">
          <span>무대 테마</span>
          <select
            aria-label="가상 스튜디오 광장 배경 테마"
            data-testid="gpp-stage-backdrop-select"
            value={backdropId}
            onChange={(event) => setBackdropId(event.target.value as BackdropId)}
            className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg"
          >
            {STAGE_BACKDROPS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.labelKo}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 인터랙티브 2.5D 일러스트·물리·전신 아바타 공간 SVG 맵 */}
      <div className="gpp-map-frame">
        <svg
          viewBox={`0 0 ${STUDIO_WORLD_WIDTH} ${STUDIO_WORLD_HEIGHT}`}
          className="gpp-map-svg"
          role="img"
          aria-label="가상 스튜디오 회의실 및 글로벌 MMORPG 외주 광장 공간 맵"
          data-testid="gpp-spatial-svg"
          onClick={handleSvgClick}
        >
          {/* 0. 가상 스튜디오 일러스트 월드 플레이트 & 분위기 조명 스크림 */}
          <image
            href={activeBackdrop.assetUrl}
            x={0}
            y={0}
            width={STUDIO_WORLD_WIDTH}
            height={STUDIO_WORLD_HEIGHT}
            preserveAspectRatio="xMidYMid slice"
            opacity={0.34}
          />
          <rect
            x={0}
            y={0}
            width={STUDIO_WORLD_WIDTH}
            height={STUDIO_WORLD_HEIGHT}
            className="gpp-svg-backdrop-scrim"
          />

          {/* 중앙 광장 영감의 분수대 랜드마크 홀로그램 링 */}
          <g
            onClick={(event) => {
              event.stopPropagation();
              onInteractObject("obj-coffee-machine-01");
            }}
            className="cursor-pointer"
          >
            <circle cx={STUDIO_WORLD_WIDTH / 2} cy={296} r={34} className="gpp-svg-fountain-ring" />
            <circle cx={STUDIO_WORLD_WIDTH / 2} cy={296} r={16} className="gpp-svg-fountain-core" />
            <text x={STUDIO_WORLD_WIDTH / 2} y={342} textAnchor="middle" className="gpp-svg-sublabel">
              영감의 분수 광장 (버프 충전)
            </text>
          </g>

          {/* 1. 밀폐 음향 회의실 3종 */}
          {ACOUSTIC_ROOMS.filter((room) => room.id !== "open-lounge").map((room) => (
            <g key={room.id}>
              <rect
                x={room.bounds.minX}
                y={room.bounds.minY}
                width={room.bounds.maxX - room.bounds.minX}
                height={room.bounds.maxY - room.bounds.minY}
                rx={10}
                className="gpp-svg-room"
                data-active={world.activeRoomId === room.id ? "true" : "false"}
              />
              <text x={room.bounds.minX + 12} y={room.bounds.minY + 20} className="gpp-svg-label">
                {room.nameKo}
              </text>
              <text x={room.bounds.minX + 12} y={room.bounds.minY + 34} className="gpp-svg-sublabel">
                방음 {room.wallAttenuationDb}dB · {openDoorIds.has(room.doorObjectId ?? "") ? "문 열림" : "완전 차폐"}
              </text>
            </g>
          ))}

          {/* 2. MMORPG 4대 글로벌 외주 길드 존 */}
          {PLAZA_GUILD_ZONES.map((zone) => (
            <g key={zone.id} opacity={selectedGuildZone === "all" || selectedGuildZone === zone.id ? 1 : 0.35}>
              <rect
                x={zone.bounds.minX}
                y={zone.bounds.minY}
                width={zone.bounds.maxX - zone.bounds.minX}
                height={zone.bounds.maxY - zone.bounds.minY}
                rx={12}
                className="gpp-svg-guild"
                data-accent={zone.accentToken}
              />
              <text x={zone.bounds.minX + 10} y={zone.bounds.minY + 18} className="gpp-svg-label">
                {zone.nameKo}
              </text>
            </g>
          ))}

          {/* 3. 강체 벽 & 방음 슬라이딩 도어 & 테이블 콜라이더 */}
          {world.colliders.map((box) => {
            const isDoor = Boolean(box.doorObjectId);
            const doorOpen = Boolean(box.doorObjectId && openDoorIds.has(box.doorObjectId));
            return (
              <rect
                key={box.id}
                x={box.minX}
                y={box.minY}
                width={box.maxX - box.minX}
                height={box.maxY - box.minY}
                rx={isDoor ? 3 : 4}
                className={isDoor ? "gpp-svg-door" : "gpp-svg-wall"}
                data-open={doorOpen ? "true" : "false"}
              />
            );
          })}

          {/* 4. 10종 스튜디오 인터랙션 오브젝트 */}
          {world.objects.map((obj) => (
            <g
              key={obj.id}
              onClick={(event) => {
                event.stopPropagation();
                onInteractObject(obj.id);
              }}
            >
              <rect
                x={obj.x - 14}
                y={obj.y - 12}
                width={28}
                height={24}
                rx={6}
                className="gpp-svg-object"
                data-active={obj.active ? "true" : "false"}
              />
              <text x={obj.x} y={obj.y + 23} textAnchor="middle" className="gpp-svg-sublabel">
                {obj.nameKo.slice(0, 8)}
              </text>
            </g>
          ))}

          {/* 5. 대규모 글로벌 프리랜서 군중 아바타 (전신 스프라이트 + 3단계 LOD 컬링 렌더링) */}
          {visibleCrowd.map(({ avatar, lod }) => {
            const isSelected = avatar.id === selectedFreelancerId;
            const radius = lod === "full-bubble" ? 13 : lod === "compact-badge" ? 7.5 : 5;
            const avatarClass = [
              avatar.presenceKind === "live-online" ? "gpp-svg-avatar-live" : "gpp-svg-avatar-async",
              isSelected ? "gpp-svg-avatar-selected" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <g
                key={avatar.id}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectFreelancer(avatar);
                }}
                className="cursor-pointer"
              >
                <circle cx={avatar.x} cy={avatar.y + (lod === "full-bubble" ? 8 : 0)} r={radius} className={avatarClass} />
                {lod === "full-bubble" ? (
                  <g>
                    <image
                      href={guildSpriteCache[avatar.guildZoneId]}
                      x={avatar.x - 22}
                      y={avatar.y - 30}
                      width={44}
                      height={44}
                    />
                    <rect
                      x={avatar.x - 66}
                      y={avatar.y - 54}
                      width={132}
                      height={22}
                      rx={7}
                      className="gpp-svg-bubble-bg"
                    />
                    <text x={avatar.x} y={avatar.y - 39} textAnchor="middle" className="gpp-svg-sublabel">
                      [{avatar.countryCode}] {avatar.displayName.slice(0, 9)} · ₩{Math.round(avatar.ratePerCutKrw / 1000)}k
                    </text>
                  </g>
                ) : lod === "compact-badge" ? (
                  <text x={avatar.x} y={avatar.y - 11} textAnchor="middle" className="gpp-svg-sublabel">
                    {avatar.countryCode}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* 6. 비행 중인 응원 종이비행기 / 스티커 물리 소품 */}
          {world.projectiles.map((proj) => (
            <g key={proj.id}>
              <circle
                cx={proj.body.x}
                cy={proj.body.y}
                r={proj.body.radius}
                className="gpp-svg-projectile"
              />
              <text x={proj.body.x + 10} y={proj.body.y - 6} className="gpp-svg-sublabel">
                {proj.kind === "paper-plane" ? "✈" : "★"} ({proj.bounces})
              </text>
            </g>
          ))}

          {/* 7. 클릭 이동 웨이포인트 & 내 전신 크리에이터 아바타 + 머리 위 말풍선 */}
          {world.targetPoint ? (
            <circle
              cx={world.targetPoint.x}
              cy={world.targetPoint.y}
              r={9}
              className="gpp-svg-player-aura"
            />
          ) : null}

          <g data-testid="gpp-player-sprite-group">
            {world.focusBuffSec > 0 ? (
              <circle
                cx={world.player.x}
                cy={world.player.y}
                r={world.player.radius + 11}
                className="gpp-svg-player-aura"
              />
            ) : null}
            <ellipse
              cx={world.player.x}
              cy={world.player.y + 14}
              rx={world.player.radius + 2}
              ry={6}
              className="gpp-svg-player"
            />
            <image
              href={playerSpriteUri}
              x={world.player.x - 28}
              y={world.player.y - 38}
              width={56}
              height={56}
            />
            {(latestChatLine || playerBubble) ? (
              <g data-testid="gpp-player-overhead-bubble">
                <rect
                  x={Math.max(8, Math.min(STUDIO_WORLD_WIDTH - 196, world.player.x - 94))}
                  y={Math.max(8, world.player.y - 64)}
                  width={188}
                  height={24}
                  rx={8}
                  className="gpp-svg-speech-callout"
                />
                <text
                  x={Math.max(102, Math.min(STUDIO_WORLD_WIDTH - 102, world.player.x))}
                  y={Math.max(24, world.player.y - 48)}
                  textAnchor="middle"
                  className="gpp-svg-sublabel"
                >
                  {(latestChatLine ?? playerBubble).slice(0, 22)}
                </text>
              </g>
            ) : null}
            <text x={world.player.x} y={world.player.y + 28} textAnchor="middle" className="gpp-svg-label">
              나 (PD)
            </text>
          </g>
        </svg>
      </div>

      {/* 아바타 감정·이펙트 발동 & 광장 머리 위 말풍선 외침 도크 */}
      <div className="flex flex-col gap-2 rounded-xl border border-line bg-canvas p-2.5 text-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="아바타 감정 및 구인 이펙트">
          {PLAYER_EMOTE_PRESETS.map((preset, idx) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`gpp-emote-btn-${preset.id}`}
              aria-pressed={activeEmoteIndex === idx}
              onClick={() => triggerPlayerEmote(idx)}
              className="gpp-chip-btn"
            >
              <Sparkles className="size-3.5 text-accent" aria-hidden="true" />
              <span>{preset.labelKo}</span>
            </button>
          ))}
        </div>

        <div className="flex min-w-0 items-center gap-1.5 lg:w-80">
          <input
            type="text"
            maxLength={80}
            value={shoutInput}
            aria-label="광장 머리 위 말풍선 구인 외침"
            data-testid="gpp-overhead-shout-input"
            placeholder="머리 위 말풍선으로 구인 외치기"
            onChange={(event) => setShoutInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                event.preventDefault();
                submitShout();
              }
            }}
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-card px-3 text-xs text-fg placeholder:text-fg-3"
          />
          <button
            type="button"
            data-testid="gpp-overhead-shout-btn"
            disabled={shoutInput.trim().length < 2}
            onClick={submitShout}
            className="gpp-btn shrink-0"
            data-variant="primary"
          >
            <MessageCircle className="size-3.5" aria-hidden="true" />
            <span>외치기</span>
          </button>
        </div>
      </div>

      {/* 이동 조작 & 최근접 오브젝트 상호작용 & 물리 상태 로그 */}
      <div className="grid gap-3 md:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="아바타 물리 이동 패드">
          <button
            type="button"
            className="gpp-btn"
            aria-label="위로 이동"
            data-testid="gpp-move-up"
            onClick={() => onStepDirection(0, -1)}
          >
            <MoveUp className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gpp-btn"
            aria-label="왼쪽 이동"
            data-testid="gpp-move-left"
            onClick={() => onStepDirection(-1, 0)}
          >
            <MoveLeft className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gpp-btn"
            aria-label="아래로 이동"
            data-testid="gpp-move-down"
            onClick={() => onStepDirection(0, 1)}
          >
            <MoveDown className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gpp-btn"
            aria-label="오른쪽 이동"
            data-testid="gpp-move-right"
            onClick={() => onStepDirection(1, 0)}
          >
            <MoveRight className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="gpp-btn"
            data-variant="warn"
            data-testid="gpp-throw-plane-btn"
            onClick={() => onInteractObject("obj-paper-plane-01")}
          >
            <Send className="size-4" aria-hidden="true" />
            <span>종이비행기 투척 ({world.projectiles.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs">
          <div className="min-w-0">
            <p className="font-semibold text-fg" data-testid="gpp-interaction-log">
              {world.lastInteractionLog}
            </p>
            <p className="gpp-num text-fg-2">
              위치 ({Math.round(world.player.x)}, {Math.round(world.player.y)}) · 조명 {world.lightingMood} · 버프{" "}
              {Math.round(world.focusBuffSec)}초
            </p>
          </div>
          {nearestObject ? (
            <button
              type="button"
              className="gpp-btn"
              data-variant="primary"
              data-testid="gpp-interact-nearest-btn"
              onClick={() => onInteractObject(nearestObject.id)}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>{nearestObject.nameKo} 사용</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 10종 스튜디오 상호작용 오브젝트 빠른 실행 그리드 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-label="스튜디오 상호작용 오브젝트">
        {world.objects.map((obj) => (
          <button
            key={obj.id}
            type="button"
            className="flex min-h-11 flex-col items-start justify-center rounded-xl border border-line bg-card px-3 py-2 text-left text-xs hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
            data-testid={`gpp-obj-btn-${obj.id}`}
            onClick={() => onInteractObject(obj.id)}
          >
            <span className="font-bold text-fg">{obj.nameKo}</span>
            <span className="mt-0.5 text-fg-2">{obj.stateLabelKo}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
