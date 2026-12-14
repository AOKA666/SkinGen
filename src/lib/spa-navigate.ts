import { useEffect } from "react";
import { useNavigate, type NavigateFunction } from "react-router-dom";

import { trackPageView } from "./site-events";

const NATIVE_PREFIXES = ["/api/", "/assets/", "/cdn-cgi/"];
const NATIVE_EXACT = ["/robots.txt", "/favicon.ico", "/sitemap.xml"];

export type SpaClickInput = {
  button: number;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  href: string | null;
  target?: string | null;
  download?: boolean;
  origin: string;
};

function isNativePath(pathname: string): boolean {
  if (NATIVE_EXACT.includes(pathname)) return true;
  if (NATIVE_PREFIXES.some((prefix) => pathname === prefix.slice(0, -1) || pathname.startsWith(prefix))) {
    return true;
  }
  const last = pathname.split("/").pop() || "";
  return /\.[a-zA-Z0-9]{1,8}$/.test(last);
}

/**
 * Return the in-app path for a plain left-click on a same-site anchor,
 * or null when the browser should handle the click natively (modifier
 * keys, middle-click, target=_blank, download, off-site, /api, hash-only).
 */
export function spaDestination(input: SpaClickInput): string | null {
  if (input.defaultPrevented) return null;
  if (input.button !== 0) return null;
  if (input.metaKey || input.ctrlKey || input.shiftKey || input.altKey) return null;
  if (input.download) return null;
  const target = (input.target || "").trim();
  if (target && target !== "_self") return null;
  const href = (input.href || "").trim();
  if (!href) return null;
  if (href.startsWith("#")) return null;
  if (/^(mailto|tel|javascript):/i.test(href)) return null;

  let url: URL;
  try {
    url = new URL(href, input.origin);
  } catch {
    return null;
  }
  let origin: URL;
  try {
    origin = new URL(input.origin);
  } catch {
    return null;
  }
  if (url.origin !== origin.origin) return null;
  if (isNativePath(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

type AnchorLike = {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
};

type ClickLike = {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
  target: unknown;
};

function closestAnchor(target: unknown): AnchorLike | null {
  if (!target || typeof (target as Element).closest !== "function") return null;
  return ((target as Element).closest("a") as AnchorLike | null) ?? null;
}

export function spaDestinationFromClick(event: ClickLike, origin: string): string | null {
  const anchor = closestAnchor(event.target);
  if (!anchor) return null;
  return spaDestination({
    button: event.button,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
    defaultPrevented: event.defaultPrevented,
    href: anchor.getAttribute("href"),
    target: anchor.getAttribute("target"),
    download: anchor.hasAttribute("download"),
    origin,
  });
}

/** Prevent a same-site in-page anchor from reloading the document; use React Router instead. */
export function handleSpaAnchorClick(event: ClickLike, navigate: NavigateFunction, origin?: string): boolean {
  const base =
    origin ??
    (typeof window !== "undefined" && window.location ? window.location.origin : "");
  if (!base) return false;
  const to = spaDestinationFromClick(event, base);
  if (to == null) return false;
  event.preventDefault();
  navigate(to);
  // page_view fires at the moment the route actually changes, never on load.
  trackPageView(to);
  return true;
}

export function useSpaAnchorNavigation(): void {
  const navigate = useNavigate();
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      handleSpaAnchorClick(event, navigate);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [navigate]);
}
