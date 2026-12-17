// Meetpoint relay client (games.julicher.net). See julicher-games/docs/network-games.md.
// Typed port of examples/meetpoint-demo/meetpoint.js, with timeouts on requests.

export interface RoomListing {
  room: string; code?: string; name: string; players: number; max: number; info: any; age: number;
}
type Handler = (...a: any[]) => void;

export class Meetpoint {
  readonly url: string;
  private ws?: WebSocket;
  private handlers: Record<string, Handler[]> = {};
  private waiting: { types: string[]; resolve: (m: any) => void; reject: (e: any) => void; timer: any }[] = [];
  you = -1;                                   // our peer id in a room (0 = host), -1 = none
  peers = new Map<number, string>();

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
      ws.onopen = () => { clearTimeout(t); resolve(this); };
      ws.onerror = () => { clearTimeout(t); reject(new Error('could not reach the relay')); };
      ws.onclose = () => {
        this.you = -1; this.peers.clear();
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
    if (m.t === 'hosted') { this.you = 0; this.peers = new Map([[0, '(you)']]); }
    if (m.t === 'welcome') { this.you = m.you; this.peers = new Map((m.peers || []).map((p: any) => [p.id, p.name])); }
    if (m.t === 'join') this.peers.set(m.id, m.name);
    if (m.t === 'leave') this.peers.delete(m.id);
    if (m.t === 'closed') { this.you = -1; this.peers.clear(); }
    const i = this.waiting.findIndex(x => x.types.includes(m.t));
    if (i >= 0) {
      const w = this.waiting.splice(i, 1)[0];
      clearTimeout(w.timer);
      if (m.t === 'error') w.reject(Object.assign(new Error(m.code), { code: m.code })); else w.resolve(m);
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
  host(o: { name: string; max?: number; public?: boolean; info?: any }) {
    return this.request({ t: 'host', name: o.name, max: o.max ?? 8, public: o.public ?? true, info: o.info ?? {} }, ['hosted']);
  }
  join(o: { room?: string; code?: string; name: string }) { return this.request({ t: 'join', ...o }, ['welcome']); }
  private ctl(m: any) { if (this.connected) this.ws!.send(JSON.stringify(m)); }
  leave() { this.ctl({ t: 'leave' }); this.you = -1; this.peers.clear(); }
  setInfo(info: any) { this.ctl({ t: 'info', info }); }
  lock(locked = true) { this.ctl({ t: 'lock', locked }); }
  kick(id: number) { this.ctl({ t: 'kick', id }); }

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
