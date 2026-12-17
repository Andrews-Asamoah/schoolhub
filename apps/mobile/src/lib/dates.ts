const day = 24 * 60 * 60 * 1000;
const calendar = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
const short = calendar({ day: "numeric", month: "short" });
const long = calendar({
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** A calendar date (`YYYY-MM-DD`) as people read it. */
export function formatDate(value: string, style: "short" | "long" = "long") {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return (style === "short" ? short : long).format(date);
}

/** When cached data was fetched: "08:15" today, otherwise "3 Dec, 08:15". */
export function formatUpdated(at: number, now = Date.now()) {
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
  if (Math.floor(at / day) === Math.floor(now / day)) return time;
  return `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(at)}, ${time}`;
}
