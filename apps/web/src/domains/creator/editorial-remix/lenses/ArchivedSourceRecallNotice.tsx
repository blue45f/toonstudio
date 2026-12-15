import { memo } from "react";

interface FreshIdeasSourceRecallNoticeProps {
  readonly disabled: boolean;
  readonly onUndo?: () => void;
}

export const FreshIdeasSourceRecallNotice = memo(function FreshIdeasSourceRecallNotice({
  disabled,
  onUndo,
}: FreshIdeasSourceRecallNoticeProps) {
  if (!onUndo) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel p-2">
      <span role="status">저장한 출처를 불러왔어요.</span>
      <button
        type="button"
        disabled={disabled}
        className="min-h-11 rounded-md border border-line px-3 font-medium"
        onClick={onUndo}
      >
        이전 출처로 돌아가기
      </button>
    </div>
  );
});
