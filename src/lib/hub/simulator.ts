// A fake hub: emits lines in the hub's USB format, so the Hub page can be tested without hardware.
// Each simulated court plays matches point by point, with the scorer mistakes that set inference
// has to cope with (forgetting SET +1, forgetting to reset, taking a point back), relayed hops,
// retries, heartbeats and the odd reboot.

export interface SimOptions {
  /** Hub court numbers to simulate. */
  courts: number[];
  /** 1 = real-ish pace (a point every 3–8 s); higher is faster. */
  speed: number;
  /** Chance per set that the scorer makes a mistake (0–1). */
  mistakes: number;
  /** Matches are best of 3 (third set to 15) instead of two sets to 25 (pool play). */
  bestOf3?: boolean;
}

interface CourtSim {
  court: number;
  seq: number;
  hbSeq: number;
  home: number;
  away: number;
  set: number;
  hs: number;
  as: number;
  /** Real points in the current set (what a careful scorer would show). */
  realH: number;
  realA: number;
  setNo: number;
  setsH: number;
  setsA: number;
  rssi: number;
  hops: number;
  nextPointAt: number;
  pauseUntil: number;
  forgetSet: boolean;
  forgetReset: boolean;
  stats: { scores: number; hbs: number; gaps: number; lastAt: number };
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class HubSimulator {
  private courts: CourtSim[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private startedAt = Date.now();
  private lastHub = 0;
  private lastHb = 0;
  private rx = 0;

  constructor(
    private opts: SimOptions,
    private emit: (line: string) => void,
  ) {}

  start() {
    const now = Date.now();
    this.startedAt = now;
    this.courts = this.opts.courts.map((court, i) => ({
      court,
      seq: 0,
      hbSeq: 0,
      home: 0,
      away: 0,
      set: 1,
      hs: 0,
      as: 0,
      realH: 0,
      realA: 0,
      setNo: 1,
      setsH: 0,
      setsA: 0,
      rssi: -60 - i * 4,
      hops: i >= 4 ? 1 : 0,
      nextPointAt: now + rand(500, 3000),
      pauseUntil: 0,
      forgetSet: false,
      forgetReset: false,
      stats: { scores: 0, hbs: 0, gaps: 0, lastAt: now },
    }));
    this.emit("# sim: hub started (simulated)");
    // Fresh units: like a real power-up, each announces a reboot (seq starts over).
    for (const x of this.courts) this.line({ t: "reboot", court: x.court });
    this.timer = setInterval(() => this.tick(), 100);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.emit("# sim: stopped");
  }

  setSpeed(speed: number) {
    this.opts.speed = speed;
  }

  /** Answer a command the page sent, like the real hub does. */
  command(cmd: string) {
    const c = cmd.trim().toLowerCase();
    if (c === "info") this.line({ t: "info", role: "hub", court: 0, chan: 1, ant: "int", lr: 0, mac: "SI:MU:LA:TE:D0:00", fw: "sim" });
    else if (c === "stats")
      for (const x of this.courts)
        this.line({ t: "stat", court: x.court, age: Date.now() - x.stats.lastAt, rssi: x.rssi, hops: x.hops, scores: x.stats.scores, hbs: x.stats.hbs, gaps: x.stats.gaps });
    else if (c === "help") this.emit("# commands: info, stats, help");
    else this.emit(`# unknown command: ${cmd}`);
  }

  private line(o: object) {
    this.rx++;
    this.emit(JSON.stringify(o));
  }

  private tick() {
    const now = Date.now();
    for (const x of this.courts) {
      if (now >= x.nextPointAt && now >= x.pauseUntil) this.point(x, now);
      x.rssi = Math.max(-95, Math.min(-45, Math.round(x.rssi + rand(-1.5, 1.5))));
    }
    if (now - this.lastHb >= 2000) {
      this.lastHb = now;
      for (const x of this.courts) {
        x.hbSeq++;
        x.stats.hbs++;
        this.line({ t: "hb", court: x.court, seq: x.hbSeq, home: x.home, away: x.away, set: x.set, hs: x.hs, as: x.as, rssi: x.rssi, hops: x.hops, hubRssi: x.rssi + 2, up: now - this.startedAt });
      }
    }
    if (now - this.lastHub >= 5000) {
      this.lastHub = now;
      this.line({ t: "hub", up: now - this.startedAt, rx: this.rx });
    }
  }

  private send(x: CourtSim, now: number) {
    x.seq++;
    x.stats.scores++;
    x.stats.lastAt = now;
    const msg = { t: "score", court: x.court, seq: x.seq, att: 0, home: x.home, away: x.away, set: x.set, hs: x.hs, as: x.as, rssi: x.rssi, hops: x.hops };
    this.line(msg);
    // Now and then the unit didn't hear an ack and sends the same seq again.
    if (Math.random() < 0.05) setTimeout(() => this.line({ ...msg, att: 1 }), 150);
  }

  private point(x: CourtSim, now: number) {
    const gap = rand(3000, 8000) / Math.max(0.1, this.opts.speed);
    x.nextPointAt = now + gap;
    // Rare reboot: the unit restarts, seq starts over, and it re-sends its current score.
    if (Math.random() < 0.002) {
      this.line({ t: "reboot", court: x.court });
      this.emit(`# court ${x.court}: unit rebooted`);
      x.seq = 0;
      x.hbSeq = 0;
      this.send(x, now);
      return;
    }
    // A point taken back now and then.
    if ((x.realH > 3 || x.realA > 3) && Math.random() < 0.02) {
      if (x.realH > x.realA) {
        x.realH--;
        x.home--;
      } else {
        x.realA--;
        x.away--;
      }
      this.send(x, now);
      return;
    }
    if (Math.random() < 0.5) {
      x.realH++;
      x.home++;
    } else {
      x.realA++;
      x.away++;
    }
    this.send(x, now);
    const target = this.opts.bestOf3 && x.setNo === 3 ? 15 : 25;
    const hi = Math.max(x.realH, x.realA);
    if (hi >= target && Math.abs(x.realH - x.realA) >= 2) this.endSet(x, now, gap);
  }

  private endSet(x: CourtSim, now: number, gap: number) {
    if (x.realH > x.realA) x.setsH++;
    else x.setsA++;
    const matchOver = this.opts.bestOf3 ? x.setsH === 2 || x.setsA === 2 : x.setNo === 2;
    const mistake = Math.random() < this.opts.mistakes;
    x.forgetReset = mistake && Math.random() < 0.4;
    x.forgetSet = mistake && !x.forgetReset;
    this.emit(`# court ${x.court}: set ${x.setNo} ${x.realH}-${x.realA}${matchOver ? " (match over)" : ""}${x.forgetReset ? " [scorer forgets to reset]" : x.forgetSet ? " [scorer forgets SET +1]" : ""}`);
    x.realH = 0;
    x.realA = 0;
    // Break between sets (or matches), then the scorer resets the console.
    const brk = (matchOver ? rand(60_000, 120_000) : rand(20_000, 40_000)) / Math.max(0.1, this.opts.speed);
    x.pauseUntil = now + brk;
    setTimeout(() => {
      if (!this.timer) return;
      if (matchOver) {
        x.setNo = 1;
        x.setsH = 0;
        x.setsA = 0;
        x.home = 0;
        x.away = 0;
        x.set = 1;
        x.hs = 0;
        x.as = 0;
        this.emit(`# court ${x.court}: new match`);
      } else {
        x.setNo++;
        if (!x.forgetReset) {
          x.home = 0;
          x.away = 0;
        }
        if (!x.forgetSet) {
          x.set = x.setNo;
          x.hs = x.setsH;
          x.as = x.setsA;
        }
      }
      this.send(x, Date.now());
      x.nextPointAt = Date.now() + gap;
    }, brk);
  }
}
