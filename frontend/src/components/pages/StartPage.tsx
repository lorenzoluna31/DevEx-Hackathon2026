import { CircleCheck } from "lucide-react";

import { Onboarding, useOnboardingStep } from "@/components/app/Onboarding";
import { useT } from "@/i18n";
import { navigate } from "@/lib/router";
import { Button } from "@/ui/Button";
import { SURFACE } from "@/ui/tokens";

/** The way to an account: the welcome's promise, then three steps. */
export function StartPage() {
  const t = useT();
  const step = useOnboardingStep(null);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5">
      <div>
        <h1 className="text-title text-ink">{t.welcome.title}</h1>
        <p className="mt-1 text-heading text-accent-ink">{t.welcome.subtitle}</p>
      </div>
      {step === "done" ? (
        <section className={`flex flex-col items-center gap-4 p-6 text-center ${SURFACE}`}>
          <CircleCheck aria-hidden className="size-14 text-ok" />
          <h2 className="text-title text-ink">{t.onboarding.steps.create.done}</h2>
          <Button variant="primary" size="lg" block onClick={() => navigate("home")}>
            {t.onboarding.finish}
          </Button>
        </section>
      ) : (
        <Onboarding need={null} onSkipFund={() => navigate("home")} />
      )}
    </div>
  );
}
