export type SiteEventName =
  | "page_view"
  | "generate_clicked"
  | "remix_clicked"
  | "import_clicked"
  | "export_clicked"
  | "edit_started"
  | "preview_viewed"
  | "pricing_checkout_clicked"
  | "contact_submitted"
  | "sign_out_clicked";

export type SiteEventProps = Record<string, string | number | boolean | null>;

function eventPath(): string {
  return window.location.pathname + window.location.search;
}

function serializableProps(props?: SiteEventProps): SiteEventProps {
  if (!props) return {};
  const result: SiteEventProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      result[key] = value;
    }
  }
  return result;
}

export function track(name: SiteEventName, props?: SiteEventProps): void {
  if (typeof window === "undefined") return;
  const body = JSON.stringify({ name, path: eventPath(), props: serializableProps(props) });
  const endpoint = "/api/_site/events";

  if (typeof navigator.sendBeacon === "function") {
    const blob = new Blob([body], { type: "application/json" });
    if (navigator.sendBeacon(endpoint, blob)) return;
  }

  void fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).then((response) => response.body?.cancel()).catch(() => undefined);
}

export function trackPageView(path: string): void {
  track("page_view", { path });
}
