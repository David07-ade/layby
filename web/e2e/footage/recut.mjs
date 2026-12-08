// Re-cuts an already recorded clip from its trimmed parts (.raw/<clip>-partN.webm) without re-recording.
// Usage: node recut.mjs <clip> <cuts.json>
// cuts.json: [{ "part": 0, "from": 0, "to": 15, "moments": [{ "at": 5.1, "what": "..." , ...extra }] }, ...]
// Times are seconds within the part. Rewrites brand/demo/footage/<clip>.webm and its log.json entry
// (segments + moments); other fields of the entry are kept.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { RAW, OUT, probe } from "./lib.mjs";

const [clip, cutsFile] = process.argv.slice(2);
const cuts = JSON.parse(readFileSync(cutsFile, "utf8"));
const logFile = path.join(OUT, "log.json");
const log = JSON.parse(readFileSync(logFile, "utf8"));
const entry = log.clips[clip];
const orig = entry.original_segments || entry.segments;
const files = [];
const segments = [];
const moments = [];
let offset = 0;
for (const [i, c] of cuts.entries()) {
  const src = path.join(RAW, `${clip}-part${c.part}.webm`);
  const dst = path.join(RAW, `${clip}-cut${i}.webm`);
  const args = ["-y", "-loglevel", "error", "-ss", String(c.from), "-i", src];
  if (c.to != null) args.push("-t", String(c.to - c.from));
  args.push("-an", "-r", "25", "-c:v", "libvpx-vp9", "-crf", "18", "-b:v", "0", "-deadline", "realtime", "-cpu-used", "5", "-row-mt", "1", dst);
  execFileSync("ffmpeg", args);
  const d = probe(dst);
  const o = orig[c.part];
  segments.push({ segment: i + 1, label: c.label || o.label, from_ms: Math.round(offset * 1000), duration_ms: Math.round(d * 1000), recorded_at: new Date(Date.parse(o.recorded_at) + c.from * 1000).toISOString(), page_errors: o.page_errors });
  for (const m of c.moments || []) {
    const { at, ...rest } = m;
    moments.push({ t: Math.round((offset + at - c.from) * 1000), ...rest, segment: i + 1, real_utc: new Date(Date.parse(o.recorded_at) + at * 1000).toISOString() });
  }
  files.push(dst);
  offset += d;
}
const list = path.join(RAW, `${clip}-cutlist.txt`);
writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, "/")}'`).join("\n"));
const out = path.join(OUT, `${clip}.webm`);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", out]);
log.clips[clip] = { ...entry, duration_ms: Math.round(probe(out) * 1000), original_segments: orig, segments, moments };
writeFileSync(logFile, JSON.stringify(log, null, 2) + "\n");
console.log(clip, log.clips[clip].duration_ms, "ms");
