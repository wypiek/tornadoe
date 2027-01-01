# tornadoe

Live tornado, earthquake and tsunami alerts, on a globe and in Discord. Set your location to see what is happening around you. Everything runs on your own machine, and none of the data needs an API key.

![The Quakes tab: 172 earthquakes in the last 24 hours, on a globe](docs/screenshot.webp)

## What it covers

| | Where | Source | Checked every |
|---|---|---|---|
| Tornado warnings and watches | United States and its territories | National Weather Service | 30 seconds |
| Tsunami warnings, advisories and watches | United States and its territories | National Weather Service | 30 seconds |
| Earthquakes | Worldwide | U.S. Geological Survey | 60 seconds |

No free service offers official tornado warnings for the whole world, so outside the United States you only get earthquakes.

**Don't make this your only source of warnings.** Feeds, networks and Discord can all fail. The site says so when it stops receiving a feed, but a phone with emergency alerts turned on or a weather radio is what should wake you up.

## Run it

You need Docker with Compose, and [Caddy](https://caddyserver.com/docs/install) installed on the same machine. Caddy is not part of the Docker setup, and Docker never downloads it.

```sh
cp .env.example .env     # then set DOMAIN, and DISCORD_TOKEN if you want the bot
docker compose up -d --build
sudo caddy run --envfile .env
```

Open `https://` followed by your domain. Caddy gets the HTTPS certificate by itself, as long as the domain's DNS points at the machine and ports 80 and 443 are open. With `DOMAIN=localhost` it makes its own certificate, for trying things out.

**If Caddy already runs as a service** (it does if you installed it with `apt`), leave it running and add this to `/etc/caddy/Caddyfile` instead, then run `sudo systemctl reload caddy`:

```caddyfile
alerts.example.com {
	@still not path /api/stream
	encode @still zstd gzip
	reverse_proxy 127.0.0.1:8787
}
```

Keep the `@still` line: older versions of Caddy hold live alerts back if they are allowed to compress them.

To update, run `git pull && docker compose up -d --build`. Server settings and the record of sent alerts are kept in the `data` volume.

### See it in action

Most days there are no tornado warnings. Set `DEMO=true` in `.env` and run `docker compose up -d` to play a simulated outbreak, with something new every 20 seconds. The site and every Discord message are marked as simulated. If the bot is on, it does post them, so use a server of your own.

## The Discord bot

1. Create an application in the [Discord developer portal](https://discord.com/developers/applications).
2. Under **Bot**, press **Reset Token** and copy the token into `.env` as `DISCORD_TOKEN`. It needs no privileged intents.
3. Run `docker compose up -d`. The website now has an **Add to Discord** button with the invite link.

Each message says what is happening in its first line, which is what a phone shows on its lock screen. Below it are the official advice, the facts, a banner with a map, and buttons to the site and the official source. When several alerts start at once they share a message, and the most urgent one gets the banner.

The bot posts every alert in every server it is in, once per server, also after a restart. It uses the server's system messages channel, or the first channel it may post in, until someone with the Manage Server permission picks another.

The invite link asks for View Channel, Send Messages, Embed Links and Attach Files. Without Attach Files, alerts still arrive, but without the banner.

| Command | |
|---|---|
| `/alerts set` | Choose the channel, the smallest earthquake, and which hazards to include |
| `/alerts show` | Show the current settings |
| `/alerts test` | Post a sample alert |
| `/active` | List the tornado and tsunami alerts active right now |

## Links and banners

Paste a link to the site in Discord, Slack, iMessage, WhatsApp, X or anywhere else that shows previews, and it says what is going on at that moment. Every event has its own address, such as `/e/us7000u9hv`, with its own title, text and banner.

![The banner for a tornado warning: its name, place and end time next to a map of the warned area](docs/banner.webp)

The server draws the banners itself, from the same data, colours and shapes as the site. `/banner.png` is the world right now, and you can use it in a README or a status page of your own. `/banner/` followed by an event's id and `.png` is that event.

Other services keep the preview they fetched first, so a link that was posted an hour ago shows what was true an hour ago. Alerts in a banner carry their end time for that reason.

## Settings

All of them go in `.env`.

| | Default | |
|---|---|---|
| `DOMAIN` | `localhost` | The address people open |
| `DISCORD_TOKEN` | | Leave empty to run only the website |
| `DISCORD_MIN_MAGNITUDE` | `5` | The smallest earthquake posted to Discord, unless a server picks its own |
| `NWS_CONTACT` | | An email address or website the Weather Service can reach you at. They ask for one |
| `PORT` | `8787` | The port Caddy forwards to. It only listens on this machine |
| `DEMO` | `false` | Simulated events instead of the real feeds |

## Privacy

A visitor's location stays in their browser. The server never receives it. The map's detail comes from [OpenFreeMap](https://openfreemap.org), which sees which part of the map is being loaded, as any map service does.

## Development

You need Node 22.18 or newer.

```sh
npm install
npm run build && npm run demo   # http://localhost:3000, simulated
npm run dev                     # the server on real data, and in a second terminal:
npm run dev:web                 # the website, reloading as you edit
npm test && npm run check
```

`server/` polls the feeds, serves the site and runs the bot, all in one process. `web/` is the site. `shared/` is used by both. The rules for type, materials, shapes and colours are at the top of `web/src/app.css`. The stopwatch, the magnitude meter and the distance knob are Blender models. Their sources, and how to take new pictures of them, are in `art/`. The bot's tests run against a small stand-in for Discord, in `test/fake-discord.ts`.

## Made with

- [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) (MIT) and [Analog UI](https://github.com/TechSquidTV/Analog-UI) (MIT), copied into `web/src` with their licenses
- [MapLibre GL JS](https://maplibre.org), map data © [OpenMapTiles](https://openmaptiles.org) and [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors
- [React](https://react.dev), [Motion](https://motion.dev), [Fastify](https://fastify.dev), [D3](https://d3js.org), [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas), [discord.js](https://discord.js.org) and the [Geologica](https://fonts.google.com/specimen/Geologica) typeface
