import { useLocalStorage } from "../shared/useLocalStorage";

export interface OnboardingState {
  done: boolean;
  step: number;
  skipped: boolean;
}

export const ONBOARDING_STORAGE_KEY = "colabai_onboarding_v1";

/**
 * Module P — visite guidée ignorable. La progression reprend à l'étape où
 * l'utilisateur l'a quittée ; « Passer » marque la visite terminée et le
 * bouton « Revisiter la visite » (Core) rappelle `reset()`.
 */
export function useOnboardingTour(storageKey: string = ONBOARDING_STORAGE_KEY) {
  const [state, setState] = useLocalStorage<OnboardingState>(storageKey, {
    done: false,
    step: 0,
    skipped: false,
  });

  const start = () => setState((p) => ({ ...p, done: false, skipped: false }));
  const goTo = (step: number) =>
    setState((p) => ({ ...p, step: Math.max(0, step) }));
  const skip = () => setState((p) => ({ ...p, done: true, skipped: true }));
  const finish = () => setState((p) => ({ ...p, done: true }));
  const reset = () => setState({ done: false, step: 0, skipped: false });

  return { state, start, goTo, skip, finish, reset };
}
