# RessNote — Browser-Based SQL Editor for Students

A zero-install SQL learning environment. No server, no login, no installation — everything runs in the browser and stays in it.

## Run it

Double-click **`start.cmd`** (Windows), or serve the folder any other way:

```
py -m http.server 8080
# or
npx serve -l 8080
```

Then open **http://localhost:8080**.

> A local server is required because browsers block Web Workers / WASM on `file://` pages.

## What's inside

| Area | Details |
|---|---|
| **Projects** | Named, isolated workspaces (e.g. "Aayushproject") — each with its own databases, scripts and storage meter. Rename / duplicate / export / delete (typed-name confirm). Import/export as a `.json` file to move between computers. |
| **SQL engine** | SQLite via [sql.js](https://sql.js.org) (WebAssembly) running in a **Web Worker**, so runaway queries never freeze the UI. |
| **Storage** | Everything persisted in **IndexedDB**; works fully offline after first load (service worker caches all assets). |
| **Editor** | Line numbers, syntax highlighting, current-line marker, autocomplete (`Ctrl+Space`) using live schema names, `Tab` indent, `Ctrl+/` comments, `Ctrl+Enter` run, `Ctrl+S` save version. |
| **Execution** | Multi-statement scripts or just the selected text. Friendly error messages with line numbers ("did you mean `students`?"). `EXPLAIN QUERY PLAN` tab. |
| **Results** | Sortable grid, grid-card & list views, CSV/JSON export, execution summary chips. |
| **Terminal** | REPL against the same live database with ↑↓ history. |
| **Help** | Built-in categorized cheat sheet (Database / Table / Data / Clause / Join) + first-run guided tour. |
| **Starter data** | Every project ships with a `school` database (`students`, `teachers`, `departments`). "Reset to starter schema" restores it anytime. |

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl+Enter` | Run script / selection |
| `Ctrl+S` | Save named version |
| `Ctrl+Space` | Autocomplete |
| `Ctrl+/` | Toggle comment |

## Important limitations (by design)

- Projects are **not password protected** — isolation is structural (separate storage per project), not security. Anyone using the computer can open them.
- No accounts, no cloud sync, no server-side anything.
- `RIGHT`/`FULL OUTER JOIN` support depends on the bundled SQLite build; errors are translated into rewrite hints.

## Tech notes

- `js/worker/sql.worker.js` owns the SQLite instance; the UI talks to it over `postMessage` RPC.
- Each project's databases are stored as binary blobs under its own records, so projects never mix.
- Storage bar shows per-project usage against a ~50 MB soft guideline (real quota comes from the browser).
