import { useCallback, useEffect, useRef } from "react";

import { toScriptNote } from "./assist/script-cut-lines";

/**
 * 대본 끝에 한 줄을 붙이는 함수. AI 응답을 기다린 뒤에 불러도 그 순간의 대본에 붙인다.
 * 실행을 시작할 때의 대본에 붙이면 기다리는 동안 작가가 쓴 글이 사라진다.
 * 화면이 닫힌 뒤에는 최신 대본을 알 수 없으므로 붙이지 않는다.
 */
export function useAppendScriptLine(
  scriptInput: string,
  onApplyScript: (nextScript: string) => void,
): (line: string) => void {
  const latest = useRef<{ scriptInput: string; onApplyScript: (nextScript: string) => void } | null>(null);
  useEffect(() => {
    latest.current = { scriptInput, onApplyScript };
    return () => {
      latest.current = null;
    };
  }, [scriptInput, onApplyScript]);
  return useCallback((line: string) => {
    if (!latest.current) return;
    const script = latest.current.scriptInput.trim();
    latest.current.onApplyScript(script ? `${script}\n${line}` : line);
  }, []);
}

/** AI가 쓴 연출 지시를 대본 끝에 작업 메모로 붙인다. 보통 줄로 붙이면 지시가 그릴 컷이 된다. */
export function useAppendScriptNote(
  scriptInput: string,
  onApplyScript: (nextScript: string) => void,
): (direction: string) => void {
  const appendLine = useAppendScriptLine(scriptInput, onApplyScript);
  return useCallback((direction: string) => {
    const note = toScriptNote(direction);
    if (note) appendLine(note);
  }, [appendLine]);
}
