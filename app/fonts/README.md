# The font files

Eight woff2 files, 209 KB in total, serving the four families the site uses.

| File | Family | Used by |
|---|---|---|
| `outfit-variable.woff2` | Outfit, variable 100–900, latin | `--font-sans`, the whole site |
| `jetbrains-mono-variable.woff2` | JetBrains Mono, variable 100–800, latin | `--font-mono` |
| `ibm-plex-sans-arabic-400.woff2` | IBM Plex Sans Arabic 400, arabic | `--font-sans-ar` |
| `ibm-plex-sans-arabic-700.woff2` | IBM Plex Sans Arabic 700, arabic | `--font-sans-ar` |
| `ibm-plex-sans-{400,500,600,700}.woff2` | IBM Plex Sans, latin | `--font-cc-sans`, CAD Champions |

## Why they are here and not fetched from Google

They used to be loaded with `next/font/google`, which downloads the font CSS
and files **at build time**. That made every build need the network. On
2026-11-29 a GitHub runner could not reach Google and the build died:

```
app/[locale]/cad-champions/layout.tsx
An error occurred in `next/font`.
TypeError: Cannot read properties of null (reading '1')
```

The same failure could hit `live-scripts/update-live.command` on the Mac and
roll a deploy back for no reason at all. With the files committed,
`next build` succeeds with every outbound request blocked — which is how this
change was checked.

Nothing about the rendered page changed: same families, same subsets, same
weights, same `display: swap`, same `--font-*` variables.

## Licence

All four families are licensed under the SIL Open Font License 1.1, which
permits redistribution, including bundled in a project like this.

- Outfit — <https://fonts.google.com/specimen/Outfit>
- JetBrains Mono — <https://fonts.google.com/specimen/JetBrains+Mono>
- IBM Plex Sans / IBM Plex Sans Arabic — <https://fonts.google.com/specimen/IBM+Plex+Sans>

## Replacing or adding a weight

Take the woff2 from Google's `css2` API with a browser user-agent (it serves
ttf to anything else), pick the `@font-face` block whose `unicode-range`
matches the subset you want, and save the file here. Then add it to the `src`
array in the layout that uses it. Only add a weight the site actually sets —
each file is ~20–40 KB.
