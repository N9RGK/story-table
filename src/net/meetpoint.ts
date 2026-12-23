// Meetpoint relay client (games.julicher.net). See julicher-games/docs/network-games.md.
// Typed port of examples/meetpoint-demo/meetpoint.js, with timeouts on requests.
// The room's host can change (the relay hands it on when the host leaves, or the host gives it away), so
// `host` follows it: send what's meant for the host to `host`, never to 0.

export interface RoomListing {
  room: string; code?: string; name: string; players: number; max: number; info: any; age: number;
}
type Handler = (...a: any[]) => void;

export class Meetpoint {
  readonly url: string;
  private ws?: WebSocket;
  private handlers: Record<string, Handler[]> = {};
  private waiting: { types: string[]; resolve: (m: any) => void; reject: (e: any) => void; timer: any }[] = [];
  you = -1;                                   // our peer id in a room, -1 = none
  host = -1;                                  // the room's host (owner) right now
  peers = new Map<number, string>();
  rtt = 0;                                    // round trip to the relay, ms (from timed pings)
  /** Extra telemetry for each report (set by the game): see telemetry.ts and the docs. */
  report?: () => Record<string, unknown>;
  private pinger: any;
  private reporter: any;

  constructor(opts: { app: string; ver: string; url?: string }) {
    let url = opts.url;
    if (!url) {
      const loc = (globalThis as any).location;
      url = `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}/v1/ws`;
    }
    this.url = `${url}?app=${encodeURIComponent(opts.app)}&ver=${encodeURIComponent(opts.ver)}`;
  }

  on(type: string, fn: Handler) { (this.handlers[type] ||= []).push(fn); return this; }
  off(type: string, fn: Handler) { this.handlers[type] = (this.handlers[type] || []).filter(f => f !== fn); }
  private emit(type: string, ...a: any[]) { for (const fn of this.handlers[type] || []) fn(...a); }

  get connected() { return this.ws?.readyState === 1; }

  connect(timeoutMs = 8000): Promise<this> {
    return new Promise((resolve, reject) => {
      const ws = this.ws = new WebSocket(this.url);
      ws.binaryType = 'arraybuffer';
      const t = setTimeout(() => { reject(new Error('could not reach the relay')); try { ws.close(); } catch {} }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(t);
        // Timed pings (the relay echoes ts) for the round trip; telemetry every 10 s while in a room.
        this.pinger = setInterval(() => this.ctl({ t: 'ping', ts: performance.now() }), 5000);
        this.reporter = setInterval(() => this.telemetry(), 10_000);
        resolve(this);
      };
      ws.onerror = () => { clearTimeout(t); reject(new Error('could not reach the relay')); };
      ws.onclose = () => {
        clearInterval(this.pinger); clearInterval(this.reporter);
        this.you = -1; this.host = -1; this.peers.clear();
        for (const w of this.waiting.splice(0)) { clearTimeout(w.timer); w.reject(new Error('disconnected')); }
        this.emit('disconnected');
      };
      ws.onmessage = ev => {
        if (typeof ev.data === 'string') {
          let m: any; try { m = JSON.parse(ev.data); } catch { return; }
          if (m && typeof m.t === 'string') this.control(m);
        } else this.binary(new Uint8Array(ev.data as ArrayBuffer));
      };
    });
  }

  private control(m: any) {
    if (m.t === 'pong') { if (typeof m.ts === 'number') { const r = Math.max(0.1, performance.now() - m.ts); this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r; } return; }
    if (m.t === 'hosted') { this.you = m.you ?? 0; this.host = this.you; this.peers = new Map([[this.you, '(you)']]); }
    if (m.t === 'welcome') { this.you = m.you; this.host = Number.isInteger(m.host) ? m.host : 0; this.peers = new Map((m.peers || []).map((p: any) => [p.id, p.name])); }
    if (m.t === 'join') this.peers.set(m.id, m.name);
    if (m.t === 'leave') this.peers.delete(m.id);
    if (m.t === 'owner' && Number.isInteger(m.id)) this.host = m.id;
    if (m.t === 'closed') { this.you = -1; this.host = -1; this.peers.clear(); }
    const i = this.waiting.findIndex(x => x.types.includes(m.t));
    if (i >= 0) {
      const w = this.waiting.splice(i, 1)[0];
      clearTimeout(w.timer);
      if (m.t === 'error') w.reject(Object.assign(new Error(m.code), m)); else w.resolve(m);
      return;
    }
    this.emit(m.t, m);
  }

  private binary(buf: Uint8Array) {
    if (buf.length < 3) return;
    this.emit('data', buf[1], buf.subarray(2), buf[0] === 255);
  }

  private request(msg: any, types: string[], timeoutMs = 8000): Promise<any> {
    return new Promise((resolve, reject) => {
      if (!this.connected) return reject(new Error('not connected'));
      const timer = setTimeout(() => {
        const i = this.waiting.indexOf(entry); if (i >= 0) this.waiting.splice(i, 1);
        reject(new Error('the relay did not answer'));
      }, timeoutMs);
      const entry = { types: [...types, 'error'], resolve, reject, timer };
      this.waiting.push(entry);
      this.ws!.send(JSON.stringify(msg));
    });
  }

  list(): Promise<RoomListing[]> { return this.request({ t: 'list' }, ['rooms']).then(m => m.rooms || []); }
  /** Opens a room. `game` names it in the relay's ledger, so after everyone drops it gets its old code back
   *  (error game-live, with `room` and `join`, if it still has a live room: join that instead). */
  hostRoom(o: { name: string; max?: number; public?: boolean; info?: any; game?: { id: string; key: string }; quiet?: number }) {
    return this.request({ t: 'host', name: o.name, max: o.max ?? 8, public: o.public ?? true, info: o.info ?? {}, ...(o.game ? { game: o.game } : {}), ...(o.quiet ? { quiet: o.quiet } : {}) }, ['hosted']);
  }
  get isHost() { return this.you >= 0 && this.you === this.host; }
  join(o: { room?: string; code?: string; name: string }) { return this.request({ t: 'join', ...o }, ['welcome']); }
  private ctl(m: any) { if (this.connected) this.ws!.send(JSON.stringify(m)); }
  leave() { this.ctl({ t: 'leave' }); this.you = -1; this.peers.clear(); }
  setInfo(info: any) { this.ctl({ t: 'info', info }); }
  lock(locked = true) { this.ctl({ t: 'lock', locked }); }
  kick(id: number) { this.ctl({ t: 'kick', id }); }
  /** Hands the room to another player (host only). */
  give(id: number) { this.ctl({ t: 'give', id }); }
  private telemetry() {
    if (this.you < 0) return;
    const extra = this.report?.() || {};
    const nav = (globalThis as any).navigator;
    this.ctl({ t: 'tm', rtt: Math.round(this.rtt), q: this.ws?.bufferedAmount ?? 0, host: this.isHost, plat: String(nav?.platform || nav?.userAgentData?.platform || '').slice(0, 32), ...extra });
  }

  /** to: peer id, or 255 for everyone else in the room. */
  send(to: number, body: Uint8Array) {
    if (!this.connected) return;
    const buf = new Uint8Array(body.length + 2);
    buf[0] = to; buf[1] = 0;
    buf.set(body, 2);
    this.ws!.send(buf);
  }

  close() { try { this.ws?.close(); } catch {} }
}
