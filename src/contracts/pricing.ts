/**
 * What the pricing engine answers. The configurator, cart and custom quotes all use these types.
 *
 * Money is whole cents. `CostBreakdown` holds our costs and margin: it is stored
 * in its own table for admins and must never be sent to a customer.
 */
import type { TubeProfile } from "./cad";
import type { QuotedConfiguration } from "./configuration";

export type ConfigurationIssueCode =
  | "not_analyzed"
  | "unsupported_part"
  | "wrong_process"
  | "not_offered"
  | "thickness_mismatch"
  | "profile_mismatch"
  | "too_large"
  | "too_small"
  | "hole_too_small"
  | "bend_not_available"
  | "bend_angle_missing"
  | "bend_too_long"
  | "flange_too_short"
  | "cutout_near_bend"
  | "service_not_available"
  | "below_cost";

/** A reason this part can't be bought instantly as configured. */
export type ConfigurationIssue = {
  code: ConfigurationIssueCode;
  /** One plain sentence for the customer. */
  message: string;
  /** fix: another choice would work. custom_quote: a person has to look at it. */
  resolution: "fix" | "custom_quote";
};

export type PriceBreak = { quantity: number; unitPriceCents: number };

/** What shipping is worked out from. One part, before packing. */
export type PartShipping = {
  unitWeightLb: number;
  /** Largest first. A DXF has no thickness, so take it from the chosen stock. */
  unitSizeIn: [number, number, number];
};

export type PriceResult =
  | ({
      status: "priced";
      quantity: number;
      unitPriceCents: number;
      totalCents: number;
      /** One for each quantity in the rate card's `quantityBreaks`. */
      breaks: PriceBreak[];
      productionDays: number;
    } & PartShipping)
  | { status: "unavailable"; issues: ConfigurationIssue[] };

/** A saved price. Carts and orders point at one, so later rate changes can't alter it. */
export type SavedQuote = PartShipping & {
  id: string;
  partId: string;
  configuration: QuotedConfiguration;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  productionDays: number;
  /** Shipping agreed in a custom quote, such as freight. Null means use the shipping rates. */
  shippingCents: number | null;
  expiresAt: Date;
};

export type CostLine = {
  kind: "material" | "cutting" | "cut_starts" | "bending" | "setup" | "service";
  label: string;
  /** Dollars for one part, before margin, with setup spread over the quantity. */
  unitCost: number;
};

export type CostBreakdown = {
  lines: CostLine[];
  /** Sum of the lines, in dollars. */
  unitCost: number;
  margin: number;
  quantityDiscount: number;
};

/** What the store offers, checked against one part. Safe for the browser: it has no rates. */
export type PartOptions = {
  process: "sheet" | "tube";
  /** Why nothing on offer can be priced for this part. Empty when some stock works. */
  blocked: ConfigurationIssue[];
  materials: OptionMaterial[];
  services: OptionService[];
};

export type OptionMaterial = {
  id: string;
  category: string;
  name: string;
  grade: string;
  description: string;
  stock: OptionStock[];
};

export type OptionStock = {
  id: string;
  label: string;
  /** Why this part can't be made from it, or null when it can. */
  issue: ConfigurationIssue | null;
} & (
  | { process: "sheet"; thicknessIn: number }
  | { process: "tube"; profile: TubeProfile; widthIn: number; heightIn: number; wallIn: number }
);

export type OptionService = {
  id: string;
  kind: "service" | "finish";
  name: string;
  description: string;
  options: { id: string; name: string; hex?: string }[];
  preselected: boolean;
  issue: ConfigurationIssue | null;
};
