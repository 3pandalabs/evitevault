import { test } from "node:test";
import assert from "node:assert/strict";
import {
  animatedPrefix,
  cacheKey,
  clipChoiceOf,
  isMp4Key,
  isOverlayKey,
  latestKeyFor,
  loopPlan,
  MAX_SECONDS,
  maxrateKbps,
  mp4Args,
  mp4KeyFor,
  outputSize,
  overlayKeyFor,
  overlaySizeOk,
  pngSize,
  TARGET_BYTES,
} from "./policy.js";

test("outputSize keeps the card's aspect, longest side 1080, even sides", () => {
  assert.deepEqual(outputSize(1080, 1350), { width: 864, height: 1080 });
  assert.deepEqual(outputSize(2160, 2700), { width: 864, height: 1080 });
  assert.deepEqual(outputSize(1080, 1080), { width: 1080, height: 1080 });
  assert.deepEqual(outputSize(1080, 1920), { width: 608, height: 1080 });
  assert.deepEqual(outputSize(1920, 1080), { width: 1080, height: 608 });
  // Odd results round to even.
  const s = outputSize(1001, 1777)!;
  assert.equal(s.width % 2, 0);
  assert.equal(s.height, 1080);
  assert.equal(outputSize(0, 100), null);
  assert.equal(outputSize(Number.NaN, 100), null);
});

test("loopPlan: one clean loop, short clips loop whole times, capped", () => {
  assert.deepEqual(loopPlan(8), { loops: 1, seconds: 8 });
  assert.deepEqual(loopPlan(10.5), { loops: 1, seconds: 10.5 });
  assert.deepEqual(loopPlan(3), { loops: 2, seconds: 6 });
  assert.deepEqual(loopPlan(2.5), { loops: 3, seconds: 7.5 });
  assert.deepEqual(loopPlan(20), { loops: 1, seconds: MAX_SECONDS });
  assert.deepEqual(loopPlan(0), { loops: 1, seconds: 8 });
  for (const d of [0.4, 1, 1.7, 5.99, 6, 14.99, 15, 60]) {
    const p = loopPlan(d);
    assert.ok(p.seconds <= MAX_SECONDS, `cap for ${d}`);
    assert.ok(p.loops >= 1);
  }
});

test("maxrate keeps the video under the size target", () => {
  for (const s of [6, 8, 10, 15]) {
    const kbps = maxrateKbps(s);
    assert.ok((kbps * 1000 * s) / 8 < TARGET_BYTES, `${s}s at ${kbps}k`);
  }
  assert.ok(maxrateKbps(1) <= 5000);
});

test("mp4Args: H.264 yuv420p faststart, numbers only, fixed file names", () => {
  const args = mp4Args({ width: 864, height: 1080, loops: 1, seconds: 8 });
  const at = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(at("-c:v"), "libx264");
  assert.equal(at("-pix_fmt"), "yuv420p");
  assert.equal(at("-movflags"), "+faststart");
  assert.equal(at("-t"), "8.00");
  assert.equal(args.at(-1), "out.mp4");
  assert.ok(!args.includes("-stream_loop"));
  const graph = at("-filter_complex");
  assert.match(graph, /scale=864:1080:force_original_aspect_ratio=increase,crop=864:1080/);
  assert.match(graph, /overlay=0:0/);
  assert.match(graph, /color=white@0\.15/);
  // Nothing but our fixed inputs is ever named.
  const inputs = args.filter((_, i) => args[i - 1] === "-i");
  assert.deepEqual(inputs, ["clip.mp4", "overlay.png", "anullsrc=channel_layout=mono:sample_rate=44100"]);
  assert.ok(!/textfile|drawtext/.test(graph));

  const looped = mp4Args({ width: 608, height: 1080, loops: 3, seconds: 7.5 });
  assert.equal(looped[looped.indexOf("-stream_loop") + 1], "2");
});

test("cacheKey: same inputs same key, any change a new key", () => {
  const a = cacheKey("templates/animated-bg/party/bubbles.mp4", Buffer.from("png-1"));
  assert.equal(a, cacheKey("templates/animated-bg/party/bubbles.mp4", Buffer.from("png-1")));
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, cacheKey("templates/animated-bg/party/disco-neon.mp4", Buffer.from("png-1")));
  assert.notEqual(a, cacheKey("templates/animated-bg/party/bubbles.mp4", Buffer.from("png-2")));
});

test("pngSize reads IHDR; rejects non-PNGs", () => {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(13, 8);
  png.write("IHDR", 12, "ascii");
  png.writeUInt32BE(1080, 16);
  png.writeUInt32BE(1350, 20);
  assert.deepEqual(pngSize(png), { width: 1080, height: 1350 });
  assert.equal(pngSize(Buffer.from("GIF89a-not-a-png-at-all-really")), null);
  assert.equal(pngSize(Buffer.alloc(4)), null);
  assert.ok(overlaySizeOk({ width: 1080, height: 1350 }));
  assert.ok(overlaySizeOk({ width: 1080, height: 1920 }));
  assert.ok(!overlaySizeOk({ width: 1, height: 1 }));
  assert.ok(!overlaySizeOk({ width: 4000, height: 300 }));
  assert.ok(!overlaySizeOk(null));
});

test("keys stay under the owning resource's prefix", () => {
  const ev = "11111111-2222-3333-4444-555555555555";
  const p = animatedPrefix("event", ev);
  assert.equal(p, `events/${ev}/animated/`);
  assert.equal(animatedPrefix("greeting", ev), `greetings/${ev}/animated/`);
  assert.equal(animatedPrefix("quick", ev), `quick-cards/${ev}/animated/`);
  const ov = overlayKeyFor(p, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
  assert.ok(isOverlayKey(p, ov));
  assert.ok(!isOverlayKey(animatedPrefix("event", "99999999-2222-3333-4444-555555555555"), ov));
  assert.ok(!isOverlayKey(p, `${p}overlay-../../x.png`));
  const mp4 = mp4KeyFor(p, "0123456789abcdef0123456789abcdef");
  assert.ok(isMp4Key(p, mp4));
  assert.ok(!isMp4Key(p, `${p}latest.json`));
  assert.equal(latestKeyFor(p), `${p}latest.json`);
});

test("clipChoiceOf: the explicit pick only, never behind an own card", () => {
  assert.deepEqual(clipChoiceOf({ animatedBg: { category: "party", slug: "bubbles" } }), {
    category: "party",
    slug: "bubbles",
  });
  assert.equal(clipChoiceOf({ animatedBg: null }), null);
  assert.equal(clipChoiceOf(null), null);
  assert.equal(clipChoiceOf({ animatedBg: { category: "party", slug: "bubbles" }, ownCard: { key: "x" } }), null);
});
