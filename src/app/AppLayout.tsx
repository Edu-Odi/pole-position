import { useEffect, useLayoutEffect, useRef } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { CalendarRange, LayoutDashboard, Library, Settings, Tags } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/figures", label: "My Figures", icon: Library },
  { to: "/planner", label: "Course Planner", icon: CalendarRange },
  { to: "/categories", label: "Categories", icon: Tags },
  { to: "/settings", label: "Settings", icon: Settings },
];

/** Der Inhalt scrollt in <main>: Position je Seite merken (Bibliothek) und neue Seiten oben beginnen lassen. */
function useScrollMemory() {
  const ref = useRef<HTMLElement>(null);
  const positions = useRef(new Map<string, number>());
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => positions.current.set(pathnameRef.current, el.scrollTop);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    pathnameRef.current = pathname;
    const target = pathname === "/figures" ? (positions.current.get(pathname) ?? 0) : 0;
    ref.current?.scrollTo(0, target);
    const raf = requestAnimationFrame(() => ref.current?.scrollTo(0, target));
    return () => cancelAnimationFrame(raf);
  }, [pathname]);

  return ref;
}

export function AppLayout() {
  const mainRef = useScrollMemory();
  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
        <div className="px-5 pt-6 pb-5">
          <div className="flex items-center gap-2.5">
            <span className="bg-brand-gradient grid size-9 place-items-center rounded-xl text-lg font-black text-white shadow-lg shadow-fuchsia-900/40">P</span>
            <div className="leading-tight">
              <p className="text-lg font-bold tracking-tight">pole-position</p>
              <p className="text-[11px] text-muted-foreground">Your Pole Dance Course Planner</p>
            </div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3" aria-label="Hauptnavigation">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  isActive ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-[inset_2px_0_0_#d946ef]" : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <p className="px-5 py-4 text-[11px] leading-4 text-muted-foreground">Planungstool – die Freigabe von Figuren und Kombinationen liegt bei der Trainerin.</p>
      </aside>
      <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <Toaster position="top-right" />
    </div>
  );
}
