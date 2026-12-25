import type { PointerEvent } from "react";
import { readOffice2dSoundMuted } from "./office2d/office2d-stage-extensions";
import type { WorkstationStroke } from "./studio-workstation-notebook";

export function canvasPoint(e: PointerEvent<HTMLCanvasElement>): [number, number] {
  const canvas = e.currentTarget;
  const rect = canvas.getBoundingClientRect();
  return [Math.round(Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * canvas.width / rect.width))),
    Math.round(Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * canvas.height / rect.height)))];
}
export function drawWorkstationStroke(ctx: CanvasRenderingContext2D, stroke: WorkstationStroke) {
  const first = stroke.points[0];
  if (!first) return;
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = 3.2;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(...first);
  if (stroke.points.length === 1) ctx.lineTo(first[0] + 0.01, first[1]);
  for (const point of stroke.points.slice(1)) ctx.lineTo(...point);
  ctx.stroke();
}

export function drawWorkstationSheet(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, activeStamp: string | null, layers: Readonly<Record<"storyboard" | "line" | "color" | "sfx", boolean>>) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Dark studio canvas background
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, "#0b1120");
  grad.addColorStop(1, "#1e1b4b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 1. Storyboard perspective grid
  if (layers.storyboard) {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
    ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(canvas.width / 2, canvas.height / 2);
      ctx.stroke();
    }
    ctx.strokeRect(18, 16, canvas.width - 36, canvas.height - 32);
  }

  // 2. Color & Lighting aura
  if (layers.color) {
    const radial = ctx.createRadialGradient(
      canvas.width * 0.52,
      canvas.height * 0.48,
      12,
      canvas.width * 0.52,
      canvas.height * 0.48,
      150,
    );
    radial.addColorStop(0, "rgba(168, 85, 247, 0.55)");
    radial.addColorStop(0.5, "rgba(56, 189, 248, 0.28)");
    radial.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // 3. Crisp Webtoon Panel Frame & Sword Slash Line Art
  if (layers.line) {
    ctx.strokeStyle = "#f8fafc";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(canvas.width * 0.5, canvas.height * 0.48, 54, 0, Math.PI * 2);
    ctx.stroke();

    // Dynamic diagonal slash arc
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(64, canvas.height - 38);
    ctx.quadraticCurveTo(canvas.width * 0.48, 24, canvas.width - 54, 42);
    ctx.stroke();
  }

  // 4. Webtoon Speech Bubble & Onomatopoeia SFX
  if (layers.sfx) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.roundRect(32, 26, 186, 48, 16);
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 12px Pretendard, sans-serif";
    ctx.fillText("“이번 마감은 절대 늦지 않는다!”", 44, 54);

    ctx.fillStyle = "#fbbf24";
    ctx.font = "italic 900 24px Pretendard, sans-serif";
    ctx.fillText("콰아앙—!! ⚡", canvas.width - 178, canvas.height - 28);
  }

  if (!activeStamp) return;
  const accent = activeStamp.startsWith("✅") ? "#34d399" : activeStamp.startsWith("🔧") ? "#fbbf24" : "#93c5fd";
  ctx.fillStyle = accent + "33";
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(canvas.width - 150, 22, 124, 32, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ecfdf5";
  ctx.font = "bold 12px Pretendard, sans-serif";
  ctx.fillText(activeStamp, canvas.width - 138, 42);
}

const SFX_PROFILES: Readonly<
  Record<
    "pen" | "stamp" | "boom" | "slash" | "heartbeat" | "espresso" | "handoff",
    { readonly type: OscillatorType; readonly f0: number; readonly f1: number; readonly gain: number; readonly dur: number }
  >
> = {
  pen: { type: "triangle", f0: 920, f1: 1480, gain: 0.08, dur: 0.07 },
  stamp: { type: "sine", f0: 240, f1: 620, gain: 0.15, dur: 0.16 },
  boom: { type: "sawtooth", f0: 140, f1: 38, gain: 0.18, dur: 0.34 },
  slash: { type: "sine", f0: 1800, f1: 320, gain: 0.14, dur: 0.16 },
  heartbeat: { type: "sine", f0: 75, f1: 92, gain: 0.2, dur: 0.26 },
  espresso: { type: "triangle", f0: 520, f1: 780, gain: 0.11, dur: 0.24 },
  handoff: { type: "sine", f0: 587.33, f1: 880, gain: 0.12, dur: 0.2 },
};

let workstationAudioCtx: AudioContext | null = null;
let lastPenSfxAtMs = 0;

export function resetWorkstationAudioContextForTest(): void {
  workstationAudioCtx = null;
  lastPenSfxAtMs = 0;
}

export function playProceduralWorkstationSfx(
  kind: "pen" | "stamp" | "boom" | "slash" | "heartbeat" | "espresso" | "handoff",
): void {
  if (typeof window === "undefined" || readOffice2dSoundMuted()) return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  if (kind === "pen") {
    const nowMs = Date.now();
    if (nowMs - lastPenSfxAtMs < 90) return;
    lastPenSfxAtMs = nowMs;
  }
  try {
    if (!workstationAudioCtx || workstationAudioCtx.state === "closed") {
      workstationAudioCtx = new AudioCtx();
    }
    const ctx = workstationAudioCtx;
    if (ctx.state !== "running" && typeof ctx.resume === "function") {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const p = SFX_PROFILES[kind];
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = p.type;
    osc.frequency.setValueAtTime(p.f0, now);
    osc.frequency.exponentialRampToValueAtTime(p.f1, now + Math.max(0.02, p.dur - 0.01));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(p.gain, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
    osc.onended = () => {
      osc.disconnect?.();
      gain.disconnect?.();
    };
    osc.start(now);
    osc.stop(now + p.dur);
  } catch {
    workstationAudioCtx = null;
  }
}
