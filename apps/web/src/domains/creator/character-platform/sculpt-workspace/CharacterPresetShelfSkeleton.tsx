import { r3c04StatusText } from "../../studio-creator-workflow-status-i18n";

export function CharacterPresetShelfSkeleton() {
  return (
    <div role="status" aria-label={r3c04StatusText("studio.r3c04Status.shaper.dialog.presetsLoading", "프리셋 불러오는 중")} aria-busy="true" className="flex h-full min-h-0 flex-col bg-panel">
      <div className="space-y-2 border-b border-line px-3 pb-3 pt-3">
        <div className="skeleton h-4 w-24 motion-reduce:animate-none" />
        <div className="skeleton h-11 w-full motion-reduce:animate-none" />
      </div>
      <div className="grid grid-cols-2 gap-2 p-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="skeleton aspect-[4/5] w-full rounded-2xl motion-reduce:animate-none" />
        ))}
      </div>
    </div>
  );
}
