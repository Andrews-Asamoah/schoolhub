const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: [number, string][] = [[1_000_000_000, "billion"], [1_000_000, "million"], [1_000, "thousand"], [100, "hundred"]];

function words(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? "-" + ONES[n % 10] : "");
  const [size, name] = SCALES.find(([value]) => n >= value)!;
  const rest = n % size;
  return `${words(Math.floor(n / size))} ${name}` + (rest ? (rest < 100 ? " and " : " ") + words(rest) : "");
}

/** "Ghana cedis: one hundred and five, fifty pesewas only" for receipts and vouchers. */
export function amountInWords(value: number | string): string {
  const total = Math.round(Number(value) * 100);
  if (!Number.isFinite(total) || total < 0) return "";
  const pesewas = total % 100;
  return `Ghana cedis: ${words(Math.floor(total / 100))}${pesewas ? `, ${words(pesewas)} pesewas` : ""} only`;
}
