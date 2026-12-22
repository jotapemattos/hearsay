# hearsay

**Is it me, or is it them?** When a service you depend on stops working, its status page often still says everything is fine. hearsay puts what each vendor's status page claims next to what your own probes see, and calls out a "silent outage" when the two disagree.

It runs in the browser and in the terminal. Try it at **[hearsay.jotapemattos-dev.workers.dev](https://hearsay.jotapemattos-dev.workers.dev)**: there's no account, and your list of services stays in your browser.

![The web dashboard: a verdict, a count of services with issues, and a row per service with its claim and its last 20 probes](docs/images/web.webp)

![The terminal app on one service: its claim, uptime and latency, open incidents and the probe log](docs/images/tui.webp)

hearsay is also a project for learning [Effect](https://effect.website) and Effect UI, which both apps are built on.

## Install the terminal app

With [Bun](https://bun.sh) 1.3.13 or newer:

```sh
bunx @jotapemattos/hearsay            # run it once
bun add -g @jotapemattos/hearsay      # or install the `hearsay` command
```

Without Bun, download a standalone binary for macOS, Linux or Windows from the [latest release](https://github.com/jotapemattos/hearsay/releases/latest), unpack it and put `hearsay` on your `PATH`.

## Use it

Add a service with the address of its status page and an address to probe. hearsay reads status pages made with Statuspage, Better Stack, Instatus, Cachet and Statuspal.

- **Web:** start from a few suggested services, add your own, or import a list. Export saves your list as a file.
- **Terminal:** `hearsay` opens the dashboard and the keys are listed at the bottom. `hearsay github` opens one service, and `hearsay --dataset worst-case` shows sample data with every kind of failure. Your list is saved in `~/.config/hearsay`, or under `$XDG_CONFIG_HOME` if you set it.

## What the probes can and can't see

A probe is one request, every 30 seconds, from your own machine to one address, and only while hearsay is open. A 5xx, a network error or no answer within 10 seconds is a failure. Any other status counts as up, including a 401 or a 404. So "up" means that address answered you, not that the whole service works.

The terminal app always reads the status. A browser can't when a service doesn't allow it, and the web app then says "reachable": something answered, but it may have been an error. If a service or a browser extension blocks the request completely, the web app can't tell that from an outage.

## Develop

```sh
bun install
bun run dev      # the web app
bun run tui      # the terminal app
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the other commands, the conventions and how pull requests work. [RELEASING.md](RELEASING.md) covers releases.

## License

[MIT](LICENSE)
