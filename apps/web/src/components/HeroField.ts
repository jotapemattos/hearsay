import { Effect } from "effect"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"

// The hero's backdrop: a grid of faint dots, and every so often a probe
// going out from one of them, a ring that brightens the dots it passes.
// Now and then one comes back in the accent, the colour of a silent outage.

const spacing = 22
const size = 2
const reach = 260
const speed = 150
const every = 1400

interface Ping {
  readonly x: number
  readonly y: number
  readonly born: number
  readonly accent: boolean
}

const startField = (canvas: HTMLCanvasElement): () => void => {
  const context = canvas.getContext("2d")
  if (context === null) return () => undefined
  const styles = getComputedStyle(canvas)
  const ink = styles.getPropertyValue("--ink").trim() || "#0e0e0e"
  const accent = styles.getPropertyValue("--accent-edge").trim() || "#3d8ae6"
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")

  let width = 0
  let height = 0
  let pings: Array<Ping> = []
  let frame = 0
  let onScreen = false
  let last = 0
  let clock = 0

  const draw = () => {
    context.clearRect(0, 0, width, height)
    for (let y = spacing / 2; y < height; y += spacing) {
      for (let x = spacing / 2; x < width; x += spacing) {
        let lift = 0
        let tint = false
        for (const ping of pings) {
          const radius = ((clock - ping.born) / 1000) * speed
          const distance = Math.hypot(x - ping.x, y - ping.y)
          const front = Math.exp(-((distance - radius) ** 2) / 300) * (1 - radius / reach)
          if (front > lift) {
            lift = front
            tint = ping.accent
          }
        }
        context.globalAlpha = 0.14 + lift * 0.6
        context.fillStyle = tint && lift > 0.05 ? accent : ink
        context.fillRect(x - size / 2, y - size / 2, size, size)
      }
    }
    context.globalAlpha = 1
  }

  const spawn = (born: number, count: number) => {
    // Probes start on the right, behind the count, away from the verdict.
    pings = [...pings, {
      x: width * (0.45 + Math.random() * 0.55),
      y: height * (0.15 + Math.random() * 0.7),
      born,
      accent: count % 5 === 4
    }]
  }

  let spawned = 0
  const tick = (now: number) => {
    // A hidden tab or a scrolled-away hero gets no frames, so cap the step.
    clock += Math.min(now - (last || now), 50)
    last = now
    if (clock >= spawned * every) {
      spawn(clock, spawned)
      spawned += 1
    }
    pings = pings.filter((ping) => ((clock - ping.born) / 1000) * speed < reach)
    draw()
    frame = requestAnimationFrame(tick)
  }

  // Frames run only while the hero is on screen, the tab is visible and
  // motion is welcome; otherwise the field holds one still frame.
  const sync = () => {
    const run = onScreen && !document.hidden && !reduce.matches
    canvas.dataset.running = String(run)
    if (run && frame === 0) {
      last = 0
      frame = requestAnimationFrame(tick)
    } else if (!run && frame !== 0) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    width = canvas.clientWidth
    height = canvas.clientHeight
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    if (reduce.matches && pings.length === 0) {
      // A still frame shows one ring, frozen mid-way.
      spawn(0, 0)
      clock = (reach / speed) * 400
    }
    draw()
  }

  const resizes = new ResizeObserver(resize)
  resizes.observe(canvas)
  const intersections = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? false
    sync()
  })
  intersections.observe(canvas)
  document.addEventListener("visibilitychange", sync)
  reduce.addEventListener("change", sync)

  return () => {
    cancelAnimationFrame(frame)
    resizes.disconnect()
    intersections.disconnect()
    document.removeEventListener("visibilitychange", sync)
    reduce.removeEventListener("change", sync)
  }
}

// The field lives as long as its canvas: the mount's Scope closes when the
// element goes, and the release stops the frames and the observers.
export const DrawProbeField = Mount.make(
  "DrawProbeField",
  {},
  (node: HTMLCanvasElement) =>
    Effect.acquireRelease(Effect.sync(() => startField(node)), (stop) => Effect.sync(stop)).pipe(
      Effect.andThen(Effect.never)
    )
)

export const HeroField = <M>(h: Html.H<M>) =>
  h.canvas.class("hero__field").attr("aria-hidden", "true").onMount(DrawProbeField({}))
