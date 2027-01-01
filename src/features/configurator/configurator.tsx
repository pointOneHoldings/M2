"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ErrorText } from "@/components/error-text";
import { Button } from "@/components/ui/button";
import type { PartConfiguration } from "@/contracts/configuration";
import { quantitySchema } from "@/contracts/configuration";
import type { PartOptions } from "@/contracts/pricing";
import { addToCart } from "@/features/cart/actions";
import type { QuoteRequestSummary } from "@/features/custom-quotes";
import type { ReadyPart } from "@/features/parts/part";
import {
  bendsAreComplete,
  describeExtras,
  findStock,
  initialChoices,
  toConfiguration,
  type Choices,
} from "./choices";
import { CustomQuoteForm } from "./custom-quote-form";
import { FinishStep, MaterialStep, MethodStep, ServicesStep } from "./option-steps";
import { PartViewer } from "./part-viewer";
import { PricePanel } from "./price-panel";
import { STEP_HEADING, StepBar, type StepInfo } from "./step-bar";
import { saveChoices } from "./actions";
import { usePrice } from "./use-price";

const STEPS = [
  { id: "method", name: "Method" },
  { id: "material", name: "Material" },
  { id: "services", name: "Services" },
  { id: "finish", name: "Finishing" },
] as const satisfies StepInfo[];

const COLORS: Record<string, string> = {
  Steel: "#8b949c",
  "Stainless steel": "#b4bcc3",
  Aluminum: "#cfd4d8",
  Copper: "#c27c52",
  Brass: "#c9a94f",
};
const DEFAULT_COLOR = "#a9b1b8";

export function Configurator({
  part,
  options,
  saved,
  initialQuantity,
  cartItemId,
  contact,
  request,
}: {
  part: ReadyPart;
  options: PartOptions;
  /** Where to start from: the cart line being edited, or the part's latest choices. */
  saved: PartConfiguration | null;
  initialQuantity: number;
  /** Set when editing a cart line, which is then replaced. */
  cartItemId: string | null;
  contact: { name: string; email: string };
  request: QuoteRequestSummary | null;
}) {
  const { analysis } = part;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [requested, setRequested] = useState(() => searchParams.get("step"));
  const [choices, setChoices] = useState(() => initialChoices(analysis, options, saved));
  const [quantityText, setQuantityText] = useState(String(initialQuantity));
  const [firstStep] = useState(() => (saved ? "material" : "method"));
  const [stepBeforeQuote, setStepBeforeQuote] = useState<string>(firstStep);
  const [cartError, setCartError] = useState<string>();
  const [adding, startAdding] = useTransition();
  const [, startSaving] = useTransition();

  const quantity = quantitySchema.safeParse(Number(quantityText)).data ?? null;
  const configuration = toConfiguration(choices, analysis, options.process);
  const chosen = findStock(options, choices.stockId);
  const live = usePrice(part, configuration && quantity ? { configuration, quantity } : null);

  // Steps are also in the address, so the browser's Back button moves between them. They aren't
  // read from `useSearchParams`, because that only updates once choices have finished saving.
  useEffect(() => {
    function follow() {
      const { pathname, search } = window.location;
      if (pathname.toLowerCase() !== `/parts/${part.id}`) return; // Leaving this page.
      setRequested(new URLSearchParams(search).get("step"));
    }
    follow(); // Back may have been pressed while the page was loading.
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, [part.id]);

  const customQuoteOnly = options.blocked.length > 0;
  const canOpen = (id: string) => {
    if (id === "services") return chosen !== null;
    if (id === "finish") return chosen !== null && bendsAreComplete(choices);
    return true;
  };
  const step =
    STEPS.find(({ id }) => id === requested && canOpen(id)) ??
    STEPS.find(({ id }) => id === firstStep)!;
  const askingForQuote = customQuoteOnly || requested === "quote";
  const unpriceable =
    live.current && live.price?.status === "unavailable"
      ? live.price.issues.filter((issue) => issue.resolution === "custom_quote")
      : [];
  const next = STEPS[STEPS.indexOf(step) + 1];

  // Tell screen readers, and put the keyboard where the new step starts.
  const moved = useRef(false);
  const screen = askingForQuote ? "quote" : step.id;
  useEffect(() => {
    if (moved.current) document.getElementById(STEP_HEADING)?.focus();
  }, [screen]);

  function goTo(id: string) {
    moved.current = true;
    setRequested(id);
    const params = new URLSearchParams(window.location.search);
    params.set("step", id);
    window.history.pushState(null, "", `?${params}`);
  }

  /** In the address, so that it's still there after a change of units. */
  function rememberQuantity(text: string) {
    if (!quantitySchema.safeParse(Number(text)).success) return;
    const params = new URLSearchParams(window.location.search);
    params.set("quantity", String(Number(text)));
    window.history.replaceState(null, "", `?${params}`);
  }

  function askForQuote() {
    setStepBeforeQuote(step.id);
    goTo("quote");
  }

  function change(changes: Partial<Choices>) {
    setCartError(undefined);
    const next = { ...choices, ...changes };
    setChoices(next);
    const configuration = toConfiguration(next, analysis, options.process);
    // Only a convenience for the next visit, so a failure isn't worth interrupting for.
    if (configuration) startSaving(() => saveChoices(part.id, configuration).catch(() => {}));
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
          measuredAt: part.measuredAt,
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
      onRemeasured={() => router.refresh()}
      onUnitsFailed={live.retry}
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
          partId={part.id}
          configurationFor={(stockId) =>
            toConfiguration({ ...choices, stockId }, analysis, options.process)
          }
          extrasFor={(stockId) => {
            if (customQuoteOnly || (stockId && bendsAreComplete(choices))) return "";
            const services = stockId ? [] : choices.services; // Otherwise in the configuration.
            return describeExtras({ ...choices, services }, analysis, options);
          }}
          options={options}
          initialStockId={choices.stockId}
          quantity={quantity ?? 1}
          reasons={(customQuoteOnly ? options.blocked : unpriceable).map(({ message }) => message)}
          contact={contact}
          request={request}
          onBack={customQuoteOnly ? null : () => goTo(stepBeforeQuote)}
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
            rememberQuantity(text);
          }}
          onAskForQuote={unpriceable.length > 0 ? null : askForQuote}
        >
          {unpriceable.length > 0 ? (
            <Button className="w-full" onClick={askForQuote}>
              Ask for a custom quote
            </Button>
          ) : next ? (
            <Button className="w-full" disabled={!canOpen(next.id)} onClick={() => goTo(next.id)}>
              Continue to {next.name.toLowerCase()}
            </Button>
          ) : (
            <Button
              className="w-full"
              disabled={adding || !live.current || live.price?.status !== "priced"}
              // The second click of a double-click on Continue lands here.
              onClick={(event) => event.detail <= 1 && add()}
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
