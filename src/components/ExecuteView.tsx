import { useEffect, useRef } from 'react';
import type { Program } from '../core/assembler';
import type { Machine } from '../core/machine';
import { hex } from '../format';

interface Props {
  program: Program | null;
  machine: Machine | null;
  breakpoints: Set<number>;
  onToggleBreakpoint(line: number): void;
  selected: number | null;
  onSelect(addr: number): void;
  onJumpToLine(line: number): void;
}

export function ExecuteView({ program, machine, breakpoints, onToggleBreakpoint, selected, onSelect, onJumpToLine }: Props) {
  const body = useRef<HTMLDivElement>(null);
  const pc = machine?.pc;
  const lastPc = machine?.lastEvent?.pc;

  // Keep the current instruction visible.
  useEffect(() => {
    const el = body.current?.querySelector('.x-row.current');
    el?.scrollIntoView({ block: 'nearest' });
  }, [pc]);

  if (!program) {
    return <div className="empty-state">Assemble the program to see its machine code.</div>;
  }

  const labelsAt = new Map<number, string[]>();
  for (const [name, addr] of program.symbols) {
    if (addr >= program.textBase && addr < program.textEnd) labelsAt.set(addr, [...(labelsAt.get(addr) ?? []), name]);
  }

  return (
    <div className="execute-view">
      <div className="x-row x-head">
        <span className="x-bp" />
        <span className="x-addr">Address</span>
        <span className="x-code">Machine code</span>
        <span className="x-basic">Basic</span>
        <span className="x-line">Line</span>
        <span className="x-src">Source</span>
      </div>
      <div className="x-body" ref={body}>
        {program.text.map((t) => {
          const isFirst = t.source !== '';
          const hasBp = breakpoints.has(t.line) && isFirst;
          const labels = labelsAt.get(t.addr);
          const word = machine ? machine.mem.readWord(t.addr) : t.word;
          const modified = word !== t.word;
          const cls = ['x-row', t.addr === pc ? 'current' : '', t.addr === lastPc ? 'last' : '', t.addr === selected ? 'selected' : ''].join(' ');
          return (
            <div key={t.addr}>
              {labels && (
                <div className="x-label">
                  {labels.map((l) => (
                    <span key={l}>{l}:</span>
                  ))}
                </div>
              )}
              <div className={cls} onClick={() => onSelect(t.addr)}>
                <span
                  className="x-bp"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleBreakpoint(t.line);
                  }}
                  title="Toggle breakpoint"
                >
                  {hasBp ? <i className="bp-dot" /> : <i className="bp-ghost" />}
                </span>
                <span className="x-addr">{hex(t.addr)}</span>
                <span className={`x-code ${modified ? 'modified' : ''}`} title={modified ? 'Modified at runtime (self-modifying code)' : undefined}>
                  {hex(word)}
                </span>
                <span className="x-basic">{t.basic}</span>
                <span
                  className="x-line"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToLine(t.line);
                  }}
                >
                  {t.line}
                </span>
                <span className="x-src">{t.source}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
