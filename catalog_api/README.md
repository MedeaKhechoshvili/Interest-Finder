# Local catalog providers

This folder is a standalone FastAPI project with its own uv lockfile, data,
and artwork. It can run outside InterestFinder with Python 3.11 or newer and uv.

From this folder, install its dependencies:

```bash
uv sync --locked
```

Run one command per terminal, all from this folder:

| Provider | Command | Swagger |
|---|---|---|
| Movies | `uv run --locked python main.py movies` | [Port 8002](http://127.0.0.1:8002/docs) |
| Books | `uv run --locked python main.py books` | [Port 8003](http://127.0.0.1:8003/docs) |
| Music | `uv run --locked python main.py music` | [Port 8004](http://127.0.0.1:8004/docs) |
| Attractions | `uv run --locked python main.py attractions` | [Port 8005](http://127.0.0.1:8005/docs) |

### Use the local catalog in InterestFinder

Start the four providers on the default ports above. In the main
InterestFinder repository's `.env`, set `CATALOG_SOURCE=demo` and restart the
main API. Or set it just for one run from the repository root in Bash:

```bash
CATALOG_SOURCE=demo uv run --locked uvicorn app.main:app --reload --app-dir src
```

Home, Discover, and item details will use the local providers. Login, saved
items, and reviews still use the main backend and its database. Set
`CATALOG_SOURCE=external` or remove it, then restart the main API to use the
original providers again.

Demo mode points the existing TMDB, Google Books, MusicBrainz, and OpenTripMap
clients at the ports above. The local services implement the upstream routes
and response fields those clients use. Demo movie IDs and music release IDs
are generated locally in the formats those clients expect.

Each process serves search, featured items, details, and images for its own
category. Responses match the normalized item format the previous provider
adapters returned to InterestFinder, including their original provider codes,
nullable rating fields, and category-specific details.

The bundled catalog has 322 entries, including 148 albums across rock, pop,
jazz, hip-hop, metal, electronic music, and more. Search for an album title, an
artist, or a genre. The 314 real-world entries use published album and book
covers, theatrical posters, or attraction photos. The eight demo entries
keep their original sample images. All images are served locally.

See [artwork-sources.json](artwork-sources.json) for image sources, available
creator and license credits, and links to shortened Wikipedia descriptions.
The Wikipedia excerpts are licensed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The downloaded
artwork was converted to WebP and resized for the catalog. Rights remain with
the respective owners.

Optional fields stay empty when we lack a reliable value. Source ratings are
snapshots. Written reviews and community ratings belong to InterestFinder's
main backend and are created by its users.

Try the books and music providers directly:

```bash
curl 'http://127.0.0.1:8003/items/books?q=The%20Little%20Prince'
curl 'http://127.0.0.1:8004/items/music?artist=Radiohead'
curl 'http://127.0.0.1:8003/images/books-1.webp' --output book.webp
```

The service reads `items.json` at startup. Add artwork under `images/` and use
`/images/<filename>` in the JSON. Responses contain absolute image URLs. Pass
`--host` or `--port` to change the listening address. Set the optional
`CATALOG_PUBLIC_URL` environment variable per process if the browser reaches it
at a different address, for example behind a proxy or in a container.
