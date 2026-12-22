import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { LOCAL } from './useCollab';

interface Props {
  ytext: Y.Text;
  undo: Y.UndoManager;
  multiline?: boolean;
  readOnly?: boolean;
  className?: string;
  placeholder?: string;
  onFocus?: () => void;
  onBlur?: () => void;
}

/** Binds a Y.Text to an <input>/<textarea> with character-level merging and caret preservation. */
export function CollabText({ ytext, undo, multiline, readOnly, className, placeholder, onFocus, onBlur }: Props) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [value, setValue] = useState(() => ytext.toString());

  useEffect(() => {
    setValue(ytext.toString());
    const observer = (event: Y.YTextEvent, tr: Y.Transaction) => {
      const next = ytext.toString();
      const el = ref.current;
      if (tr.origin === LOCAL || !el || document.activeElement !== el) {
        setValue(next);
        return;
      }
      let start = el.selectionStart ?? 0;
      let end = el.selectionEnd ?? 0;
      let index = 0;
      for (const d of event.delta) {
        if (d.retain) index += d.retain;
        else if (typeof d.insert === 'string') {
          const len = d.insert.length;
          if (index < start) start += len;
          if (index < end) end += len;
          index += len;
        } else if (d.delete) {
          if (start > index) start = Math.max(index, start - d.delete);
          if (end > index) end = Math.max(index, end - d.delete);
        }
      }
      el.value = next;
      setValue(next);
      el.setSelectionRange(start, end);
    };
    ytext.observe(observer);
    return () => ytext.unobserve(observer);
  }, [ytext]);

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const next = e.target.value;
    const prev = ytext.toString();
    let start = 0;
    while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
    let endPrev = prev.length;
    let endNext = next.length;
    while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
      endPrev--;
      endNext--;
    }
    ytext.doc!.transact(() => {
      if (endPrev > start) ytext.delete(start, endPrev - start);
      if (endNext > start) ytext.insert(start, next.slice(start, endNext));
    }, LOCAL);
    setValue(next);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
    e.preventDefault();
    if (e.shiftKey) undo.redo();
    else undo.undo();
  };

  const common = {
    ref,
    value,
    onChange,
    onKeyDown,
    onFocus,
    onBlur,
    readOnly,
    placeholder,
    className: className ?? (multiline ? 'textarea' : 'input'),
  };
  return multiline ? <textarea {...common} rows={4} /> : <input {...common} />;
}
