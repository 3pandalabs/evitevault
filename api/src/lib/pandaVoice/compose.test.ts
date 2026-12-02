import { test } from "node:test";
import assert from "node:assert/strict";
import { voiceoverArgs, voiceoverPlan } from "./compose.js";

test("voiceoverPlan: output = voice + 700ms start delay + 1.5s tail", () => {
  const plan = voiceoverPlan(10, true, 0.15);
  assert.ok(Math.abs(plan.totalSeconds - 12.2) < 1e-9);
});

test("voiceoverArgs with music: loops clip and music, ducks under the voice, fades out", () => {
  const args = voiceoverArgs(voiceoverPlan(10, true, 0.15));
  const graph = args[args.indexOf("-filter_complex") + 1];
  assert.ok(graph.includes("adelay=700"));
  assert.ok(graph.includes("loudnorm=I=-16:TP=-1.5"));
  assert.ok(graph.includes("volume=0.15"));
  assert.ok(graph.includes("sidechaincompress=threshold=0.02:ratio=8:attack=50:release=400"));
  assert.ok(graph.includes("afade=t=out:st=10.70:d=1.5"));
  // The voice feeds both the mix and the compressor's sidechain — it must be
  // split, not consumed twice (a labelled pad only feeds one filter).
  assert.ok(graph.includes("asplit=2"));
  // amix must not halve the inputs, or the export is 6 dB quieter than the
  // voice-only path.
  assert.ok(graph.includes("amix=inputs=2:duration=first:dropout_transition=2:normalize=0"));
  // Both the clip and the music loop until -t cuts the output.
  assert.equal(args.filter((a) => a === "-stream_loop").length, 2);
  assert.equal(args[args.indexOf("-t") + 1], "12.20");
  // H.264 + AAC so it plays on Android, iOS and WhatsApp.
  assert.ok(args.includes("libx264"));
  assert.ok(args.includes("yuv420p"));
  assert.ok(args.includes("aac"));
});

test("voiceoverArgs without music: voice only, padded to the full length", () => {
  const args = voiceoverArgs(voiceoverPlan(4, false, 0.15));
  const graph = args[args.indexOf("-filter_complex") + 1];
  assert.ok(!graph.includes("sidechaincompress"));
  assert.ok(graph.includes("apad,atrim=0:6.20"));
  assert.equal(args.filter((a) => a === "-stream_loop").length, 1);
});
