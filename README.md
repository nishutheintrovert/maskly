# Maskly

Client-side web app for cropping photos into SVG mask shapes and exporting transparent PNGs at native image resolution.

Live demo: https://maskly.pages.dev

## Features

- **Flexible image input** — upload via file picker, drag and drop, or clipboard paste
- **Pan, zoom, and rotate** — drag or nudge with arrow keys (`Shift` + arrow for 10px steps), scroll or pinch to zoom, and click (`0.1°`) or hold to continuously rotate
- **Native-resolution PNG export** — renders at original photo pixel dimensions with automatic transparent-edge trimming
- **Fully client-side** — all image processing runs locally in the browser using HTML Canvas

## Local Development

Requires Node.js 18+. Zero dependencies—no `npm install` needed.

```bash
# Generate public/masks/manifest.json (runs scripts/build-masks.mjs)
npm run build

# Serve public/ over HTTP (required for ES modules and fetch)
npx serve public
```

## Adding Masks

Drop any `.svg` file into `public/masks/` and run `npm run build`. Filenames are converted to display labels automatically (e.g. `rounded-star.svg` becomes `Rounded Star`).

## License

Licensed under the MIT License. See [LICENSE.md](LICENSE.md) for details.
