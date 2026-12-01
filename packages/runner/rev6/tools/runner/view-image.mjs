// view_image: look at a local PNG, JPEG or WebP. The result is a text line plus a `tophat_image` reference block
// (rev6/pull/tools.mjs RESULT_BLOCKS), which rev6/pull/context.mjs hydrateImageBlocks turns into a base64 image
// block inside the tool_result when the next request is built. The ledger keeps the path, never the base64.
//
// Method: sips (macOS). Optional crop first, then a downscale so the long edge is at most max_edge, always
// re-encoded as JPEG; quality (then edge) steps down until the file is at most 1 MB.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';

export const VIEW_IMAGE = Object.freeze({ maxEdge: 1568, maxEdgeCeiling: 8000, maxBytes: 1024 * 1024, maxSourceBytes: 64 * 1024 * 1024, qualities: [85, 70, 55, 40] });

export function viewImageToolSpec() {
  return { name: 'view_image', description: 'Look at a local image file (PNG, JPEG or WebP): returns the pixels as an image you can see, plus a line with its dimensions and original size. Downscaled so the longest edge is at most max_edge (default 1568) and encoded to at most 1 MB. Use crop [x0,y0,x1,y1] (pixels of the original) to zoom into a region at full detail. read_document gives OCR text; this is for seeing.',
    input_schema: { type: 'object', properties: {
      path: { type: 'string', description: 'absolute path of an image file on this machine (or relative to the working directory)' },
      max_edge: { type: 'integer', description: 'longest edge in pixels after downscaling, default 1568, at most 8000' },
      crop: { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4, description: '[x0,y0,x1,y1] region of the original in pixels, applied before downscaling' } }, required: ['path'] } };
}

/** 'png' | 'jpeg' | 'webp' from the first bytes, or null. The extension is not trusted. */
export function sniffImage(head) {
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head.length >= 12 && head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

const sips = (args) => execFileSync('sips', args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

function dims(path, run) {
  const out = run(['-g', 'pixelWidth', '-g', 'pixelHeight', path]);
  const width = Number(/pixelWidth:\s*(\d+)/.exec(out)?.[1]), height = Number(/pixelHeight:\s*(\d+)/.exec(out)?.[1]);
  return width > 0 && height > 0 ? { width, height } : null;
}

function readHead(path) {
  const fd = openSync(path, 'r');
  try { const buf = Buffer.alloc(16); const n = readSync(fd, buf, 0, 16, 0); return buf.subarray(0, n); } finally { closeSync(fd); }
}

const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Always returns an object; a refusal is { error }. On success { text, [RESULT_BLOCKS] is attached by the caller }:
 * { text, block, width, height, bytes, original }.
 */
export function viewImage(input = {}, { env = process.env, cwd = process.cwd(), checkPath = (p, at) => (isAbsolute(p) ? p : resolve(at, p)), run = sips, dir = null } = {}) {
  if (env.TOPHAT_RUNNER_VISION === '0') return { error: 'view_image refused: vision is off (TOPHAT_RUNNER_VISION=0)' };
  if (typeof input.path !== 'string' || !input.path) return { error: 'view_image needs a path' };
  let abs;
  try { abs = checkPath(input.path, cwd); } catch (error) { return { error: String(error.message || error) }; }
  let stat;
  try { stat = statSync(abs); } catch (error) { return { error: `view_image: cannot read ${input.path} (${error.code || 'error'})` }; }
  if (!stat.isFile()) return { error: `view_image: ${input.path} is not a regular file` };
  if (stat.size > VIEW_IMAGE.maxSourceBytes) return { error: `view_image: ${input.path} is ${kb(stat.size)}, over the ${kb(VIEW_IMAGE.maxSourceBytes)} source limit` };
  let kind;
  try { kind = sniffImage(readHead(abs)); } catch (error) { return { error: `view_image: cannot read ${input.path} (${error.code || 'error'})` }; }
  if (!kind) return { error: `view_image: ${input.path} is not a PNG, JPEG or WebP image (checked by file header); use read_document or read_file for other files` };
  const maxEdge = input.max_edge === undefined ? VIEW_IMAGE.maxEdge : Number(input.max_edge);
  if (!Number.isInteger(maxEdge) || maxEdge < 16 || maxEdge > VIEW_IMAGE.maxEdgeCeiling) return { error: `view_image: max_edge must be an integer from 16 to ${VIEW_IMAGE.maxEdgeCeiling}` };
  let size;
  try { size = dims(abs, run); } catch (error) { return { error: `view_image: could not read ${input.path} as an image (${String(error.stderr || error.message || error).split('\n')[0].slice(0, 120)})` }; }
  if (!size) return { error: `view_image: could not read the dimensions of ${input.path}` };
  let crop = null;
  if (input.crop !== undefined) {
    const c = input.crop;
    if (!Array.isArray(c) || c.length !== 4 || !c.every(Number.isInteger)) return { error: 'view_image: crop must be [x0,y0,x1,y1] as four integers' };
    const [x0, y0, x1, y1] = [Math.max(0, c[0]), Math.max(0, c[1]), Math.min(size.width, c[2]), Math.min(size.height, c[3])];
    if (x1 <= x0 || y1 <= y0) return { error: `view_image: crop [${c.join(',')}] is empty inside the ${size.width}x${size.height} image` };
    crop = [x0, y0, x1, y1];
  }
  const where = dir || resolve(env.TOPHAT_RUNNER_VISION_DIR || join(env.TOPHAT_STATE_DIR || join(env.HOME || homedir(), '.local', 'state', 'tophat'), 'rev5', 'vision'));
  const key = createHash('sha256').update(`${abs}\0${stat.mtimeMs}\0${stat.size}\0${maxEdge}\0${crop || ''}`).digest('hex').slice(0, 16);
  const out = join(where, `${basename(abs).replace(/[^\w.-]/gu, '_').slice(0, 60)}.${key}.view.jpg`);
  const tmp = join(tmpdir(), `tophat-view-${process.pid}-${key}${kind === 'png' ? '.png' : kind === 'webp' ? '.webp' : '.jpg'}`);
  try {
    mkdirSync(where, { recursive: true, mode: 0o700 });
    let source = abs, region = size;
    if (crop) {
      run(['-c', String(crop[3] - crop[1]), String(crop[2] - crop[0]), '--cropOffset', String(crop[1]), String(crop[0]), abs, '--out', tmp]);
      source = tmp; region = { width: crop[2] - crop[0], height: crop[3] - crop[1] };
    }
    let edge = Math.min(maxEdge, Math.max(region.width, region.height)), bytes = Infinity, quality = 0;
    for (let round = 0; round < 6 && bytes > VIEW_IMAGE.maxBytes; round += 1) {
      for (const q of VIEW_IMAGE.qualities) {
        quality = q;
        run(['-Z', String(edge), '-s', 'format', 'jpeg', '-s', 'formatOptions', String(q), source, '--out', out]);
        bytes = statSync(out).size;
        if (bytes <= VIEW_IMAGE.maxBytes) break;
      }
      if (bytes > VIEW_IMAGE.maxBytes) edge = Math.floor(edge * 0.75);
    }
    if (bytes > VIEW_IMAGE.maxBytes) { rmSync(out, { force: true }); return { error: `view_image: could not get ${input.path} under ${kb(VIEW_IMAGE.maxBytes)}` }; }
    const shown = dims(out, run) || { width: null, height: null };
    const text = `${basename(abs)}: showing ${shown.width}x${shown.height} JPEG q${quality} (${kb(bytes)})${crop ? ` of crop [${crop.join(',')}]` : ''} from the original ${size.width}x${size.height} ${kind.toUpperCase()} (${kb(stat.size)})`;
    return { text, width: shown.width, height: shown.height, bytes, original: { width: size.width, height: size.height, bytes: stat.size, format: kind },
      block: { type: 'tophat_image', path: out, media_type: 'image/jpeg', source_path: abs, width: shown.width, height: shown.height, bytes, derived: true } };
  } catch (error) {
    return { error: `view_image failed: ${String(error.stderr || error.message || error).split('\n')[0].slice(0, 160)}` };
  } finally { if (crop && existsSync(tmp)) rmSync(tmp, { force: true }); }
}
