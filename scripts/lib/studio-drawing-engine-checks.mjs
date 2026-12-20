/** 엔진별 검증은 실패 증거를 남기고 독립적으로 끝까지 시도한다. */
export async function runDrawingEngineChecks(engines, runEngine) {
  const errors = [];
  for (const engine of engines) {
    try {
      await runEngine(engine);
    } catch (error) {
      errors.push(`${engine}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    }
  }
  return errors;
}
