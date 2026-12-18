import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { assemble, type AsmMessage, type Program } from './core/assembler';
import { hex32 } from './core/encoding';
import { Machine, type StepResult } from './core/machine';

export type Status = 'unassembled' | 'ready' | 'running' | 'paused' | 'halted' | 'error' | 'input';

export interface LogEntry {
  id: number;
  kind: 'info' | 'success' | 'warn' | 'error';
  text: string;
  line?: number;
}

export const SPEEDS = [1, 2, 5, 10, 30, 100, 1000, Infinity] as const;

let logId = 0;

/**
 * Owns the assembled program and the Machine, and drives execution
 * (step / run loop on requestAnimationFrame / breakpoints / console input).
 * The Machine is mutable; `version` bumps whenever the UI should re-render.
 */
export function useSimulator() {
  const machineRef = useRef<Machine | null>(null);
  const [program, setProgram] = useState<Program | null>(null);
  const [status, setStatusState] = useState<Status>('unassembled');
  const [statusText, setStatusText] = useState('Not assembled');
  const [errors, setErrors] = useState<AsmMessage[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [version, bump] = useReducer((x: number) => x + 1, 0);

  const statusRef = useRef<Status>('unassembled');
  const breakpointsRef = useRef<Set<number>>(new Set());
  const speedRef = useRef<number>(Infinity);
  const rafRef = useRef(0);
  const resumeAfterInput = useRef(false);
  const loopState = useRef({ acc: 0, last: 0, first: true });

  const setStatus = useCallback((s: Status, text: string) => {
    statusRef.current = s;
    setStatusState(s);
    setStatusText(text);
  }, []);

  const addLog = useCallback((kind: LogEntry['kind'], text: string, line?: number) => {
    setLog((l) => [...l.slice(-199), { id: ++logId, kind, text, line }]);
  }, []);

  const stopLoop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  }, []);

  const lineOf = (m: Machine, pc: number) => {
    const i = m.program.addrToIndex.get(pc);
    return i === undefined ? null : m.program.text[i].line;
  };

  /** Interpret a non-ok step result. Returns true if execution should stop. */
  const handleResult = useCallback(
    (r: StepResult, m: Machine): boolean => {
      switch (r.kind) {
        case 'ok':
          return false;
        case 'halted':
          setStatus('halted', m.exitCode !== null && m.exitCode !== 0 ? `Exited (code ${m.exitCode})` : 'Finished');
          addLog('success', `${r.message} after ${m.instret} instructions.`);
          return true;
        case 'break':
          setStatus('paused', 'Paused at ebreak');
          addLog('info', `ebreak at ${hex32(r.event.pc)}`);
          return true;
        case 'input':
          setStatus('input', 'Waiting for input');
          return true;
        case 'error': {
          const line = lineOf(m, m.pc);
          setStatus('error', 'Runtime error');
          addLog('error', `Runtime error: ${r.message}`, line ?? undefined);
          return true;
        }
      }
    },
    [addLog, setStatus],
  );

  const doAssemble = useCallback(
    (source: string): Machine | null => {
      stopLoop();
      const res = assemble(source);
      res.warnings.forEach((w) => addLog('warn', `Line ${w.line}: ${w.message}`, w.line));
      if (!res.ok) {
        setErrors(res.errors);
        machineRef.current = null;
        setProgram(null);
        setStatus('error', `${res.errors.length} assembly error${res.errors.length > 1 ? 's' : ''}`);
        res.errors.forEach((e) => addLog('error', `Line ${e.line}: ${e.message}`, e.line));
        bump();
        return null;
      }
      setErrors([]);
      const m = new Machine(res.program);
      machineRef.current = m;
      setProgram(res.program);
      const p = res.program;
      addLog(
        'success',
        `Assembled ${p.text.length} instruction${p.text.length === 1 ? '' : 's'} (${p.text.length * 4} B .text, ${p.data.length} B .data). Entry ${hex32(p.entry)}.`,
      );
      setStatus('ready', 'Ready');
      bump();
      return m;
    },
    [addLog, setStatus, stopLoop],
  );

  const loop = useCallback(() => {
    const m = machineRef.current;
    if (!m || statusRef.current !== 'running') return;
    const speed = speedRef.current;
    const now = performance.now();
    const state = loopState.current;
    let budget: number;
    if (speed === Infinity) budget = Number.MAX_SAFE_INTEGER;
    else {
      state.acc += ((now - state.last) / 1000) * speed;
      budget = Math.floor(state.acc);
      state.acc -= budget;
    }
    state.last = now;
    const deadline = now + 14;
    let stop = false;
    for (let n = 0; n < budget; n++) {
      if ((n & 255) === 255 && performance.now() > deadline) break;
      const bpLine = lineOf(m, m.pc);
      if (!state.first && bpLine !== null && breakpointsRef.current.has(bpLine) && m.program.lineToAddrs.get(bpLine)?.[0] === m.pc) {
        setStatus('paused', `Breakpoint · line ${bpLine}`);
        stop = true;
        break;
      }
      state.first = false;
      const r = m.step();
      if (handleResult(r, m)) {
        if (r.kind === 'input') resumeAfterInput.current = true;
        stop = true;
        break;
      }
    }
    bump();
    if (!stop) rafRef.current = requestAnimationFrame(loop);
  }, [handleResult, setStatus]);

  const ensureMachine = useCallback(
    (source: string, dirty: boolean): Machine | null => {
      if (dirty || !machineRef.current) return doAssemble(source);
      return machineRef.current;
    },
    [doAssemble],
  );

  const run = useCallback(
    (source: string, dirty: boolean) => {
      const m = ensureMachine(source, dirty);
      if (!m) return;
      if (m.halted) {
        addLog('info', 'Program already finished. Press Reset to run again.');
        return;
      }
      if (statusRef.current === 'input') return;
      setStatus('running', 'Running');
      loopState.current = { acc: 1, last: performance.now(), first: true };
      stopLoop();
      rafRef.current = requestAnimationFrame(loop);
    },
    [addLog, ensureMachine, loop, setStatus, stopLoop],
  );

  const pause = useCallback(() => {
    if (statusRef.current !== 'running') return;
    stopLoop();
    const m = machineRef.current;
    setStatus('paused', m ? `Paused · line ${lineOf(m, m.pc) ?? '?'}` : 'Paused');
    bump();
  }, [setStatus, stopLoop]);

  const step = useCallback(
    (source: string, dirty: boolean) => {
      if (statusRef.current === 'running') pause();
      const m = ensureMachine(source, dirty);
      if (!m || statusRef.current === 'input') return;
      const r = m.step();
      if (!handleResult(r, m)) setStatus('paused', `Paused · line ${lineOf(m, m.pc) ?? '?'}`);
      resumeAfterInput.current = false;
      bump();
    },
    [ensureMachine, handleResult, pause, setStatus],
  );

  const stepBack = useCallback(() => {
    if (statusRef.current === 'running') pause();
    const m = machineRef.current;
    if (!m) return;
    if (!m.undo()) {
      addLog('info', 'Nothing to undo.');
      return;
    }
    setStatus('paused', `Paused · line ${lineOf(m, m.pc) ?? '?'}`);
    bump();
  }, [addLog, pause, setStatus]);

  const reset = useCallback(() => {
    stopLoop();
    const m = machineRef.current;
    if (!m) return;
    m.reset();
    setStatus('ready', 'Ready');
    bump();
  }, [setStatus, stopLoop]);

  const provideInput = useCallback(
    (text: string) => {
      const m = machineRef.current;
      if (!m) return;
      m.provideInput(text);
      const r = m.step();
      if (handleResult(r, m)) {
        bump();
        return;
      }
      if (resumeAfterInput.current) {
        resumeAfterInput.current = false;
        setStatus('running', 'Running');
        loopState.current = { acc: 1, last: performance.now(), first: true };
        rafRef.current = requestAnimationFrame(loop);
      } else setStatus('paused', `Paused · line ${lineOf(m, m.pc) ?? '?'}`);
      bump();
    },
    [handleResult, loop, setStatus],
  );

  const invalidate = useCallback(() => {
    // Source changed: keep the old machine visible but mark it stale.
    if (statusRef.current === 'running') pause();
  }, [pause]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);

  return {
    machine: machineRef.current,
    program,
    status,
    statusText,
    errors,
    log,
    clearLog: () => setLog([]),
    version,
    assemble: doAssemble,
    run,
    pause,
    step,
    stepBack,
    reset,
    provideInput,
    invalidate,
    refresh: bump,
    setBreakpoints: (s: Set<number>) => (breakpointsRef.current = s),
    setSpeed: (s: number) => (speedRef.current = s),
  };
}
