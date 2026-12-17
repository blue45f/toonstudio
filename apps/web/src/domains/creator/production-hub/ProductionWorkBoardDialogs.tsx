import type { ProductionProjectAggregate, ProductionTask } from "@toonstudio/contracts/production";

import { productionText } from "./production-workboard-copy";
import { ProductionWorkspaceDialog } from "./ProductionWorkspaceDialog";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { hubText } from "./production-hub-text";

interface ProductionWorkBoardDialogsProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly canEdit: boolean;
  readonly canManage: boolean;
  readonly dialogBusy: boolean;
  readonly dialogError: string | null;
  readonly fieldClassName: string;
  readonly generationOpen: boolean;
  readonly generationEpisode: string;
  readonly setGenerationEpisode: (episodeId: string) => void;
  readonly onCloseGeneration: () => void;
  readonly previewTasks: readonly ProductionTask[];
  readonly onGenerate: () => Promise<void>;
  readonly creatingTasksLabel: string;
  readonly saveViewOpen: boolean;
  readonly viewName: string;
  readonly setViewName: (name: string) => void;
  readonly onCloseSaveView: () => void;
  readonly onSaveView: () => Promise<void>;
  readonly savingViewLabel: string;
}

export function ProductionWorkBoardDialogs({
  aggregate,
  canEdit,
  canManage,
  dialogBusy,
  dialogError,
  fieldClassName,
  generationOpen,
  generationEpisode,
  setGenerationEpisode,
  onCloseGeneration,
  previewTasks,
  onGenerate,
  creatingTasksLabel,
  saveViewOpen,
  viewName,
  setViewName,
  onCloseSaveView,
  onSaveView,
  savingViewLabel,
}: ProductionWorkBoardDialogsProps) {
  return (
    <>
      {generationOpen ? (
        <ProductionWorkspaceDialog
          title={productionText("회차 공정 작업 만들기")}
          description={productionText("현재 팀 프로세스의 빠진 작업만 추가해요. 이미 존재하는 작업의 담당자, 상태, 검수 결과는 바꾸지 않아요.")}
          onClose={onCloseGeneration}
          busy={dialogBusy}
        >
          <label className="block text-sm font-semibold">
            {productionText("작업을 만들 회차")}
            <select className={cn(fieldClassName, "mt-2 w-full")} value={generationEpisode} disabled={dialogBusy} onChange={(event) => setGenerationEpisode(event.target.value)}>
              {aggregate.episodes.map((episode) => (
                <option key={episode.episodeId} value={episode.episodeId}>
                  {aggregate.episodePlans.find((plan) => plan.episodeId === episode.episodeId)?.title ?? episode.episodeId}
                </option>
              ))}
            </select>
          </label>
          <p className="mt-4 text-sm font-semibold">
            {productionText("추가 예정")}
            {previewTasks.length}
            {productionText("개 · 설정 v")}
            {aggregate.workflowProfile?.revision}
          </p>
          <div className="mt-3 space-y-2">
            {previewTasks.map((task) => (
              <div key={task.id} className="rounded-xl border border-line bg-canvas p-3 text-sm">
                <strong>{task.title}</strong>
                <span className="ml-2 text-xs text-fg-3">
                  {productionText("선행")}
                  {task.dependencyTaskIds.length}
                  {productionText("개 ·")}
                  {task.estimateHours?.likely ?? 0}
                  {productionText("시간")}
                </span>
              </div>
            ))}
          </div>
          {!previewTasks.length ? (
            <p className="mt-4 text-sm text-fg-2">{productionText("이 회차에는 이미 필요한 공정이 있거나 생성할 공정이 없어요.")}</p>
          ) : (
            <p className="mt-4 text-xs leading-5 text-fg-3">
              {productionText("새 작업은 초안으로 생성돼요. 역할에 맞는 활성 담당자가 정확히 한 명일 때만 자동 배정하며, 입력 버전과 검수자는 별도로 확인해야 해요.")}
            </p>
          )}
          {dialogError ? (
            <p role="alert" className="mt-3 whitespace-pre-line text-sm text-bad">
              {dialogError}
            </p>
          ) : null}
          <button type="button" disabled={dialogBusy || !canEdit || !previewTasks.length} className={cn(buttonClass(), "mt-5 min-h-11 w-full")} onClick={() => void onGenerate()}>
            {dialogBusy ? creatingTasksLabel : formatI18nTemplate(hubText("{v0}개 공정 작업 생성"), { v0: previewTasks.length })}
          </button>
        </ProductionWorkspaceDialog>
      ) : null}
      {saveViewOpen ? (
        <ProductionWorkspaceDialog
          title={productionText("팀에 공유할 보기 저장")}
          description={productionText("현재 필터, 정렬, 보드 구성을 이 프로젝트의 팀 보기로 저장해요. 새로운 접근 권한을 부여하거나 외부에 공개하지 않아요.")}
          onClose={onCloseSaveView}
          dirty={Boolean(viewName)}
          busy={dialogBusy}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void onSaveView();
            }}
          >
            <label className="block text-sm font-semibold">
              {productionText("보기 이름")}
              <input
                className={cn(fieldClassName, "mt-2 w-full")}
                maxLength={120}
                required
                value={viewName}
                disabled={dialogBusy}
                onChange={(event) => setViewName(event.target.value)}
                placeholder={productionText("예: PD의 오늘 검수 대기")}
              />
            </label>
            {dialogError ? (
              <p role="alert" className="mt-3 text-sm text-bad">
                {dialogError}
              </p>
            ) : null}
            <button type="submit" disabled={dialogBusy || !canManage || !viewName.trim()} className={cn(buttonClass(), "mt-5 min-h-11 w-full")}>
              {dialogBusy ? savingViewLabel : hubText("팀 보기 저장")}
            </button>
          </form>
        </ProductionWorkspaceDialog>
      ) : null}
    </>
  );
}
