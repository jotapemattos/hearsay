import type { Html } from "effect/ui/html"

// A folder, closed or open: the open one tips its front flap forward.
// Square-cornered, like the rest of the interface.
export const FolderIcon = <M>(h: Html.H<M>, open: boolean) =>
  h.svg.class("folder-icon").attrs({ width: "16", height: "16", viewBox: "0 0 16 16", "aria-hidden": "true" })
    .children(
      h.path.attrs({
        d: open
          ? "M1.75 12.75V2.75h4.1l1.4 1.5h6v2.5M1.75 12.75l2-6.25h10.5l-2 6.25z"
          : "M1.75 2.75h4.1l1.4 1.5h7v8.5H1.75z",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.3",
        "stroke-linejoin": "miter"
      })
    )
