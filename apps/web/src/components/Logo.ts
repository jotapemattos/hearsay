import type { Html } from "effect/ui/html"

// A speech bubble with an ellipsis: someone is saying something. Drawn as a
// filled shape with no outline, so it reads light next to the wordmark, and
// square-cornered like the rest of the interface.
export const LogoMark = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "28", height: "26", viewBox: "0 0 28 26", "aria-hidden": "true" }).children(
    h.path.attrs({
      d: "M1 1h26v19H13.5L8 24.4V20H1z",
      fill: "var(--accent)"
    }),
    [8.5, 14, 19.5].map((cx) => h.circle.attrs({ cx: `${cx}`, cy: "10.5", r: "1.6", fill: "var(--ink)" }))
  )

export const PlusIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "12", height: "12", viewBox: "0 0 12 12", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M6 1v10M1 6h10", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" })
  )
