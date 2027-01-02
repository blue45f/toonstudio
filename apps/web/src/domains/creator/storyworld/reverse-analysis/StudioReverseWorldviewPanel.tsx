import {
  Compass,
  Copy,
  Download,
  FileUp,
  GitMerge,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";

import type { StoryworldProject } from "../studio-storyworld-causality";
import type { EpisodeSource, ReverseWorldviewReport } from "./reverse-analysis-types";
import {
  mergeUploadedEpisodeFiles,
  parseEpisodeSourcesFromStoryworld,
  parseEpisodeSourcesFromText,
} from "./reverse-episode-parser";
import { analyzeReverseWorldview, buildDirectingDnaPromptHint } from "./reverse-style-dna-extractor";
import { enrichReverseWorldviewWithAi } from "./reverse-worldview-ai-enricher";
import {
  buildDialogueVoiceGuardProfiles,
  buildOrgWorldviewCharacterDrafts,
  buildReverseWorldviewBibleMarkdown,
  buildStoryworldMergePatch,
} from "./reverse-worldview-export";
import { openStudioCutProductionDialog } from "../../cut-production/studio-cut-production-open";
import { saveReverseWorldviewReport } from "./reverse-worldview-report-store";
import {
  BasisBadge,
  ReverseWorldviewReportTabs,
  type AnalysisTabId,
} from "./ReverseWorldviewReportTabs";
import { StudioReverseOrgSyncBar } from "./StudioReverseOrgSyncBar";

export interface StudioReverseWorldviewPanelProps {
  readonly project: StoryworldProject;
  readonly onApplyProject?: (next: StoryworldProject) => void;
  readonly onOpenMergeSettings?: () => void;
}

const ANALYSIS_TABS: readonly { readonly id: AnalysisTabId; readonly label: string }[] = [
  { id: "relations", label: "관계망·인물" },
  { id: "timeline", label: "타임라인·복선" },
  { id: "voice", label: "말투 지문" },
  { id: "directing", label: "연출 DNA·로케이션" },
  { id: "guardrail", label: "실시간 설정 가드" },
];

export const MAX_REVERSE_UPLOAD_FILES = 20;
export const MAX_REVERSE_UPLOAD_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_REVERSE_UPLOAD_TOTAL_BYTES = 8 * 1024 * 1024;

function formatByteLimitMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))}MB`;
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function StudioReverseWorldviewPanel(props: StudioReverseWorldviewPanelProps) {
  return <StudioReverseWorldviewPanelContent key={props.project.id} {...props} />;
}

function StudioReverseWorldviewPanelContent({
  project,
  onApplyProject,
  onOpenMergeSettings,
}: StudioReverseWorldviewPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [sourceText, setSourceText] = useState("");
  const [activeTab, setActiveTab] = useState<AnalysisTabId>("relations");
  const [report, setReport] = useState<ReverseWorldviewReport | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    "회차 원고(.txt·.md·.json)를 넣거나 현재 스토리월드를 바로 역분석해 보세요.",
  );
  const [uploadWarnings, setUploadWarnings] = useState<readonly string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const analysisRevisionRef = useRef(0);
  const fileReadRevisionRef = useRef(0);
  const aiAbortRef = useRef<AbortController | null>(null);

  const invalidateAnalysis = () => {
    analysisRevisionRef.current += 1;
    fileReadRevisionRef.current += 1;
    const previous = aiAbortRef.current;
    aiAbortRef.current = null;
    previous?.abort();
    setAiLoading(false);
    return fileReadRevisionRef.current;
  };
  useEffect(() => () => {
    analysisRevisionRef.current += 1;
    fileReadRevisionRef.current += 1;
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
  }, []);

  const commitReport = (next: ReverseWorldviewReport, message: string) => {
    setReport(next);
    const saved = saveReverseWorldviewReport(next, project.id);
    setStatusMessage(
      saved.persistedToStorage
        ? message
        : `${message} 브라우저 저장소 공간이 부족하거나 차단되어 이번 화면에서만 임시로 유지돼요.`,
    );
  };

  const runEpisodesAnalysis = (
    episodes: readonly EpisodeSource[],
    buildMessage?: (next: ReverseWorldviewReport) => string,
  ) => {
    invalidateAnalysis();
    if (episodes.length === 0) {
      setReport(null);
      setStatusMessage("분석할 회차 텍스트를 먼저 입력하거나 파일을 골라 주세요.");
      return;
    }
    const next = analyzeReverseWorldview(episodes, { projectTitle: project.title, seedProject: project });
    commitReport(
      next,
      buildMessage
        ? buildMessage(next)
        : `${next.episodeCount}화 · 인물 ${next.characters.length}명 · 복선 후보 ${next.foreshadows.length}건을 온디바이스로 분석했어요.`,
    );
  };

  const runTextAnalysis = (input: string) => {
    setUploadWarnings([]);
    const episodes = parseEpisodeSourcesFromText(input, project.title);
    runEpisodesAnalysis(episodes);
  };

  const runStoryworldAnalysis = () => {
    setUploadWarnings([]);
    const episodes = parseEpisodeSourcesFromStoryworld(project);
    runEpisodesAnalysis(
      episodes,
      (next) => `현재 스토리월드 ${next.episodeCount}화(${next.characters.length}명)를 역분석했어요.`,
    );
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length === 0) return;

    fileReadRevisionRef.current += 1;

    if (files.length > MAX_REVERSE_UPLOAD_FILES) {
      const warning = `한 번에 최대 ${MAX_REVERSE_UPLOAD_FILES}개 파일까지만 불러올 수 있어요. (선택: ${files.length}개)`;
      setUploadWarnings([warning]);
      setStatusMessage(warning);
      return;
    }
    const oversizedFile = files.find((file) => file.size > MAX_REVERSE_UPLOAD_FILE_BYTES);
    if (oversizedFile) {
      const warning = `${oversizedFile.name} 파일이 개별 상한(${formatByteLimitMb(MAX_REVERSE_UPLOAD_FILE_BYTES)})을 넘었어요. 회차별로 나눠 올려 주세요.`;
      setUploadWarnings([warning]);
      setStatusMessage(warning);
      return;
    }
    const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > MAX_REVERSE_UPLOAD_TOTAL_BYTES) {
      const warning = `선택한 파일 총합이 상한(${formatByteLimitMb(MAX_REVERSE_UPLOAD_TOTAL_BYTES)})을 넘었어요. 파일 수를 나눠 올려 주세요.`;
      setUploadWarnings([warning]);
      setStatusMessage(warning);
      return;
    }

    const revision = invalidateAnalysis();
    try {
      const readFiles = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          text: await file.text(),
        })),
      );
      if (fileReadRevisionRef.current !== revision) return;
      const merged = mergeUploadedEpisodeFiles(readFiles, project.title);
      setUploadWarnings(merged.warnings);
      if (merged.episodes.length === 0) {
        if (merged.warnings.length > 0) {
          setStatusMessage(merged.warnings.join(" / "));
        } else {
          setStatusMessage("분석할 회차 텍스트가 비어 있어요. 파일 내용을 확인해 주세요.");
        }
        return;
      }
      setSourceText(merged.displaySourceText);
      runEpisodesAnalysis(
        merged.episodes,
        merged.warnings.length > 0
          ? (next) => `${next.episodeCount}화 · 인물 ${next.characters.length}명 · 복선 후보 ${next.foreshadows.length}건을 온디바이스로 분석했어요. (일부 파일 건너뜀: ${merged.warnings.length}건)`
          : undefined,
      );
    } catch (error) {
      void error;
      if (fileReadRevisionRef.current !== revision) return;
      setStatusMessage("파일을 읽지 못했어요. UTF-8 텍스트(.txt, .md, .json) 파일인지 확인해 주세요.");
    }
  };

  const handleAiEnrich = async () => {
    if (!report || aiAbortRef.current) return;
    const revision = analysisRevisionRef.current;
    const request = new AbortController();
    aiAbortRef.current = request;
    const current = () => analysisRevisionRef.current === revision && aiAbortRef.current === request && !request.signal.aborted;
    setAiLoading(true);
    setStatusMessage("개인정보를 가린 뒤 선택적 AI 심층 해석을 요청하는 중이에요.");
    try {
      const outcome = await enrichReverseWorldviewWithAi(report, { signal: request.signal });
      if (!current()) return;
      if (!outcome.ok) {
        setStatusMessage(outcome.error);
        return;
      }
      const enrichedReport: ReverseWorldviewReport = { ...report, aiEnrichment: outcome.enrichment };
      commitReport(
        enrichedReport,
        `개인정보 ${outcome.enrichment.redactedCount}건을 가리고 AI 추정 후보 ${outcome.enrichment.candidates.length}개를 덧붙였어요.`,
      );
    } catch (error) {
      void error;
      if (current()) setStatusMessage("AI 심층 해석을 완료하지 못했어요. 다시 시도해 주세요.");
    } finally {
      if (aiAbortRef.current === request) {
        aiAbortRef.current = null;
        setAiLoading(false);
      }
    }
  };

  const handleMerge = () => {
    if (!report) return;
    if (!onApplyProject) {
      if (onOpenMergeSettings) {
        onOpenMergeSettings();
        setStatusMessage("설정 파일 탭의 역분석 구역에서 스토리월드에 바로 병합할 수 있어요.");
        return;
      }
      const patch = buildStoryworldMergePatch(project, report);
      downloadTextFile(`${project.id}.reverse-merge.json`, JSON.stringify(patch.merged, null, 2), "application/json");
      setStatusMessage("병합된 스토리월드 JSON 파일을 내려받았어요.");
      return;
    }
    const patch = buildStoryworldMergePatch(project, report);
    onApplyProject(patch.merged);
    setStatusMessage(
      `스토리월드에 병합했어요(인물 +${patch.addedCharacters}, 사실 +${patch.addedFacts}, 장면 +${patch.addedScenes}, 복선 +${patch.addedSetups}).`,
    );
  };

  const handleDownloadVoiceJson = () => {
    if (!report) return;
    const profiles = buildDialogueVoiceGuardProfiles(report);
    downloadTextFile(`${project.id}.voice-guard-profiles.json`, JSON.stringify(profiles, null, 2), "application/json");
    setStatusMessage(`말투 가드 규칙 ${profiles.length}건을 JSON으로 내려받았어요.`);
  };

  const handleDownloadOrgDraftJson = () => {
    if (!report) return;
    const drafts = buildOrgWorldviewCharacterDrafts(report);
    downloadTextFile(`${project.id}.org-worldview-characters.json`, JSON.stringify(drafts, null, 2), "application/json");
    setStatusMessage(`조직 세계관 캐릭터 초안 ${drafts.length}건을 JSON으로 내려받았어요.`);
  };

  const handleCopyPromptHint = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(buildDirectingDnaPromptHint(report));
      setStatusMessage("다음 화 콘티 프롬프트 지침을 클립보드에 복사했어요.");
    } catch {
      setStatusMessage("클립보드에 복사하지 못했어요. 아래 연출 DNA 탭의 지침을 직접 복사해 주세요.");
    }
  };

  const handleDownloadBibleMd = () => {
    if (!report) return;
    downloadTextFile(`${project.id}.reverse-worldview-bible.md`, buildReverseWorldviewBibleMarkdown(report), "text/markdown;charset=utf-8");
    setStatusMessage("역분석 세계관 바이블 Markdown 파일을 내려받았어요.");
  };

  return (
    <div className="space-y-4 text-[var(--color-fg)] [word-break:keep-all]" data-testid="reverse-worldview-panel">
      <div className="space-y-2 border-b border-[var(--color-line)] pb-4">
        <p className="text-xs leading-relaxed text-[var(--color-fg-2)]">
          네트워크 없이 이 브라우저에서 연재 회차들을 역분석해요(₩0). 원문 집계는 <strong>실측</strong>,
          패턴·AI 해석은 <strong>추정</strong>으로 나눠 근거 회차와 인용 문장을 함께 보여줘요.
        </p>
        <label className="sr-only" htmlFor="reverse-worldview-input">역분석할 연재 회차 원고</label>
        <textarea
          className="min-h-28 w-full rounded-lg border border-[var(--color-line-strong)] bg-[var(--color-canvas)] p-3 text-sm text-[var(--color-fg)] placeholder:text-[var(--color-fg-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-accent)]"
          id="reverse-worldview-input"
          onChange={(event) => {
            const next = event.target.value;
            fileReadRevisionRef.current += 1;
            setSourceText(next);
            if (!next.trim()) {
              invalidateAnalysis();
              setUploadWarnings([]);
              setReport(null);
              setStatusMessage("분석할 회차 텍스트를 먼저 입력하거나 파일을 골라 주세요.");
            }
          }}
          placeholder={"1화\n장소: 옥상\n컷 1 [클로즈업]\n서준: \"여기 열쇠는 왜 숨긴 거야?\"\n유나: \"그건 아직 말할 수 없어요.\""}
          value={sourceText}
        />
        <div className="flex flex-wrap gap-2">
          <button className="storyworld-button storyworld-button--primary min-h-11 px-3 text-sm" onClick={() => runTextAnalysis(sourceText)} type="button">
            역분석 실행 (₩0 온디바이스)
          </button>
          <button className="storyworld-button min-h-11 px-3 text-sm" onClick={runStoryworldAnalysis} type="button">
            현재 스토리월드 역분석
          </button>
          <button className="storyworld-button min-h-11 px-3 text-sm" onClick={() => fileInputRef.current?.click()} type="button">
            <FileUp aria-hidden size={15} /> TXT·MD·JSON 불러오기
          </button>
          <button
            className="storyworld-button min-h-11 px-3 text-sm"
            onClick={() => {
              if (!openStudioCutProductionDialog("worldview")) {
                setStatusMessage("에디터 캔버스 화면(/studio)에서 열어 주세요.");
              }
            }}
            type="button"
          >
            컷 제작실 · 시대·변주·위키
          </button>
          <input
            accept=".txt,.md,.json,text/plain,text/markdown,application/json"
            aria-label="역분석 파일 고르기"
            className="sr-only"
            multiple
            onChange={handleFileChange}
            ref={fileInputRef}
            type="file"
          />
        </div>
        <p aria-live="polite" className="text-xs text-[var(--color-fg-2)]" role="status">{statusMessage}</p>
        {uploadWarnings.length > 0 ? (
          <ul
            className="list-disc space-y-0.5 rounded-lg border border-warn bg-warning-soft px-6 py-2 text-xs text-warn"
            data-testid="reverse-upload-warnings"
            role="alert"
          >
            {uploadWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
      </div>

      {report ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 border-b border-[var(--color-line)] pb-3">
            <button className="storyworld-button min-h-11 px-3 text-xs" disabled={aiLoading} onClick={handleAiEnrich} type="button">
              <Compass aria-hidden size={14} /> {aiLoading ? "AI 해석 중…" : "AI 심층 해석(선택)"}
            </button>
            <button className="storyworld-button min-h-11 px-3 text-xs" onClick={handleMerge} type="button">
              <GitMerge aria-hidden size={14} /> {onApplyProject ? "스토리월드에 병합" : "설정 파일 탭에서 병합"}
            </button>
            <button className="storyworld-button min-h-11 px-3 text-xs" onClick={handleDownloadVoiceJson} type="button">
              <Download aria-hidden size={14} /> 말투 가드 JSON
            </button>
            <button className="storyworld-button min-h-11 px-3 text-xs" onClick={handleDownloadOrgDraftJson} type="button">
              <Download aria-hidden size={14} /> 조직 캐릭터 초안 JSON
            </button>
            <button className="storyworld-button min-h-11 px-3 text-xs" onClick={handleCopyPromptHint} type="button">
              <Copy aria-hidden size={14} /> 콘티 지침 복사
            </button>
            <button className="storyworld-button min-h-11 px-3 text-xs" onClick={handleDownloadBibleMd} type="button">
              <Download aria-hidden size={14} /> 바이블 MD 다운로드
            </button>
          </div>

          <StudioReverseOrgSyncBar report={report} />

          <div aria-label="역분석 결과 탭" className="flex flex-wrap gap-2" role="tablist">
            {ANALYSIS_TABS.map((tab) => (
              <button
                aria-selected={activeTab === tab.id}
                className={activeTab === tab.id ? "storyworld-button storyworld-button--primary min-h-11 px-3 text-sm" : "storyworld-button min-h-11 px-3 text-sm"}
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                role="tab"
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <ReverseWorldviewReportTabs activeTab={activeTab} project={project} report={report} />

          {report.aiEnrichment ? (
            <div className="space-y-2 border-t border-[var(--color-line-strong)] pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold">AI 심층 해석 후보 (비파괴)</h3>
                <BasisBadge basis="inferred" />
                <span className="text-xs text-[var(--color-fg-2)]">
                  {report.aiEnrichment.providerLabel} · 개인정보 {report.aiEnrichment.redactedCount}건 가림
                </span>
              </div>
              <p className="text-xs text-[var(--color-fg-2)]">{report.aiEnrichment.disclaimer}</p>
              <ul className="divide-y divide-[var(--color-line)]">
                {report.aiEnrichment.candidates.map((item) => (
                  <li className="py-2 text-sm" key={item.id}>
                    <strong>{item.title}</strong>
                    <span className="ml-2 text-xs text-[var(--color-fg-2)]">[{item.category}]</span>
                    <p className="mt-0.5 text-xs text-[var(--color-fg-2)]">{item.summary}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
