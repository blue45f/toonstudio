/**
 * ToonOffice 2D 파티클 및 멀티 레이어 콤보 VFX 엔진:
 * 발자국 먼지·충돌 불꽃·커피 김·이모트 꽃가루·빛줄기 먼지·4각 별빛(starburst)·꽃잎(petal)·
 * 스피드라인(speedline)·웹툰 먹물 튀김(ink-splash)·이중 충격파(shockwave).
 * 고정 상한 풀을 써서 오래 켜 둬도 메모리가 늘지 않는다.
 */
import { office2dRandom, type Office2dCanvas2D } from "./office2d-procedural-art";
import type { StudioFloorMaterialKind } from "../studio-virtual-space-dramatic-vfx-catalog";
import { planStudioDustPuffs, studioDustSurfacePalette } from "../studio-virtual-space-jump-motion";

export type Office2dParticleKind =
  | "dust"
  | "spark"
  | "steam"
  | "confetti"
  | "mote"
  | "ring"
  | "note"
  | "starburst"
  | "petal"
  | "speedline"
  | "ink-splash"
  | "shockwave";

export type Office2dComboBurstPreset = "interaction" | "sprint" | "emote" | "seat" | "awakening";

interface Particle {
  kind: Office2dParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  spin: number;
  weather?: boolean;
  noDrag?: boolean;
  outlineColor?: string;
}

const MAX_PARTICLES = 480;
const CONFETTI = ["#f08a7e", "#f2b84b", "#5cc3c9", "#14b8a6", "#6cbf73", "#ef7fb8"] as const;
const STARBURST_COLORS = ["#fde68a", "#38bdf8", "#f472b6", "#2dd4bf", "#6ee7b7"] as const;
const PETAL_COLORS = ["#fbcfe8", "#f9a8d4", "#a7f3d0", "#fde68a"] as const;
const INK_COLORS = ["#0f172a", "#38bdf8", "#0d9488", "#f43f5e"] as const;

export class Office2dParticles {
  private readonly particles: Particle[] = [];
  private readonly random: () => number;

  constructor(seed = 7) {
    this.random = office2dRandom(seed);
  }

  get count(): number {
    return this.particles.length;
  }

  private push(particle: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push(particle);
  }

  emit(kind: Office2dParticleKind, x: number, y: number, amount = 1, strength = 1): void {
    if (![x, y, amount, strength].every(Number.isFinite)) return;
    for (let index = 0; index < Math.min(64, Math.max(0, Math.round(amount))); index += 1) {
      const angle = this.random() * Math.PI * 2;
      const speed = (12 + this.random() * 34) * strength;
      switch (kind) {
        case "dust":
          this.push({ kind, x: x + (this.random() - 0.5) * 10, y: y - 2, vx: Math.cos(angle) * speed * 0.6, vy: -6 - this.random() * 10, life: 0, maxLife: 0.45 + this.random() * 0.3, size: 2 + this.random() * 3, color: "rgba(214, 196, 170, 0.9)", spin: 0 });
          break;
        case "spark":
          this.push({ kind, x, y, vx: Math.cos(angle) * speed * 2.2, vy: Math.sin(angle) * speed * 2.2, life: 0, maxLife: 0.35 + this.random() * 0.25, size: 2 + this.random() * 2, color: this.random() > 0.5 ? "#fff3c4" : "#ffd27a", spin: angle });
          break;
        case "steam":
          this.push({ kind, x: x + (this.random() - 0.5) * 8, y, vx: (this.random() - 0.5) * 6, vy: -14 - this.random() * 10, life: 0, maxLife: 1.4 + this.random() * 0.8, size: 3 + this.random() * 3, color: "rgba(255, 255, 255, 0.55)", spin: 0 });
          break;
        case "confetti":
          this.push({ kind, x, y, vx: Math.cos(angle) * speed * 2.6, vy: -40 - this.random() * 60 * strength, life: 0, maxLife: 1 + this.random() * 0.6, size: 3 + this.random() * 2, color: CONFETTI[Math.floor(this.random() * CONFETTI.length)] ?? "#f2b84b", spin: this.random() * Math.PI });
          break;
        case "mote":
          this.push({ kind, x: x + (this.random() - 0.5) * 120, y: y + (this.random() - 0.5) * 80, vx: (this.random() - 0.5) * 4, vy: -2 - this.random() * 3, life: 0, maxLife: 3 + this.random() * 3, size: 1 + this.random() * 1.5, color: "rgba(255, 246, 214, 0.9)", spin: 0 });
          break;
        case "ring":
          this.push({ kind, x, y, vx: 0, vy: 0, life: 0, maxLife: 0.6, size: 6 * strength, color: "rgba(255, 255, 255, 0.85)", spin: 0 });
          break;
        case "note":
          this.push({
            kind,
            x: x + (this.random() - 0.5) * 20,
            y: y + (this.random() - 0.5) * 8,
            vx: (this.random() - 0.5) * 14,
            vy: -18 - this.random() * 14 * strength,
            life: 0,
            maxLife: 1.1 + this.random() * 0.5,
            size: 3.5 + this.random() * 2,
            color: CONFETTI[Math.floor(this.random() * CONFETTI.length)] ?? "#14b8a6",
            spin: this.random() * Math.PI,
          });
          break;
        case "starburst":
          this.push({
            kind,
            x: x + (this.random() - 0.5) * 14,
            y: y + (this.random() - 0.5) * 10,
            vx: Math.cos(angle) * speed * 1.85,
            vy: Math.sin(angle) * speed * 1.4 - 18 * strength,
            life: 0,
            maxLife: 0.55 + this.random() * 0.4,
            size: 4.2 + this.random() * 3.2,
            color: STARBURST_COLORS[Math.floor(this.random() * STARBURST_COLORS.length)] ?? "#fde68a",
            spin: this.random() * Math.PI,
          });
          break;
        case "petal":
          this.push({
            kind,
            x: x + (this.random() - 0.5) * 28,
            y: y - 10 + (this.random() - 0.5) * 16,
            vx: (this.random() - 0.35) * 26 * strength,
            vy: 14 + this.random() * 20,
            life: 0,
            maxLife: 1.4 + this.random() * 0.9,
            size: 3.2 + this.random() * 2.4,
            color: PETAL_COLORS[Math.floor(this.random() * PETAL_COLORS.length)] ?? "#fbcfe8",
            spin: this.random() * Math.PI * 2,
          });
          break;
        case "speedline":
          this.push({
            kind,
            x: x + (this.random() - 0.5) * 16,
            y: y + (this.random() - 0.5) * 12,
            vx: Math.cos(angle) * speed * 3.1,
            vy: Math.sin(angle) * speed * 1.8,
            life: 0,
            maxLife: 0.24 + this.random() * 0.16,
            size: 7 + this.random() * 6,
            color: this.random() > 0.4 ? "#e0f2fe" : "#fef08a",
            spin: angle,
          });
          break;
        case "ink-splash":
          this.push({
            kind,
            x: x + (this.random() - 0.5) * 12,
            y: y + (this.random() - 0.5) * 8,
            vx: Math.cos(angle) * speed * 2.1,
            vy: Math.sin(angle) * speed * 1.7 - 12,
            life: 0,
            maxLife: 0.48 + this.random() * 0.3,
            size: 2.8 + this.random() * 2.6,
            color: INK_COLORS[Math.floor(this.random() * INK_COLORS.length)] ?? "#38bdf8",
            spin: angle,
          });
          break;
        case "shockwave":
          this.push({
            kind,
            x,
            y,
            vx: 0,
            vy: 0,
            life: 0,
            maxLife: 0.52,
            size: 8 * strength,
            color: "#38bdf8",
            spin: 0,
          });
          break;
      }
    }
  }

  /**
   * 걷기·달리기·급회전/급정지 시 발밑에서 물리적으로 피어오르는 먼지 뭉게구름 퍼프.
   * - 걷기: 발뒤꿈치 소형 먼지 1~2알
   * - 달리기: 속도 반대 방향 다층 먼지 뭉게구름(크기 확장 + 공기 저항 감속 + 부드러운 페이드아웃)
   * - 급회전/급정지: 슬라이드 먼지 버스트
   * - 바닥 재질(`wood`, `carpet`, `stone`, `grass`, `tile`, `terrace` 등) 색조 자동 매칭
   */
  emitFootstepDust(
    x: number,
    y: number,
    options: {
      readonly surface: StudioFloorMaterialKind;
      readonly vx?: number;
      readonly vy?: number;
      readonly sprint?: boolean;
      readonly skid?: boolean;
    },
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const vx = Number.isFinite(options.vx) ? (options.vx ?? 0) : 0;
    const vy = Number.isFinite(options.vy) ? (options.vy ?? 0) : 0;
    const mode = options.skid ? "skid" : options.sprint ? "run" : "walk";
    const puffs = planStudioDustPuffs({
      mode,
      material: options.surface,
      vx,
      vy,
      reducedMotion: false,
      seed: this.random() * 997,
    });
    for (const puff of puffs) {
      this.push({
        kind: "dust",
        x: x + puff.offsetX,
        y: y + puff.offsetY,
        vx: puff.vx,
        vy: puff.vy,
        life: 0,
        maxLife: puff.lifetimeMs / 1000,
        size: puff.startSize,
        color: puff.colorRgba,
        spin: this.random() * Math.PI * 2,
      });
    }
    if (options.sprint) {
      const speed = Math.hypot(vx, vy);
      const backX = speed > 1 ? -vx / speed : 0;
      this.emit("speedline", x + backX * 6, y - 16, 1, 0.75);
    }
  }

  /** 점프 도약·착지 시 발밑에서 원형으로 퍼지는 먼지 링 퍼프와 접지 파동. */
  emitLandingDust(x: number, y: number, surface: StudioFloorMaterialKind, takeoff = false): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const tone = studioDustSurfacePalette(surface);
    const puffs = planStudioDustPuffs({
      mode: takeoff ? "jump-takeoff" : "jump-land",
      material: surface,
      reducedMotion: false,
      seed: this.random() * 997,
    });
    for (const puff of puffs) {
      this.push({
        kind: "dust",
        x: x + puff.offsetX,
        y: y + puff.offsetY,
        vx: puff.vx,
        vy: puff.vy,
        life: 0,
        maxLife: puff.lifetimeMs / 1000,
        size: puff.startSize,
        color: puff.colorRgba,
        spin: this.random() * Math.PI * 2,
      });
    }
    if (!takeoff) {
      this.push({
        kind: "ring",
        x,
        y: y + 1,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.42,
        size: 8,
        color: tone.primaryRgba,
        spin: 0,
      });
    }
  }

  /** 데스크 타이핑·작화 집중 시 책상 위로 번지는 은은한 리플·스파클. */
  emitTypingRipple(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.emit("note", x + (this.random() - 0.5) * 14, y - 46, 1, 0.65);
    if (this.random() > 0.55) {
      this.emit("starburst", x + (this.random() - 0.5) * 18, y - 42, 1, 0.55);
    }
  }

  /** 현재 활성 중인 날씨 파티클(비·꽃잎·눈)만 즉시 비운다(날씨 전환 시 잔여 입자 혼재 방지). */
  clearWeather(): void {
    let write = 0;
    for (const particle of this.particles) {
      if (particle.weather === true) continue;
      this.particles[write] = particle;
      write += 1;
    }
    this.particles.length = write;
  }

  /** 환경 설정의 날씨(비·꽃잎·눈)에 맞춰 가시 영역 전체 높이에 대기 파티클을 흘린다. */
  emitWeather(
    weather: "rain" | "petals" | "snow",
    visible: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number },
  ): void {
    const spanX = Math.max(120, visible.maxX - visible.minX);
    const spanY = Math.max(120, visible.maxY - visible.minY);
    const fullY = () => visible.minY - 24 + this.random() * (spanY + 24);
    if (weather === "petals") {
      for (let i = 0; i < 6; i += 1) {
        this.push({
          kind: "petal",
          x: visible.minX + this.random() * (spanX + 60),
          y: fullY(),
          vx: -18 - this.random() * 16,
          vy: 18 + this.random() * 18,
          life: 0,
          maxLife: 2.2 + this.random() * 1.4,
          size: 3.4 + this.random() * 2.2,
          color: PETAL_COLORS[Math.floor(this.random() * PETAL_COLORS.length)] ?? "#fbcfe8",
          spin: this.random() * Math.PI * 2,
          weather: true,
          noDrag: true,
        });
      }
      return;
    }
    if (weather === "snow") {
      for (let i = 0; i < 9; i += 1) {
        this.push({
          kind: "mote",
          x: visible.minX + this.random() * spanX,
          y: fullY(),
          vx: (this.random() - 0.5) * 14,
          vy: 20 + this.random() * 18,
          life: 0,
          maxLife: 2.4 + this.random() * 1.4,
          size: 2.0 + this.random() * 1.8,
          color: this.random() > 0.35 ? "rgba(255, 255, 255, 0.94)" : "rgba(224, 242, 254, 0.9)",
          outlineColor: "rgba(148, 163, 184, 0.45)",
          spin: this.random() * Math.PI * 2,
          weather: true,
          noDrag: true,
        });
      }
      return;
    }
    for (let i = 0; i < 16; i += 1) {
      this.push({
        kind: "speedline",
        x: visible.minX + this.random() * (spanX + 80),
        y: fullY(),
        vx: -54 - this.random() * 20,
        vy: 230 + this.random() * 80,
        life: 0,
        maxLife: 0.42 + this.random() * 0.22,
        size: 13 + this.random() * 7,
        color: "rgba(110, 168, 229, 0.72)",
        spin: 0,
        weather: true,
        noDrag: true,
      });
    }
    for (let i = 0; i < 3; i += 1) {
      this.push({
        kind: "ring",
        x: visible.minX + this.random() * spanX,
        y: visible.minY + this.random() * spanY,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 0.34 + this.random() * 0.16,
        size: 3.5 + this.random() * 2.5,
        color: "rgba(110, 168, 229, 0.45)",
        spin: 0,
        weather: true,
        noDrag: true,
      });
    }
  }

  /** 상황별 다중 레이어 화려한 이펙트 프리셋을 한 번에 방출한다. */
  emitComboBurst(preset: Office2dComboBurstPreset, x: number, y: number, strength = 1): void {
    if (![x, y, strength].every(Number.isFinite)) return;
    switch (preset) {
      case "interaction":
        this.emit("shockwave", x, y, 1, 1.25 * strength);
        this.emit("starburst", x, y - 28, 7, 1.1 * strength);
        this.emit("spark", x, y - 24, 8, strength);
        this.emit("ink-splash", x, y - 20, 5, 0.95 * strength);
        break;
      case "sprint":
        this.emit("dust", x, y, 2, 0.7 * strength);
        this.emit("speedline", x, y - 18, 2, 0.85 * strength);
        break;
      case "emote":
        this.emit("ring", x, y - 2, 1, 1.15 * strength);
        this.emit("starburst", x, y - 54, 6, 0.95 * strength);
        this.emit("confetti", x, y - 58, 9, 0.8 * strength);
        break;
      case "seat":
        this.emit("ring", x, y + 2, 1, 1.1 * strength);
        this.emit("starburst", x, y - 24, 4, 0.8 * strength);
        this.emit("note", x, y - 36, 3, 0.85 * strength);
        break;
      case "awakening":
        this.emit("shockwave", x, y, 2, 1.5 * strength);
        this.emit("starburst", x, y - 32, 10, 1.3 * strength);
        this.emit("petal", x, y - 40, 8, 1.1 * strength);
        this.emit("spark", x, y - 24, 10, 1.2 * strength);
        break;
    }
  }

  update(deltaSeconds: number): void {
    if (!(deltaSeconds > 0)) return;
    let write = 0;
    for (const particle of this.particles) {
      particle.life += deltaSeconds;
      if (particle.life >= particle.maxLife) continue;
      if (particle.kind === "confetti" || particle.kind === "ink-splash") particle.vy += 180 * deltaSeconds;
      if (particle.kind === "petal") {
        particle.vx += Math.sin(particle.life * 6 + particle.spin) * 18 * deltaSeconds;
      }
      if (particle.weather && particle.kind === "mote") {
        particle.x += Math.sin(particle.life * 2.5 + particle.spin) * 6 * deltaSeconds;
      }
      if (
        !particle.noDrag &&
        (particle.kind === "spark" || particle.kind === "dust" || particle.kind === "starburst" || particle.kind === "speedline")
      ) {
        particle.vx *= Math.exp(-4 * deltaSeconds);
        particle.vy *= Math.exp(-4 * deltaSeconds);
      }
      particle.x += particle.vx * deltaSeconds;
      particle.y += particle.vy * deltaSeconds;
      particle.spin += deltaSeconds * 8;
      this.particles[write] = particle;
      write += 1;
    }
    this.particles.length = write;
  }

  /** 날씨 파티클(비·꽃잎·눈)만 별도로 그린다. 조명 패스 뒤에 호출해 야간에도 선명도를 유지한다. */
  drawWeather(ctx: Office2dCanvas2D): void {
    this.draw(ctx, { weatherOnly: true });
  }

  draw(ctx: Office2dCanvas2D, options?: { readonly weatherOnly?: boolean; readonly excludeWeather?: boolean }): void {
    const weatherOnly = options?.weatherOnly === true;
    const excludeWeather = options?.excludeWeather === true;
    for (const particle of this.particles) {
      const isWeather = particle.weather === true;
      if (weatherOnly && !isWeather) continue;
      if (excludeWeather && isWeather) continue;
      const t = particle.life / particle.maxLife;
      const fade = particle.kind === "mote"
        ? Math.sin(t * Math.PI)
        : isWeather && particle.kind === "speedline"
          ? (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85)
          : 1 - t;
      ctx.globalAlpha = Math.max(0, Math.min(1, fade));

      if (particle.kind === "ring" || particle.kind === "shockwave") {
        const expand = particle.kind === "shockwave" ? 42 : isWeather ? 11 : 26;
        const radiusX = particle.size + t * expand;
        const radiusY = radiusX * 0.45;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = (particle.kind === "shockwave" ? 2.8 : isWeather ? 1.2 : 2) * (1 - t) + 0.45;
        ctx.beginPath();
        ctx.ellipse(particle.x, particle.y, radiusX, radiusY, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (particle.kind === "shockwave") {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
          ctx.lineWidth = 1.2 * (1 - t);
          ctx.beginPath();
          ctx.ellipse(particle.x, particle.y, radiusX * 0.68, radiusY * 0.68, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        continue;
      }

      if (particle.kind === "starburst") {
        const r = particle.size * (0.75 + Math.sin(t * Math.PI) * 0.45);
        const inner = r * 0.28;
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.spin * 0.25);
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.lineTo(inner, -inner);
        ctx.lineTo(r, 0);
        ctx.lineTo(inner, inner);
        ctx.lineTo(0, r);
        ctx.lineTo(-inner, inner);
        ctx.lineTo(-r, 0);
        ctx.lineTo(-inner, -inner);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.8, inner * 0.75), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      if (particle.kind === "petal") {
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.spin * 0.45);
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, particle.size * 1.2, particle.size * 0.58, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      if (particle.kind === "speedline" || particle.kind === "spark") {
        const angle = Math.atan2(particle.vy, particle.vx);
        const len = particle.kind === "speedline"
          ? (isWeather ? particle.size : particle.size * (1.2 - t * 0.5))
          : particle.size * 1.9;
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(angle);
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = particle.kind === "speedline" ? 1.8 : 2.1;
        ctx.beginPath();
        ctx.moveTo(-len * 0.5, 0);
        ctx.lineTo(len * 0.5, 0);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      ctx.fillStyle = particle.color;
      if (particle.kind === "confetti" || particle.kind === "note") {
        ctx.save();
        ctx.translate(particle.x, particle.y);
        if (particle.kind === "note") {
          ctx.rotate(Math.PI / 4 + Math.sin(particle.spin * 0.5) * 0.25);
          ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size);
        } else {
          ctx.scale(Math.cos(particle.spin), 1);
          ctx.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
        }
        ctx.restore();
        continue;
      }

      if (particle.kind === "dust") {
        // 먼지 퍼프: 피어오르며 부드럽게 커지고(scale 0.72 → 1.95) 이차 곡선으로 흩어지며 사라진다.
        const easeOut = 1 - (1 - t) * (1 - t);
        const radius = particle.size * (0.72 + easeOut * 1.23);
        const alpha = Math.max(0, (1 - t) * (1 - t));
        ctx.globalAlpha = alpha * 0.85;
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.ellipse(particle.x, particle.y, radius * 1.15, radius * 0.88, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = alpha * 0.45;
        ctx.beginPath();
        ctx.arc(particle.x - radius * 0.45, particle.y + radius * 0.12, radius * 0.65, 0, Math.PI * 2);
        ctx.arc(particle.x + radius * 0.42, particle.y - radius * 0.08, radius * 0.55, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      const size = particle.kind === "steam" ? particle.size * (1 + t * 1.6) : particle.size;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, size, 0, Math.PI * 2);
      ctx.fill();
      if (particle.outlineColor) {
        ctx.strokeStyle = particle.outlineColor;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      if (particle.kind === "ink-splash") {
        ctx.beginPath();
        ctx.arc(particle.x + size * 1.15, particle.y - size * 0.85, size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
}
