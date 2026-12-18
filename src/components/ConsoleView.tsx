import { useEffect, useRef, useState } from 'react';
import type { LogEntry } from '../useSimulator';

interface Props {
  output: string;
  log: LogEntry[];
  waitingInput: boolean;
  onInput(text: string): void;
  onClearLog(): void;
  onJumpToLine(line: number): void;
}

export function ConsoleView({ output, log, waitingInput, onInput, onClearLog, onJumpToLine }: Props) {
  const [tab, setTab] = useState<'output' | 'messages'>('output');
  const [value, setValue] = useState('');
  const outRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorCount = log.filter((l) => l.kind === 'error').length;
  const lastLog = log[log.length - 1];

  // Jump to Messages when an error arrives, and back to Output when input is needed.
  useEffect(() => {
    if (lastLog?.kind === 'error') setTab('messages');
  }, [lastLog]);
  useEffect(() => {
    if (waitingInput) {
      setTab('output');
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [waitingInput]);
  useEffect(() => {
    const el = outRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [output, log, tab, waitingInput]);

  return (
    <section className="panel console">
      <header className="panel-head">
        <div className="tabs small">
          <button className={tab === 'output' ? 'on' : ''} onClick={() => setTab('output')}>
            Console
          </button>
          <button className={tab === 'messages' ? 'on' : ''} onClick={() => setTab('messages')}>
            Messages {errorCount > 0 && <span className="badge">{errorCount}</span>}
          </button>
        </div>
        {tab === 'messages' && log.length > 0 && (
          <button className="ghost-btn" onClick={onClearLog}>
            Clear
          </button>
        )}
      </header>
      <div className="panel-body console-body" ref={outRef}>
        {tab === 'output' ? (
          <>
            {output ? <pre className="stdout">{output}</pre> : !waitingInput && <div className="muted">Program output appears here.</div>}
            {waitingInput && (
              <form
                className="stdin"
                onSubmit={(e) => {
                  e.preventDefault();
                  onInput(value);
                  setValue('');
                }}
              >
                <span className="prompt">›</span>
                <input ref={inputRef} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Program is waiting for input. Type and press Enter." spellCheck={false} />
              </form>
            )}
          </>
        ) : log.length === 0 ? (
          <div className="muted">Assembler and simulator messages appear here.</div>
        ) : (
          <ul className="log">
            {log.map((l) => (
              <li key={l.id} className={`log-${l.kind} ${l.line ? 'clickable' : ''}`} onClick={() => l.line && onJumpToLine(l.line)}>
                {l.text}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
