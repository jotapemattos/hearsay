import type { Html } from "effect/ui/html"

// A speech bubble with an ellipsis: someone is saying something.
export const LogoMark = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "30", height: "28", viewBox: "0 0 30 28", "aria-hidden": "true" }).children(
    h.path.attrs({
      d: "M5 2h20a4 4 0 0 1 4 4v11a4 4 0 0 1-4 4H13l-6 5v-5H5a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z",
      fill: "var(--signal)",
      stroke: "var(--ink)",
      "stroke-width": "1.6"
    }),
    [10, 15, 20].map((cx) => h.circle.attrs({ cx: `${cx}`, cy: "11.5", r: "1.8", fill: "var(--ink)" }))
  )

export const PlusIcon = <M>(h: Html.H<M>) =>
  h.svg.attrs({ width: "12", height: "12", viewBox: "0 0 12 12", "aria-hidden": "true" }).children(
    h.path.attrs({ d: "M6 1v10M1 6h10", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round" })
  )
