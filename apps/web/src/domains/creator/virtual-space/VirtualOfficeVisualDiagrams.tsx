import { MapPin, MonitorUp, Radio, ShieldCheck, Users } from "lucide-react";

export interface VirtualOfficeStudioBannerProps {
  readonly activeFloorBadge: string;
  readonly roomCount: number;
  readonly lockedRoomCount: number;
  readonly voiceGainPct: number;
  readonly megaphoneActive: boolean;
  readonly screenShareCount: number;
  readonly maxScreenShares: number;
}

const FLOOR_BANDS = [
  { badge: "3F", label: "콘티 보안실", y: 8 },
  { badge: "2F", label: "작화·채색실", y: 36 },
  { badge: "1F", label: "타운홀", y: 64 },
] as const;

export function VirtualOfficeStudioBanner({
  activeFloorBadge, roomCount, lockedRoomCount, voiceGainPct, megaphoneActive, screenShareCount, maxScreenShares,
}: VirtualOfficeStudioBannerProps) {
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-panel p-3 sm:grid-cols-[auto_1fr] sm:items-center">
      <img
        src="/brand/atelier-editorial/studio-live-collab-desk.webp"
        alt="가상 협업 스튜디오 데스크 일러스트"
        loading="lazy"
        decoding="async"
        className="h-24 w-full rounded-lg border border-line object-cover sm:w-40"
      />
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <Users className="size-3.5 text-accent" aria-hidden="true" />층별 협업 구역 · 음성 범위 · 화면 공유
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-2 tabular-nums">
            <span className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5"><ShieldCheck className="size-3 text-warn" aria-hidden="true" />방 {roomCount}실 ({lockedRoomCount}실 잠금)</span>
            <span className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5"><Radio className="size-3 text-cool" aria-hidden="true" />{megaphoneActive ? "전체 방송" : `음성 ${voiceGainPct}%`}</span>
            <span className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5"><MonitorUp className="size-3 text-good" aria-hidden="true" />화면 {screenShareCount}/{maxScreenShares}</span>
          </div>
        </div>
        <svg viewBox="0 0 360 92" className="h-20 w-full rounded-lg border border-line bg-card" aria-hidden="true">
          {FLOOR_BANDS.map((floor) => {
            const active = activeFloorBadge.toUpperCase().includes(floor.badge);
            return (
              <g key={floor.badge}>
                <rect x={8} y={floor.y} width={224} height={22} rx={5} fill={active ? "var(--color-accent)" : "var(--color-panel)"} fillOpacity={active ? 0.16 : 0.9} stroke={active ? "var(--color-accent)" : "var(--color-line)"} strokeWidth={active ? 1.5 : 1} />
                <text x={18} y={floor.y + 15} fontSize={10} fontWeight={600} fill={active ? "var(--color-accent)" : "var(--color-fg-2)"}>{floor.badge} {floor.label}</text>
                {[0, 1, 2, 3].map((slot) => <rect key={slot} x={124 + slot * 24} y={floor.y + 5} width={18} height={12} rx={3} fill={active && slot < 2 ? "var(--color-accent)" : "var(--color-line)"} fillOpacity={active && slot < 2 ? 0.45 : 0.5} />)}
              </g>
            );
          })}
          <circle cx={274} cy={46} r={megaphoneActive ? 34 : 26} fill="var(--color-cool)" fillOpacity={0.14} stroke="var(--color-cool)" strokeDasharray={megaphoneActive ? undefined : "3 3"} />
          <circle cx={274} cy={46} r={7} fill="var(--color-accent)" />
          {Array.from({ length: maxScreenShares }, (_, idx) => {
            const live = idx < screenShareCount;
            return <rect key={idx} x={314 + (idx % 2) * 20} y={18 + Math.floor(idx / 2) * 28} width={16} height={22} rx={3} fill={live ? "var(--color-good)" : "var(--color-panel)"} fillOpacity={live ? 0.45 : 1} stroke={live ? "var(--color-good)" : "var(--color-line-strong)"} />;
          })}
        </svg>
      </div>
    </div>
  );
}

export function SpatialSoundIsolationConeSvg({
  headingDeg,
  distancePx,
  gainPct,
  inFrontCone,
  megaphoneActive,
  maxRadiusPx = 320,
}: {
  readonly headingDeg: number;
  readonly distancePx: number;
  readonly gainPct: number;
  readonly inFrontCone: boolean;
  readonly megaphoneActive: boolean;
  readonly maxRadiusPx?: number;
}) {
  const ratio = Math.min(1, Math.max(0.08, distancePx / Math.max(1, maxRadiusPx)));
  const listenerX = 36 + ratio * 144;
  const tone = megaphoneActive || inFrontCone ? "var(--color-accent)" : "var(--color-warn)";
  return (
    <svg viewBox="0 0 220 76" className="h-16 w-full rounded-lg border border-line bg-panel" aria-hidden="true">
      <line x1={36} y1={38} x2={196} y2={38} stroke="var(--color-line)" strokeDasharray="3 3" />
      <circle cx={36} cy={38} r={28} fill="none" stroke="var(--color-line-strong)" strokeOpacity={0.45} />
      <g transform={`rotate(${headingDeg} 36 38)`}>
        <path d="M 36 38 L 96 10 A 66 66 0 0 1 96 66 Z" fill={tone} fillOpacity={megaphoneActive ? 0.3 : 0.2} stroke={tone} strokeWidth={1.2} />
      </g>
      <circle cx={36} cy={38} r={5} fill="var(--color-accent)" />
      <circle cx={listenerX} cy={38} r={5} fill="var(--color-cool)" />
      <text x={118} y={16} fontSize={10} fontWeight={600} fill="var(--color-fg-2)">
        {megaphoneActive ? "전체 방송" : `${headingDeg}° · ${gainPct}%`}
      </text>
    </svg>
  );
}

export function DeskOccupancyGridSvg({
  rooms,
}: {
  readonly rooms: readonly { readonly id: string; readonly label: string; readonly occupied: number; readonly capacity: number; readonly locked?: boolean }[];
}) {
  const items = rooms.slice(0, 4);
  if (items.length === 0) return null;
  const slotWidth = 300 / items.length;
  return (
    <svg viewBox="0 0 320 64" className="h-16 w-full rounded-lg border border-line bg-panel" aria-hidden="true">
      {items.map((room, index) => {
        const x = 10 + index * slotWidth;
        const cap = Math.max(1, room.capacity);
        const fillRatio = Math.min(1, room.occupied / cap);
        const barTone = room.locked ? "var(--color-warn)" : fillRatio > 0.8 ? "var(--color-accent)" : "var(--color-good)";
        return (
          <g key={room.id}>
            <rect x={x} y={8} width={slotWidth - 8} height={48} rx={6} fill="var(--color-card)" stroke="var(--color-line)" />
            <text x={x + 6} y={24} fontSize={10} fontWeight={600} fill="var(--color-fg)">{room.label.slice(0, 9)}</text>
            <rect x={x + 6} y={32} width={slotWidth - 20} height={7} rx={3.5} fill="var(--color-line)" fillOpacity={0.45} />
            <rect x={x + 6} y={32} width={Math.max(4, (slotWidth - 20) * fillRatio)} height={7} rx={3.5} fill={barTone} fillOpacity={0.85} />
            <text x={x + 6} y={50} fontSize={10} fill="var(--color-fg-2)">{room.occupied}/{room.capacity}명{room.locked ? " · 잠금" : ""}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function AmbientAudioWaveBarsSvg({
  active,
  ducked,
  gainPercent,
  maxPercent,
}: {
  readonly active: boolean;
  readonly ducked: boolean;
  readonly gainPercent: number;
  readonly maxPercent: number;
}) {
  const level = active ? Math.max(0.25, Math.min(1, gainPercent / Math.max(1, maxPercent))) * (ducked ? 0.55 : 1) : 0.14;
  const envelope = [0.45, 0.72, 0.96, 0.62, 0.88, 1, 0.76, 0.92, 0.58, 0.82, 0.64, 0.4];
  const color = !active ? "var(--color-line-strong)" : ducked ? "var(--color-warn)" : "var(--color-accent)";
  return (
    <svg viewBox="0 0 120 28" className="h-7 w-28 shrink-0 rounded-md border border-line bg-panel px-1" aria-hidden="true">
      {envelope.map((ratio, idx) => {
        const h = Math.max(3, Math.round(20 * ratio * level));
        return <rect key={idx} x={6 + idx * 9} y={Math.round((28 - h) / 2)} width={5} height={h} rx={2.5} fill={color} fillOpacity={active ? 0.88 : 0.45} />;
      })}
    </svg>
  );
}

export function ReviewComparisonStatusSvg({
  mode,
  summaryText,
}: {
  readonly mode: "matched" | "reordered" | "missing" | "unmapped" | "pinned";
  readonly summaryText: string;
}) {
  const tone = mode === "matched" ? "var(--color-good)" : mode === "missing" ? "var(--color-bad)" : mode === "unmapped" ? "var(--color-warn)" : "var(--color-cool)";
  return (
    <div className="inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-xs text-fg-2">
      <svg viewBox="0 0 64 24" className="h-5 w-14 shrink-0" aria-hidden="true">
        <rect x={2} y={3} width={18} height={18} rx={3} fill="var(--color-card)" stroke={tone} strokeWidth={1.5} />
        <rect x={44} y={3} width={18} height={18} rx={3} fill="var(--color-card)" stroke={mode === "missing" ? "var(--color-line-strong)" : tone} strokeDasharray={mode === "missing" ? "2 2" : undefined} strokeWidth={1.5} />
        <line x1={22} y1={12} x2={42} y2={12} stroke={tone} strokeWidth={1.5} strokeDasharray={mode === "reordered" ? "3 2" : undefined} />
        <circle cx={32} cy={12} r={3} fill={tone} />
      </svg>
      <MapPin className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
      <span>{summaryText}</span>
    </div>
  );
}

export function SpaceAccessGuardGlyph() {
  return (
    <svg viewBox="0 0 120 36" className="mb-3 h-9 w-28" aria-hidden="true">
      <rect x={4} y={6} width={34} height={24} rx={6} fill="var(--color-panel)" stroke="var(--color-line-strong)" />
      <line x1={40} y1={18} x2={78} y2={18} stroke="var(--color-warn)" strokeDasharray="3 3" strokeWidth={1.6} />
      <circle cx={59} cy={18} r={6} fill="var(--color-warn)" fillOpacity={0.22} stroke="var(--color-warn)" />
      <rect x={82} y={6} width={34} height={24} rx={6} fill="var(--color-panel)" stroke="var(--color-bad)" strokeOpacity={0.7} />
    </svg>
  );
}
