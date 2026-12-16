import { useStoreSelector } from "../state/createStore";
import type { AutosaveController, AutosaveControllerState } from "./autosaveController";

export function useAutosaveStatus(controller: AutosaveController): AutosaveControllerState {
  return useStoreSelector(controller.store, (state) => state);
}
