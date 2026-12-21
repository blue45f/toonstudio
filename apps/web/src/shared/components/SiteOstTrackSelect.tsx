import { Download } from "lucide-react";

import type { SiteOstTrack } from "@/shared/lib/site-background-music";

interface Props {
  tracks: readonly SiteOstTrack[];
  activeTrack: SiteOstTrack | null;
  korean: boolean;
  onSelect: (id: string) => void;
}

export function SiteOstTrackSelect({ tracks, activeTrack, korean, onSelect }: Props) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="site-ost-master-select" className="text-xs font-semibold text-fg-2">
          {korean ? `전체 OST · ${tracks.length}곡` : `All OST · ${tracks.length} tracks`}
        </label>
        {activeTrack ? (
          <a
            href={activeTrack.src}
            download={`${activeTrack.id}.mp3`}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-accent transition-colors hover:border-accent/50 hover:bg-raised"
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span>{korean ? "현재 곡 MP3 저장" : "Save current MP3"}</span>
          </a>
        ) : null}
      </div>
      <select
        id="site-ost-master-select"
        aria-label={korean ? "OST 곡 선택" : "Select OST track"}
        disabled={tracks.length === 0}
        value={activeTrack?.id ?? ""}
        onChange={(event) => onSelect(event.target.value)}
        className="min-h-11 w-full rounded-xl border border-line bg-card px-2.5 text-xs text-fg outline-none focus:border-accent"
      >
        {!activeTrack ? <option value="">{korean ? "곡을 선택하세요" : "Select a track"}</option> : null}
        {tracks.map((track) => (
          <option key={track.id} value={track.id}>
            {track.title} · {track.vocalMode === "vocal" ? (korean ? "보컬" : "Vocal") : (korean ? "연주" : "Instrumental")} · {Math.floor(track.durationMs / 60_000)}:{String(Math.floor(track.durationMs / 1_000) % 60).padStart(2, "0")}
          </option>
        ))}
      </select>
    </div>
  );
}
