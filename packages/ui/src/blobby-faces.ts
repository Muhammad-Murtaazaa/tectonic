// Blobby (Tectonic's mascot): pixel faces, moods and tricks.
// Blobby's pixel faces: 14 x 10 grid. Eyes are 5 wide, bottom-aligned in rows 0-4 at columns 1 and 8;
// the mouth block is rows 5-9 (row 5 = cheeks). '#' ink, 'o' shine, 'p' blush, 'b' tear.

const E: Record<string, string[]> = {
  arch: [".###.", "#...#", "#...#"],
  open: [".###.", "#o###", "#####", ".###."],
  blink: [".....", ".....", "#####"],
  caret: ["..#..", ".#.#.", "#...#"],
  heart: [".#.#.", "#####", "#####", ".###.", "..#.."],
  ring: [".###.", "#o..#", "#...#", "#...#", ".###."],
  sparkle: ["..#..", "..#..", "##o##", "..#..", "..#.."],
  x: ["#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  sleepy: [".....", "#...#", ".###."],
  sad: ["...##", ".##..", ".###.", "#o###", ".###."],
  think: ["###..", ".....", ".###.", "#o###", ".###."],
  up: [".###.", "##o##", "#####", ".###.", "....."],
  squint: [".....", "#####", "....."],
  half: [".....", "#####", "#o###", ".###."],
  shy: [".....", ".###.", "#o###", ".###."],
};
const MIRROR = new Set<string>(["half", "open", "ring", "sad", "shy", "think", "up"]);
const M: Record<string, string[]> = {
  big: ["..............", "...#......#...", "...#......#...", "....#....#....", ".....####....."],
  grin: [".pp........pp.", "...########...", "...#......#...", "....#.pp.#....", ".....####....."],
  laugh: [".pp........pp.", "..##########..", "..#........#..", "...#..pp..#...", "....######...."],
  smile: ["..............", "..............", "....#....#....", ".....####.....", ".............."],
  cat: [".pp........pp.", "..............", "....#.##.#....", ".....#..#.....", ".............."],
  tongue: [".pp........pp.", "...#......#...", "....######....", "......#pp#....", ".......##....."],
  o: ["..............", "......##......", ".....#..#.....", ".....#..#.....", "......##......"],
  oSmall: ["..............", "..............", "......##......", "......##......", ".............."],
  flat: ["..............", "..............", ".....####.....", "..............", ".............."],
  side: ["..............", "..............", "........###...", ".......#......", ".............."],
  wavy: ["..............", "..............", "....##..##....", "...#..##..#...", ".............."],
  frown: [".b..........b.", ".b..........b.", ".....####.....", "....#....#....", "...#......#..."],
  smirk: ["..............", "..............", ".........#....", "....#####.....", ".............."],
  shyM: [".pp........pp.", ".pp........pp.", "..............", ".....#..#.....", "......##......"],
  talkA: ["..............", "..............", ".....####.....", ".....#..#.....", "......##......"],
  talkB: ["..............", "..............", ".....####.....", "......##......", ".............."],
  talkC: ["..............", "..............", "....#....#....", ".....####.....", ".............."],
};

export const MOODS = {
  idle: { l: "arch", r: "arch", m: "big", body: "breathe", label: "Idle" },
  happy: { l: "caret", r: "caret", m: "grin", body: "bounce", label: "Happy" },
  laugh: { l: "caret", r: "caret", m: "laugh", body: "bounce", label: "Laughing" },
  love: { l: "heart", r: "heart", m: "cat", body: "breathe", label: "Love", fx: "♥" },
  thinking: { l: "think", r: "shy", m: "side", body: "wobble", label: "Thinking", fx: "…" },
  working: { l: "spin", r: "spin", m: "flat", body: "breathe", label: "Working" },
  talking: { l: "open", r: "open", m: "talk", body: "breathe", label: "Talking" },
  surprised: { l: "ring", r: "ring", m: "o", body: "hop", label: "Surprised" },
  confused: { l: "open", r: "squint", m: "wavy", body: "wobble", label: "Confused", fx: "?" },
  sad: { l: "sad", r: "sad", m: "frown", body: "sink", label: "Sad" },
  sleepy: { l: "sleepy", r: "sleepy", m: "oSmall", body: "sink", label: "Sleepy", fx: "z" },
  success: { l: "sparkle", r: "sparkle", m: "grin", body: "hop", label: "Done!", fx: "✦" },
  error: { l: "x", r: "x", m: "wavy", body: "shake", label: "Dizzy" },
  wink: { l: "open", r: "caret", m: "tongue", body: "breathe", label: "Wink" },
  smug: { l: "half", r: "half", m: "smirk", body: "breathe", label: "Smug" },
  shy: { l: "shy", r: "shy", m: "shyM", body: "breathe", label: "Shy" },
} as const;
export type BlobbyMood = keyof typeof MOODS;
export const MOOD_NAMES = Object.keys(MOODS) as BlobbyMood[];

const RING: [number, number][] = [[1,0],[2,0],[3,0],[4,1],[4,2],[4,3],[3,4],[2,4],[1,4],[0,3],[0,2],[0,1]];
// colours come from the --blobby-* tokens in design/system/tokens.css
const INK: Record<string, string> = { o: ' style="fill:var(--blobby-shine)"', p: ' style="fill:var(--blobby-blush)" fill-opacity=".8"', b: ' style="fill:var(--blobby-tear)"' };
const BLINKS = new Set(["open", "arch", "ring", "shy", "half"]);
export const FACE_P = 8;
/** top-left of the face grid inside the 240 x 240 body */
export const FACE_ORIGIN = { x: 120 - 7 * FACE_P, y: 124 - 5 * FACE_P };

function rects(rows: readonly string[], cx: number, cy: number, mirror = false, P = FACE_P): string {
  let s = "";
  rows.forEach((r0, y) => {
    const r = mirror ? [...r0].reverse().join("") : r0;
    for (let x = 0; x < r.length; x++) {
      const c = r[x];
      if (c !== ".") s += `<rect x="${(cx + x) * P}" y="${(cy + y) * P}" width="${P}" height="${P}"${INK[c] ?? ""}/>`;
    }
  });
  return s;
}
function eye(kind: string, col: number, right: boolean, frame: number): string {
  if (kind === "spin") {
    const rows = Array.from({ length: 5 }, () => ".....".split(""));
    RING.forEach(([x, y], i) => { const k = (((i - frame) % 12) + 12) % 12; if (k > 2) rows[y][x] = "#"; });
    return rects(rows.map(r => r.join("")), col, 0);
  }
  const rows = E[kind];
  return rects(rows, col, 5 - rows.length, right && MIRROR.has(kind));
}
/** SVG <rect> markup for one frame of a mood. frame drives the talking mouth and the working spinner. */
export function faceMarkup(mood: BlobbyMood, blink = false, frame = 0): string {
  const d = MOODS[mood];
  let l: string = d.l, r: string = d.r, mouth: string = d.m;
  if (blink) { if (BLINKS.has(l)) l = "blink"; if (BLINKS.has(r)) r = "blink"; }
  if (mouth === "talk") mouth = ["talkA", "talkB", "talkC", "talkB"][frame % 4];
  return eye(l, 1, false, frame) + eye(r, 8, true, frame) + rects(M[mouth], 0, 5);
}
/** moods whose face changes frame by frame */
export const ANIMATED_FACES = new Set<BlobbyMood>(["talking", "working"]);

export const TRICKS = {
  spin:      { label: "Spin",       ms: 950,  face: "happy" },
  flip:      { label: "Coin toss",  ms: 1300, face: "surprised", after: "success" },
  backflip:  { label: "Backflip",   ms: 1050, face: "surprised", after: "success" },
  cartwheel: { label: "Cartwheel",  ms: 1150, face: "happy" },
  tornado:   { label: "Tornado",    ms: 2000, face: "happy", after: "dizzy" },
  wobble:    { label: "Wobble",     ms: 2600, face: "thinking" },
  peek:      { label: "Peek-a-boo", ms: 1800, face: "thinking" },
  shy:       { label: "Shy",        ms: 1900, face: "shy", after: "wink" },
  nod:       { label: "Nod yes",    ms: 900,  face: "happy" },
  no:        { label: "Shake no",   ms: 900,  face: "confused" },
  boing:     { label: "Boing",      ms: 950,  face: "surprised" },
  pancake:   { label: "Pancake",    ms: 1200, face: "sleepy" },
  dance:     { label: "Dance",      ms: 2200, face: "laugh" },
  tumble:    { label: "Tumble",     ms: 1400, face: "surprised" },
  hover:     { label: "Levitate",   ms: 2600, face: "love" },
  roll:      { label: "Roll",       ms: 1200, face: "happy" },
  twirl:     { label: "Twirl",      ms: 1600, face: "happy", after: "dizzy" },
} as const satisfies Record<string, { label: string; ms: number; face: BlobbyMood; after?: BlobbyMood | "dizzy" }>;
export type BlobbyTrick = keyof typeof TRICKS;
export const AUTO_TRICKS: BlobbyTrick[] = ["spin", "flip", "peek", "nod", "boing", "dance", "wobble", "tumble", "hover", "cartwheel", "backflip", "shy"];

/** A Blobby agent turn: the assistant model returns { say, mood, action } every turn. */
export type AgentTurn = {
  say?: string;
  mood?: "idle" | "thinking" | "working" | "talking" | "success" | "error";
  action?: { type: "tool" | "ask" | "confirm" | "done"; [k: string]: unknown };
};
/** What Blobby shows for an agent turn. Fills the gaps the model leaves: waiting, running a tool, a failed step. */
export function moodForTurn(turn: AgentTurn | null | undefined, opts: { pending?: boolean } = {}): BlobbyMood {
  if (opts.pending) return "thinking";
  if (!turn) return "idle";
  if (turn.action?.type === "tool") return "working";
  if (turn.mood === "error") return "sad";
  return turn.mood ?? "talking";
}
export function isBlobbyMood(v: unknown): v is BlobbyMood {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(MOODS, v);
}
