import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useOnboardingTour } from "./useOnboardingTour";
import { ONBOARDING_STEPS } from "./steps";
import type { TourStep } from "./steps";

export interface OnboardingTourProps {
  /** Force la visite ouverte (bouton « Revisiter la visite »). Absent =
   *  affichage automatique tant que la visite n'est ni terminée ni passée. */
  open?: boolean;
  onSkip?: () => void;
  onFinish?: () => void;
  steps?: TourStep[];
  className?: string;
}

/**
 * Module P — visite guidée additive et ignorable. Aucune modale existante
 * n'est modifiée : ce composant est monté une fois par le shell hôte.
 */
export function OnboardingTour({
  open,
  onSkip,
  onFinish,
  steps = ONBOARDING_STEPS,
  className,
}: OnboardingTourProps) {
  const tour = useOnboardingTour();
  const [step, setStep] = useState(tour.state.step);

  const autoOpen = !tour.state.done && !tour.state.skipped;
  const visible = open ?? autoOpen;

  useEffect(() => {
    if (!visible) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        tour.skip();
        onSkip?.();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible) return null;

  const current = steps[Math.min(step, steps.length - 1)];
  const CurrentIcon = current.icon;
  const last = step === steps.length - 1;

  const goNext = () => {
    if (last) {
      tour.finish();
      onFinish?.();
      return;
    }
    const nextStep = step + 1;
    setStep(nextStep);
    tour.goTo(nextStep);
  };

  const goBack = () => {
    const prev = Math.max(0, step - 1);
    setStep(prev);
    tour.goTo(prev);
  };

  const skip = () => {
    tour.skip();
    onSkip?.();
  };

  return (
    <div
      className={`fixed inset-0 z-[80] ${className ?? ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <button
        type="button"
        aria-label="Fermer la visite guidée"
        onClick={skip}
        className="absolute right-4 top-4 z-10 flex size-11 items-center justify-center rounded-full border bg-card shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X className="size-5" aria-hidden />
      </button>
      <div
        className="absolute inset-0 bg-background/70 backdrop-blur-[2px]"
        onClick={skip}
        aria-hidden
      />
      <div className="relative mx-auto mt-[10vh] w-[min(28rem,calc(100vw-2rem))] rounded-xl border bg-card p-6 shadow-xl">
        <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <CurrentIcon className="size-5" aria-hidden />
        </div>
        <h2 id="onboarding-title" className="text-base font-semibold">
          {current.title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {current.body}
        </p>
        {current.hint && (
          <p className="mt-2 text-xs text-muted-foreground">
            Zone repère : <span className="font-medium">{current.hint}</span>
          </p>
        )}

        <div className="mt-4 flex items-center gap-1.5" role="tablist" aria-label="Progression de la visite">
          {steps.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === step}
              aria-label={`Aller à l'étape ${i + 1} : ${s.title}`}
              onClick={() => {
                setStep(i);
                tour.goTo(i);
              }}
              className={`h-2 rounded-full transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                i === step ? "w-6 bg-primary" : "w-2 bg-muted-foreground/30"
              }`}
            />
          ))}
          <span className="ml-auto text-[11px] text-muted-foreground">
            Étape {step + 1} / {steps.length}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            className="min-h-[44px]"
            onClick={skip}
          >
            Passer la visite
          </Button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <Button
                type="button"
                variant="outline"
                className="min-h-[44px]"
                onClick={goBack}
              >
                Précédent
              </Button>
            )}
            <Button
              type="button"
              className="min-h-[44px]"
              autoFocus
              onClick={goNext}
            >
              {last ? "Terminer la visite" : "Suivant"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
