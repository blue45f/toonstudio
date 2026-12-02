import type { Bg3dCharacterHandoffSnapshot } from "./studio-bg3d-character-handoff";

/** `/studio/character`에서 넘어온 셰이퍼 캐릭터를 BG3D 바닥·조명과 함께 배치하는 안내 바. */
export function Bg3dCharacterHandoffNotice({
  pendingHandoff,
  busy,
  onPlace,
}: {
  readonly pendingHandoff: Bg3dCharacterHandoffSnapshot | null;
  readonly busy: boolean;
  readonly onPlace: () => void;
}) {
  if (!pendingHandoff) return null;
  return (
    <div
      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/45 bg-accent-soft/50 px-3 py-2 text-xs text-fg"
      data-testid="bg3d-assistant-shaper-handoff"
    >
      <span className="font-semibold [word-break:keep-all]">
        셰이퍼 캐릭터 도착: {pendingHandoff.labelKo} ({pendingHandoff.metricHeightMeters.toFixed(2)}m)
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={onPlace}
        className="min-h-11 rounded-lg bg-accent px-3 py-1.5 text-[0.72rem] font-bold text-on-accent"
      >
        3D 배경 바닥 배치 · 조명 맞춤
      </button>
    </div>
  );
}
