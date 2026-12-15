/**
 * QR 폰 팔레트 리모컨(`#session=...&mode=qr-palette`) 및
 * E-Ink 무애니메이션 흑백 교정 보드(`/studio/companion/review?view=eink-redline...`) 전용 뷰.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { Palette, SunMedium, CheckSquare } from "lucide-react";

import { QR_PALETTE_OKLCH_SWATCHES } from "./multi-device-guide-catalog";
import { QR_REMOTE_CHANNEL_NAME } from "../companion/companion-hash-route";

export function StudioCompanionQrPaletteView({
  sessionId,
}: {
  readonly sessionId: string | null;
}): ReactElement {
  const [selectedSwatchId, setSelectedSwatchId] = useState(QR_PALETTE_OKLCH_SWATCHES[0]!.id);
  const [azimuthDeg, setAzimuthDeg] = useState(30);
  const [peerConnected, setPeerConnected] = useState(false);
  const [statusKo, setStatusKo] = useState(
    sessionId
      ? "휴대폰 팔레트·조명 리모컨이 준비됐어요. 스와치나 조명 각도를 눌러 보세요."
      : "단독 리모컨 체험 모드입니다. /devices에서 발급한 QR 주소를 열면 실시간 연동돼요.",
  );
  const channelsRef = useRef<BroadcastChannel[]>([]);
  const seqRef = useRef(0);

  useEffect(() => {
    setPeerConnected(false);
    if (typeof BroadcastChannel === "undefined") {
      channelsRef.current = [];
      return;
    }
    const opened: BroadcastChannel[] = [];
    const channelNames = sessionId
      ? [`${QR_REMOTE_CHANNEL_NAME}:${sessionId}`, QR_REMOTE_CHANNEL_NAME]
      : [QR_REMOTE_CHANNEL_NAME];
    const handleAckMessage = (event: MessageEvent<unknown>): void => {
      const payload = event.data as { kind?: unknown; sessionId?: unknown } | null;
      if (!payload || typeof payload !== "object") return;
      if (payload.kind !== "qr-remote-pong" && payload.kind !== "qr-remote-ack") return;
      if (sessionId && typeof payload.sessionId === "string" && payload.sessionId !== sessionId) return;
      setPeerConnected(true);
      setStatusKo((prev) =>
        prev.includes("스튜디오 탭과 실시간 연동됨")
          ? prev
          : "스튜디오 탭과 실시간 연동됨",
      );
    };
    for (const name of channelNames) {
      try {
        const channel = new BroadcastChannel(name);
        channel.addEventListener("message", handleAckMessage);
        opened.push(channel);
      } catch {
        // Ignore unavailable broadcast channel instances.
      }
    }
    channelsRef.current = opened;
    if (sessionId) {
      for (const channel of opened) {
        try {
          channel.postMessage({
            kind: "qr-remote-ping",
            sessionId,
            source: "qr-mobile-remote",
          });
        } catch {
          // Ignore closed channel during teardown.
        }
      }
    }
    return () => {
      for (const channel of opened) {
        channel.removeEventListener("message", handleAckMessage);
        channel.close();
      }
      channelsRef.current = [];
    };
  }, [sessionId]);

  const broadcastMessage = (payload: Record<string, unknown>): void => {
    for (const channel of channelsRef.current) {
      try {
        channel.postMessage(payload);
      } catch {
        // Ignore closed channel during unmount.
      }
    }
  };

  const deliveryLabelKo = peerConnected
    ? "스튜디오 탭과 실시간 연동됨"
    : sessionId
      ? "로컬 적용됨 · 같은 브라우저의 스튜디오 탭으로 전달 시도됨"
      : "로컬 반영됨";

  const sendSwatch = (swatch: (typeof QR_PALETTE_OKLCH_SWATCHES)[number]): void => {
    setSelectedSwatchId(swatch.id);
    seqRef.current += 1;
    broadcastMessage({
      kind: "palette-swatch",
      source: "qr-mobile-remote",
      sessionId,
      seq: seqRef.current,
      labelKo: swatch.labelKo,
      cssOklch: swatch.cssOklch,
      l: swatch.l,
      c: swatch.c,
      h: swatch.h,
    });
    setStatusKo(`${swatch.labelKo} (${swatch.cssOklch}) · ${deliveryLabelKo}`);
  };

  const nudgeLight = (delta: number): void => {
    const next = (((azimuthDeg + delta + 180) % 360) + 360) % 360 - 180;
    setAzimuthDeg(next);
    seqRef.current += 1;
    broadcastMessage({
      kind: "light-angle",
      source: "qr-mobile-remote",
      sessionId,
      seq: seqRef.current,
      azimuthDeg: next,
      elevationDeg: 35,
      intensity: 0.85,
    });
    setStatusKo(`3D 조명 방위각 ${next}° · ${deliveryLabelKo}`);
  };

  return (
    <div
      data-testid="studio-tools-companion-root"
      data-companion-surface="qr-palette"
      className="min-h-dvh bg-canvas px-4 py-6 text-fg"
    >
      <div
        data-testid="studio-companion-qr-palette-view"
        className="mx-auto max-w-md space-y-4 rounded-2xl border border-line bg-card p-5 shadow-sm"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div className="min-w-0">
            <h1 className="text-base font-bold text-fg [word-break:keep-all]">
              모바일 팔레트 · 3D 조명 리모컨
            </h1>
            <p className="mt-0.5 text-xs text-fg-2 tabular-nums [word-break:keep-all]">
              {sessionId ? `페어링 세션 · ${sessionId.slice(0, 14)}` : "독립 체험 모드 · /studio/tools-companion"}
            </p>
          </div>
          <span className="inline-flex min-h-8 shrink-0 items-center rounded-full border border-good/50 bg-good-soft px-2.5 text-xs font-semibold text-good">
            {peerConnected ? "실시간 연동됨" : sessionId ? "연결 대기" : "체험 모드"}
          </span>
        </header>

        <p role="status" className="rounded-xl border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 [word-break:keep-all]">
          {statusKo}
        </p>

        <section className="space-y-2" aria-label="팔레트 스와치">
          <h2 className="flex items-center gap-1.5 text-xs font-bold text-fg">
            <Palette className="size-4 text-accent" aria-hidden="true" />
            원고 대표 팔레트 스와치
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {QR_PALETTE_OKLCH_SWATCHES.map((swatch) => {
              const active = swatch.id === selectedSwatchId;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => sendSwatch(swatch)}
                  className={`flex min-h-12 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] ${
                    active ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg hover:bg-raised"
                  }`}
                >
                  <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-line" style={{ backgroundColor: swatch.cssOklch }} />
                  <span className="truncate">{swatch.labelKo}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2 rounded-xl border border-line bg-panel p-3.5" aria-label="3D 조명 각도 조절">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-bold text-fg">
              <SunMedium className="size-4 text-accent" aria-hidden="true" />
              3D 키라이트 각도
            </span>
            <span className="font-semibold tabular-nums text-fg-2">{azimuthDeg}°</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => nudgeLight(-30)} className="min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised">
              반시계 -30°
            </button>
            <button type="button" onClick={() => nudgeLight(30)} className="min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised">
              시계 +30°
            </button>
          </div>
        </section>

        <footer className="flex flex-wrap gap-2 border-t border-line pt-3">
          <a href="/devices" className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg hover:bg-raised">
            기기 허브 (/devices)
          </a>
          <a href="/studio" className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-accent bg-accent px-3 text-xs font-semibold text-on-accent hover:bg-accent-2">
            스튜디오 열기
          </a>
        </footer>
      </div>
    </div>
  );
}

export function StudioCompanionEinkReviewView({
  episode,
  page,
}: {
  readonly episode: string;
  readonly page: number;
}): ReactElement {
  const [notes, setNotes] = useState<string[]>([
    `${episode} ${page}쪽 · 말풍선 여백·대사 오탈자 1차 검수 대기`,
  ]);
  const [draft, setDraft] = useState("");

  const addRedlineNote = (): void => {
    const clean = draft.trim();
    if (!clean) return;
    setNotes((prev) => [`${episode} ${page}쪽 · ${clean}`, ...prev]);
    setDraft("");
  };

  return (
    <div
      data-testid="studio-tools-companion-root"
      data-companion-surface="eink-redline"
      data-contrast="mono"
      data-motion="none"
      className="min-h-dvh bg-canvas px-4 py-6 text-fg"
    >
      <div
        data-testid="studio-companion-eink-review-view"
        className="mx-auto max-w-xl space-y-4 rounded-xl border-2 border-fg bg-card p-5"
      >
        <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-fg pb-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-fg-2">
              E-INK MONO REDLINE · NO MOTION
            </p>
            <h1 className="text-lg font-bold text-fg [word-break:keep-all]">
              원고 흑백 교정 보드 ({episode} · {page}쪽)
            </h1>
          </div>
          <span className="inline-flex min-h-9 items-center rounded border border-fg px-2.5 text-xs font-bold text-fg">
            고대비 흑백 · 15 KB/s 절전
          </span>
        </header>

        <div className="space-y-2 rounded-lg border border-fg/40 bg-panel p-3.5">
          <label htmlFor="eink-note-input" className="block text-xs font-bold text-fg">
            교정 메모 기록 (전송 시 델타 압축)
          </label>
          <div className="flex gap-2">
            <input
              id="eink-note-input"
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="예: 3컷 턱선 수정, 대사 줄바꿈 확인"
              className="min-h-11 flex-1 rounded-lg border border-fg bg-card px-3 text-xs text-fg"
            />
            <button
              type="button"
              onClick={addRedlineNote}
              className="min-h-11 shrink-0 rounded-lg border-2 border-fg bg-fg px-4 text-xs font-bold text-canvas"
            >
              메모 추가
            </button>
          </div>
        </div>

        <ul className="space-y-2" aria-label="교정 레드라인 목록">
          {notes.map((entry, idx) => (
            <li key={`${entry}-${idx}`} className="flex items-start gap-2 rounded-lg border border-fg/35 bg-card p-3 text-xs font-semibold text-fg [word-break:keep-all]">
              <CheckSquare className="mt-0.5 size-4 shrink-0 text-fg" aria-hidden="true" />
              <span>{entry}</span>
            </li>
          ))}
        </ul>

        <footer className="flex flex-wrap gap-2 border-t border-fg/30 pt-3">
          <a href="/devices" className="inline-flex min-h-11 items-center rounded-lg border border-fg px-3 text-xs font-bold text-fg">
            기기 허브로 돌아가기
          </a>
          <a href="/studio" className="inline-flex min-h-11 items-center rounded-lg border border-fg bg-fg px-3 text-xs font-bold text-canvas">
            Studio 편집기 열기
          </a>
        </footer>
      </div>
    </div>
  );
}
