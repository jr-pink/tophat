// view_image: a local PNG/JPEG/WebP comes back as an image block (hydrated into the tool_result), downscaled and
// capped; a non-image, a missing path and an oversized source are refused cleanly. Needs sips (macOS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { viewImage, viewImageToolSpec, sniffImage, VIEW_IMAGE } from '../rev6/tools/runner/view-image.mjs';
import { createTools, RESULT_BLOCKS } from '../rev6/pull/tools.mjs';
import { hydrateImageBlocks } from '../rev6/pull/context.mjs';
import { openLedger } from '../rev6/pull/ledger.mjs';

const stubs = { cua: () => ({ specs: [], ready: async () => {}, prompt: () => null, run: async () => ({ content: '', isError: true }), close() {} }), tabs: () => ({ around: (f) => f() }) };
const FIXTURE = fileURLToPath(new URL('./fixtures/ocr-fixture.png', import.meta.url));
const darwin = process.platform === 'darwin' ? false : 'needs sips (macOS)';

function env(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tophat-viewimg-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'state'), { recursive: true });
  return { dir, env: { HOME: dir, TOPHAT_STATE_DIR: join(dir, 'state') } };
}

const crc = (() => { const T = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  return (buf) => { let c = 0xffffffff; for (const b of buf) c = T[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }; })();
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); }
/** An RGB PNG of w x h with a gradient (so the JPEG is not trivially tiny). */
function png(w, h) {
  const row = Buffer.alloc(1 + w * 3); const raw = Buffer.alloc(row.length * h);
  for (let y = 0; y < h; y += 1) { raw[y * row.length] = 0; for (let x = 0; x < w; x += 1) { const o = y * row.length + 1 + x * 3; raw[o] = x & 255; raw[o + 1] = y & 255; raw[o + 2] = (x * y) & 255; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('the spec names view_image with path, max_edge and crop', () => {
  const spec = viewImageToolSpec();
  assert.equal(spec.name, 'view_image');
  assert.deepEqual(Object.keys(spec.input_schema.properties), ['path', 'max_edge', 'crop']);
  assert.deepEqual(spec.input_schema.required, ['path']);
});

test('a tiny PNG fixture comes back as an image block with a dimensions line', { skip: darwin }, (t) => {
  const { dir, env: e } = env(t), target = join(dir, 'tiny.png');
  copyFileSync(FIXTURE, target);
  const r = viewImage({ path: target }, { env: e });
  assert.equal(r.error, undefined);
  assert.equal(r.block.type, 'tophat_image');
  assert.equal(r.block.media_type, 'image/jpeg');
  assert.ok(r.bytes <= VIEW_IMAGE.maxBytes);
  assert.match(r.text, /tiny\.png: showing \d+x\d+ JPEG .* from the original \d+x\d+ PNG/);
  const [hydrated] = hydrateImageBlocks([{ role: 'user', content: [r.block] }], { env: e });
  assert.equal(hydrated.content[0].type, 'image');
  assert.equal(hydrated.content[0].source.type, 'base64');
  assert.equal(Buffer.from(hydrated.content[0].source.data, 'base64').subarray(0, 3).toString('hex'), 'ffd8ff');
});

test('a large image is downscaled to max_edge and a crop is taken at original resolution', { skip: darwin }, (t) => {
  const { dir, env: e } = env(t), target = join(dir, 'big.png');
  writeFileSync(target, png(2400, 1200));
  const whole = viewImage({ path: target, max_edge: 600 }, { env: e });
  assert.equal(whole.width, 600); assert.equal(whole.height, 300);
  assert.deepEqual([whole.original.width, whole.original.height], [2400, 1200]);
  const crop = viewImage({ path: target, crop: [100, 50, 500, 250] }, { env: e });
  assert.equal(crop.width, 400); assert.equal(crop.height, 200);
  assert.match(crop.text, /of crop \[100,50,500,250\]/);
  assert.equal(viewImage({ path: target, crop: [10, 10, 10, 20] }, { env: e }).error?.includes('empty'), true);
  assert.match(viewImage({ path: target, crop: [1, 2, 3] }, { env: e }).error, /four integers/);
  assert.match(viewImage({ path: target, max_edge: 5 }, { env: e }).error, /max_edge/);
});

test('a non-image, a renamed non-image, a missing path and an oversized source are refused cleanly', (t) => {
  const { dir, env: e } = env(t);
  const noSips = { env: e, run: () => { throw new Error('sips must not run for a refused file'); } };
  const txt = join(dir, 'notes.txt'); writeFileSync(txt, 'hello');
  const fake = join(dir, 'fake.png'); writeFileSync(fake, 'this is not a png');
  assert.match(viewImage({ path: txt }, noSips).error, /not a PNG, JPEG or WebP/);
  assert.match(viewImage({ path: fake }, noSips).error, /not a PNG, JPEG or WebP/);
  assert.match(viewImage({ path: join(dir, 'nope.png') }, noSips).error, /cannot read/);
  assert.match(viewImage({ path: dir }, noSips).error, /not a regular file/);
  assert.match(viewImage({}, noSips).error, /needs a path/);
  const huge = join(dir, 'huge.png'); writeFileSync(huge, png(4, 4)); truncateSync(huge, VIEW_IMAGE.maxSourceBytes + 1);
  assert.match(viewImage({ path: huge }, noSips).error, /source limit/);
  const real = join(dir, 'real.png'); writeFileSync(real, png(4, 4));
  assert.match(viewImage({ path: real }, noSips).error, /could not read .* as an image/, 'a failing sips is an error result, not a throw');
  assert.match(viewImage({ path: txt }, { env: { ...e, TOPHAT_RUNNER_VISION: '0' } }).error, /vision is off/);
});

test('through the runner tool registry the result is a text block plus the image reference; a refusal is an error', { skip: darwin }, async (t) => {
  const { dir, env: e } = env(t), target = join(dir, 'shot.png');
  mkdirSync(join(dir, 'workspace'), { recursive: true });
  copyFileSync(FIXTURE, target);
  const tools = createTools({ db: openLedger(':memory:').db, sessionId: 'view-image-test', cwd: join(dir, 'workspace'), roots: [dir], env: { ...e, PATH: process.env.PATH }, factories: stubs, mail: false });
  assert.ok(tools.specs.some((s) => s.name === 'view_image'));
  const ok = await tools.run('view_image', { path: target });
  assert.equal(ok.isError, false);
  assert.ok(Array.isArray(ok.content));
  assert.equal(ok.content[0].type, 'text');
  assert.equal(ok.content[1].type, 'tophat_image');
  const bad = await tools.run('view_image', { path: join(dir, 'workspace', 'missing.png') });
  assert.equal(bad.isError, true);
});
