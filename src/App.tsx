import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConsoleView } from './components/ConsoleView';
import { Editor, type EditorApi } from './components/Editor';
import { EncodingView } from './components/EncodingView';
import { ExecuteView } from './components/ExecuteView';
import { HelpModal } from './components/HelpModal';
import { IconBack, IconBuild, IconHelp, IconPause, IconPlay, IconReset, IconStep, Logo } from './components/icons';
import { MemoryView } from './components/MemoryView';
import { PipelineView } from './components/PipelineView';
import { RegistersView } from './components/RegistersView';
import { EXAMPLES } from './examples';
import { hex, type NumFormat } from './format';
import { SPEEDS, useSimulator } from './useSimulator';

const STORE_KEY = 'rv-sim:v1';

interface Saved {
  source: string;
  format: NumFormat;
  speed: number;
  forwarding: boolean;
  breakpoints: number[];
}

function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

type CenterTab = 'execute' | 'pipeline' | 'memory';

export default function App() {
  const saved = useMemo(loadSaved, []);
  const sim = useSimulator();
  const editor = useRef<EditorApi>(null);

  const [source, setSource] = useState(saved.source ?? EXAMPLES[0].source);
  const [dirty, setDirty] = useState(true);
  const [breakpoints, setBreakpoints] = useState<Set<number>>(new Set(saved.breakpoints ?? []));
  const [format, setFormat] = useState<NumFormat>(saved.format ?? 'hex');
  const [speedIdx, setSpeedIdx] = useState(() => {
    const i = SPEEDS.findIndex((s) => s === (saved.speed === null ? Infinity : saved.speed));
    return i === -1 ? SPEEDS.length - 1 : i;
  });
  const [forwarding, setForwarding] = useState(saved.forwarding ?? true);
  const [tab, setTab] = useState<CenterTab>('execute');
  const [selected, setSelected] = useState<number | null>(null);
  const [help, setHelp] = useState(false);

  const { machine, program, status } = sim;
  const running = status === 'running';

  // keep simulator refs in sync with UI state
  sim.setBreakpoints(breakpoints);
  sim.setSpeed(SPEEDS[speedIdx]);
  useEffect(() => {
    if (machine && machine.pipeline.forwarding !== forwarding) {
      machine.pipeline.setForwarding(forwarding);
      sim.refresh();
    }
  }, [forwarding, machine, sim]);

  // persist
  useEffect(() => {
    const t = setTimeout(() => {
      const data: Saved = { source, format, speed: SPEEDS[speedIdx], forwarding, breakpoints: [...breakpoints] };
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
    }, 300);
    return () => clearTimeout(t);
  }, [source, format, speedIdx, forwarding, breakpoints]);

  const onChange = useCallback(
    (doc: string) => {
      setSource(doc);
      setDirty(true);
      sim.invalidate();
    },
    [sim],
  );

  const assemble = useCallback(() => {
    if (sim.assemble(source)) {
      setDirty(false);
      setSelected(null);
    }
  }, [sim, source]);

  const ensure = useCallback(() => {
    const d = dirty;
    if (d) setDirty(false);
    setSelected(null);
    return d;
  }, [dirty]);

  const run = useCallback(() => (running ? sim.pause() : sim.run(source, ensure())), [running, sim, source, ensure]);
  const step = useCallback(() => sim.step(source, ensure()), [sim, source, ensure]);

  const toggleBp = useCallback((line: number) => {
    setBreakpoints((prev) => {
      const next = new Set(prev);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
  }, []);

  const loadExample = (id: string) => {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    editor.current?.setDoc(ex.source);
    setBreakpoints(new Set());
    if (id === 'hazards') setTab('pipeline');
    // assemble immediately so the example is ready to step
    setSource(ex.source);
    if (sim.assemble(ex.source)) setDirty(false);
  };

  // Assemble once on first load so every view has something to show.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (sim.assemble(source)) setDirty(false);
  }, [sim, source]);

  // global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const modKey = e.metaKey || e.ctrlKey;
      const act = (fn: () => void) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      };
      if (modKey && e.key === 'Enter') act(run);
      else if (modKey && e.code === 'KeyB') act(assemble);
      else if (e.key === 'F5') act(run);
      else if (e.key === 'F10' && e.shiftKey) act(sim.stepBack);
      else if (e.key === 'F10') act(step);
      else if (e.altKey && e.code === 'Period') act(step);
      else if (e.altKey && e.code === 'Comma') act(sim.stepBack);
      else if (e.altKey && e.code === 'KeyR') act(sim.reset);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [run, step, assemble, sim]);

  const pc = machine?.pc ?? null;
  const execLine = useMemo(() => {
    if (!machine || dirty || status === 'unassembled') return null;
    const i = machine.program.addrToIndex.get(machine.pc);
    return i === undefined ? null : machine.program.text[i].line;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine, dirty, status, sim.version]);

  const encAddr = selected ?? (pc !== null && program?.addrToIndex.has(pc) ? pc : (program?.text[0]?.addr ?? null));
  const stats = machine?.pipeline.stats;
  const jump = (line: number) => editor.current?.focusLine(line);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Logo />
          <div>
            <h1>RISC-V Simulator</h1>
            <p>RV32IM · 5-stage pipeline</p>
          </div>
        </div>

        <div className="actions">
          <button className="btn" onClick={assemble} title="Assemble (Ctrl/⌘+B)">
            <IconBuild /> Assemble
          </button>
          <button className={`btn primary ${running ? 'running' : ''}`} onClick={run} title="Run / pause (Ctrl/⌘+Enter)">
            {running ? <IconPause /> : <IconPlay />} {running ? 'Pause' : 'Run'}
          </button>
          <button className="btn" onClick={step} title="Step (F10 / Alt+.)">
            <IconStep /> Step
          </button>
          <button className="btn" onClick={sim.stepBack} disabled={!machine?.canUndo} title="Step back (Shift+F10 / Alt+,)">
            <IconBack /> Back
          </button>
          <button className="btn" onClick={sim.reset} disabled={!machine} title="Reset (Alt+R)">
            <IconReset /> Reset
          </button>
          <label className="speed" title="Run speed">
            <span>Speed</span>
            <input type="range" min={0} max={SPEEDS.length - 1} value={speedIdx} onChange={(e) => setSpeedIdx(Number(e.target.value))} />
            <span className="speed-val">{SPEEDS[speedIdx] === Infinity ? 'Max' : `${SPEEDS[speedIdx]}/s`}</span>
          </label>
        </div>

        <div className="right">
          <select className="examples" value="" onChange={(e) => loadExample(e.target.value)} title="Load an example program">
            <option value="" disabled>
              Examples…
            </option>
            {EXAMPLES.map((e) => (
              <option key={e.id} value={e.id} title={e.description}>
                {e.title}
              </option>
            ))}
          </select>
          <button className="icon-btn" onClick={() => setHelp(true)} title="Reference & shortcuts">
            <IconHelp />
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="panel editor-panel">
          <header className="panel-head">
            <h2>Editor</h2>
            <span className={`status status-${dirty && status !== 'error' ? 'dirty' : status}`}>
              <i />
              {dirty && program && status !== 'error' ? 'Edited · reassemble' : sim.statusText}
            </span>
          </header>
          <div className="panel-body flush">
            <Editor
              initialDoc={source}
              onChange={onChange}
              breakpoints={breakpoints}
              onToggleBreakpoint={toggleBp}
              execLine={execLine}
              errors={sim.errors}
              apiRef={editor}
            />
          </div>
        </section>

        <section className="panel center-panel">
          <header className="panel-head">
            <div className="tabs">
              <button className={tab === 'execute' ? 'on' : ''} onClick={() => setTab('execute')}>
                Execute
              </button>
              <button className={tab === 'pipeline' ? 'on' : ''} onClick={() => setTab('pipeline')}>
                Pipeline
              </button>
              <button className={tab === 'memory' ? 'on' : ''} onClick={() => setTab('memory')}>
                Memory
              </button>
            </div>
          </header>
          <div className="panel-body flush">
            {tab === 'execute' && (
              <ExecuteView
                program={program}
                machine={machine}
                breakpoints={breakpoints}
                onToggleBreakpoint={toggleBp}
                selected={selected}
                onSelect={(a) => setSelected(a === selected ? null : a)}
                onJumpToLine={jump}
              />
            )}
            {tab === 'pipeline' && <PipelineView machine={machine} version={sim.version} forwarding={forwarding} onForwarding={setForwarding} />}
            {tab === 'memory' && <MemoryView machine={machine} version={sim.version} />}
          </div>
        </section>

        <RegistersView machine={machine} format={format} onFormat={setFormat} />

        <ConsoleView
          output={machine?.output ?? ''}
          log={sim.log}
          waitingInput={status === 'input'}
          onInput={sim.provideInput}
          onClearLog={sim.clearLog}
          onJumpToLine={jump}
        />
        <EncodingView machine={machine} addr={encAddr} isCurrent={selected === null} />
      </main>

      <footer className="statusbar">
        <span>
          PC <b>{pc !== null ? hex(pc) : '—'}</b>
        </span>
        <span>
          Line <b>{execLine ?? '—'}</b>
        </span>
        <span>
          Instructions <b>{machine?.instret ?? 0}</b>
        </span>
        <span>
          Cycles <b>{stats?.cycles ?? 0}</b>
        </span>
        <span>
          CPI <b>{stats?.instructions ? stats.cpi.toFixed(2) : '—'}</b>
        </span>
        <span className="grow" />
        <span className="muted">
          {program ? `${program.text.length} instr · ${program.data.length} B data · ${program.symbols.size} symbols` : 'Not assembled'}
        </span>
      </footer>

      {help && <HelpModal onClose={() => setHelp(false)} />}
    </div>
  );
}
