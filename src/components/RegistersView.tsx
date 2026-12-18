import { ABI_NAMES, REGISTER_ROLES } from '../core/isa';
import type { Machine } from '../core/machine';
import { formatValue, hex, type NumFormat } from '../format';

interface Props {
  machine: Machine | null;
  format: NumFormat;
  onFormat(f: NumFormat): void;
}

const FORMATS: { id: NumFormat; label: string }[] = [
  { id: 'hex', label: 'Hex' },
  { id: 'dec', label: 'Dec' },
  { id: 'udec', label: 'Unsigned' },
  { id: 'bin', label: 'Bin' },
];

export function RegistersView({ machine, format, onFormat }: Props) {
  const changed = machine?.lastEvent?.regWrite?.reg ?? -1;
  const read = new Set<number>();
  const d = machine?.lastEvent?.decoded;
  if (d) {
    const k = d.spec.kind;
    if (k !== 'lui' && k !== 'auipc' && k !== 'jal' && k !== 'system' && k !== 'fence') read.add(d.rs1);
    if (k === 'alu' || k === 'mul' || k === 'store' || k === 'branch') read.add(d.rs2);
    read.delete(0);
  }

  return (
    <section className="panel registers">
      <header className="panel-head">
        <h2>Registers</h2>
        <div className="seg">
          {FORMATS.map((f) => (
            <button key={f.id} className={format === f.id ? 'on' : ''} onClick={() => onFormat(f.id)}>
              {f.label}
            </button>
          ))}
        </div>
      </header>
      <div className="panel-body reg-body">
        <div className="reg-row pc-row">
          <span className="reg-x">pc</span>
          <span className="reg-abi">program counter</span>
          <span className="reg-val">{machine ? formatValue(machine.pc, format === 'bin' ? 'bin' : 'hex') : '—'}</span>
        </div>
        {ABI_NAMES.map((abi, i) => {
          const v = machine ? machine.regs[i] : 0;
          const cls = ['reg-row', i === changed ? 'changed' : '', read.has(i) ? 'read' : '', v === 0 ? 'zero' : ''].join(' ');
          return (
            <div key={`${i}-${i === changed ? machine?.instret : ''}`} className={cls} title={`${REGISTER_ROLES[i]} · ${hex(v)} · ${v | 0}`}>
              <span className="reg-x">x{i}</span>
              <span className="reg-abi">{abi}</span>
              <span className="reg-val">{machine ? formatValue(v, format) : '—'}</span>
            </div>
          );
        })}
      </div>
      <footer className="panel-foot legend">
        <span><i className="sw sw-changed" /> written</span>
        <span><i className="sw sw-read" /> read</span>
        <span className="muted">by last instruction</span>
      </footer>
    </section>
  );
}
