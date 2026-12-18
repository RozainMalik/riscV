import { useEffect, useState } from 'react';
import { DIRECTIVES, INSTRUCTIONS, PSEUDO_INSTRUCTIONS, SYSCALLS } from '../core/isa';

const SECTIONS = ['Instructions', 'Pseudo-instructions', 'Directives', 'Syscalls', 'Shortcuts', 'About'] as const;
type Section = (typeof SECTIONS)[number];

const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

export const SHORTCUTS: [string, string][] = [
  [`${mod} + B`, 'Assemble'],
  [`${mod} + Enter  /  F5`, 'Run / pause'],
  ['F10  /  Alt + .', 'Step one instruction'],
  ['Shift + F10  /  Alt + ,', 'Step back'],
  ['Alt + R', 'Reset'],
  [`${mod} + /`, 'Toggle comment'],
  ['Click the gutter', 'Toggle breakpoint'],
];

export function HelpModal({ onClose }: { onClose(): void }) {
  const [section, setSection] = useState<Section>('Instructions');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const f = filter.trim().toLowerCase();
  const instrs = INSTRUCTIONS.filter((i) => !f || i.name.includes(f) || i.desc.toLowerCase().includes(f));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Reference">
        <header className="modal-head">
          <div className="tabs">
            {SECTIONS.map((s) => (
              <button key={s} className={section === s ? 'on' : ''} onClick={() => setSection(s)}>
                {s}
              </button>
            ))}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="modal-body">
          {section === 'Instructions' && (
            <>
              <input className="filter" placeholder="Filter instructions…" value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus />
              <table className="ref">
                <thead>
                  <tr>
                    <th>Instruction</th>
                    <th>Fmt</th>
                    <th>Ext</th>
                    <th>Operation</th>
                  </tr>
                </thead>
                <tbody>
                  {instrs.map((i) => (
                    <tr key={i.name}>
                      <td>
                        <code>
                          <b>{i.name}</b> {i.syntax}
                        </code>
                      </td>
                      <td>
                        <span className={`chip fmt fmt-${i.fmt}`}>{i.fmt}</span>
                      </td>
                      <td className="muted">{i.ext}</td>
                      <td>{i.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {section === 'Pseudo-instructions' && (
            <table className="ref">
              <thead>
                <tr>
                  <th>Pseudo-instruction</th>
                  <th>Expands to</th>
                </tr>
              </thead>
              <tbody>
                {PSEUDO_INSTRUCTIONS.map((p) => (
                  <tr key={p.syntax}>
                    <td><code>{p.syntax}</code></td>
                    <td><code className="muted">{p.expansion}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {section === 'Directives' && (
            <>
              <table className="ref">
                <tbody>
                  {DIRECTIVES.map((d) => (
                    <tr key={d.name}>
                      <td><code>{d.name}</code></td>
                      <td>{d.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted">
                Operands may be separated by commas or spaces. Numbers can be decimal, <code>0x</code> hex, <code>0b</code> binary or character
                literals like <code>'A'</code>. Comments start with <code>#</code>. Execution begins at the <code>main</code> label if one exists,
                otherwise at the start of <code>.text</code>.
              </p>
            </>
          )}
          {section === 'Syscalls' && (
            <>
              <p className="muted">
                Put the service number in <code>a7</code>, arguments in <code>a0</code>/<code>a1</code>, then execute <code>ecall</code>. Numbers
                follow the RARS convention.
              </p>
              <table className="ref">
                <thead>
                  <tr>
                    <th>a7</th>
                    <th>Service</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  {SYSCALLS.map((s) => (
                    <tr key={s.a7}>
                      <td><code>{s.a7}</code></td>
                      <td>{s.name}</td>
                      <td>{s.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {section === 'Shortcuts' && (
            <table className="ref">
              <tbody>
                {SHORTCUTS.map(([k, v]) => (
                  <tr key={k}>
                    <td><kbd>{k}</kbd></td>
                    <td>{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {section === 'About' && (
            <div className="about">
              <p>
                An interactive <b>RV32IM</b> assembler and simulator that runs in the browser. The assembler encodes source into real 32-bit
                machine code. The CPU fetches, decodes and executes those words from memory, so self-modifying code works.
              </p>
              <ul>
                <li>Two-pass assembler with labels, data directives, constants and 29 pseudo-instructions</li>
                <li>All 40 RV32I base instructions, 8 RV32M multiply/divide instructions, plus <code>ecall</code>/<code>ebreak</code> and RARS-compatible syscalls</li>
                <li>Step forward and backward (full undo), breakpoints and adjustable run speed</li>
                <li>
                  Cycle-accurate 5-stage pipeline model with forwarding, load-use stalls and branch flushes (static predict-not-taken, branches
                  resolved in EX)
                </li>
                <li>Bit-level instruction encoding viewer, memory hex viewer and register file</li>
              </ul>
              <p className="muted">Memory map: .text at 0x00400000, .data at 0x10010000, sp = 0x7fffeffc, gp = 0x10008000.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
