"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useId, useRef, useState } from "react";
import { leerParametrosUrl, parametrosExplicitosValidos } from "@/components/parametros/ruta";
import { modules, navigationGroups, parametrosNavigation, type ModuleId } from "@/lib/navigation";
import { ModuleIcon } from "@/components/layout/module-icon";

const desktopItem = "flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-[13px]";
const mobileItem = "block rounded px-2 py-1 text-xs font-medium text-foreground";

function itemClass(mobile: boolean, active: boolean) {
  if (mobile) return `${mobileItem} ${active ? "bg-accent-soft font-semibold text-accent" : "hover:bg-accent-soft"}`;
  return `${desktopItem} ${active ? "border-sidebar-accent bg-sidebar-active font-semibold text-white" : "border-transparent hover:bg-sidebar-hover hover:text-white"}`;
}

type ParametrosLinksProps = { pathname: string; mobile: boolean };

function ParametrosLinks({ pathname, mobile, query = "" }: ParametrosLinksProps & { query?: string }) {
  return parametrosNavigation.map(({ href, label }) => (
    <li key={href}><Link href={`${href}${query}`} aria-current={pathname === href ? "page" : undefined}
      className={itemClass(mobile, pathname === href)}>{label}</Link></li>
  ));
}

function ParametrosLinksConContexto(props: ParametrosLinksProps) {
  const search = useSearchParams();
  const { fecha, sistema } = parametrosExplicitosValidos(search ? leerParametrosUrl(search) : {});
  const query = new URLSearchParams();
  if (fecha) query.set("fecha", fecha);
  if (sistema) query.set("sistema", sistema);
  const serializado = query.toString();
  return <ParametrosLinks {...props} query={serializado ? `?${serializado}` : ""} />;
}

function ParametrosDisclosure({ pathname, mobile }: { pathname: string; mobile: boolean }) {
  const id = useId();
  const control = useRef<HTMLButtonElement>(null);
  const active = parametrosNavigation.some((item) => item.href === pathname);
  const [estado, setEstado] = useState({ pathname, open: active });
  if (estado.pathname !== pathname) setEstado({ pathname, open: active });
  const { open } = estado;
  const setOpen = (value: boolean) => setEstado({ pathname, open: value });
  return <>
    <button ref={control} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
      className={`${itemClass(mobile, active)} flex w-full items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 ${mobile ? "focus-visible:outline-accent" : "focus-visible:outline-sidebar-accent"}`}>
      {!mobile && <ModuleIcon module="parametros" className="size-[18px] shrink-0" />}
      {modules.parametros.title}
      <span aria-hidden="true" className={`ml-auto text-[10px] transition-transform ${open ? "rotate-180" : ""}`}>▼</span>
    </button>
    <ul id={id} hidden={!open} onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      control.current?.focus();
    }} className={`mt-1 space-y-1 ${mobile ? "border-l border-border pl-2" : "ml-6 border-l border-sidebar-border pl-1"}`}>
      {active
        ? <Suspense fallback={parametrosNavigation.map(({ href, label }) => (
          <li key={href} className={itemClass(mobile, pathname === href)}>{label}</li>
        ))}>
          <ParametrosLinksConContexto pathname={pathname} mobile={mobile} />
        </Suspense>
        : <ParametrosLinks pathname={pathname} mobile={mobile} />}
    </ul>
  </>;
}

function NavigationItem({ id, pathname, mobile = false }: { id: ModuleId; pathname: string; mobile?: boolean }) {
  const item = modules[id];
  const active = pathname === item.href;
  return <li className={mobile ? "shrink-0" : undefined}>
    {id === "parametros" ? <ParametrosDisclosure pathname={pathname} mobile={mobile} />
      : <Link href={item.href} aria-current={active ? "page" : undefined} className={itemClass(mobile, active)}>
        {!mobile && <ModuleIcon module={id} className="size-[18px] shrink-0" />}
        {item.title}
      </Link>}
  </li>;
}

export function AppMobileNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Navegación móvil" className="overflow-x-auto border-b border-border bg-surface px-4 py-2 md:hidden">
      <ul className="flex items-start gap-3">
        {navigationGroups.flatMap((group) => group.items).map((id) => <NavigationItem key={id} id={id} pathname={pathname} mobile />)}
      </ul>
    </nav>
  );
}

export function AppSidebar() {
  const pathname = usePathname();

  return (
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-[232px] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-text md:flex">
      <Link href={modules.inicio.href} className="flex h-20 shrink-0 items-center gap-3 border-b border-sidebar-border px-6" aria-label="Control Total: inicio">
        <span className="flex size-9 items-center justify-center rounded-lg border border-sidebar-border bg-sidebar-active text-sm font-bold tracking-tight text-white">CT</span>
        <span>
          <span className="block text-base font-semibold tracking-tight text-white">Control Total</span>
          <span className="mt-0.5 block text-[11px] text-sidebar-muted">Operación de pisciculturas</span>
        </span>
      </Link>

      <nav aria-label="Navegación principal" className="flex-1 space-y-5 overflow-y-auto px-3 py-5">
        {navigationGroups.map((group) => (
          <div key={group.title}>
            <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.14em] text-sidebar-muted uppercase">{group.title}</p>
            <ul className="space-y-1">
              {group.items.map((id) => <NavigationItem key={id} id={id} pathname={pathname} />)}
            </ul>
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-sidebar-border px-6 py-4 text-xs text-sidebar-muted">
        <span className="font-medium text-sidebar-text">Control Total v2</span>
        <span className="mt-1 block">En desarrollo</span>
      </div>
    </aside>
  );
}
