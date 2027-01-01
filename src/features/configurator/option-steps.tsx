"use client";

import { SelectField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { RadioGroup, RadioGroupButton, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useState, type ReactNode } from "react";
import type { PartAnalysis } from "@/contracts/cad";
import type { OptionMaterial, OptionService, PartOptions } from "@/contracts/pricing";
import { cn } from "@/lib/utils";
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
      {children && <p className="mt-1 text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

/** A radio or checkbox with its description, where the whole card is the label. */
const optionCard =
  "block w-full rounded-lg border bg-card p-4 text-left has-data-checked:border-primary has-data-checked:ring-1 has-data-checked:ring-primary";

function RadioCard({
  value,
  disabled,
  title,
  children,
}: {
  value: string;
  disabled: boolean;
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className={cn(optionCard, disabled && "opacity-60")}>
      <span className="flex items-center gap-3 font-medium">
        <RadioGroupItem value={value} disabled={disabled} />
        {title}
      </span>
      <span className="mt-1 block pl-7 text-sm text-muted-foreground">{children}</span>
    </label>
  );
}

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
      <RadioGroup aria-label="Production method" value={tube ? "Tube cutting" : "Sheet cutting"}>
        {methods.map((method) => (
          <RadioCard
            key={method.name}
            value={method.name}
            disabled={!method.fits}
            title={method.name}
          >
            {method.fits ? method.detail : "Not for this file."}
          </RadioCard>
        ))}
      </RadioGroup>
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
      <ToggleGroup
        variant="pill"
        aria-label="Kind of metal"
        value={category}
        onValueChange={setOpened}
      >
        {categories.map((name) => (
          <ToggleGroupItem key={name} value={name}>
            {name}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <RadioGroup
        aria-label="Grade"
        value={choices.materialId}
        onValueChange={(id) => {
          const material = options.materials.find((candidate) => candidate.id === id);
          if (material) choose(material);
        }}
      >
        {options.materials
          .filter((material) => material.category === category)
          .map((material) => (
            <RadioCard
              key={material.id}
              value={material.id}
              disabled={!isAvailable(material)}
              title={`${material.name} ${material.grade}`}
            >
              {isAvailable(material) ? material.description : material.stock[0]?.issue?.message}
            </RadioCard>
          ))}
      </RadioGroup>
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
    <section aria-label={title}>
      <h3 className="mb-2 font-medium">{title}</h3>
      <RadioGroup
        aria-label={title}
        className="flex flex-wrap gap-2"
        value={stockId}
        onValueChange={(id) => id && onChange(id)}
      >
        {material.stock.map((stock) => (
          <RadioGroupButton key={stock.id} value={stock.id} disabled={stock.issue !== null}>
            {stock.label}
          </RadioGroupButton>
        ))}
      </RadioGroup>
      {unavailable.length > 0 && (
        <details className="mt-3 text-sm text-muted-foreground">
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
    </section>
  );
}

/** Names a stock to quote, even one that can't be priced instantly. */
export function StockSelect({
  options,
  stockId,
  onChange,
}: {
  options: PartOptions;
  stockId: string | null;
  onChange: (stockId: string | null) => void;
}) {
  return (
    <SelectField
      label={`Material and ${options.process === "tube" ? "size" : "thickness"}`}
      value={stockId ?? ""}
      onChange={(event) => onChange(event.target.value || null)}
    >
      <NativeSelectOption value="">Something else, or not sure</NativeSelectOption>
      {options.materials.map((material) => (
        <optgroup key={material.id} label={`${material.name} ${material.grade}`}>
          {material.stock.map((stock) => (
            <NativeSelectOption key={stock.id} value={stock.id}>
              {material.name} {material.grade}, {stock.label}
            </NativeSelectOption>
          ))}
        </optgroup>
      ))}
    </SelectField>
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
      <Card className="gap-1 py-4">
        <CardHeader className="px-4">
          <CardTitle render={<h3 />} className="text-base font-medium">
            Bending
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4">
          {analysis.kind !== "bent" ? (
            <p className="text-sm text-muted-foreground">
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
              <p className="mb-3 text-sm text-muted-foreground">
                Included, exactly as in your file.
              </p>
              <ol className="space-y-1 text-sm">
                {analysis.bends.map((bend, index) => (
                  <li key={index}>
                    Bend {index + 1}: {bend.angleDeg}° {bend.direction},{" "}
                    {formatInches(bend.lengthIn)} long
                  </li>
                ))}
              </ol>
            </>
          )}
        </CardContent>
      </Card>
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
  return (
    <>
      <p className="text-sm text-muted-foreground">
        Your drawing shows where to bend. Tell us how far each bend turns from flat, and which way
        as you look at the outline: up is toward you.
      </p>
      {bends.length > 1 && (
        <Button
          variant="link"
          size="inline"
          className="mt-2"
          onClick={() =>
            onChange(
              analysis.bends.map((given) => ({
                angleDeg: given.angleDeg ?? bends[0].angleDeg,
                direction: given.direction ?? bends[0].direction,
              })),
            )
          }
          disabled={bends[0].angleDeg === null || bends[0].direction === null}
        >
          Use bend 1 for all
        </Button>
      )}
      <ol className="mt-3 space-y-3">
        {bends.map((bend, index) => (
          <li key={index} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="w-28">
              Bend {index + 1}
              <span className="block text-muted-foreground">
                {formatInches(analysis.bends[index].lengthIn)} long
              </span>
            </span>
            <AngleInput
              label={`Angle of bend ${index + 1}, in degrees`}
              value={bend.angleDeg}
              disabled={analysis.bends[index].angleDeg !== null}
              onChange={(angleDeg) => set(index, { angleDeg })}
            />
            <NativeSelect
              aria-label={`Direction of bend ${index + 1}`}
              value={bend.direction ?? ""}
              disabled={analysis.bends[index].direction !== null}
              onChange={(event) => set(index, { direction: event.target.value as "up" | "down" })}
            >
              <NativeSelectOption value="" disabled>
                Direction
              </NativeSelectOption>
              <NativeSelectOption value="up">Up</NativeSelectOption>
              <NativeSelectOption value="down">Down</NativeSelectOption>
            </NativeSelect>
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
}: {
  label: string;
  value: number | null;
  /** The file already says, and the flat size was measured for that angle. */
  disabled: boolean;
  onChange: (value: number | null) => void;
}) {
  const [text, setText] = useState("");
  const parse = (typed: string) => {
    const angle = Number(typed);
    return typed && angle > 0 && angle <= 180 ? angle : null;
  };
  // The value can also come from the file, or from "Use bend 1 for all".
  const shown = value === null || parse(text) === value ? text : String(value);
  return (
    <Input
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
      className="w-24"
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
          <div key={service.id} className={cn(optionCard, service.issue && "opacity-60")}>
            <label className="flex items-center gap-3 font-medium">
              <Checkbox
                checked={selected !== undefined}
                disabled={service.issue !== null}
                onCheckedChange={(checked) =>
                  checked ? select(service.id, service.options[0]?.id ?? null) : remove(service.id)
                }
              />
              {service.name}
            </label>
            <p className="mt-1 pl-7 text-sm text-muted-foreground">
              {service.issue?.message ?? service.description}
            </p>
            {selected && service.options.length > 0 && (
              <ToggleGroup
                variant="outline"
                className="mt-3 pl-7"
                aria-label={`${service.name} options`}
                value={selected.optionId}
                onValueChange={(optionId) => select(service.id, optionId)}
              >
                {service.options.map((option) => (
                  <ToggleGroupItem key={option.id} value={option.id}>
                    {option.hex && (
                      <span
                        aria-hidden
                        className="size-4 rounded-full border"
                        style={{ backgroundColor: option.hex }}
                      />
                    )}
                    {option.name}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
          </div>
        );
      })}
    </div>
  );
}
