import { beforeEach } from 'vitest';

process.env.DATABASE_URL ||= 'postgresql://placeholder:placeholder@localhost:5432/placeholder';
process.env.DIRECT_URL ||= 'postgresql://placeholder:placeholder@localhost:5432/placeholder';
process.env.JWT_SECRET ||= 'test-placeholder-jwt-secret';

class MemoryStorage {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

const storage = new MemoryStorage();
const listeners = new Map<string, Set<() => void>>();

const fakeWindow = {
  location: new URL('https://mini.test/app'),
  localStorage: storage,
  addEventListener(type: string, handler: () => void) {
    const set = listeners.get(type) ?? new Set();
    set.add(handler);
    listeners.set(type, set);
  },
  removeEventListener(type: string, handler: () => void) {
    listeners.get(type)?.delete(handler);
  },
  dispatchEvent(event: Event) {
    for (const handler of listeners.get(event.type) ?? []) handler();
    return true;
  },
};

(globalThis as Record<string, unknown>).window = fakeWindow;
(globalThis as Record<string, unknown>).localStorage = storage;

beforeEach(() => {
  storage.clear();
  listeners.clear();
});
