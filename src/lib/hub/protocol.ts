// The scoreboard hub's USB line protocol (shared by the browser page and the server).
// One message per line: lines starting with "{" are JSON messages, lines starting with "#" are logs.

/** A new score from a court. `seq` rises per court; `att` is the retry number; `hops` 0 = direct. */
export interface ScoreMsg {
  t: "score";
  court: number;
  seq: number;
  att: number;
  home: number;
  away: number;
  set: number;
  hs: number;
  as: number;
  rssi: number;
  hops: number;
}

/** About every 2 s: the court's current state (repeats the latest score). */
export interface HeartbeatMsg {
  t: "hb";
  court: number;
  seq: number;
  home: number;
  away: number;
  set: number;
  hs: number;
  as: number;
  rssi: number;
  hops: number;
  hubRssi: number;
  up: number;
}

/** The court unit restarted; its seq numbers start over. */
export interface RebootMsg {
  t: "reboot";
  court: number;
}

export interface HubStatusMsg {
  t: "hub";
  up: number;
  rx: number;
}

export interface InfoMsg {
  t: "info";
  role: string;
  court: number;
  chan: number;
  ant: string;
  lr: number;
  mac: string;
  fw: string;
}

export interface StatMsg {
  t: "stat";
  court: number;
  age: number;
  rssi: number;
  hops: number;
  scores: number;
  hbs: number;
  gaps: number;
}

export type HubMsg = ScoreMsg | HeartbeatMsg | RebootMsg | HubStatusMsg | InfoMsg | StatMsg;

export type ParsedLine = { kind: "msg"; msg: HubMsg } | { kind: "log"; text: string } | { kind: "bad"; text: string; why: string } | { kind: "empty" };

const n = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const COURT = (v: unknown) => n(v, 0, 99);
const PTS = (v: unknown) => n(v, 0, 99);
const SMALL = (v: unknown) => n(v, 0, 9);
const RSSI = (v: unknown) => n(v, -127, 0);

/** Check a decoded JSON object; returns the message or why it was rejected. */
export function validateMsg(o: unknown): HubMsg | string {
  if (!o || typeof o !== "object") return "not an object";
  const m = o as Record<string, unknown>;
  switch (m.t) {
    case "score":
      if (!COURT(m.court) || !n(m.seq, 0, 2 ** 31) || !PTS(m.home) || !PTS(m.away) || !SMALL(m.set) || !SMALL(m.hs) || !SMALL(m.as)) return "score: bad field";
      return { t: "score", court: m.court as number, seq: m.seq as number, att: n(m.att, 0, 99) ? (m.att as number) : 0, home: m.home as number, away: m.away as number, set: m.set as number, hs: m.hs as number, as: m.as as number, rssi: RSSI(m.rssi) ? (m.rssi as number) : -127, hops: n(m.hops, 0, 9) ? (m.hops as number) : 0 };
    case "hb":
      if (!COURT(m.court) || !n(m.seq, 0, 2 ** 31) || !PTS(m.home) || !PTS(m.away) || !SMALL(m.set) || !SMALL(m.hs) || !SMALL(m.as)) return "hb: bad field";
      return {
        t: "hb",
        court: m.court as number,
        seq: m.seq as number,
        home: m.home as number,
        away: m.away as number,
        set: m.set as number,
        hs: m.hs as number,
        as: m.as as number,
        rssi: RSSI(m.rssi) ? (m.rssi as number) : -127,
        hops: n(m.hops, 0, 9) ? (m.hops as number) : 0,
        hubRssi: RSSI(m.hubRssi) ? (m.hubRssi as number) : -127,
        up: n(m.up, 0, 2 ** 53) ? (m.up as number) : 0,
      };
    case "reboot":
      return COURT(m.court) ? { t: "reboot", court: m.court as number } : "reboot: bad court";
    case "hub":
      return { t: "hub", up: Number(m.up) || 0, rx: Number(m.rx) || 0 };
    case "info":
      return { t: "info", role: String(m.role ?? ""), court: Number(m.court) || 0, chan: Number(m.chan) || 0, ant: String(m.ant ?? ""), lr: Number(m.lr) || 0, mac: String(m.mac ?? ""), fw: String(m.fw ?? "") };
    case "stat":
      if (!COURT(m.court)) return "stat: bad court";
      return { t: "stat", court: m.court as number, age: Number(m.age) || 0, rssi: Number(m.rssi) || -127, hops: Number(m.hops) || 0, scores: Number(m.scores) || 0, hbs: Number(m.hbs) || 0, gaps: Number(m.gaps) || 0 };
    default:
      return `unknown type ${JSON.stringify(m.t)}`;
  }
}

/** Parse one line from the hub. */
export function parseLine(line: string): ParsedLine {
  const s = line.trim();
  if (!s) return { kind: "empty" };
  if (s.startsWith("#")) return { kind: "log", text: s.slice(1).trim() };
  if (!s.startsWith("{")) return { kind: "bad", text: s, why: "not JSON or a # log line" };
  let o: unknown;
  try {
    o = JSON.parse(s);
  } catch {
    return { kind: "bad", text: s, why: "invalid JSON" };
  }
  const m = validateMsg(o);
  return typeof m === "string" ? { kind: "bad", text: s, why: m } : { kind: "msg", msg: m };
}

/** What the page posts to the server: court messages only, plus a client id on reboots so a retry doesn't count twice. */
export type PostedMsg = ScoreMsg | HeartbeatMsg | (RebootMsg & { rid: string });

/** Signal colour bands, in dBm. */
export function signalLevel(rssi: number | null | undefined): "good" | "fair" | "poor" | "unknown" {
  if (rssi == null || rssi <= -127) return "unknown";
  if (rssi > -75) return "good";
  if (rssi >= -85) return "fair";
  return "poor";
}
