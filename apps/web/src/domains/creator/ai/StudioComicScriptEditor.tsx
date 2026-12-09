import { Suspense, useId, useRef, useState } from "react";
import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { parseStudioComicScript, STUDIO_COMIC_SCRIPT_LIMITS } from "./studio-comic-script-import";
import { STUDIO_COMIC_SCRIPT_TEMPLATES } from "./studio-comic-script-templates";
import type { StudioAiComicDirectorSessionDocument } from "./studio-ai-comic-director-session";

const CONTROL = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const BlankTemplates = lazyRetry(() => import("./StudioComicBlankTemplates").then(module => ({ default: module.StudioComicBlankTemplates })), "StudioComicBlankTemplates");

export function StudioComicScriptEditor({ session, disabled, onChange, sceneCountHint, onSceneCountHintChange }: {
  readonly session: StudioAiComicDirectorSessionDocument;
  readonly disabled?: boolean;
  readonly onChange: (storyText: string) => void;
  readonly sceneCountHint?: number;
  readonly onSceneCountHintChange: (value: number | undefined) => void;
}) {
  const bt = useBilingual("StudioComicScriptEditor");
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [templateId, setTemplateId] = useState<string>("page");
  const [message, setMessage] = useState("");
  const [blankTemplatesOpen, setBlankTemplatesOpen] = useState(false);
  const template = STUDIO_COMIC_SCRIPT_TEMPLATES.find(item => item.id === templateId);
  const script = parseStudioComicScript(session.storyText);
  const names = [...new Set([
    ...session.visualBible.entries.filter(entry => entry.kind === "character").map(entry => entry.name),
    ...(session.imageReferences?.references.filter(reference => reference.role === "character").map(reference => reference.label ?? "") ?? []),
  ].map(name => name.trim()).filter(Boolean))].slice(0, 16);

  function mention(name: string) {
    if (disabled) return;
    const start = input.current?.selectionStart ?? session.storyText.length;
    const end = input.current?.selectionEnd ?? start;
    const before = session.storyText.slice(0, start);
    const insertion = `${before && !/\s$/u.test(before) ? " " : ""}@${name} `;
    const next = `${before}${insertion}${session.storyText.slice(end)}`;
    if (next.length > STUDIO_COMIC_SCRIPT_LIMITS.characters) {
      setMessage(bt("이름을 넣으면 원고가 12,000자를 넘어요. 원문을 유지했어요.", "Adding this name would exceed 12,000 characters. Your manuscript is unchanged."));
      return;
    }
    onChange(next);
    setMessage("");
    input.current?.focus();
    requestAnimationFrame(() => input.current?.setSelectionRange(start + insertion.length, start + insertion.length));
  }

  return <div className="min-w-0 space-y-3 [word-break:keep-all] [overflow-wrap:anywhere]">
    <label htmlFor={id} className="block text-sm font-semibold">{bt("이야기 또는 회차 대본", "Story or episode script")}</label>
    <textarea ref={input} id={id} className={`${CONTROL} w-full min-w-0 resize-y leading-relaxed`} rows={10}
      value={session.storyText} disabled={disabled} aria-describedby={`${id}-help`}
      onChange={event => { setMessage(""); onChange(event.target.value); }} />
    <p id={`${id}-help`} className="text-sm text-fg-2">{bt("Page 1 / Panel 1, 페이지 1 / 컷 1, 1페이지 / 1컷 형식은 최대 24컷까지 그대로 가져와요. 직접 쓴 대사는 언어 설정으로 번역하지 않아요. 일반 이야기는 AI가 컷 구성 후보를 만들어요.", "Page 1 / Panel 1 and numbered Korean or Japanese scripts import up to 24 panels as written. Authored dialogue is not translated by the language setting. For prose, AI prepares a panel draft.")}</p>
    <p className="text-xs text-fg-2">{session.storyText.length.toLocaleString()} / {STUDIO_COMIC_SCRIPT_LIMITS.characters.toLocaleString()} {bt("자", "characters")}</p>
    {names.length > 0 && <div role="group" aria-label={bt("캐릭터 이름 넣기", "Mention a character")} className="flex min-w-0 flex-wrap gap-2">
      {names.map(name => <button type="button" key={name} className={`${CONTROL} max-w-full whitespace-normal`} disabled={disabled} onClick={() => mention(name)}>@{name}</button>)}
    </div>}
    <details className="min-w-0 rounded-lg border border-line bg-card p-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{bt("원고 템플릿 · 복사와 파일 저장", "Script templates · copy and download")}</summary>
      <div className="min-w-0 space-y-3 pt-3">
        <label className="block text-sm font-semibold">{bt("원고 템플릿", "Script template")}
          <select className={`${CONTROL} mt-1 w-full min-w-0`} value={templateId} disabled={disabled} onChange={event => { setTemplateId(event.target.value); setMessage(""); }}>
            {STUDIO_COMIC_SCRIPT_TEMPLATES.map(item => <option key={item.id} value={item.id}>{bt(item.nameKo, item.nameEn)}</option>)}
          </select>
        </label>
        {template && <>
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line p-3 text-sm leading-relaxed">{template.text}</pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={CONTROL} disabled={disabled || Boolean(session.storyText.trim())} onClick={() => {
              if (disabled || session.storyText.trim()) return;
              onChange(template.text); setMessage(bt("빈 원고에 예시를 넣었어요. 원하는 이야기로 편집해 주세요.", "The example was inserted into the empty draft. Edit it into your own story.")); input.current?.focus();
            }}>{bt("빈 원고에 넣기", "Insert into empty draft")}</button>
            <button type="button" className={CONTROL} disabled={disabled} onClick={async () => {
              const copied = await copyText(template.text);
              setMessage(copied ? bt("템플릿을 복사했어요.", "Template copied.") : bt("복사하지 못했어요. 예시를 직접 선택해 복사해 주세요.", "Copy failed. Select and copy the example manually."));
            }}>{bt("템플릿 복사", "Copy template")}</button>
            <button type="button" className={CONTROL} disabled={disabled} onClick={() => {
              const started = downloadTextFile(`toonstudio-script-${template.id}.txt`, template.text, "text/plain;charset=utf-8");
              setMessage(started ? bt("템플릿 파일 다운로드를 시작했어요.", "Template download started.") : bt("다운로드를 시작하지 못했어요. 예시를 복사해 주세요.", "Download could not start. Copy the example instead."));
            }}>{bt("템플릿 파일 저장", "Download template")}</button>
          </div>
          {session.storyText.trim() && <p className="text-xs text-fg-2">{bt("현재 원고가 있어요. 템플릿을 복사하거나 파일로 저장해 필요한 부분을 직접 넣을 수 있어요.", "Your draft already has text. Copy or download the template to use the parts you need.")}</p>}
        </>}
      </div>
    </details>
    <button type="button" className={CONTROL} disabled={disabled} aria-expanded={blankTemplatesOpen} onClick={() => setBlankTemplatesOpen(value => !value)}>
      {bt("빈 컷 템플릿 · PNG와 PDF", "Blank panel templates · PNG and PDF")}
    </button>
    {blankTemplatesOpen && <Suspense fallback={<p role="status" className="text-sm">{bt("빈 컷 템플릿을 여는 중…", "Opening blank panel templates…")}</p>}>
      <BlankTemplates disabled={disabled} />
    </Suspense>}
    <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">{bt("AI 컷 수", "AI panel count")}
      <select className={CONTROL} value={sceneCountHint ?? ""} disabled={disabled || script.kind !== "plain"} onChange={event => onSceneCountHintChange(event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">{bt("자동", "Auto")}</option>
        {Array.from({ length: 9 }, (_, index) => index + 2).map(count => <option key={count} value={count}>{count}</option>)}
      </select>
    </label>
    {script.kind === "structured" && <p className="text-xs text-fg-2">{bt("번호가 있는 원고는 원래 컷 수와 순서를 유지해요.", "Numbered scripts keep their authored panel count and order.")}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </div>;
}
