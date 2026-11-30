import { useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, ExternalLink, LoaderCircle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";

interface PlatformNotification {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  link: string | null;
  createdAt: string;
  school: { name: string };
}
interface ResponseData { items: PlatformNotification[]; unreadCount: number; }

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function PlatformNotificationsMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const client = useQueryClient();
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeOnEscape); };
  }, [open]);
  const query = useQuery({
    queryKey: ["platform-notifications"],
    queryFn: () => apiFetch<ResponseData>("/super-admin/notifications"),
    refetchInterval: open ? 30_000 : false,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/super-admin/notifications/${id}/read`, { method: "PATCH" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["platform-notifications"] }),
  });
  const markAllRead = useMutation({
    mutationFn: () => apiFetch("/super-admin/notifications/read-all", { method: "PATCH" }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["platform-notifications"] }),
  });
  const unreadCount = query.data?.unreadCount ?? 0;

  async function openNotification(item: PlatformNotification) {
    if (!item.isRead) await markRead.mutateAsync(item.id).catch(() => undefined);
    setOpen(false);
    if (item.link?.startsWith("/") && !item.link.startsWith("//")) window.location.assign(item.link);
  }

  return <div ref={root} className="relative">
    <button type="button" aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen((value) => !value); void query.refetch(); }} className="superadmin-button-secondary relative inline-flex size-9 items-center justify-center rounded-lg">
      <Bell className="size-4" />
      {unreadCount > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-destructive px-1 text-center text-[9px] font-bold leading-4 text-destructive-foreground">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button>
    {open && <section role="dialog" aria-label="Platform notifications" className="absolute right-0 z-50 mt-2 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-xl">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3"><div><h2 className="text-sm font-bold">Platform notifications</h2><p className="mt-0.5 text-xs text-muted-foreground">{unreadCount ? `${unreadCount} unread` : "You’re all caught up"}</p></div><button type="button" title="Mark all as read" aria-label="Mark all as read" disabled={!unreadCount || markAllRead.isPending} onClick={() => markAllRead.mutate()} className="rounded-lg p-2 text-muted-foreground hover:bg-muted disabled:opacity-40">{markAllRead.isPending ? <LoaderCircle className="size-4 animate-spin" /> : <CheckCheck className="size-4" />}</button></header>
      <div className="max-h-[min(28rem,70vh)] overflow-y-auto">
        {query.isPending ? <p role="status" className="flex items-center justify-center gap-2 px-4 py-10 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Loading notifications…</p>
          : query.isError ? <div className="space-y-3 p-5"><p role="alert" className="text-sm text-destructive">Notifications couldn’t be loaded.</p><button type="button" onClick={() => void query.refetch()} className="rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">Try again</button></div>
          : !query.data?.items.length ? <div className="px-4 py-10 text-center"><Bell className="mx-auto size-7 text-muted-foreground" /><p className="mt-3 text-sm font-semibold">No platform notifications yet</p><p className="mt-1 text-xs text-muted-foreground">New school requests will appear here.</p></div>
          : <ul className="divide-y divide-border">{query.data.items.map((item) => <li key={item.id}><button type="button" onClick={() => void openNotification(item)} className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-muted/70 ${!item.isRead ? "bg-primary/5" : ""}`}><span className={`mt-1.5 size-2 shrink-0 rounded-full ${item.isRead ? "bg-muted-foreground/30" : "bg-primary"}`} /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.title}</span><span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{item.message}</span><span className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground"><span>{item.school.name}</span><time dateTime={item.createdAt}>{dateLabel(item.createdAt)}</time></span></span>{item.link && <ExternalLink aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-primary" />}</button></li>)}</ul>}
      </div>
      <footer className="border-t border-border bg-muted/30 px-4 py-2.5 text-right text-[10px] text-muted-foreground">Refreshes while this menu is open.</footer>
    </section>}
  </div>;
}
