import { renderElement, type PartProps } from "@ui-sdk/react/primitive";
import { cn } from "@/lib/utils";

/**
 * A border around one radio or checkbox and what it means, marked while it's on. The whole card is
 * the label, unless it holds more controls: then pass `render={<div />}` and label them inside.
 */
function ChoiceCard({
  className,
  disabled,
  render,
  ...props
}: Omit<PartProps<"label">, "className"> & { className?: string; disabled?: boolean }) {
  return renderElement(
    "label",
    {
      "data-slot": "choice-card",
      className: cn(
        "block w-full rounded-lg border bg-card p-4 text-left has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary",
        disabled && "opacity-60",
        className,
      ),
      ...props,
    },
    render,
  );
}

export { ChoiceCard };
