import { autocompletion, closeBrackets, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab, toggleComment } from '@codemirror/commands';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { EditorState, RangeSet, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  gutter,
  GutterMarker,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { ABI_NAMES, DIRECTIVES, INSTRUCTIONS, isRegisterName, PSEUDO_INSTRUCTIONS } from '../core/isa';

// --------------------------------------------------------------------------
// Language: syntax highlighting for RISC-V assembly

const PSEUDO_NAMES = PSEUDO_INSTRUCTIONS.map((p) => p.syntax.split(' ')[0]);
const MNEMONICS = new Set([...INSTRUCTIONS.map((i) => i.name), ...PSEUDO_NAMES]);

const riscvLanguage = StreamLanguage.define<{ sawOp: boolean }>({
  name: 'riscv',
  startState: () => ({ sawOp: false }),
  token(stream, state) {
    if (stream.sol()) state.sawOp = false;
    if (stream.eatSpace()) return null;
    const ch = stream.peek();
    if (ch === '#' || ch === ';' || stream.match('//', false)) {
      stream.skipToEnd();
      return 'comment';
    }
    if (ch === '"') {
      stream.next();
      while (!stream.eol()) {
        const c = stream.next();
        if (c === '\\') stream.next();
        else if (c === '"') break;
      }
      return 'string';
    }
    if (ch === "'" && stream.match(/^'(\\.|[^\\'])'/)) return 'string';
    if (!state.sawOp && stream.match(/^[A-Za-z_.$][\w.$]*\s*:/)) return 'labelName';
    if (stream.match(/^\.[A-Za-z_]\w*/)) {
      state.sawOp = true;
      return 'meta';
    }
    if (stream.match(/^%(hi|lo)/i)) return 'operator';
    if (stream.match(/^[-+]?(0x[0-9a-f_]+|0b[01_]+|\d+)\b/i)) return 'number';
    if (stream.match(/^[A-Za-z_$][\w.$]*/)) {
      const w = stream.current().toLowerCase();
      if (!state.sawOp) {
        state.sawOp = true;
        return MNEMONICS.has(w) ? 'keyword' : 'invalid';
      }
      return isRegisterName(w) ? 'atom' : 'variableName';
    }
    stream.next();
    return 'punctuation';
  },
  languageData: { commentTokens: { line: '#' } },
});

const highlight = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--syn-op)', fontWeight: '600' },
  { tag: t.atom, color: 'var(--syn-reg)' },
  { tag: t.number, color: 'var(--syn-num)' },
  { tag: t.string, color: 'var(--syn-str)' },
  { tag: t.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: t.labelName, color: 'var(--syn-label)', fontWeight: '600' },
  { tag: t.variableName, color: 'var(--syn-labelref)' },
  { tag: t.meta, color: 'var(--syn-dir)' },
  { tag: t.operator, color: 'var(--syn-dir)' },
  { tag: t.punctuation, color: 'var(--syn-punct)' },
  { tag: t.invalid, color: 'var(--danger)', textDecoration: 'underline wavy' },
]);

// --------------------------------------------------------------------------
// Autocomplete

function completions(ctx: CompletionContext): CompletionResult | null {
  const word = ctx.matchBefore(/[.\w]+/);
  if (!word || (word.from === word.to && !ctx.explicit)) return null;
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, word.from - line.from).replace(/^\s*[\w.$]+:\s*/, '');
  const atOp = before.trim() === '';
  if (atOp) {
    return {
      from: word.from,
      options: [
        ...INSTRUCTIONS.map((i) => ({ label: i.name, type: 'keyword', detail: i.syntax, info: i.desc })),
        ...PSEUDO_INSTRUCTIONS.map((p) => ({ label: p.syntax.split(' ')[0], type: 'function', detail: 'pseudo', info: `${p.syntax}  →  ${p.expansion}` })),
        ...DIRECTIVES.map((d) => ({ label: d.name.split(' ')[0], type: 'namespace', info: d.desc })),
      ],
      validFor: /^[.\w]*$/,
    };
  }
  const labels = new Set<string>();
  for (const m of ctx.state.doc.toString().matchAll(/^\s*([A-Za-z_.$][\w.$]*)\s*:/gm)) labels.add(m[1]);
  return {
    from: word.from,
    options: [
      ...ABI_NAMES.map((n, i) => ({ label: n, type: 'variable', detail: `x${i}` })),
      ...[...labels].map((l) => ({ label: l, type: 'constant', detail: 'label' })),
    ],
    validFor: /^[.\w]*$/,
  };
}

// --------------------------------------------------------------------------
// Breakpoint gutter + execution / error line decorations

const setBreakpoints = StateEffect.define<number[]>();
class BreakpointMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement('div');
    el.className = 'cm-bp-dot';
    return el;
  }
}
const bpMarker = new BreakpointMarker();
const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setBreakpoints)) {
        const doc = tr.state.doc;
        const ranges = e.value
          .filter((l) => l >= 1 && l <= doc.lines)
          .sort((a, b) => a - b)
          .map((l) => bpMarker.range(doc.line(l).from));
        set = RangeSet.of(ranges);
      }
    }
    return set;
  },
});

const setLineDecos = StateEffect.define<{ exec: number | null; errors: { line: number; message: string }[] }>();
const lineDecoField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decos, tr) {
    decos = decos.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setLineDecos)) {
        const doc = tr.state.doc;
        const items: { from: number; deco: Decoration }[] = [];
        const seen = new Set<number>();
        for (const err of e.value.errors) {
          if (err.line < 1 || err.line > doc.lines || seen.has(err.line)) continue;
          seen.add(err.line);
          items.push({ from: doc.line(err.line).from, deco: Decoration.line({ class: 'cm-error-line', attributes: { title: err.message } }) });
        }
        if (e.value.exec !== null && e.value.exec >= 1 && e.value.exec <= doc.lines)
          items.push({ from: doc.line(e.value.exec).from, deco: Decoration.line({ class: 'cm-exec-line' }) });
        items.sort((a, b) => a.from - b.from);
        decos = Decoration.set(items.map((i) => i.deco.range(i.from)), true);
      }
    }
    return decos;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const theme = EditorView.theme(
  {
    '&': { height: '100%', fontSize: '13px', backgroundColor: 'transparent', color: 'var(--text)' },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' },
    '.cm-content': { caretColor: 'var(--accent)', padding: '8px 0' },
    '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
    '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted-2)', border: 'none' },
    '.cm-activeLine': { backgroundColor: 'rgba(255,255,255,0.025)' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
    '&.cm-focused': { outline: 'none' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'rgba(94,234,212,0.18) !important' },
    '.cm-tooltip': { background: 'var(--panel-2)', border: '1px solid var(--border)', color: 'var(--text)' },
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': { background: 'var(--accent-dim)', color: 'var(--text)' },
    '.cm-completionDetail': { color: 'var(--muted)', fontStyle: 'normal', marginLeft: '8px' },
  },
  { dark: true },
);

// --------------------------------------------------------------------------

export interface EditorApi {
  setDoc(text: string): void;
  focusLine(line: number): void;
}

interface Props {
  initialDoc: string;
  onChange(doc: string): void;
  breakpoints: Set<number>;
  onToggleBreakpoint(line: number): void;
  execLine: number | null;
  errors: { line: number; message: string }[];
  apiRef: Ref<EditorApi>;
}

export function Editor({ initialDoc, onChange, breakpoints, onToggleBreakpoint, execLine, errors, apiRef }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, onToggleBreakpoint });
  cb.current = { onChange, onToggleBreakpoint };

  useEffect(() => {
    const extensions: Extension[] = [
      breakpointField,
      gutter({
        class: 'cm-bp-gutter',
        markers: (v) => v.state.field(breakpointField),
        initialSpacer: () => bpMarker,
        domEventHandlers: {
          mousedown(v, block) {
            cb.current.onToggleBreakpoint(v.state.doc.lineAt(block.from).number);
            return true;
          },
        },
      }),
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      drawSelection(),
      history(),
      closeBrackets(),
      riscvLanguage,
      syntaxHighlighting(highlight),
      autocompletion({ override: [completions], icons: false }),
      lineDecoField,
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab, { key: 'Mod-/', run: toggleComment }]),
      theme,
      EditorView.updateListener.of((u) => {
        if (u.docChanged) cb.current.onChange(u.state.doc.toString());
      }),
    ];
    view.current = new EditorView({ state: EditorState.create({ doc: initialDoc, extensions }), parent: host.current! });
    return () => view.current?.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(apiRef, () => ({
    setDoc(text) {
      const v = view.current!;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
    },
    focusLine(line) {
      const v = view.current!;
      if (line < 1 || line > v.state.doc.lines) return;
      const pos = v.state.doc.line(line).from;
      v.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
      v.focus();
    },
  }));

  useEffect(() => {
    view.current?.dispatch({ effects: setBreakpoints.of([...breakpoints]) });
  }, [breakpoints]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const effects: StateEffect<unknown>[] = [setLineDecos.of({ exec: execLine, errors })];
    if (execLine !== null && execLine >= 1 && execLine <= v.state.doc.lines)
      effects.push(EditorView.scrollIntoView(v.state.doc.line(execLine).from, { y: 'nearest', yMargin: 48 }));
    v.dispatch({ effects });
  }, [execLine, errors]);

  return <div className="editor-host" ref={host} />;
}
