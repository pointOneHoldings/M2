import { Step, Steps } from "@/components/ui/steps";

/** The id of the heading that takes focus when the step changes. */
export const STEP_HEADING = "step-heading";

export type StepInfo = { id: string; name: string };

export function StepBar({
  steps,
  current,
  canOpen,
  onOpen,
}: {
  steps: readonly StepInfo[];
  current: string;
  canOpen: (id: string) => boolean;
  onOpen: (id: string) => void;
}) {
  const currentIndex = steps.findIndex((step) => step.id === current);
  return (
    <nav aria-label="Steps">
      <Steps className="text-xs sm:text-sm">
        {steps.map((step, index) => (
          <Step
            key={step.id}
            reached={index <= currentIndex}
            current={step.id === current}
            disabled={!canOpen(step.id)}
            onOpen={() => onOpen(step.id)}
          >
            {step.name}
          </Step>
        ))}
      </Steps>
    </nav>
  );
}
