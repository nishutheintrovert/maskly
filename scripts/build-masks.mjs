import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const masksDir = path.resolve(scriptDir, "..", "public", "masks");
fs.mkdirSync(masksDir, { recursive: true });

function formatLabel(filename) {
    return filename
        .replace(/\.svg$/i, "")
        .replace(/[-_]+/g, " ")
        .trim()
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

const files = fs
    .readdirSync(masksDir)
    .filter((name) => /\.svg$/i.test(name) && !name.startsWith("."))
    .sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    );

const manifest = {
    masks: files.map((file) => ({
        name: formatLabel(file),
        file: `masks/${encodeURIComponent(file)}`,
    })),
};

fs.writeFileSync(
    path.join(masksDir, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
);

console.log(
    `Generated public/masks/manifest.json with ${files.length} mask(s).`,
);
