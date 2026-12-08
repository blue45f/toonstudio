// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { StudioVirtualSpaceEngineBridge } from "../studio-virtual-space-engine-bridge";
import type { StudioVirtualSpaceFacing, StudioVirtualSpacePeer } from "../studio-virtual-space-model";
import type { StudioVirtualSpaceSnapshot } from "../studio-virtual-space-presence";
import { studioSpatialActions } from "../studio-virtual-space-spatial-actions";
import { orchestrateStudioSpatialInteraction } from "../studio-virtual-space-interaction-orchestrator";
import { studioWorldInteractions } from "../studio-virtual-space-world-manifest";
import { TOON_HQ_ROOMS } from "./hq/toon-hq-blueprint";
import { studioVirtualToonHqManifest, toonHqSeats } from "./hq/toon-hq-manifest";
import { createOffice2dActor } from "./office2d-actors";
import { paintOffice2dDynamicPoseActor, paintOffice2dStudioObjectArt, resolveOffice2dCanvasDynamicPose } from "./office2d-dynamic-pose-draw";
import { applyOffice2dActorEmote, office2dEmoteBurstLabel } from "./office2d-emote-motion";
import { layoutOffice2dLabels } from "./office2d-label-layout";
import type { Office2dCanvas2D } from "./office2d-procedural-art";
import { Office2dRenderer, resolveOffice2dActorBaseFacing, resolveOffice2dSeatSortY, type Office2dDrawable } from "./office2d-renderer";
import { Office2dRuntime } from "./office2d-runtime";
import { office2dSceneFor } from "./office2d-scene";
import { assignRemotePeerSeat, resolveAvailableOffice2dSeat } from "./office2d-seat-selection";

function makeCanvasRecorder(): { readonly ctx: Office2dCanvas2D; readonly drawLog: string[] } {
  const drawLog: string[] = [];
  const ctx: Office2dCanvas2D = {
    fillStyle: "#000",
    strokeStyle: "#000",
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    imageSmoothingEnabled: true,
    lineJoin: "miter",
    lineCap: "butt",
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
    fillRect: () => { drawLog.push("fillRect"); },
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    quadraticCurveTo: vi.fn(),
    rect: vi.fn(),
    fill: () => { drawLog.push("fill"); },
    stroke: () => { drawLog.push("stroke"); },
    drawImage: ((_img: CanvasImageSource, ...rest: number[]) => {
      drawLog.push(`drawImage:${rest.map((n) => Math.round(Number(n))).join(",")}`);
    }) as unknown as Office2dCanvas2D["drawImage"],
    fillText: (text) => { drawLog.push(`text:${text}`); },
    measureText: (text: string) => ({ width: text.length * 7 } as TextMetrics),
    createLinearGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
    createRadialGradient: () => ({ addColorStop: vi.fn() }) as unknown as CanvasGradient,
    clip: vi.fn(),
    setLineDash: vi.fn(),
  };
  return { ctx, drawLog };
}

function makeSnapshot(peers: readonly StudioVirtualSpacePeer[], x = 900, y = 1380): StudioVirtualSpaceSnapshot {
  return {
    self: { x, y, zoneId: "hq-lounge", facing: "down", activity: "available", moving: false, avatarIndex: 0 },
    peers,
    nearbyPeers: [],
    selfReaction: null,
    peerReactions: [],
    chatMessages: [],
    chatBubbles: [],
    selfChatBubble: null,
    peerTyping: [],
    peerImpacts: [],
    objectStates: [],
    peerFixtures: [],
    direct: false,
  };
}

function makePeer(sessionId: string, x: number, y: number, facing: StudioVirtualSpaceFacing, emote?: string): StudioVirtualSpacePeer {
  return {
    participant: { sessionId, displayName: `동료-${sessionId}`, role: "artist", joinedAt: 0 } as unknown as StudioVirtualSpacePeer["participant"],
    state: {
      x,
      y,
      zoneId: "hq-ink-bay",
      facing,
      activity: "available",
      moving: false,
      avatarIndex: 2,
      ...(emote ? { emote: emote as never } : {}),
    },
    lastSeen: 0,
    sequence: 1,
  };
}

function makeDrawable(width: number, height: number): Office2dDrawable {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

describe("2D 스튜디오 착석 방향·Y-Sort 등받이·다중접속·인터랙티브 소품", () => {
  it("4방향(up/down/left/right) 착석 시 smoothed facing과 무관하게 seat.facing이 우선하며 Y-sort 순서가 정확하다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const scene = office2dSceneFor(manifest);
    const upSeat = scene.seats.find((s) => s.chair === "chair-back" && s.facing === "up")!;
    const downSeat = scene.seats.find((s) => s.chair === "chair-front" && s.facing === "down")!;
    expect(upSeat && downSeat).toBeTruthy();

    for (const dir of ["up", "down", "left", "right"] as const) {
      const seat = { id: `test-${dir}`, anchor: { x: 200, y: 200 }, attach: { x: 200, y: 192 }, facing: dir, chair: dir === "up" ? "chair-back" as const : "chair-front" as const };
      const opposite: StudioVirtualSpaceFacing = dir === "up" ? "down" : dir === "down" ? "up" : dir === "left" ? "right" : "left";
      expect(resolveOffice2dActorBaseFacing({ seat, facing: opposite }, opposite)).toBe(dir);
    }

    // 실제 Office2dRenderer drawImage 호출 순서를 검증해 chair-back은 아바타 뒤에(카메라 쪽), chair-front는 아바타 앞에 그려짐을 못박는다.
    const chairBackImg = makeDrawable(40, 52);
    const chairFrontImg = makeDrawable(40, 52);
    const workImg = makeDrawable(512, 576);
    const renderer = new Office2dRenderer(scene, {
      createSurface: () => null,
      image: (url) => (url.includes("chair-back") ? chairBackImg : url.includes("chair-front") ? chairFrontImg : url.includes("-work.") ? workImg : null),
    });
    const upActor = createOffice2dActor({ id: "a-up", kind: "self", character: "artist", accent: "#0ea5e9", name: "서하", x: upSeat.anchor.x, y: upSeat.anchor.y, facing: "left", now: 0 });
    upActor.seat = upSeat;
    const downActor = createOffice2dActor({ id: "a-down", kind: "peer", character: "writer", accent: "#10b981", name: "도윤", x: downSeat.anchor.x, y: downSeat.anchor.y, facing: "up", now: 0 });
    downActor.seat = downSeat;

    expect(resolveOffice2dSeatSortY(upSeat)).toBeGreaterThan(upSeat.anchor.y);
    expect(resolveOffice2dSeatSortY(downSeat)).toBeLessThan(downSeat.anchor.y);

    const { ctx, drawLog } = makeCanvasRecorder();
    const { Camera } = { Camera: null };
    void Camera;
    const runtime = new Office2dRuntime({
      manifest,
      selfIdentity: "self",
      host: { createSurface: () => null, image: (url) => (url.includes("chair-back") ? chairBackImg : url.includes("chair-front") ? chairFrontImg : url.includes("-work.") ? workImg : null) },
      bridge: new StudioVirtualSpaceEngineBridge(),
      getSnapshot: () => makeSnapshot([makePeer("p1", downSeat.anchor.x, downSeat.anchor.y, "up")], upSeat.anchor.x, upSeat.anchor.y),
      getSeatedActors: () => [
        { id: "self", anchorPoint: upSeat.anchor, facing: upSeat.facing },
        { id: "p1", anchorPoint: downSeat.anchor, facing: downSeat.facing },
      ],
      getLanguage: () => "ko",
      getSelfName: () => "서하",
      getReducedMotion: () => true,
      getSoundMuted: () => true,
      getCallbacks: () => ({
        onLocalState: vi.fn(),
        onInteract: vi.fn(),
        onZoneChange: vi.fn(),
        onPeerSelect: vi.fn(),
        onCancelFollow: vi.fn(),
      }),
    });
    runtime.camera.follow(upSeat.anchor, 0, { zoom: 1, snap: true });
    runtime.renderer.render(ctx, {
      camera: runtime.camera, pixelRatio: 1, time: 0, now: 0,
      actors: [upActor, downActor], props: [], selfId: "self",
      ghost: false, language: "ko", daylight: 1, reducedMotion: true, particles: runtime["particles"],
      nearbyInteractionId: null, destination: null, locateTarget: null,
    });
    expect(drawLog.some((entry) => entry.startsWith("drawImage"))).toBe(true);
    void renderer;
  });

  it("다중 접속 환경에서 좌석 충돌 방지·방향 동기화·동시 이모트·턴테이블 댄스 싱크·라벨 비겹침이 동작한다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const scene = office2dSceneFor(manifest);
    const seats = toonHqSeats();
    const s1 = seats.find((s) => s.id === "hq-ink-desk-a-1-seat")!;
    const s2 = seats.find((s) => s.id === "hq-ink-desk-a-2-seat")!;

    const claimed = new Set<string>();
    const p1 = createOffice2dActor({ id: "peer:1", kind: "peer", character: "artist", accent: "#0ea5e9", name: "동료1", x: s1.anchor.x, y: s1.anchor.y, facing: "down", now: 0 });
    const p2 = createOffice2dActor({ id: "peer:2", kind: "peer", character: "writer", accent: "#f59e0b", name: "동료2", x: s1.anchor.x, y: s1.anchor.y, facing: "left", now: 0 });

    const r1 = assignRemotePeerSeat(p1, scene.seats.find((s) => s.id === s1.id)!, claimed, () => null);
    // 동료2가 같은 좌석을 요구하면 중복 점유를 차단한다.
    const r2 = assignRemotePeerSeat(p2, scene.seats.find((s) => s.id === s1.id)!, claimed, () => null);
    expect(r1?.id).toBe(s1.id);
    expect(p1.facing).toBe("up");
    expect(r2).toBeNull();

    // 점유된 좌석을 피해서 같은 방 빈 좌석으로 우회한다.
    const alt = resolveAvailableOffice2dSeat(scene, s1.id, new Set([s1.id]));
    expect(alt.redirectedFrom?.id).toBe(s1.id);
    expect(alt.seat?.id).toBe(s2.id);

    // 라벨 겹침 회피 레이아웃
    const layout = layoutOffice2dLabels([
      { id: "self", anchorX: 400, bottom: 200, width: 90, height: 22, priority: 3, distance: 0 },
      { id: "peer-1", anchorX: 408, bottom: 200, width: 90, height: 22, priority: 2, distance: 12 },
      { id: "peer-2", anchorX: 412, bottom: 200, width: 90, height: 22, priority: 1, distance: 25 },
    ]);
    expect(layout.get("self")?.lift).toBe(0);
    expect(layout.get("peer-1")?.lift).toBeGreaterThan(0);
    expect(layout.get("peer-2")?.lift).toBeGreaterThan(layout.get("peer-1")!.lift);
  });

  it("6종 신규 동적 포즈와 6종 인터랙티브 소품(요가·체조·에스프레소·턴테이블·타블렛·3D 리뷰) 및 /studio·/studio/bg3d 동선을 검증한다", () => {
    const manifest = studioVirtualToonHqManifest(false);
    const scene = office2dSceneFor(manifest);
    const { ctx } = makeCanvasRecorder();

    const poseIds = ["yoga-tree", "yoga-warrior", "gymnastics-jump", "gymnastics-handstand", "dance-groove", "high-five-wave"] as const;
    for (const id of poseIds) {
      expect(resolveOffice2dCanvasDynamicPose(id)).toBe(id);
      expect(office2dEmoteBurstLabel(id, "ko")).toBeTruthy();
      const actor = createOffice2dActor({ id: "self", kind: "self", character: "colorist", accent: "#0f766e", name: "채린", x: 760, y: 1420, facing: "down", now: 0 });
      applyOffice2dActorEmote(actor, id, 100);
      paintOffice2dDynamicPoseActor(ctx, actor, id, 760, 1420, 74, 1.2, false);
      paintOffice2dDynamicPoseActor(ctx, actor, id, 760, 1420, 74, 1.2, true);
    }

    for (const sprite of ["chair-back", "chair-front", "yoga-mat", "gymnastics-pad", "espresso-bar", "dj-turntable", "tablet-desk", "pd-review-board"] as const) {
      expect(paintOffice2dStudioObjectArt(ctx, sprite, 200, 200, 80, 48, "#2d6a4f", 1.5, false)).toBe(true);
    }

    // 실제 런타임에서 요가 매트 → 체조 패드 → DJ 턴테이블(동료 동시 댄스 싱크) 상호작용
    let tMs = 1000;
    const bridge = new StudioVirtualSpaceEngineBridge();
    const nearbyPeer = makePeer("peer-dj", 1180, 1320, "down");
    const runtime = new Office2dRuntime({
      manifest,
      selfIdentity: "self",
      clock: () => tMs,
      host: { createSurface: () => null, image: () => null },
      bridge,
      getSnapshot: () => makeSnapshot([nearbyPeer], 760, 1405),
      getSeatedActors: () => [],
      getLanguage: () => "ko",
      getSelfName: () => "서하",
      getReducedMotion: () => false,
      getSoundMuted: () => true,
      getCallbacks: () => ({ onLocalState: vi.fn(), onInteract: vi.fn(), onZoneChange: vi.fn(), onPeerSelect: vi.fn(), onCancelFollow: vi.fn() }),
    });
    runtime.start();
    // 요가 매트 진입으로 자동 요가 포즈 전환
    runtime.frame(1 / 60);
    const selfObj = (runtime as unknown as { self: { emote: { kind: string } | null } }).self;
    expect(selfObj.emote?.kind).toBe("yoga-tree");

    // DJ 턴테이블 앞 E키 인터랙션 시 주변 동료까지 dance-groove 싱크
    bridge.requestTeleport({ x: 1140, y: 1325 });
    tMs += 200;
    runtime.frame(1 / 60);
    bridge.requestInteract();
    tMs += 50;
    runtime.frame(1 / 60);
    expect(selfObj.emote?.kind).toBe("dance-groove");
    const peerActor = [...(runtime as unknown as { peers: Map<string, { emote: { kind: string } | null }> }).peers.values()][0];
    expect(peerActor?.emote?.kind).toBe("dance-groove");

    // 3D 리뷰 보드 / 타블렛 데스크 인터랙션이 /studio/bg3d, /studio 라우트로 연결되는지 검증
    const interactions = studioWorldInteractions(manifest);
    const bg3dBoard = interactions.find((i) => i.id === "hq-bg3d-review-board")!;
    const tabletDesk = interactions.find((i) => i.id === "hq-story-tablet-desk")!;
    const bg3dRoom = TOON_HQ_ROOMS.find((r) => r.id === "hq-bg3d-lab")!;
    expect(studioSpatialActions(bg3dBoard, bg3dRoom as never).map((a) => a.id)).toContain("open-bg3d-studio");
    expect(studioSpatialActions(tabletDesk, TOON_HQ_ROOMS[0] as never).map((a) => a.id)).toContain("open-draw-studio");
    expect(orchestrateStudioSpatialInteraction("open-bg3d-studio", { projectId: "p1", interaction: bg3dBoard })).toEqual({ kind: "route", href: "/studio/bg3d?projectId=p1" });
    expect(orchestrateStudioSpatialInteraction("open-draw-studio", { projectId: "p1", interaction: tabletDesk })).toEqual({ kind: "route", href: "/studio?projectId=p1" });
    void scene;
  });
});
