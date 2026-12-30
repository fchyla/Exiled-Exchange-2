export type CurrencyId = "divine" | "chaos" | "annul" | "exalted" | "fracturing";

export const CURRENCIES: ReadonlyArray<{ id: CurrencyId; name: string }> = [
  { id: "divine", name: "Divine Orb" },
  { id: "chaos", name: "Chaos Orb" },
  { id: "annul", name: "Orb of Annulment" },
  { id: "exalted", name: "Exalted Orb" },
  { id: "fracturing", name: "Fracturing Orb" },
];

/** `from>to` */
export type RateKey = `${CurrencyId}>${CurrencyId}`;

export interface Capture {
  from: CurrencyId;
  to: CurrencyId;
  /** units of `to` received per 1 `from` */
  rate: number;
  postedRate: number | null;
  /** in `to` units */
  stock: number;
  capturedAt: number;
}

export type RateBook = Partial<Record<RateKey, Capture>>;
