const fs = require("fs");
const path = require("path");

/**
 * Convert the stroke-only (outline) animated Lottie icons into duotone or solid variants.
 *
 * Works by adding a Lottie fill ("fl") under the existing stroke of every CLOSED shape,
 * using the stroke's own color (so runtime recoloring via recolorLottie keeps working).
 * The fill shares the group's path + trim-path animation, so the icon's animation is preserved.
 *
 *   duotone: fill at 30% opacity under the full-opacity stroke
 *   solid:   fill at 100% opacity (stroke kept so the silhouette/animation edges stay crisp)
 *
 * Open paths (lines, arrows, checkmarks...) are left as strokes only.
 *
 * Usage:
 *   node scripts/convert-icons.js <duotone|solid|both> [source-folder] [output-root] [--opacity=30] [--min-area=0.1] [--keep-all]
 *
 * Duotone skips icons with no closed shapes or only a tiny fill (< min-area of the canvas); --keep-all disables that.
 *
 * Defaults: source = ./src/icons, output-root = . (creates ./icons-duotone and/or ./icons-solid)
 *
 * Then register a variant with:
 *   node scripts/generate-registry.js ./icons-duotone
 */

const args = process.argv.slice(2);
const flags = Object.fromEntries(
  args.filter((a) => a.startsWith("--")).map((a) => {
    const [k, v] = a.slice(2).split("=");
    return [k, v ?? true];
  })
);
const pos = args.filter((a) => !a.startsWith("--"));
const mode = pos[0];
if (!["duotone", "solid", "both"].includes(mode)) {
  console.error("Usage: node scripts/convert-icons.js <duotone|solid|both> [source-folder] [output-root] [--opacity=30]");
  process.exit(1);
}
const sourceDir = path.resolve(pos[1] || "./src/icons");
const outRoot = path.resolve(pos[2] || ".");
const duoOpacity = flags.opacity ? Number(flags.opacity) : 30;

const PATH_TYPES = new Set(["sh", "rc", "el", "sr"]);

function isClosed(shape) {
  if (shape.ty === "rc" || shape.ty === "el" || shape.ty === "sr") return true;
  if (shape.ty !== "sh") return false;
  const k = shape.ks && shape.ks.k;
  if (!k) return false;
  if (Array.isArray(k)) {
    // animated: keyframes with s:[{c,...}]
    return k.some((kf) => {
      const s = kf.s && kf.s[0];
      return s && s.c === true;
    });
  }
  return k.c === true;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

function makeFill(color, opacity, name) {
  return {
    ty: "fl",
    nm: name,
    c: clone(color),
    o: { a: 0, k: opacity },
    r: 1,
    bm: 0,
  };
}

function convertItems(items, opacity, name) {
  let added = 0;
  // recurse into nested groups first
  for (const it of items) {
    if (it.ty === "gr" && it.it) added += convertItems(it.it, opacity, name);
  }

  const stroke = items.find((i) => i.ty === "st");
  const hasFill = items.some((i) => i.ty === "fl");
  if (!stroke || hasFill) return added;

  const paths = items.filter((i) => PATH_TYPES.has(i.ty));
  if (!paths.length) return added;
  const closed = paths.filter(isClosed);
  if (!closed.length) return added;

  const strokeIdx = items.indexOf(stroke);

  if (closed.length === paths.length) {
    // every shape in the group is closed -> fill directly under the stroke
    items.splice(strokeIdx + 1, 0, makeFill(stroke.c, opacity, name));
    return added + 1;
  }

  // mixed open/closed group: build a sibling group holding only the closed shapes (+ trim) and the fill,
  // placed just below the original group so open paths don't get a bogus filled sliver.
  return added + splitMixed(items, closed, stroke, opacity, name);
}

function splitMixed(items, closed, stroke, opacity, name) {
  const tr = items.find((i) => i.ty === "tr");
  const extras = items.filter((i) => i.ty === "tm" || i.ty === "mm" || i.ty === "rd");
  const fillGroup = {
    ty: "gr",
    nm: `${name} (closed)`,
    it: [
      ...closed.map(clone),
      ...extras.map(clone),
      makeFill(stroke.c, opacity, name),
      tr ? clone(tr) : { ty: "tr", p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
    ],
  };
  // Parent list is not accessible here; stash for the caller.
  items.__pendingSibling = fillGroup;
  return 1;
}

// Insert pending sibling fill groups below their source group (needs the parent list).
function flushSiblings(list) {
  for (let i = 0; i < list.length; i++) {
    const g = list[i];
    if (g && g.ty === "gr" && g.it) {
      flushSiblings(g.it);
      if (g.it.__pendingSibling) {
        const sib = g.it.__pendingSibling;
        delete g.it.__pendingSibling;
        // later in list renders below -> insert AFTER the original group
        list.splice(i + 1, 0, sib);
        i++;
      }
    }
  }
}

function convertLottie(json, opacity, name) {
  const out = clone(json);
  let added = 0;
  for (const layer of out.layers || []) {
    if (!layer.shapes) continue;
    added += convertItems(layer.shapes, opacity, name);
    // layer-level mixed groups (items === layer.shapes) can't be split in place; handle top-level via wrapper
    flushSiblings(layer.shapes);
    if (layer.shapes.__pendingSibling) {
      // only occurs when a bare shape list is mixed; place sibling group at the end (renders underneath)
      layer.shapes.push(layer.shapes.__pendingSibling);
      delete layer.shapes.__pendingSibling;
    }
  }
  return { json: out, added };
}

// Largest filled-shape bounding box as a fraction of the canvas (ignores group transforms).
function shapeBox(sh) {
  const num = (v) => (v && !Array.isArray(v.k) ? v.k : v && v.k && v.k[0] && v.k[0].s ? v.k[0].s : v && v.k);
  if (sh.ty === "rc" || sh.ty === "el") {
    const sz = num(sh.s);
    return Array.isArray(sz) ? sz[0] * sz[1] : 0;
  }
  if (sh.ty !== "sh") return 0;
  const k = sh.ks.k;
  const g = Array.isArray(k) ? k[0].s[0] : k;
  if (!g || !g.v || !g.v.length) return 0;
  const xs = g.v.map((p) => p[0]);
  const ys = g.v.map((p) => p[1]);
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
}
function maxFilledArea(json) {
  let best = 0;
  const walk = (list) => {
    const fl = list.find((i) => i.ty === "fl" && i.nm && i.nm.endsWith("Fill"));
    if (fl) for (const i of list) if (PATH_TYPES.has(i.ty) && isClosed(i)) best = Math.max(best, shapeBox(i));
    for (const i of list) if (i.it) walk(i.it);
  };
  for (const l of json.layers || []) if (l.shapes) walk(l.shapes);
  return best / (json.w * json.h);
}
const minArea = flags["min-area"] ? Number(flags["min-area"]) : 0.1;
const keepAll = !!flags["keep-all"];

const variants = mode === "both" ? ["duotone", "solid"] : [mode];
const files = fs.readdirSync(sourceDir).filter((f) => f.endsWith(".json"));
if (!files.length) {
  console.error(`No .json files in ${sourceDir}`);
  process.exit(1);
}

for (const variant of variants) {
  const outDir = path.join(outRoot, `icons-${variant}`);
  fs.mkdirSync(outDir, { recursive: true });
  const opacity = variant === "duotone" ? duoOpacity : 100;
  let converted = 0;
  let unchanged = 0;
  for (const file of files) {
    const json = JSON.parse(fs.readFileSync(path.join(sourceDir, file), "utf8"));
    const { json: out, added } = convertLottie(json, opacity, variant === "duotone" ? "Duotone Fill" : "Solid Fill");
    const target = path.join(outDir, file);
    // Duotone only: drop icons with no fill or only a tiny fill (they just look like plain outlines).
    if (variant === "duotone" && !keepAll && (!added || maxFilledArea(out) < minArea)) {
      if (fs.existsSync(target)) fs.unlinkSync(target);
      unchanged++;
      continue;
    }
    converted++;
    fs.writeFileSync(target, JSON.stringify(out));
  }
  console.log(`${variant}: ${files.length} icons -> ${outDir} (${converted} kept, ${unchanged} skipped)`);
}
