/** Sparse, paged, little-endian byte-addressable memory covering the full 32-bit space. */
const PAGE_BITS = 12;
const PAGE_SIZE = 1 << PAGE_BITS;
const PAGE_MASK = PAGE_SIZE - 1;

export class Memory {
  private pages = new Map<number, Uint8Array>();

  private page(addr: number, create: boolean): Uint8Array | undefined {
    const key = addr >>> PAGE_BITS;
    let p = this.pages.get(key);
    if (!p && create) {
      p = new Uint8Array(PAGE_SIZE);
      this.pages.set(key, p);
    }
    return p;
  }

  readByte(addr: number): number {
    addr >>>= 0;
    const p = this.page(addr, false);
    return p ? p[addr & PAGE_MASK] : 0;
  }

  writeByte(addr: number, v: number): void {
    addr >>>= 0;
    this.page(addr, true)![addr & PAGE_MASK] = v & 0xff;
  }

  /** Read `size` bytes little-endian; returns an unsigned value. */
  read(addr: number, size: 1 | 2 | 4): number {
    let v = 0;
    for (let i = size - 1; i >= 0; i--) v = (v << 8) | this.readByte(addr + i);
    return v >>> 0;
  }

  write(addr: number, size: 1 | 2 | 4, value: number): void {
    for (let i = 0; i < size; i++) this.writeByte(addr + i, value >>> (8 * i));
  }

  readWord(addr: number): number {
    return this.read(addr, 4);
  }

  load(base: number, bytes: Uint8Array): void {
    bytes.forEach((b, i) => this.writeByte(base + i, b));
  }

  clear(): void {
    this.pages.clear();
  }
}
