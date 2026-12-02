/**
 * Currency math in integer minor units (cents for USD).
 * Binary floating point is never used for stored or summed amounts.
 */

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

const MAX_WHOLE_DIGITS = 15;

/** Parse a decimal string into minor units, rounding half away from zero. */
export function parseMoneyToMinor(input: string, scale = 2): bigint {
  if (typeof input !== "string") throw new MoneyError("Amount must be a decimal string");
  const trimmed = input.trim().replace(/^\+/, "");
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
    throw new MoneyError(`Invalid amount "${input}"`);
  }
  const negative = trimmed.startsWith("-");
  const raw = negative ? trimmed.slice(1) : trimmed;
  const [whole, fraction = ""] = raw.split(".");
  if (whole.length > MAX_WHOLE_DIGITS) throw new MoneyError("Amount exceeds supported size");

  const padded = (fraction + "0".repeat(scale)).slice(0, scale);
  const roundDigit = fraction.length > scale ? fraction[scale] : "0";
  let minor = BigInt(whole) * 10n ** BigInt(scale) + BigInt(padded || "0");
  if (roundDigit >= "5") minor += 1n;
  return negative ? -minor : minor;
}

/**
 * Accept a decimal string, a bigint of minor units, or a JSON number.
 * Numbers are normalized with a fixed fraction length before integer rounding
 * so values such as 0.1 and 0.2 do not pick up a binary residue.
 */
export function parseMoney(input: string | number | bigint, scale = 2): bigint {
  if (typeof input === "bigint") return input;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) throw new MoneyError("Amount is not a finite number");
    const sign = input < 0 ? "-" : "";
    const text = Math.abs(input).toLocaleString("en-US", {
      useGrouping: false,
      maximumFractionDigits: scale + 6
    });
    return parseMoneyToMinor(`${sign}${text}`, scale);
  }
  return parseMoneyToMinor(input, scale);
}

export function formatMinor(minor: bigint, scale = 2): string {
  const negative = minor < 0n;
  const value = negative ? -minor : minor;
  const factor = 10n ** BigInt(scale);
  const whole = value / factor;
  const fraction = (value % factor).toString().padStart(scale, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

export function addMinor(...parts: bigint[]): bigint {
  return parts.reduce((sum, part) => sum + part, 0n);
}

/** Integer division, half away from zero. */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new MoneyError("Division by zero");
  const negative = (numerator < 0n) !== (denominator < 0n);
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const quotient = n / d;
  const remainder = n % d;
  const rounded = remainder * 2n >= d ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/** quantityMilli is thousandths of a unit (1.5 → 1500). unitAmountMinor is the currency minor unit. */
export function lineAmountMinor(quantityMilli: bigint, unitAmountMinor: bigint): bigint {
  if (quantityMilli < 0n || unitAmountMinor < 0n) {
    throw new MoneyError("Quantity and unit price must be zero or positive");
  }
  return divRoundHalfUp(quantityMilli * unitAmountMinor, 1000n);
}

export function sumLineAmounts(
  lines: Array<{ quantityMilli: bigint; unitAmountMinor: bigint }>
): bigint {
  return lines.reduce((sum, line) => sum + lineAmountMinor(line.quantityMilli, line.unitAmountMinor), 0n);
}
