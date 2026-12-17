// Calls fn at a steady rate, catching up (a little) if the browser was busy.
declare const __TICK_WORKER__: string | undefined;

export class Clock {
  private worker?: Worker;
  private timer: any;
  private next = 0;
  constructor(private hz: number, private fn: () => void) {}
  start() {
    const ms = 1000 / this.hz;
    this.next = performance.now() + ms;
    const pump = () => {
      const now = performance.now();
      let n = 0;
      while (now >= this.next && n < 5) { this.fn(); this.next += ms; n++; }
      if (now - this.next > ms * 5) this.next = now + ms;          // too far behind: skip ahead
    };
    try {
      if (typeof Worker !== 'undefined' && typeof __TICK_WORKER__ === 'string') {
        this.worker = new Worker(__TICK_WORKER__);
        this.worker.onmessage = pump;
        this.worker.postMessage(ms / 2);
        return;
      }
    } catch { this.worker = undefined; }
    this.timer = setInterval(pump, ms / 2);
  }
  stop() { this.worker?.terminate(); this.worker = undefined; clearInterval(this.timer); }
}
