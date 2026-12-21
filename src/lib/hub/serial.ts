// Web Serial connection to the scoreboard hub (Chrome/Edge on desktop only).
// Self-contained: the rest of the app only sees lines of text and connection states.

export type HubConnState = "unsupported" | "idle" | "connecting" | "connected" | "unplugged" | "error";

export interface HubConnection {
  state: HubConnState;
  /** Ask the user to pick the hub's port (must run from a click). */
  connect(): Promise<void>;
  /** Close the port and stop auto-reconnecting. */
  disconnect(): Promise<void>;
  /** Send a command line ("info", "stats", "help"). */
  send(command: string): Promise<void>;
  /** Stop everything (page unmount). */
  dispose(): void;
}

export interface HubCallbacks {
  onLine(line: string): void;
  onState(state: HubConnState, detail?: string): void;
}

const BAUD = 115200;

// Minimal typings for the parts of Web Serial we use (not in TypeScript's DOM lib yet).
interface SerialPortLike extends EventTarget {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
}
interface SerialLike extends EventTarget {
  requestPort(): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
}

function serialApi(): SerialLike | null {
  if (typeof navigator === "undefined") return null;
  return ((navigator as unknown as { serial?: SerialLike }).serial ?? null) as SerialLike | null;
}

export function serialSupported(): boolean {
  return serialApi() !== null;
}

/**
 * Open and read the hub. On creation it quietly reconnects to a port this site was allowed before,
 * and it re-opens the port when the hub is plugged back in.
 */
export function createHubConnection(cb: HubCallbacks): HubConnection {
  const serial = serialApi();
  let port: SerialPortLike | null = null;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let wanted = true; // reconnect when the port comes back
  let disposed = false;
  const conn: HubConnection = {
    state: serial ? "idle" : "unsupported",
    connect,
    disconnect,
    send,
    dispose,
  };
  const set = (s: HubConnState, detail?: string) => {
    conn.state = s;
    cb.onState(s, detail);
  };

  async function open(p: SerialPortLike) {
    if (disposed) return;
    port = p;
    set("connecting");
    try {
      await p.open({ baudRate: BAUD });
    } catch (e) {
      // Already open (e.g. a fast replug) is fine; anything else is a real failure.
      if (!String(e).includes("already open")) {
        set("error", e instanceof Error ? e.message : String(e));
        return;
      }
    }
    set("connected");
    void readLoop(p);
  }

  async function readLoop(p: SerialPortLike) {
    const decoder = new TextDecoder();
    let buf = "";
    while (p.readable && !disposed && port === p) {
      reader = p.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split(/\r?\n/);
          buf = lines.pop() ?? "";
          if (buf.length > 4096) buf = "";
          for (const l of lines) cb.onLine(l);
        }
      } catch (e) {
        // A read error usually means the hub was unplugged; the disconnect event follows.
        if (!disposed) cb.onLine(`# serial read error: ${e instanceof Error ? e.message : String(e)}`);
        break;
      } finally {
        reader.releaseLock();
        reader = null;
      }
    }
  }

  async function close() {
    const p = port;
    port = null;
    try {
      await reader?.cancel();
    } catch {}
    try {
      await p?.close();
    } catch {}
  }

  async function connect() {
    if (!serial) return;
    wanted = true;
    try {
      const p = await serial.requestPort();
      await close();
      await open(p);
    } catch (e) {
      // The user closed the picker without choosing: not an error worth showing.
      if (e instanceof DOMException && e.name === "NotFoundError") return;
      set("error", e instanceof Error ? e.message : String(e));
    }
  }

  async function disconnect() {
    wanted = false;
    await close();
    set("idle");
  }

  async function send(command: string) {
    const w = port?.writable?.getWriter();
    if (!w) return;
    try {
      await w.write(new TextEncoder().encode(command.trim() + "\n"));
    } finally {
      w.releaseLock();
    }
  }

  const onConnect = (e: Event) => {
    if (!wanted || port) return;
    const p = (e.target ?? (e as unknown as { port?: SerialPortLike }).port) as SerialPortLike;
    void open(p);
  };
  const onDisconnect = (e: Event) => {
    if (port && e.target === port) {
      port = null;
      set("unplugged");
    }
  };

  function dispose() {
    disposed = true;
    serial?.removeEventListener("connect", onConnect);
    serial?.removeEventListener("disconnect", onDisconnect);
    void close();
  }

  if (serial) {
    serial.addEventListener("connect", onConnect);
    serial.addEventListener("disconnect", onDisconnect);
    // Reconnect to a port this site was given before, without a click.
    void serial.getPorts().then((ports) => {
      if (ports[0] && !disposed) void open(ports[0]);
    });
  }
  return conn;
}
