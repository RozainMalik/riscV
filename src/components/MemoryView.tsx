import { useEffect, useState } from 'react';
import { DATA_BASE, TEXT_BASE } from '../core/isa';
import type { Machine } from '../core/machine';
import { hex, parseAddress } from '../format';

interface Props {
  machine: Machine | null;
  version: number;
}

const ROWS = 24;
const ROW_BYTES = 16;
const PAGE = ROWS * ROW_BYTES;

export function MemoryView({ machine }: Props) {
  const [base, setBase] = useState(DATA_BASE);
  const [mode, setMode] = useState<'word' | 'byte'>('word');
  const [follow, setFollow] = useState(true);
  const [addrInput, setAddrInput] = useState('');
  const [inputError, setInputError] = useState(false);

  const ev = machine?.lastEvent;
  const write = ev?.memWrite;
  const read = ev?.memRead;

  // Follow memory writes: jump to the page containing the last store.
  useEffect(() => {
    if (!follow || !write) return;
    if (write.addr < base || write.addr >= base + PAGE) setBase(Math.floor(write.addr / ROW_BYTES) * ROW_BYTES - ROW_BYTES * 4);
  }, [follow, write, base]);

  const go = (addr: number) => setBase((Math.floor(addr / ROW_BYTES) * ROW_BYTES) >>> 0);
  const sp = machine ? machine.regs[2] >>> 0 : 0;

  const inRange = (a: number, r?: { addr: number; size: number }) => !!r && a >= r.addr && a < r.addr + r.size;

  const rows = [];
  for (let r = 0; r < ROWS; r++) {
    const rowAddr = (base + r * ROW_BYTES) >>> 0;
    const bytes: number[] = [];
    for (let i = 0; i < ROW_BYTES; i++) bytes.push(machine ? machine.mem.readByte(rowAddr + i) : 0);
    const cells = [];
    if (mode === 'byte') {
      for (let i = 0; i < ROW_BYTES; i++) {
        const a = rowAddr + i;
        const cls = ['mem-cell', bytes[i] === 0 ? 'zero' : '', inRange(a, write) ? 'w' : '', inRange(a, read) ? 'r' : '', a === sp ? 'sp' : ''].join(' ');
        cells.push(
          <span key={i} className={cls} title={hex(a)}>
            {bytes[i].toString(16).padStart(2, '0')}
          </span>,
        );
      }
    } else {
      for (let w = 0; w < 4; w++) {
        const a = rowAddr + w * 4;
        const v = (bytes[w * 4] | (bytes[w * 4 + 1] << 8) | (bytes[w * 4 + 2] << 16) | (bytes[w * 4 + 3] << 24)) >>> 0;
        const hit = (rg?: { addr: number; size: number }) => [0, 1, 2, 3].some((k) => inRange(a + k, rg));
        const cls = ['mem-cell word', v === 0 ? 'zero' : '', hit(write) ? 'w' : '', hit(read) ? 'r' : '', sp >= a && sp < a + 4 ? 'sp' : ''].join(' ');
        cells.push(
          <span key={w} className={cls} title={`${hex(a)} = ${v | 0}`}>
            {v.toString(16).padStart(8, '0')}
          </span>,
        );
      }
    }
    const ascii = bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join('');
    rows.push(
      <div className="mem-row" key={rowAddr}>
        <span className="mem-addr">{hex(rowAddr)}</span>
        <span className={`mem-cells ${mode}`}>{cells}</span>
        <span className="mem-ascii">{ascii}</span>
      </div>,
    );
  }

  const submit = () => {
    const a = parseAddress(addrInput, machine?.program.symbols);
    setInputError(a === null);
    if (a !== null) {
      setFollow(false);
      go(a);
    }
  };

  return (
    <div className="memory-view">
      <div className="mem-toolbar">
        <div className="seg">
          <button onClick={() => { setFollow(false); go(DATA_BASE); }}>.data</button>
          <button onClick={() => { setFollow(false); go(TEXT_BASE); }}>.text</button>
          <button onClick={() => { setFollow(false); go(Math.max(0, sp - PAGE / 2)); }}>stack (sp)</button>
        </div>
        <form className={`addr-input ${inputError ? 'bad' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <input placeholder="address or label" value={addrInput} onChange={(e) => setAddrInput(e.target.value)} spellCheck={false} />
          <button type="submit">Go</button>
        </form>
        <div className="seg">
          <button className={mode === 'word' ? 'on' : ''} onClick={() => setMode('word')}>Word</button>
          <button className={mode === 'byte' ? 'on' : ''} onClick={() => setMode('byte')}>Byte</button>
        </div>
        <label className="check">
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Follow writes
        </label>
        <div className="seg">
          <button onClick={() => { setFollow(false); setBase((b) => (b - PAGE) >>> 0); }} title="Previous page">▲</button>
          <button onClick={() => { setFollow(false); setBase((b) => (b + PAGE) >>> 0); }} title="Next page">▼</button>
        </div>
      </div>
      <div className="mem-grid">
        <div className="mem-row mem-head">
          <span className="mem-addr">address</span>
          <span className={`mem-cells ${mode}`}>
            {mode === 'byte'
              ? Array.from({ length: 16 }, (_, i) => <span key={i} className="mem-cell">+{i.toString(16)}</span>)
              : [0, 4, 8, 12].map((o) => <span key={o} className="mem-cell word">+{o.toString(16)}</span>)}
          </span>
          <span className="mem-ascii">ascii</span>
        </div>
        {rows}
      </div>
      <div className="legend mem-legend">
        <span><i className="sw sw-changed" /> stored</span>
        <span><i className="sw sw-read" /> loaded</span>
        <span><i className="sw sw-sp" /> sp</span>
        <span className="muted">Little-endian · words shown as 32-bit values</span>
      </div>
    </div>
  );
}
