import { bitFields, decode, disassemble } from '../core/encoding';
import type { Machine } from '../core/machine';
import { hex } from '../format';

interface Props {
  machine: Machine | null;
  addr: number | null;
  /** Whether `addr` is the next instruction to execute (vs. a user selection). */
  isCurrent: boolean;
}

export function EncodingView({ machine, addr, isCurrent }: Props) {
  if (!machine || addr === null) {
    return (
      <section className="panel encoding">
        <header className="panel-head">
          <h2>Instruction encoding</h2>
        </header>
        <div className="empty-state">Select an instruction to see how it is encoded.</div>
      </section>
    );
  }
  const word = machine.mem.readWord(addr);
  const d = decode(word);
  const entry = machine.program.text[machine.program.addrToIndex.get(addr) ?? -1];

  return (
    <section className="panel encoding">
      <header className="panel-head">
        <h2>Instruction encoding</h2>
        <span className="chip">{isCurrent ? 'next to execute' : 'selected'} · {hex(addr)}</span>
      </header>
      <div className="panel-body enc-body">
        {!d ? (
          <div className="empty-state">Illegal instruction {hex(word)}</div>
        ) : (
          <>
            <div className="enc-title">
              <code className="enc-asm">{disassemble(d, true)}</code>
              <span className={`chip fmt fmt-${d.spec.fmt}`}>{d.spec.fmt}-type</span>
              <span className="chip">{d.spec.ext}</span>
              {entry?.source && entry.source.split(/\s+/)[0].toLowerCase() !== d.spec.name && (
                <span className="chip muted" title="Expanded from a pseudo-instruction">from: {entry.source}</span>
              )}
            </div>
            <div className="bits">
              {bitFields(d, true).map((f) => {
                const width = f.hi - f.lo + 1;
                const bits = ((word >>> f.lo) & (width === 32 ? 0xffffffff : (1 << width) - 1)).toString(2).padStart(width, '0');
                return (
                  <div key={f.label + f.lo} className={`field role-${f.role}`} style={{ flexGrow: width }}>
                    <div className="field-range">
                      <span>{f.hi}</span>
                      {width > 1 && <span>{f.lo}</span>}
                    </div>
                    <div className="field-bits">
                      {bits.split('').map((b, i) => (
                        <span key={i} className={b === '1' ? 'one' : ''}>{b}</span>
                      ))}
                    </div>
                    <div className="field-label">{f.label}</div>
                    <div className="field-value">{f.value}</div>
                  </div>
                );
              })}
            </div>
            <div className="enc-meta">
              <span><b>hex</b> {hex(word)}</span>
              <span><b>semantics</b> {d.spec.desc}</span>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
