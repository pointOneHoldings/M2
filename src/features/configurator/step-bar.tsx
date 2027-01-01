/** The id of the heading that takes focus when the step changes. */
export const STEP_HEADING = "step-heading";

export type Step = { id: string; name: string };

export function StepBar({
  steps,
  current,
  canOpen,
  onOpen,
}: {
  steps: readonly Step[];
  current: string;
  canOpen: (id: string) => boolean;
  onOpen: (id: string) => void;
}) {
  const currentIndex = steps.findIndex((step) => step.id === current);
  return (
    <nav aria-label="Steps">
      <ol className="grid grid-cols-4 gap-2">
        {steps.map((step, index) => (
          <li key={step.id}>
            <button
              type="button"
              aria-current={step.id === current ? "step" : undefined}
              disabled={!canOpen(step.id)}
              onClick={() => onOpen(step.id)}
              className={`w-full border-t-4 pt-2 text-left text-xs font-medium disabled:cursor-not-allowed disabled:text-muted-foreground sm:text-sm ${
                index <= currentIndex ? "border-primary" : ""
              }`}
            >
              {step.name}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
