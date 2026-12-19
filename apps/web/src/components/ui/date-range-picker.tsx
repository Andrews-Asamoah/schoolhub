import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = Array.from({ length: 12 }, (_, month) =>
  new Intl.DateTimeFormat("en", { month: "long" }).format(new Date(2024, month, 1)),
);

const toIso = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseIso = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year = 0, month = 0, day = 0] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
};

export interface DateRange {
  from: string;
  to: string;
}

export function DateRangePicker({
  value,
  onChange,
  buttonClassName = "",
  placeholder = "Select date range",
}: {
  value: DateRange;
  onChange: (value: DateRange) => void;
  buttonClassName?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [view, setView] = useState(() => parseIso(value.from) ?? new Date());
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ top: 8, left: 8 });

  const positionPopover = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(304, window.innerWidth - 16);
    const height = Math.min(popoverRef.current?.getBoundingClientRect().height ?? 430, window.innerHeight - 16);
    const roomBelow = window.innerHeight - rect.bottom - 8;
    const above = roomBelow < height && rect.top > roomBelow;
    setPosition({
      left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
      top: above ? Math.max(8, rect.top - height - 8) : Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - height - 8)),
    });
  };

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (rootRef.current?.contains(target) || popoverRef.current?.contains(target)
        || target.closest('[role="listbox"], [data-radix-popper-content-wrapper]')) return;
      setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    positionPopover();
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("scroll", positionPopover, true);
    window.addEventListener("resize", positionPopover);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("scroll", positionPopover, true);
      window.removeEventListener("resize", positionPopover);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    setView(parseIso(value.from) ?? new Date());
  }, [open]);

  const year = view.getFullYear();
  const month = view.getMonth();
  const years = useMemo(() => {
    const currentYear = new Date().getFullYear();
    return Array.from({ length: currentYear + 21 - 1900 }, (_, index) => 1900 + index);
  }, []);
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
  while (cells.length % 7) cells.push(null);

  const chooseDay = (day: number) => {
    const iso = toIso(new Date(year, month, day));
    if (!draft.from || draft.to) {
      setDraft({ from: iso, to: "" });
      return;
    }
    if (iso < draft.from) {
      setDraft({ from: iso, to: "" });
      return;
    }
    const next = { from: draft.from, to: iso };
    setDraft(next);
    onChange(next);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const formatDate = (iso: string) => parseIso(iso)?.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) ?? "";
  const selectedLabel = value.from && value.to ? `${formatDate(value.from)} – ${formatDate(value.to)}` : "";

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        ref={buttonRef}
        type="button"
        aria-label="Filter by date range"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
        className={`flex h-11 w-full items-center justify-between gap-3 rounded-xl border border-input bg-background px-3.5 text-sm font-medium text-foreground shadow-sm transition hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${buttonClassName}`}
      >
        <span className={selectedLabel ? "text-foreground" : "text-muted-foreground"}>{selectedLabel || placeholder}</span>
        <CalendarDays className="size-4 shrink-0 text-primary" />
      </button>

      {open && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Choose date range"
          style={{ position: "fixed", top: position.top, left: position.left }}
          className="z-[130] max-h-[calc(100vh-1rem)] w-[min(19rem,calc(100vw-1rem))] overflow-y-auto rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
        >
          <div className="mb-3 flex items-center gap-2">
            <button type="button" aria-label="Previous month" onClick={() => setView(new Date(year, month - 1, 1))}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted">
              <ChevronLeft className="size-4" />
            </button>
            <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
              <Select value={String(month)} onValueChange={next => setView(new Date(year, Number(next), 1))}>
                <SelectTrigger aria-label="Month" className="min-w-0"><SelectValue /></SelectTrigger>
                <SelectContent>{MONTHS.map((name, index) => <SelectItem key={name} value={String(index)}>{name}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={String(year)} onValueChange={next => setView(new Date(Number(next), month, 1))}>
                <SelectTrigger aria-label="Year"><SelectValue /></SelectTrigger>
                <SelectContent>{years.map(item => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <button type="button" aria-label="Next month" onClick={() => setView(new Date(year, month + 1, 1))}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted">
              <ChevronRight className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map(day => <span key={day} className="py-2 text-xs font-semibold text-muted-foreground">{day}</span>)}
            {cells.map((day, index) => {
              if (day === null) return <span key={`empty-${index}`} />;
              const date = new Date(year, month, day);
              const iso = toIso(date);
              const isStart = iso === draft.from;
              const isEnd = iso === draft.to;
              const inRange = Boolean(draft.from && draft.to && iso > draft.from && iso < draft.to);
              const isToday = iso === toIso(new Date());
              return (
                <button key={iso} type="button" aria-pressed={isStart || isEnd} onClick={() => chooseDay(day)}
                  aria-label={date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
                  className={`flex aspect-square items-center justify-center text-sm transition focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isStart || isEnd ? "rounded-lg bg-primary font-semibold text-primary-foreground shadow-sm"
                      : inRange ? "rounded-none bg-primary/10 text-foreground"
                        : isToday ? "rounded-lg border border-primary/50 font-semibold text-primary hover:bg-muted"
                          : "rounded-lg text-foreground hover:bg-muted"
                  }`}
                >{day}</button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
            <span className="text-xs text-muted-foreground">
              {draft.from && !draft.to ? "Choose an end date" : value.from ? (
                <button type="button" className="rounded-lg px-2.5 py-1.5 hover:bg-muted hover:text-foreground"
                  onClick={() => { onChange({ from: "", to: "" }); setDraft({ from: "", to: "" }); }}>
                  Clear dates
                </button>
              ) : "Choose a start date"}
            </span>
            {draft.from && !draft.to && <span className="text-xs font-medium text-foreground">{formatDate(draft.from)}</span>}
          </div>
        </div>, document.body,
      )}
    </div>
  );
}
