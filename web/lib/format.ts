// Money is integer kobo end to end. Formatting never divides into a float.
export function naira(minor: number | null | undefined, opts: { sign?: boolean } = {}): string {
  if (minor === null || minor === undefined) return "—";
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100).toLocaleString("en-NG");
  const kobo = String(abs % 100).padStart(2, "0");
  const sign = neg ? "-" : opts.sign && minor > 0 ? "+" : "";
  return `${sign}₦${whole}.${kobo}`;
}

/** "12,500.50" -> 1250050 kobo. Returns null if not a valid amount with at most 2 decimals. */
export function toKobo(input: string): number | null {
  const s = input.replace(/[,\s₦]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  const kobo = Number(w) * 100 + Number(f.padEnd(2, "0"));
  return Number.isSafeInteger(kobo) ? kobo : null;
}

export function koboToInput(minor: number | null | undefined): string {
  if (!minor) return "";
  return `${Math.floor(minor / 100)}${minor % 100 ? "." + String(minor % 100).padStart(2, "0") : ""}`;
}

export const pct = (bp: number) => `${(bp / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}%`;

export function dateTime(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" });
}

export function dateOnly(iso?: string | null) {
  if (!iso) return "—";
  return new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
}

export const TYPE_LABEL: Record<string, string> = {
  SALARY_IN: "Salary received",
  WALLET_ALLOCATION: "Wallet allocation",
  BENEFICIARY_TRANSFER: "Beneficiary transfer",
  WALLET_TO_SALARY: "Moved to salary account",
  REVERSAL: "Refund / reversal",
  FEE: "Fee",
};

export const titleCase = (s?: string | null) =>
  (s || "").toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
