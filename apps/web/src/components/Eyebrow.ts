import type { Html } from "effect/ui/html"

// A section's label above its heading, in mono: "[ 02 ] · Exhibit A". The
// number counts the page's sections, so it's decoration and hidden from
// screen readers, which read the heading.
export const Eyebrow = <M>(h: Html.H<M>, index: number, label: string) =>
  h.p.class("eyebrow").attr("aria-hidden", "true").children(
    h.span.class("eyebrow__index").children(`[ ${String(index).padStart(2, "0")} ]`),
    h.span.class("eyebrow__label").children(label)
  )
