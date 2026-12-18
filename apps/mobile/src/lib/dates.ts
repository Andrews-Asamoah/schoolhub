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

/** Today as `YYYY-MM-DD` on the device's calendar, not in UTC. */
export function todayIso(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(value: string, days: number) {
  return new Date(Date.parse(`${value}T00:00:00Z`) + days * day)
    .toISOString()
    .slice(0, 10);
}

/** "Due today", "Due tomorrow", "3 days overdue", else the date. */
export function formatDue(dueAt: string, now = new Date()) {
  const due = todayIso(new Date(dueAt));
  const days = Math.round((Date.parse(due) - Date.parse(todayIso(now))) / day);
  if (days === 0)
    return new Date(dueAt) < now ? "Overdue since today" : "Due today";
  if (days === 1) return "Due tomorrow";
  if (days === -1) return "1 day overdue";
  if (days < 0) return `${-days} days overdue`;
  return days < 7 ? `Due in ${days} days` : `Due ${formatDate(due)}`;
}
