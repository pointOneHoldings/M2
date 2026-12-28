"use client";

import { useState, type ReactNode } from "react";
import type { PartAnalysis } from "@/contracts/cad";
import type { OptionMaterial, OptionService, PartOptions } from "@/contracts/pricing";
import { formatInches } from "@/features/parts/part";
import {
  customerSetsBends,
  findStock,
  stockForMaterial,
  type BendChoice,
  type Choices,
} from "./choices";
import { STEP_HEADING } from "./step-bar";

type StepProps = {
  options: PartOptions;
  choices: Choices;
  onChange: (changes: Partial<Choices>) => void;
};

function StepHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h2
        id={STEP_HEADING}
        tabIndex={-1}
        className="text-xl font-semibold tracking-tight outline-none"
      >
        {title}
      </h2>
      {children && <p className="mt-1 text-sm text-muted">{children}</p>}
    </div>
  );
}

const optionBox =
  "block w-full rounded-lg border border-line bg-surface p-4 text-left has-checked:border-accent has-checked:ring-1 has-checked:ring-accent has-disabled:opacity-60";

export function MethodStep({ analysis }: { analysis: PartAnalysis }) {
  const tube = analysis.kind === "tube";
  const methods = [
    {
      name: "Sheet cutting",
      detail: "Laser cut from flat sheet, and bent if your file has bends.",
      fits: !tube,
    },
    {
      name: "Tube cutting",
      detail: "Laser cut from square, rectangular or round tube.",
      fits: tube,
    },
  ];
  return (
    <>
      <StepHeading title="How it's made">We picked this from your file.</StepHeading>
      <fieldset className="space-y-3">
        <legend className="sr-only">Production method</legend>
        {methods.map((method) => (
          <label key={method.name} className={optionBox}>
            <span className="flex items-center gap-3 font-medium">
              <input
                type="radio"
                name="method"
                checked={method.fits}
                disabled={!method.fits}
                readOnly
                className="accent-accent"
              />
              {method.name}
            </span>
            <span className="mt-1 block pl-6 text-sm text-muted">
              {method.fits ? method.detail : "Not for this file."}
            </span>
          </label>
        ))}
      </fieldset>
    </>
  );
}

export function MaterialStep({ options, choices, onChange }: StepProps) {
  const categories = [...new Set(options.materials.map((material) => material.category))];
  const selected = options.materials.find(({ id }) => id === choices.materialId);
  const [opened, setOpened] = useState(selected?.category);
  const category = opened ?? categories[0];

  const isAvailable = (material: OptionMaterial) => material.stock.some((stock) => !stock.issue);
  function choose(material: OptionMaterial) {
    const previous = findStock(options, choices.stockId)?.stock ?? null;
    const stock = stockForMaterial(material, previous);
    onChange({ materialId: material.id, stockId: stock?.id ?? null });
  }

  return (
    <>
      <StepHeading title="Material" />
      <div role="group" aria-label="Kind of metal" className="flex flex-wrap gap-2">
        {categories.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === category}
            onClick={() => setOpened(name)}
            className="rounded-full border border-line bg-surface px-4 py-1.5 text-sm font-medium aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <fieldset className="space-y-3">
        <legend className="sr-only">Grade</legend>
        {options.materials
          .filter((material) => material.category === category)
          .map((material) => (
            <label key={material.id} className={optionBox}>
              <span className="flex items-center gap-3 font-medium">
                <input
                  type="radio"
                  name="material"
                  checked={material.id === choices.materialId}
                  disabled={!isAvailable(material)}
                  onChange={() => choose(material)}
                  className="accent-accent"
                />
                {material.name} {material.grade}
              </span>
              <span className="mt-1 block pl-6 text-sm text-muted">
                {isAvailable(material) ? material.description : material.stock[0]?.issue?.message}
              </span>
            </label>
          ))}
      </fieldset>
      {selected && selected.category === category && (
        <StockPicker
          key={selected.id}
          title={options.process === "sheet" ? "Thickness" : "Tube size"}
          material={selected}
          stockId={choices.stockId}
          onChange={(stockId) => onChange({ stockId })}
        />
      )}
    </>
  );
}

function StockPicker({
  title,
  material,
  stockId,
  onChange,
}: {
  title: string;
  material: OptionMaterial;
  stockId: string | null;
  onChange: (stockId: string) => void;
}) {
  const unavailable = material.stock.filter((stock) => stock.issue);
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {material.stock.map((stock) => (
          <label
            key={stock.id}
            className="rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium has-checked:border-accent has-checked:bg-accent has-checked:text-white has-disabled:cursor-not-allowed has-disabled:text-muted has-disabled:line-through has-disabled:opacity-60 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
          >
            <input
              type="radio"
              name="stock"
              checked={stock.id === stockId}
              disabled={stock.issue !== null}
              onChange={() => onChange(stock.id)}
              className="sr-only"
            />
            {stock.label}
          </label>
        ))}
      </div>
      {unavailable.length > 0 && (
        <details className="mt-3 text-sm text-muted">
          <summary className="cursor-pointer">Why are some crossed out?</summary>
          <ul className="mt-2 space-y-1">
            {unavailable.map((stock) => (
              <li key={stock.id}>
                <span className="font-medium">{stock.label}:</span> {stock.issue!.message}
              </li>
            ))}
          </ul>
        </details>
      )}
    </fieldset>
  );
}

/** Names a stock to quote, even one that can't be priced instantly. */
export function StockSelect({ options, choices, onChange }: StepProps) {
  if (options.materials.length === 0) return null;
  return (
    <label className="block text-sm font-medium">
      Material and {options.process === "tube" ? "size" : "thickness"}
      <select
        value={choices.stockId ?? ""}
        onChange={(event) => {
          const stockId = event.target.value || null;
          const materialId = findStock(options, stockId)?.material.id ?? null;
          onChange({ stockId, materialId });
        }}
        className="mt-1.5 block h-11 w-full rounded-md border border-line bg-surface px-3 text-base font-normal"
      >
        <option value="">Something else, or not sure</option>
        {options.materials.map((material) => (
          <optgroup key={material.id} label={`${material.name} ${material.grade}`}>
            {material.stock.map((stock) => (
              <option key={stock.id} value={stock.id}>
                {material.name} {material.grade}, {stock.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

export function ServicesStep({
  analysis,
  options,
  choices,
  onChange,
}: StepProps & { analysis: PartAnalysis }) {
  const services = options.services.filter((service) => service.kind === "service");
  const editable = customerSetsBends(analysis);
  return (
    <>
      <StepHeading title="Services" />
      <section className="rounded-lg border border-line bg-surface p-4">
        <h3 className="font-medium">Bending</h3>
        {analysis.kind !== "bent" ? (
          <p className="mt-1 text-sm text-muted">
            {analysis.kind === "tube"
              ? "We don't bend tube."
              : "Your file has no bends. To add some, draw bend lines in the DXF or upload a bent STEP file."}
          </p>
        ) : editable ? (
          <BendEditor
            analysis={analysis}
            bends={choices.bends}
            onChange={(bends) => onChange({ bends })}
          />
        ) : (
          <>
            <p className="mt-1 mb-3 text-sm text-muted">Included, exactly as in your file.</p>
            <ol className="space-y-1 text-sm">
              {analysis.bends.map((bend, index) => (
                <li key={index}>
                  Bend {index + 1}: {bend.angleDeg}° {bend.direction}, {formatInches(bend.lengthIn)}{" "}
                  long
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
      <ServiceList services={services} choices={choices} onChange={onChange} />
    </>
  );
}

function BendEditor({
  analysis,
  bends,
  onChange,
}: {
  analysis: PartAnalysis;
  bends: BendChoice[];
  onChange: (bends: BendChoice[]) => void;
}) {
  const set = (index: number, changes: Partial<BendChoice>) =>
    onChange(bends.map((bend, i) => (i === index ? { ...bend, ...changes } : bend)));
  const field = "disabled:opacity-60 h-10 rounded-md border border-line bg-surface px-2";
  return (
    <>
      <p className="mt-1 text-sm text-muted">
        Your drawing shows where to bend. Tell us how far each bend turns from flat, and which way
        as you look at the outline: up is toward you.
      </p>
      {bends.length > 1 && (
        <button
          type="button"
          onClick={() =>
            onChange(
              analysis.bends.map((given) => ({
                angleDeg: given.angleDeg ?? bends[0].angleDeg,
                direction: given.direction ?? bends[0].direction,
              })),
            )
          }
          disabled={bends[0].angleDeg === null || bends[0].direction === null}
          className="mt-2 text-sm text-accent underline disabled:text-muted disabled:no-underline"
        >
          Use bend 1 for all
        </button>
      )}
      <ol className="mt-3 space-y-3">
        {bends.map((bend, index) => (
          <li key={index} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="w-28">
              Bend {index + 1}
              <span className="block text-muted">
                {formatInches(analysis.bends[index].lengthIn)} long
              </span>
            </span>
            <AngleInput
              label={`Angle of bend ${index + 1}, in degrees`}
              value={bend.angleDeg}
              disabled={analysis.bends[index].angleDeg !== null}
              onChange={(angleDeg) => set(index, { angleDeg })}
              className={`w-20 ${field}`}
            />
            <select
              aria-label={`Direction of bend ${index + 1}`}
              value={bend.direction ?? ""}
              disabled={analysis.bends[index].direction !== null}
              onChange={(event) => set(index, { direction: event.target.value as "up" | "down" })}
              className={field}
            >
              <option value="" disabled>
                Direction
              </option>
              <option value="up">Up</option>
              <option value="down">Down</option>
            </select>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Keeps what was typed, and reports a number only when it's an angle we can bend to. */
function AngleInput({
  label,
  value,
  disabled,
  onChange,
  className,
}: {
  label: string;
  value: number | null;
  /** The file already says, and the flat size was measured for that angle. */
  disabled: boolean;
  onChange: (value: number | null) => void;
  className: string;
}) {
  const [text, setText] = useState("");
  const parse = (typed: string) => {
    const angle = Number(typed);
    return typed && angle > 0 && angle <= 180 ? angle : null;
  };
  // The value can also come from the file, or from "Use bend 1 for all".
  const shown = value === null || parse(text) === value ? text : String(value);
  return (
    <input
      type="number"
      aria-label={label}
      disabled={disabled}
      aria-invalid={shown !== "" && value === null}
      placeholder="90°"
      min={1}
      max={180}
      step="any"
      value={shown}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parse(event.target.value));
      }}
      className={`aria-invalid:border-danger ${className}`}
    />
  );
}

export function FinishStep({ options, choices, onChange }: StepProps) {
  const finishes = options.services.filter((service) => service.kind === "finish");
  return (
    <>
      <StepHeading title="Finishing" />
      <ServiceList services={finishes} choices={choices} onChange={onChange} />
    </>
  );
}

function ServiceList({
  services,
  choices,
  onChange,
}: {
  services: OptionService[];
  choices: Choices;
  onChange: StepProps["onChange"];
}) {
  const select = (serviceId: string, optionId: string | null) =>
    onChange({
      services: [
        ...choices.services.filter((service) => service.serviceId !== serviceId),
        { serviceId, optionId },
      ],
    });
  const remove = (serviceId: string) =>
    onChange({ services: choices.services.filter((service) => service.serviceId !== serviceId) });

  return (
    <div className="space-y-3">
      {services.map((service) => {
        const selected = choices.services.find(({ serviceId }) => serviceId === service.id);
        return (
          <div key={service.id} className={optionBox}>
            <label className="flex items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={selected !== undefined}
                disabled={service.issue !== null}
                onChange={(event) =>
                  event.target.checked
                    ? select(service.id, service.options[0]?.id ?? null)
                    : remove(service.id)
                }
                className="accent-accent"
              />
              {service.name}
            </label>
            <p className="mt-1 pl-6 text-sm text-muted">
              {service.issue?.message ?? service.description}
            </p>
            {selected && service.options.length > 0 && (
              <fieldset className="mt-3 flex flex-wrap gap-2 pl-6">
                <legend className="sr-only">{service.name} options</legend>
                {service.options.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={option.id === selected.optionId}
                    onClick={() => select(service.id, option.id)}
                    className="flex items-center gap-2 rounded-md border border-line px-3 py-1.5 text-sm aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent"
                  >
                    {option.hex && (
                      <span
                        aria-hidden
                        className="size-4 rounded-full border border-line"
                        style={{ backgroundColor: option.hex }}
                      />
                    )}
                    {option.name}
                  </button>
                ))}
              </fieldset>
            )}
          </div>
        );
      })}
    </div>
  );
}
