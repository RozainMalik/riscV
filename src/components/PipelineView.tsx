import { useEffect, useRef, useState } from 'react';
import { ABI_NAMES } from '../core/isa';
import type { Machine } from '../core/machine';
import { STAGES, type PipeRow, type Stage, type StageSlot } from '../core/pipeline';
import { hex } from '../format';

interface Props {
  machine: Machine | null;
  version: number;
  forwarding: boolean;
  onForwarding(on: boolean): void;
}

const STAGE_NAMES: Record<Stage, string> = {
  IF: 'fetch',
  ID: 'decode',
  EX: 'execute',
  MEM: 'memory',
  WB: 'write-back',
};

export function PipelineView({ machine, forwarding, onForwarding }: Props) {
  const [pinned, setPinned] = useState<number | null>(null);
  const timingRef = useRef<HTMLDivElement>(null);
  const p = machine?.pipeline;

  // Keep the anchor (latest fetched) row of the timing chart in view.
  useEffect(() => {
    const el = timingRef.current?.querySelector('tr.anchor');
    const box = timingRef.current;
    if (!el || !box) return;
    const r = (el as HTMLElement).offsetTop;
    if (r + 60 > box.scrollTop + box.clientHeight || r < box.scrollTop + 30) box.scrollTop = r - box.clientHeight + 90;
    box.scrollLeft = box.scrollWidth;
  });
  const rows = p?.rows ?? [];
  const stats = p?.stats;
  const last = rows[rows.length - 1];
  const maxCycle = stats?.cycles ?? 0;

  if (!p || !last) {
    return (
      <div className="pipeline-view">
        <PipelineHeader stats={stats} forwarding={forwarding} onForwarding={onForwarding} />
        <div className="empty-state">
          Step through a program to see it flow through the 5-stage pipeline.
          <br />
          <span className="muted">Tip: load the “Pipeline hazards demo” example.</span>
        </div>
      </div>
    );
  }

  const follow = pinned === null || pinned > maxCycle;
  const cycle = follow ? last.IF : Math.max(1, pinned!);
  const snap = p.snapshot(cycle);
  const anchor = p.indexAtCycle(cycle);
  const windowRows = rows.slice(Math.max(0, anchor - 13), Math.min(rows.length, anchor + 3));

  let c0 = Infinity;
  let c1 = 0;
  for (const r of windowRows) {
    c0 = Math.min(c0, r.IF);
    c1 = Math.max(c1, r.WB);
    for (const f of r.flushed) c1 = Math.max(c1, f.squashed + 1);
  }
  c1 = Math.max(c1, cycle);
  const cycles = Array.from({ length: c1 - c0 + 1 }, (_, i) => c0 + i);

  return (
    <div className="pipeline-view">
      <PipelineHeader stats={stats} forwarding={forwarding} onForwarding={onForwarding} />

      <div className="cycle-bar">
        <button onClick={() => setPinned(Math.max(1, cycle - 1))} disabled={cycle <= 1} title="Previous cycle">◀</button>
        <span className="cycle-label">
          Cycle <b>{cycle}</b>
        </span>
        <button onClick={() => setPinned(Math.min(maxCycle, cycle + 1))} disabled={cycle >= maxCycle} title="Next cycle">▶</button>
        <input type="range" min={1} max={Math.max(1, maxCycle)} value={cycle} onChange={(e) => setPinned(Number(e.target.value))} />
        <button className={follow ? 'on' : ''} onClick={() => setPinned(null)} title="Track the most recently fetched instruction">
          Follow
        </button>
      </div>

      <Datapath snap={snap} cycle={cycle} />
      <CycleNotes snap={snap} cycle={cycle} />

      <div className="timing" ref={timingRef}>
        <table>
          <thead>
            <tr>
              <th className="t-instr">Instruction</th>
              {cycles.map((c) => (
                <th key={c} className={c === cycle ? 'sel' : ''} onClick={() => setPinned(c)}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {windowRows.map((r) => (
              <TimingRows key={r.seq} row={r} cycles={cycles} selected={cycle} anchor={r === rows[anchor]} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="legend">
        {STAGES.map((s) => (
          <span key={s}>
            <i className={`sw st-${s}`} /> {s}
          </span>
        ))}
        <span><i className="sw st-stall" /> stall</span>
        <span><i className="sw st-flush" /> flushed</span>
        <span><i className="sw st-fwd" /> forwarded operand</span>
      </div>
    </div>
  );
}

function PipelineHeader({ stats, forwarding, onForwarding }: { stats?: Machine['pipeline']['stats']; forwarding: boolean; onForwarding(b: boolean): void }) {
  return (
    <div className="pipe-head">
      <div className="stats">
        <Stat label="Instructions" value={stats?.instructions ?? 0} />
        <Stat label="Cycles" value={stats?.cycles ?? 0} />
        <Stat label="CPI" value={stats && stats.instructions ? stats.cpi.toFixed(2) : '—'} accent />
        <Stat label="Stalls" value={stats?.stalls ?? 0} />
        <Stat label="Flushed" value={stats?.flushes ?? 0} />
      </div>
      <label className="switch" title="Forward results from EX/MEM and MEM/WB back to EX instead of waiting for write-back">
        <input type="checkbox" checked={forwarding} onChange={(e) => onForwarding(e.target.checked)} />
        <span className="track" />
        Forwarding
      </label>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number | string; accent?: boolean }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}

function TimingRows({ row, cycles, selected, anchor }: { row: PipeRow; cycles: number[]; selected: number; anchor: boolean }) {
  const cell = (c: number) => {
    let label = '';
    let cls = '';
    let title = '';
    if (c >= row.IF && c < row.ID) {
      label = c === row.IF ? 'IF' : '';
      cls = c === row.IF ? 'st-IF' : 'st-IF stall';
    } else if (c >= row.ID && c < row.EX) {
      label = c === row.ID ? 'ID' : '';
      cls = c === row.ID ? 'st-ID' : 'st-ID stall';
      if (c > row.ID) title = row.stallReason ?? 'stall';
    } else if (c === row.EX) {
      label = 'EX';
      cls = 'st-EX' + (row.forwards.length ? ' fwd' : '');
      title = row.forwards.map((f) => `${ABI_NAMES[f.reg]} forwarded from ${f.from}`).join('\n');
    } else if (c === row.MEM) {
      label = 'MEM';
      cls = 'st-MEM';
    } else if (c === row.WB) {
      label = 'WB';
      cls = 'st-WB';
    }
    return (
      <td key={c} className={`${cls} ${c === selected ? 'sel' : ''}`} title={title || undefined}>
        {label}
      </td>
    );
  };

  return (
    <>
      <tr className={`${row.taken ? 'taken' : ''} ${anchor ? 'anchor' : ''}`}>
        <td className="t-instr">
          <span className="t-pc">{hex(row.pc).slice(-4)}</span> {row.text}
          {row.stalls > 0 && <span className="t-tag stall-tag" title={row.stallReason ?? ''}>+{row.stalls} stall</span>}
          {row.taken && <span className="t-tag taken-tag">taken</span>}
        </td>
        {cycles.map(cell)}
      </tr>
      {row.flushed.map((f) => (
        <tr key={f.pc} className="ghost">
          <td className="t-instr">
            <span className="t-pc">{hex(f.pc).slice(-4)}</span> {f.text}
            <span className="t-tag flush-tag">flushed</span>
          </td>
          {cycles.map((c) => {
            let label = '';
            let cls = '';
            const idStart = f.ID ?? Infinity;
            if (c >= f.IF && c < idStart && c <= f.squashed) {
              label = c === f.IF ? 'IF' : '';
              cls = 'st-flush';
            } else if (c >= idStart && c <= f.squashed) {
              label = 'ID';
              cls = 'st-flush';
            } else if (c === f.squashed + 1) {
              label = '✕';
              cls = 'squash';
            }
            return (
              <td key={c} className={`${cls} ${c === selected ? 'sel' : ''}`}>
                {label}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Datapath snapshot (SVG)

const BOX_W = 142;
const GAP = 30;
const X0 = 14;
const BOX_Y = 46;
const BOX_H = 78;
const boxX = (i: number) => X0 + i * (BOX_W + GAP);
const regX = (i: number) => boxX(i) + BOX_W + GAP / 2 - 5; // pipeline register after stage i

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function Datapath({ snap, cycle }: { snap: Record<Stage, StageSlot>; cycle: number }) {
  const ex = snap.EX.row;
  const idRow = snap.ID.row;
  const stalled = !!idRow && cycle > idRow.ID && cycle < idRow.EX;
  const flushing = !!ex?.taken;
  const fwds = ex?.forwards ?? [];
  const width = X0 * 2 + 5 * BOX_W + 4 * GAP;

  return (
    <svg className="datapath" viewBox={`0 0 ${width} 196`} role="img" aria-label={`Pipeline state at cycle ${cycle}`}>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--fwd)" />
        </marker>
        <marker id="flow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--muted-2)" />
        </marker>
      </defs>

      {/* pipeline registers */}
      {['IF/ID', 'ID/EX', 'EX/MEM', 'MEM/WB'].map((name, i) => (
        <g key={name}>
          <rect x={regX(i)} y={BOX_Y - 10} width={10} height={BOX_H + 20} rx={2} className="preg" />
          <text x={regX(i) + 5} y={BOX_Y - 16} className="preg-label" textAnchor="middle">
            {name}
          </text>
          <line x1={boxX(i) + BOX_W} y1={BOX_Y + BOX_H / 2} x2={boxX(i + 1) - 2} y2={BOX_Y + BOX_H / 2} className="flow" markerEnd="url(#flow)" />
        </g>
      ))}

      {STAGES.map((s, i) => {
        const slot = snap[s];
        const x = boxX(i);
        const isStalledHere = stalled && (s === 'ID' || s === 'IF');
        return (
          <g key={s} className={`stage-box kind-${slot.kind} ${isStalledHere ? 'stalled' : ''}`}>
            <rect x={x} y={BOX_Y} width={BOX_W} height={BOX_H} rx={10} className={`box st-${s}`} />
            <text x={x + 12} y={BOX_Y + 20} className={`stage-name c-${s}`}>
              {s}
            </text>
            <text x={x + BOX_W - 10} y={BOX_Y + 20} className="stage-sub" textAnchor="end">
              {STAGE_NAMES[s]}
            </text>
            <text x={x + BOX_W / 2} y={BOX_Y + 47} className="stage-instr" textAnchor="middle">
              {slot.kind === 'empty' ? '—' : slot.kind === 'bubble' ? 'bubble (nop)' : truncate(slot.text, 17)}
            </text>
            {slot.pc !== null && (
              <text x={x + BOX_W / 2} y={BOX_Y + 65} className="stage-pc" textAnchor="middle">
                {hex(slot.pc)}
              </text>
            )}
            {isStalledHere && (
              <g>
                <rect x={x + BOX_W / 2 - 26} y={BOX_Y - 9} width={52} height={17} rx={8} className="badge-stall" />
                <text x={x + BOX_W / 2} y={BOX_Y + 3} className="badge-text" textAnchor="middle">
                  STALL
                </text>
              </g>
            )}
            {slot.kind === 'flushed' && (
              <g>
                <rect x={x + BOX_W / 2 - 26} y={BOX_Y - 9} width={52} height={17} rx={8} className="badge-flush" />
                <text x={x + BOX_W / 2} y={BOX_Y + 3} className="badge-text" textAnchor="middle">
                  FLUSH
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* forwarding paths back into EX */}
      {fwds.map((f, k) => {
        const fromReg = f.from === 'EX/MEM' ? 2 : 3;
        const sx = regX(fromReg) + 5;
        const ex0 = boxX(2) + BOX_W / 2 + (k - (fwds.length - 1) / 2) * 30;
        const y = BOX_Y + BOX_H + 26 + (f.from === 'MEM/WB' ? 26 : 0);
        return (
          <g key={k} className="fwd-path">
            <path d={`M ${sx} ${BOX_Y + BOX_H + 10} V ${y} H ${ex0} V ${BOX_Y + BOX_H + 3}`} markerEnd="url(#arrow)" />
            <text x={(sx + ex0) / 2} y={y - 5} textAnchor="middle">
              {ABI_NAMES[f.reg]} ← {f.from}
            </text>
          </g>
        );
      })}

      {flushing && (
        <text x={boxX(1)} y={BOX_Y + BOX_H + 34} className="flush-note">
          ⟲ branch taken in EX → flush IF &amp; ID, redirect PC
        </text>
      )}
    </svg>
  );
}

function CycleNotes({ snap, cycle }: { snap: Record<Stage, StageSlot>; cycle: number }) {
  const notes: { kind: string; text: string }[] = [];
  const ex = snap.EX.row;
  const idRow = snap.ID.row;
  if (idRow && cycle > idRow.ID && cycle < idRow.EX)
    notes.push({ kind: 'stall', text: `Stall: ${idRow.text} waits in ID (${idRow.stallReason ?? 'hazard'}); a bubble is inserted into EX.` });
  for (const f of ex?.forwards ?? [])
    notes.push({ kind: 'fwd', text: `Forwarding: ${ABI_NAMES[f.reg]} for ${ex!.text} comes from the ${f.from} pipeline register.` });
  if (ex?.taken) notes.push({ kind: 'flush', text: `Control hazard: ${ex.text} is taken, so the 2 wrong-path instructions are flushed (predict-not-taken).` });
  const wb = snap.WB.row;
  if (wb && wb.rd !== 0 && !wb.text.startsWith('ecall')) notes.push({ kind: 'wb', text: `Write-back: ${wb.text} writes ${ABI_NAMES[wb.rd]} (first half of cycle; ID reads it in the second half).` });
  if (!notes.length) return <div className="cycle-notes muted">No hazards this cycle.</div>;
  return (
    <ul className="cycle-notes">
      {notes.map((n, i) => (
        <li key={i} className={`note-${n.kind}`}>
          {n.text}
        </li>
      ))}
    </ul>
  );
}
