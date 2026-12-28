"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ErrorText } from "@/components/ui";
import type { PartConfiguration } from "@/contracts/configuration";
import { quantitySchema } from "@/contracts/configuration";
import type { PartOptions } from "@/contracts/pricing";
import { addToCart } from "@/features/cart/actions";
import { needsCustomQuote, type ReadyPart } from "@/features/parts/part";
import {
  bendsAreComplete,
  findStock,
  initialChoices,
  toConfiguration,
  type Choices,
} from "./choices";
import { CustomQuoteForm } from "./custom-quote-form";
import { FinishStep, MaterialStep, MethodStep, ServicesStep } from "./option-steps";
import { PartViewer } from "./part-viewer";
import { PricePanel } from "./price-panel";
import { StepBar, type Step } from "./step-bar";
import { usePrice } from "./use-price";

const STEPS = [
  { id: "method", name: "Method" },
  { id: "material", name: "Material" },
  { id: "services", name: "Services" },
  { id: "finish", name: "Finishing" },
] as const satisfies Step[];

const COLORS: Record<string, string> = {
  Steel: "#8b949c",
  "Stainless steel": "#b4bcc3",
  Aluminum: "#cfd4d8",
  Copper: "#c27c52",
  Brass: "#c9a94f",
};
const DEFAULT_COLOR = "#a9b1b8";

/** Empty when at least one material works. */
function reasonsNothingFits(options: PartOptions) {
  const stock = options.materials.flatMap((material) => material.stock);
  if (stock.some(({ issue }) => !issue)) return [];
  const example = stock[0]?.issue?.message;
  return [`None of our materials fit this part.${example ? ` For example: ${example}` : ""}`];
}

export function Configurator({
  part,
  options,
  saved,
  initialQuantity,
  cartItemId,
  contact,
  openRequestId,
}: {
  part: ReadyPart;
  options: PartOptions;
  /** Where to start from: the cart line being edited, or the part's latest choices. */
  saved: PartConfiguration | null;
  initialQuantity: number;
  /** Set when editing a cart line, which is then replaced. */
  cartItemId: string | null;
  contact: { name: string; email: string };
  /** A custom quote already on its way for this part. */
  openRequestId: string | null;
}) {
  const { analysis } = part;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [choices, setChoices] = useState(() => initialChoices(analysis, options, saved));
  const [quantityText, setQuantityText] = useState(String(initialQuantity));
  const [cartError, setCartError] = useState<string>();
  const [adding, startAdding] = useTransition();

  const quantity = quantitySchema.safeParse(Number(quantityText)).data ?? null;
  const configuration = toConfiguration(choices, analysis, options.process);
  const chosen = findStock(options, choices.stockId);
  const live = usePrice(part.id, configuration && quantity ? { configuration, quantity } : null);

  // Steps live in the address, so the browser's Back button moves between them.
  const customQuoteOnly = needsCustomQuote(analysis) || reasonsNothingFits(options).length > 0;
  const requested = searchParams.get("step");
  const canOpen = (id: string) => {
    if (id === "services") return chosen !== null;
    if (id === "finish") return chosen !== null && bendsAreComplete(choices);
    return true;
  };
  const step = STEPS.find(({ id }) => id === requested && canOpen(id)) ?? STEPS[saved ? 1 : 0];
  const askingForQuote = customQuoteOnly || requested === "quote";
  const next = STEPS[STEPS.indexOf(step) + 1];

  function goTo(id: string) {
    const params = new URLSearchParams(window.location.search);
    params.set("step", id);
    window.history.pushState(null, "", `?${params}`);
  }

  function change(changes: Partial<Choices>) {
    setCartError(undefined);
    setChoices((current) => ({ ...current, ...changes }));
  }

  function add() {
    if (!configuration || !quantity) return;
    setCartError(undefined);
    startAdding(async () => {
      try {
        const result = await addToCart({
          partId: part.id,
          configuration,
          quantity,
          ...(cartItemId && { replaceItemId: cartItemId }),
        });
        if (result.ok) router.push("/cart");
        else setCartError(result.issues.map((issue) => issue.message).join(" "));
      } catch {
        setCartError("We couldn't add this to your cart. Please try again.");
      }
    });
  }

  const finish = options.services
    .flatMap((service) => {
      const picked = choices.services.find(({ serviceId }) => serviceId === service.id);
      return service.options.filter((option) => option.id === picked?.optionId);
    })
    .find((option) => option.hex)?.hex;
  const material = options.materials.find(({ id }) => id === choices.materialId);
  const viewer = (
    <PartViewer
      part={part}
      numberBends={step.id === "services"}
      thicknessIn={chosen?.stock.process === "sheet" ? chosen.stock.thicknessIn : null}
      color={finish ?? (material && COLORS[material.category]) ?? DEFAULT_COLOR}
    />
  );

  if (askingForQuote)
    return (
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {viewer}
        <CustomQuoteForm
          part={part}
          configuration={configuration}
          quantity={quantity ?? 1}
          reasons={needsCustomQuote(analysis) ? [] : reasonsNothingFits(options)}
          contact={contact}
          openRequestId={openRequestId}
          onBack={customQuoteOnly ? null : () => goTo(step.id)}
        />
      </div>
    );

  return (
    <div className="space-y-6">
      <StepBar steps={STEPS} current={step.id} canOpen={canOpen} onOpen={goTo} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="grid items-start gap-6 md:grid-cols-2">
          <div className="md:order-2 md:sticky md:top-6">{viewer}</div>
          <div className="space-y-6">
            {step.id === "method" && <MethodStep analysis={analysis} />}
            {step.id === "material" && (
              <MaterialStep options={options} choices={choices} onChange={change} />
            )}
            {step.id === "services" && (
              <ServicesStep
                analysis={analysis}
                options={options}
                choices={choices}
                onChange={change}
              />
            )}
            {step.id === "finish" && (
              <FinishStep options={options} choices={choices} onChange={change} />
            )}
          </div>
        </div>
        <PricePanel
          live={live}
          hasMaterial={chosen !== null}
          quantityText={quantityText}
          onQuantity={(text) => {
            setCartError(undefined);
            setQuantityText(text);
          }}
          onAskForQuote={() => goTo("quote")}
        >
          {next ? (
            <Button className="w-full" disabled={!canOpen(next.id)} onClick={() => goTo(next.id)}>
              Continue to {next.name.toLowerCase()}
            </Button>
          ) : (
            <Button
              className="w-full"
              disabled={adding || !live.current || live.price?.status !== "priced"}
              onClick={add}
            >
              {cartItemId ? "Update cart" : "Add to cart"}
            </Button>
          )}
          {cartError && <ErrorText>{cartError}</ErrorText>}
        </PricePanel>
      </div>
    </div>
  );
}
