import { Check, ChevronDown, KeyRound } from "lucide-react";
import { useId, useRef, useState } from "react";
import { AI_3D_CREDENTIAL_FIELDS as fields, getUnifiedAiAuxSettings, saveUnifiedAiAuxSettings, useUnifiedAiAuxSettings } from "@/shared/ai/unified-ai-settings";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 설정과 캔버스 사이를 이동하면 문서가 바뀐다. 지금 작업 중인 화면에서만 키를 적용한다. */
export function StudioAi3dSessionKey() {
  const t = useBilingual("StudioAi3dSessionKey");
  const { settings, revision } = useUnifiedAiAuxSettings();
  const input = useRef<HTMLInputElement>(null);
  const about = useId();
  const [open, setOpen] = useState(false);
  const available = fields.filter(option => settings[option.key]);
  const [field, setField] = useState<(typeof fields)[number]>(() =>
    available[0] ?? fields.find(option => option.key === "varcoApiKey") ?? fields[0]);
  const [failed, setFailed] = useState(false);
  const active = Boolean(settings[field.key]);
  const edit = (clear: boolean) => {
    const value = clear ? "" : input.current?.value.trim() ?? "";
    if (!clear && !value) { setFailed(true); input.current?.focus(); return; }
    try {
      saveUnifiedAiAuxSettings({ ...getUnifiedAiAuxSettings(), [field.key]: value });
      if (getUnifiedAiAuxSettings()[field.key] !== value) { setFailed(true); return; }
      setFailed(false);
      setOpen(false);
    } catch {
      setFailed(true);
    }
  };
  return <section className="min-w-0 rounded-xl border border-line bg-card text-xs text-fg [word-break:keep-all]">
    <button type="button" aria-expanded={open} aria-controls={about}
      onClick={() => { setFailed(false); setOpen(!open); }}
      className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left font-semibold hover:bg-panel">
      <KeyRound size={16} aria-hidden className="shrink-0 text-accent" />
      <span className="flex-1">{available.length ? t("3D 키 관리", "Manage 3D keys") : t("3D 생성용 키 연결", "Add a 3D generation key")}</span>
      {available.length > 0 && <span className="flex items-center gap-1 text-fg-2" role="status">
        <Check aria-hidden size={15} />{t("적용 중", "In use")} {available.length}
      </span>}
      <ChevronDown aria-hidden size={16} className={open ? "rotate-180" : undefined} />
    </button>
    <div id={about} hidden={!open}>
      {open && <div className="grid min-w-0 gap-2 px-3 pb-3">
        <label className="grid min-w-0 gap-1 font-semibold">
          {t("키 발급 서비스", "Key provider")}
          <select className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-sm"
            value={field.key} onChange={event => {
              const next = fields.find(option => option.key === event.currentTarget.value);
              if (next) { setField(next); setFailed(false); }
            }}>
            {fields.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 font-semibold">
          {active ? t("새 API 키로 바꾸기", "Replace API key") : t("API 키", "API key")}
          <input ref={input} key={field.key + revision} type="password" maxLength={4096} autoComplete="off"
            spellCheck={false} aria-invalid={failed} aria-describedby={about + "-note"}
            className="min-h-11 min-w-0 rounded-lg border border-line bg-panel px-2 text-sm"
            onChange={() => setFailed(false)}
            onKeyDown={event => {
              if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); edit(false); }
            }} />
        </label>
        <p id={about + "-note"} className="leading-relaxed text-fg-2">
          {t("이 작업 화면에서만 사용해요. 새로고침하거나 로그아웃하면 지워져요. GLB를 가져올 때는 키가 필요 없어요.",
            "Only used on this page. Refreshing or signing out clears it. You can import a GLB without a key.")}
        </p>
        {failed && <p role="alert">{t("키를 적용하지 못했어요. 입력을 확인해 주세요.", "Check the key and try again.")}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="min-h-11 flex-1 rounded-lg bg-accent px-3 font-semibold text-on-accent"
            onClick={() => edit(false)}>{t("현재 화면에 적용", "Apply to this page")}</button>
          {active && <button type="button" className="min-h-11 rounded-lg border border-line px-3 font-semibold"
            onClick={() => edit(true)}>{t("이 키 지우기", "Remove key")}</button>}
        </div>
      </div>}
    </div>
  </section>;
}
