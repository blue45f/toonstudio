import {
  Camera,
  CameraOff,
  Compass,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  PLAZA_FLOOR_ZONES,
  calculateTimezoneOverlap,
  getPlazaAvatarGeoMeta,
  type PlazaFloorZoneId,
  type PlazaFloorZoneSpec,
} from "./plaza-global-sourcing-bridge";
import { getDetailedWebtoonRole, type PlazaAssistantAvatar } from "./mmorpg-plaza-matching";

const BROADCAST_CHANNEL_NAME = "toonstudio-global-plaza-v1";
const SCOPE = "collaboration.PlazaSpatialFloorCanvas";
const STEP_PCT = 6;

interface LiveTabPeer {
  readonly peerId: string;
  readonly nickname: string;
  readonly x: number;
  readonly y: number;
  readonly zoneId: PlazaFloorZoneId;
  readonly updatedAt: number;
}

type PlazaBroadcastPayload =
  | {
      readonly type: "presence";
      readonly peerId: string;
      readonly nickname: string;
      readonly x: number;
      readonly y: number;
      readonly zoneId: PlazaFloorZoneId;
      readonly updatedAt: number;
    }
  | {
      readonly type: "leave";
      readonly peerId: string;
    };

export interface PlazaSpatialFloorCanvasProps {
  readonly avatars: readonly PlazaAssistantAvatar[];
  readonly streamConnected: boolean;
  readonly playerNickname?: string;
  readonly onFocusBoothChat?: (avatar: PlazaAssistantAvatar) => void;
  readonly onQuickInviteBooth?: (avatar: PlazaAssistantAvatar) => void;
}

function clampCoord(value: number): number {
  return Math.min(94, Math.max(6, Math.round(value)));
}

function detectZoneForPoint(x: number, y: number): PlazaFloorZoneSpec {
  let closest = PLAZA_FLOOR_ZONES[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const zone of PLAZA_FLOOR_ZONES) {
    const dist = Math.hypot(x - zone.centerX, y - zone.centerY);
    if (dist < bestDist) {
      bestDist = dist;
      closest = zone;
    }
  }
  return closest;
}

export function PlazaSpatialFloorCanvas({
  avatars,
  streamConnected,
  playerNickname: playerNicknameProp,
  onFocusBoothChat,
  onQuickInviteBooth,
}: PlazaSpatialFloorCanvasProps) {
  const bt = useBilingual(SCOPE);
  const playerNickname = playerNicknameProp ?? bt("내 아바타(PD·작가)", "My avatar");
  const [playerPos, setPlayerPos] = useState<{ readonly x: number; readonly y: number }>({
    x: 24,
    y: 34,
  });
  const [proximityRadius, setProximityRadius] = useState<number>(24);
  const [livePeers, setLivePeers] = useState<readonly LiveTabPeer[]>([]);
  const [broadcastActive, setBroadcastActive] = useState<boolean>(false);

  const [camEnabled, setCamEnabled] = useState<boolean>(false);
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [mediaErrorKo, setMediaErrorKo] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const peerIdRef = useRef<string>("");

  const currentZone = useMemo(
    () => detectZoneForPoint(playerPos.x, playerPos.y),
    [playerPos.x, playerPos.y],
  );

  const booths = useMemo(() => {
    return avatars.map((avatar, index) => {
      const geo = getPlazaAvatarGeoMeta(avatar.id);
      const fallbackZone = PLAZA_FLOOR_ZONES[index % PLAZA_FLOOR_ZONES.length];
      const x = geo?.floorX ?? clampCoord(fallbackZone.centerX + ((index % 3) - 1) * 5);
      const y = geo?.floorY ?? clampCoord(fallbackZone.centerY + ((index % 2) * 8 - 4));
      const distance = Math.hypot(playerPos.x - x, playerPos.y - y);
      const overlap = calculateTimezoneOverlap(geo?.utcOffsetHours ?? 9);
      return {
        avatar,
        geo,
        x,
        y,
        distance: Math.round(distance),
        inProximity: distance <= proximityRadius,
        overlap,
        roleLabelKo: getDetailedWebtoonRole(avatar.roleCode).labelKo,
      };
    });
  }, [avatars, playerPos.x, playerPos.y, proximityRadius]);

  const nearbyBooths = useMemo(
    () =>
      booths
        .filter((item) => item.inProximity)
        .sort((a, b) => a.distance - b.distance),
    [booths],
  );

  const nearbyLivePeers = useMemo(
    () =>
      livePeers.filter(
        (peer) => Math.hypot(playerPos.x - peer.x, playerPos.y - peer.y) <= proximityRadius,
      ),
    [livePeers, playerPos.x, playerPos.y, proximityRadius],
  );

  const broadcastPresence = useCallback(
    (x: number, y: number) => {
      const channel = channelRef.current;
      const localPeerId = peerIdRef.current;
      if (!channel || !localPeerId) return;
      const zone = detectZoneForPoint(x, y);
      const payload: PlazaBroadcastPayload = {
        type: "presence",
        peerId: localPeerId,
        nickname: playerNickname,
        x,
        y,
        zoneId: zone.id,
        updatedAt: Date.now(),
      };
      try {
        channel.postMessage(payload);
      } catch {
        // 닫힌 채널·테스트 환경에서는 조용히 건너뛴다.
      }
    },
    [playerNickname],
  );

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") {
      setBroadcastActive(false);
      return;
    }
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    } catch {
      setBroadcastActive(false);
      return;
    }
    const localPeerId =
      peerIdRef.current ||
      `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    peerIdRef.current = localPeerId;
    channelRef.current = channel;
    setBroadcastActive(true);

    const handleMessage = (event: MessageEvent<PlazaBroadcastPayload>) => {
      const data = event.data;
      if (!data || typeof data !== "object" || data.peerId === localPeerId) return;
      if (data.type === "leave") {
        setLivePeers((prev) => prev.filter((item) => item.peerId !== data.peerId));
        return;
      }
      if (data.type === "presence") {
        const peer: LiveTabPeer = {
          peerId: data.peerId,
          nickname: data.nickname || "",
          x: clampCoord(data.x),
          y: clampCoord(data.y),
          zoneId: data.zoneId,
          updatedAt: Date.now(),
        };
        setLivePeers((prev) => {
          const rest = prev.filter((item) => item.peerId !== peer.peerId);
          return [...rest, peer];
        });
      }
    };

    channel.addEventListener("message", handleMessage);

    return () => {
      try {
        channel.postMessage({ type: "leave", peerId: localPeerId } satisfies PlazaBroadcastPayload);
      } catch {
        // 종료 시 전송 실패는 무시한다.
      }
      channel.removeEventListener("message", handleMessage);
      channel.close();
      channelRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!broadcastActive) return;
    broadcastPresence(playerPos.x, playerPos.y);
  }, [broadcastActive, broadcastPresence, playerPos.x, playerPos.y]);

  const stopMediaTracks = useCallback(() => {
    const active = streamRef.current;
    if (active) {
      for (const track of active.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopMediaTracks();
    };
  }, [stopMediaTracks]);

  const syncMediaDevices = useCallback(
    async (nextCam: boolean, nextMic: boolean) => {
      setMediaErrorKo(null);
      if (!nextCam && !nextMic) {
        stopMediaTracks();
        setCamEnabled(false);
        setMicEnabled(false);
        return;
      }

      const mediaDevices =
        typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== "function") {
        setCamEnabled(false);
        setMicEnabled(false);
        setMediaErrorKo(
          bt(
            "이 브라우저·환경에서는 카메라/마이크 장치를 지원하지 않아 텍스트 광장 모드로 동작해요.",
            "This browser can't use a camera or mic, so the plaza works in text mode.",
          ),
        );
        return;
      }

      try {
        stopMediaTracks();
        const stream = await mediaDevices.getUserMedia({
          video: nextCam,
          audio: nextMic,
        });
        streamRef.current = stream;
        if (videoRef.current && nextCam) {
          videoRef.current.srcObject = stream;
        }
        setCamEnabled(nextCam);
        setMicEnabled(nextMic);
      } catch {
        stopMediaTracks();
        setCamEnabled(false);
        setMicEnabled(false);
        setMediaErrorKo(
          bt(
            "카메라·마이크 권한이 허용되지 않았거나 장치를 찾지 못했어요. 텍스트 채팅과 부스 매칭은 그대로 이용할 수 있어요.",
            "Camera or mic access was blocked or no device was found. Text chat and booth matching still work.",
          ),
        );
      }
    },
    [bt, stopMediaTracks],
  );

  const moveBy = useCallback((dx: number, dy: number) => {
    setPlayerPos((prev) => ({
      x: clampCoord(prev.x + dx),
      y: clampCoord(prev.y + dy),
    }));
  }, []);

  const handleFloorClick = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextX = ((event.clientX - rect.left) / rect.width) * 100;
    const nextY = ((event.clientY - rect.top) / rect.height) * 100;
    setPlayerPos({ x: clampCoord(nextX), y: clampCoord(nextY) });
  };

  const handleFloorKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const key = event.key.toLowerCase();
    if (key === "w" || event.key === "ArrowUp") {
      event.preventDefault();
      moveBy(0, -STEP_PCT);
    } else if (key === "s" || event.key === "ArrowDown") {
      event.preventDefault();
      moveBy(0, STEP_PCT);
    } else if (key === "a" || event.key === "ArrowLeft") {
      event.preventDefault();
      moveBy(-STEP_PCT, 0);
    } else if (key === "d" || event.key === "ArrowRight") {
      event.preventDefault();
      moveBy(STEP_PCT, 0);
    }
  };

  return (
    <section
      data-testid="plaza-spatial-floor-canvas"
      aria-label={bt("구인 광장 지도", "Recruiting plaza map")}
      className="flex flex-col gap-3 rounded-xl border border-line bg-card p-3.5 text-xs text-fg [word-break:keep-all] sm:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Compass className="size-4 shrink-0 text-accent" strokeWidth={1.5} aria-hidden="true" />
          <div className="min-w-0">
            <h4 className="text-xs font-semibold text-fg">
              {bt("광장 지도", "Plaza map")}
            </h4>
            <p className="text-[11px] text-fg-3">
              {bt(
                "광장을 누르거나 방향키·WASD로 움직여 가까운 부스에 말을 걸어요. 부스는 예시예요.",
                "Click the map or use the arrow keys or WASD to walk up to a booth. Booths are examples.",
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="plaza-webrtc-zero-cost-guard"
            className="inline-flex items-center gap-1 px-1 py-1 text-[11px] text-fg-3"
          >
            <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
            {bt("카메라·마이크는 이 기기 안에서만 써요", "Camera and mic stay on this device")}
          </span>
          <span
            data-testid="plaza-presence-honest-badge"
            className="inline-flex items-center gap-1 rounded-md border border-line bg-panel px-2 py-1 text-[11px] tabular-nums text-fg-2"
          >
            <Radio className="size-3 shrink-0 text-accent" aria-hidden="true" />
            {bt(
              `예시 부스 ${booths.length}곳 · 실시간 접속 ${livePeers.length + 1}명`,
              `${booths.length} example booths · ${livePeers.length + 1} online`,
            )}
            {streamConnected
              ? bt(" (스트림 연결)", " (stream connected)")
              : broadcastActive
                ? bt(" (다중탭 동기화)", " (synced across tabs)")
                : bt(" (로컬 단독)", " (this device only)")}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel p-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("광장 구역 빠른 이동", "Jump to a zone")}>
          {PLAZA_FLOOR_ZONES.map((zone) => {
            const active = currentZone.id === zone.id;
            return (
              <button
                key={zone.id}
                type="button"
                data-testid={`plaza-zone-warp-${zone.id}`}
                aria-pressed={active}
                onClick={() => setPlayerPos({ x: zone.centerX, y: zone.centerY })}
                className={`min-h-11 rounded-lg border px-2.5 text-[11px] font-medium transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none sm:min-h-8 ${
                  active
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:border-accent/45 hover:text-fg"
                }`}
              >
                {bt(zone.labelKo, zone.labelEn)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={bt("캠 및 마이크 미리보기", "Camera and mic preview")}>
          <button
            type="button"
            data-testid="plaza-toggle-cam-btn"
            aria-pressed={camEnabled}
            onClick={() => void syncMediaDevices(!camEnabled, micEnabled)}
            className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border px-3 text-[11px] font-medium transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none sm:min-h-8 ${
              camEnabled
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:text-fg"
            }`}
          >
            {camEnabled ? <Camera className="size-3.5" aria-hidden="true" /> : <CameraOff className="size-3.5" aria-hidden="true" />}
            {camEnabled ? bt("캠 끄기", "Turn camera off") : bt("캠 미리보기", "Preview camera")}
          </button>
          <button
            type="button"
            data-testid="plaza-toggle-mic-btn"
            aria-pressed={micEnabled}
            onClick={() => void syncMediaDevices(camEnabled, !micEnabled)}
            className={`inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border px-3 text-[11px] font-medium transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none sm:min-h-8 ${
              micEnabled
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-card text-fg-2 hover:text-fg"
            }`}
          >
            {micEnabled ? <Mic className="size-3.5" aria-hidden="true" /> : <MicOff className="size-3.5" aria-hidden="true" />}
            {micEnabled ? bt("마이크 음소거", "Mute mic") : bt("마이크 켜기", "Turn mic on")}
          </button>
        </div>
      </div>

      {mediaErrorKo ? (
        <p data-testid="plaza-media-fallback-notice" role="status" className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-[11px] text-warn">
          {mediaErrorKo}
        </p>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <div className="relative h-80 w-full select-none overflow-hidden rounded-xl border border-line bg-panel sm:h-96">
            {/* 클릭 이동·WASD/방향키 조작용 시맨틱 인터랙티브 바닥 레이어 */}
            <button
              type="button"
              data-testid="plaza-spatial-map-surface"
              aria-label={`${bt("광장 지도 · 현재 위치", "Plaza map · You are in")} ${bt(currentZone.labelKo, currentZone.labelEn)} (${playerPos.x}%, ${playerPos.y}%) · ${bt("클릭 또는 방향키·WASD로 이동", "Click or use arrow keys or WASD to move")}`}
              onClick={handleFloorClick}
              onKeyDown={handleFloorKeyDown}
              className="absolute inset-0 z-0 size-full cursor-crosshair bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
            />
            {/* 6개 Calm Atelier 구역 그리드 (상단 헤더 밴드 예약, 하단 바닥 영역에 아바타·부스 배치) */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-2 gap-1.5 p-2">
              {PLAZA_FLOOR_ZONES.map((zone) => {
                const active = currentZone.id === zone.id;
                return (
                  <div
                    key={zone.id}
                    data-zone-id={zone.id}
                    className={`flex flex-col justify-start rounded-lg border p-2 transition-colors duration-150 motion-reduce:transition-none ${
                      active
                        ? "border-accent/55 bg-accent-soft/45"
                        : "border-line/80 bg-card/75"
                    }`}
                  >
                    <div className="border-b border-line/55 pb-1">
                      <span className="block truncate text-[11px] font-semibold leading-tight text-fg">
                        {bt(zone.shortLabelKo, zone.shortLabelEn)}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] leading-[1.25] text-fg-3">
                        {bt(zone.descriptionKo, zone.descriptionEn)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {(() => {
              const mapVisualX = (x: number) => Math.min(90, Math.max(10, x));
              const mapVisualY = (y: number) => {
                // 각 구역 셀의 상단 헤더 밴드(~23%) 아래 바닥 영역으로 핀·말풍선·아바타를 안전하게 배치한다.
                if (y < 50) return 26 + (Math.max(0, y) / 50) * 19;
                return 76 + ((Math.min(100, y) - 50) / 50) * 18;
              };
              const playerVisualX = mapVisualX(playerPos.x);
              const playerVisualY = mapVisualY(playerPos.y);
              return (
                <>
                  {/* 근접 반경 링 */}
                  <div
                    aria-hidden="true"
                    data-testid="plaza-proximity-ring"
                    style={{
                      left: `${playerVisualX}%`,
                      top: `${playerVisualY}%`,
                      width: `${proximityRadius * 2}%`,
                      height: `${proximityRadius * 2}%`,
                    }}
                    className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-accent/60 bg-accent-soft/20 transition-[left,top,width,height] duration-150 motion-reduce:transition-none"
                  />

                  {/* 예시 부스 아바타 핀 (예시 부스 명시) */}
                  {booths.map((booth) => (
                    <button
                      key={booth.avatar.id}
                      type="button"
                      data-testid={`plaza-booth-pin-${booth.avatar.id}`}
                      data-presence-kind="seed-showcase"
                      data-in-proximity={booth.inProximity ? "true" : "false"}
                      onClick={(event) => {
                        event.stopPropagation();
                        setPlayerPos({ x: booth.x, y: booth.y });
                      }}
                      style={{ left: `${mapVisualX(booth.x)}%`, top: `${mapVisualY(booth.y)}%` }}
                      className={`absolute flex min-h-8 -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium shadow-sm transition-[background-color,border-color,transform] duration-150 motion-reduce:transition-none ${
                        booth.inProximity
                          ? "z-20 border-accent bg-accent text-on-accent"
                          : "z-10 border-line bg-card text-fg-2 hover:border-accent/50 hover:text-fg"
                      }`}
                      title={`${booth.avatar.nickname} (${booth.geo?.cityLabelKo ?? bt("서울", "Seoul")} · ${bt("예시 부스", "example booth")})`}
                    >
                      <span className="max-w-20 truncate">{booth.avatar.nickname.split("_")[0]}</span>
                      <span className="rounded bg-fg/15 px-1 text-[9px]">{bt("예시", "Example")}</span>
                    </button>
                  ))}

                  {/* 실시간 BroadcastChannel 동시 접속 탭 피어 */}
                  {livePeers.map((peer) => (
                    <div
                      key={peer.peerId}
                      data-testid={`plaza-live-peer-${peer.peerId}`}
                      data-presence-kind="live-peer"
                      style={{ left: `${mapVisualX(peer.x)}%`, top: `${mapVisualY(peer.y)}%` }}
                      className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-full border border-good bg-good/15 px-2 py-0.5 text-[10px] font-semibold text-good"
                    >
                      <span>{peer.nickname || bt("실시간 접속 동료", "Live visitor")}</span>
                      <span className="text-[9px]">{bt("실시간 접속", "Live")}</span>
                    </div>
                  ))}

                  {/* 내 플레이어 아바타 */}
                  <div
                    data-testid="plaza-player-avatar"
                    style={{ left: `${playerVisualX}%`, top: `${playerVisualY}%` }}
                    className="pointer-events-none absolute z-30 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center transition-[left,top] duration-150 motion-reduce:transition-none"
                  >
                    <span className="rounded-full border-2 border-card bg-fg px-2 py-0.5 text-[10px] font-semibold text-canvas shadow">
                      {bt("나", "Me")} · {bt(currentZone.shortLabelKo, currentZone.shortLabelEn)}
                    </span>
                  </div>
                </>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-3">
            <span data-testid="plaza-player-coords" className="tabular-nums">
              {bt("현재 구역:", "Zone:")} <strong className="font-semibold text-fg">{bt(currentZone.labelKo, currentZone.labelEn)}</strong> · {bt("좌표", "Position")} ({playerPos.x}%, {playerPos.y}%)
            </span>
            <label className="inline-flex items-center gap-2">
              <span>{bt("근접 반경", "Nearby range")}</span>
              <input
                type="range"
                min={16}
                max={36}
                step={2}
                value={proximityRadius}
                aria-label={bt("근접 반경 조절", "Adjust nearby range")}
                onChange={(e) => setProximityRadius(Number(e.target.value))}
                className="h-11 w-28 cursor-pointer accent-accent"
              />
              <span className="w-8 text-right tabular-nums text-fg-2">{proximityRadius}%</span>
            </label>
          </div>
        </div>

        <aside className="flex flex-col gap-2.5 rounded-xl border border-line bg-panel p-3">
          {camEnabled ? (
            <div className="overflow-hidden rounded-lg border border-line bg-card p-2">
              <p className="mb-1 text-[11px] font-medium text-fg-2">{bt("내 웹캠 미리보기 (로컬 전용 · 미전송)", "My camera preview (stays on this device)")}</p>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-28 w-full rounded-md bg-panel object-cover"
              />
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2">
            <h5 className="flex items-center gap-1.5 text-xs font-semibold text-fg">
              <Users className="size-3.5 text-accent" aria-hidden="true" />
              {bt(`근접 반경 내 감지 부스 (${nearbyBooths.length}곳)`, `Booths nearby (${nearbyBooths.length})`)}
            </h5>
            <span className="text-[10px] tabular-nums text-fg-3">
              {bt(`실시간 접속 피어 ${nearbyLivePeers.length}명`, `${nearbyLivePeers.length} visitors nearby`)}
            </span>
          </div>

          {nearbyBooths.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line bg-card px-3 py-4 text-center text-[11px] text-fg-3">
              {bt(
                "근접 반경에 부스가 없어요. 위 구역 버튼을 누르거나 광장을 클릭해 부스 근처로 이동해 보세요.",
                "No booths nearby. Pick a zone above or click the map to move closer.",
              )}
            </p>
          ) : (
            <ul
              data-testid="plaza-nearby-booth-list"
              className="max-h-56 space-y-2 overflow-y-auto overscroll-contain pr-0.5"
            >
              {nearbyBooths.map((booth) => (
                <li
                  key={booth.avatar.id}
                  data-testid={`plaza-nearby-booth-${booth.avatar.id}`}
                  className="rounded-lg border border-line bg-card p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-semibold text-fg">{booth.avatar.nickname}</span>
                    <span className="rounded border border-line bg-panel px-1.5 py-0.5 text-[10px] text-fg-3">
                      {bt("예시 부스", "Example booth")} · {booth.geo?.cityLabelKo ?? bt("서울", "Seoul")}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-fg-3">
                    {booth.roleLabelKo} · {booth.overlap.summaryKo}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {onFocusBoothChat ? (
                      <button
                        type="button"
                        onClick={() => onFocusBoothChat(booth.avatar)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2.5 text-[11px] font-medium text-fg-2 hover:border-accent/50 hover:text-fg sm:min-h-8"
                      >
                        <MessageSquare className="size-3" aria-hidden="true" />
                        {bt("대화 연결", "Message")}
                      </button>
                    ) : null}
                    {onQuickInviteBooth ? (
                      <button
                        type="button"
                        onClick={() => onQuickInviteBooth(booth.avatar)}
                        className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg bg-accent px-2.5 text-[11px] font-medium text-on-accent hover:opacity-90 sm:min-h-8"
                      >
                        <UserPlus className="size-3" aria-hidden="true" />
                        {bt("바로 초대", "Invite")}
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  );
}
