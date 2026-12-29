import { track } from "./site-events";

// One funnel per generated result in this tab. No job IDs or skin data sent.
export function resultFlow(guest: boolean, source: string, exhausted: boolean) {
  const context = { guest, source, exhausted };
  let opened = false;
  let changed = false;
  let downloaded = false;
  let retried = false;
  let original: string | undefined;
  let modified = false;
  track("result_view", context);
  return {
    open() {
      if (!opened) track("result_editor_open", { ...context, downloaded });
      opened = true;
    },
    snapshot(canvas: HTMLCanvasElement) {
      const pixels = canvas.toDataURL();
      original ??= pixels;
      modified = original !== pixels;
      if (modified && !changed) {
        changed = true;
        track("result_pixel_change", { ...context, downloaded });
      }
    },
    retry() {
      if (!retried) track("result_retry_click", { ...context, downloaded, changed });
      retried = true;
    },
    capture() {
      const route = modified ? "edited" : opened ? "opened_unchanged" : "direct";
      const details = { ...context, route, changed };
      return (format: string) => {
        if (downloaded) return false;
        downloaded = true;
        track("result_first_download", { ...details, format });
        return true;
      };
    },
  };
}

export function resetLabel(end?: string) {
  if (!end || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.now()) return null;
  return new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(new Date(end));
}
