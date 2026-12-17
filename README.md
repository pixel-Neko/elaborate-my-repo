# Elaborate My Repo

Understand every corner of your codebase. Give EMR a GitHub link, or a folder on your computer, and it shows the JavaScript and TypeScript inside as a tree you can explore: what uses what, what a change could affect, and what gets edited most.

No AI and no account. The internet is only used to download repositories you ask for. Code stays on your computer and is only read, never run.

## Start

Needs Node.js 20 or newer. Git is needed for GitHub links and edit history.

```sh
npm install
node bin/emr.js
```

Your browser opens at http://localhost:4140. Paste a GitHub link and press Explore.

To type just `emr` from anywhere, run `npm link` here once. Then:

```sh
emr                                  # paste a link in the browser
emr https://github.com/honojs/hono   # or give the link straight away
emr .                                # or explore a folder on this computer
```

A link to a branch works too. Private repositories work if Git on this computer can already reach them over https. Downloads are kept in `~/.cache/elaborate-my-repo`, which is safe to delete.

`--port 5000` picks a port, `--no-open` leaves the browser alone, and `--json` prints the analysis instead.

## How it works

- `src/github.js` downloads the latest files and about 90 days of history.
- `src/scan.js` lists source files and respects `.gitignore`.
- `src/parse.js` reads each file with the TypeScript parser.
- `src/resolve.js` turns imports into files, including `tsconfig` aliases and packages inside the same repository.
- `src/history.js` counts edits in the 90 days up to the latest commit and follows renames.
- `src/graph.js` works out what a change could reach, and finds import loops.
- `web/` is the interface. `layout.js` decides what is shown and `scene.js` draws it.

Run the tests with `npm test`.

## Limits

- "Could be affected" follows imports between files, not individual functions, so it is an upper bound.
- Imports chosen while a program runs cannot be followed. EMR says where that happens.
- Vue, Svelte and other languages are not read yet.
