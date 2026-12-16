// "Never run Qwen and Stockfish at once": a fair lock with two kinds of holders.
// Several holders of the SAME kind may run together; the two kinds never overlap.
const other = (k) => (k === 'engine' ? 'ai' : 'engine');

class Gate {
  held = { engine: 0, ai: 0 };
  queue = [];
  acquire(kind) {
    if (!this.queue.length && this.held[other(kind)] === 0) { this.held[kind]++; return Promise.resolve(() => this.#release(kind)); }
    return new Promise((resolve) => this.queue.push({ kind, resolve }));
  }
  #release(kind) { this.held[kind] = Math.max(0, this.held[kind] - 1); this.#pump(); }
  #pump() {
    while (this.queue.length) {
      const w = this.queue[0];
      if (this.held[other(w.kind)] > 0) break;
      this.queue.shift(); this.held[w.kind]++;
      w.resolve(() => this.#release(w.kind));
    }
  }
  /** Run fn while holding the gate for `kind`. */
  async run(kind, fn) { const release = await this.acquire(kind); try { return await fn(); } finally { release(); } }
  snapshot() { return { ...this.held, waiting: this.queue.length }; }
}
export const gate = new Gate();
