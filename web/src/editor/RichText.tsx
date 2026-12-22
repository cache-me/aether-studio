import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import * as Y from 'yjs';
import type { WebsocketProvider } from 'y-websocket';
import { Extension, type Editor, type Range } from '@tiptap/core';
import { EditorContent, ReactRenderer, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Suggestion, { type SuggestionProps, type SuggestionKeyDownProps } from '@tiptap/suggestion';

interface SlashItem {
  title: string;
  hint: string;
  icon: string;
  run: (editor: Editor, range: Range) => void;
}

const SLASH_ITEMS: SlashItem[] = [
  { title: 'Heading 1', hint: 'Large section title', icon: 'H1', run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 1 }).run() },
  { title: 'Heading 2', hint: 'Medium section title', icon: 'H2', run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 2 }).run() },
  { title: 'Heading 3', hint: 'Small section title', icon: 'H3', run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 3 }).run() },
  { title: 'Paragraph', hint: 'Plain body text', icon: '¶', run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { title: 'Bullet list', hint: 'Unordered list', icon: '•', run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { title: 'Numbered list', hint: 'Ordered list', icon: '1.', run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { title: 'Quote', hint: 'Pull quote / citation', icon: '“', run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { title: 'Code block', hint: 'Monospaced snippet', icon: '{}', run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { title: 'Divider', hint: 'Horizontal rule', icon: '—', run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

interface MenuHandle {
  onKeyDown: (e: KeyboardEvent) => boolean;
}

const SlashMenu = forwardRef<MenuHandle, SuggestionProps<SlashItem>>(function SlashMenu(props, ref) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [props.items]);
  const select = (i: number) => {
    const item = props.items[i];
    if (item) props.command(item);
  };
  useImperativeHandle(ref, () => ({
    onKeyDown: (e) => {
      if (e.key === 'ArrowDown') {
        setActive((a) => (a + 1) % Math.max(props.items.length, 1));
        return true;
      }
      if (e.key === 'ArrowUp') {
        setActive((a) => (a - 1 + props.items.length) % Math.max(props.items.length, 1));
        return true;
      }
      if (e.key === 'Enter') {
        select(active);
        return true;
      }
      return false;
    },
  }));
  if (!props.items.length) return null;
  return (
    <div className="slash-menu" style={{ position: 'static' }}>
      <div className="label" style={{ padding: '4px 8px 6px' }}>Insert block</div>
      {props.items.map((item, i) => (
        <div key={item.title} className={`slash-item ${i === active ? 'active' : ''}`} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); select(i); }}>
          <span className="ico">{item.icon}</span>
          <div>
            <div style={{ fontWeight: 500 }}>{item.title}</div>
            <div className="small muted" style={{ fontSize: 11 }}>{item.hint}</div>
          </div>
        </div>
      ))}
    </div>
  );
});

function place(el: HTMLElement, rect: (() => DOMRect | null) | null | undefined) {
  const r = rect?.();
  if (!r) return;
  el.style.position = 'fixed';
  el.style.zIndex = '150';
  el.style.left = `${r.left}px`;
  const below = r.bottom + 6;
  el.style.top = below + 360 > window.innerHeight ? `${Math.max(8, r.top - 366)}px` : `${below}px`;
}

const SlashCommand = Extension.create({
  name: 'slashCommand',
  addProseMirrorPlugins() {
    return [
      Suggestion<SlashItem>({
        editor: this.editor,
        char: '/',
        items: ({ query }) => SLASH_ITEMS.filter((i) => i.title.toLowerCase().includes(query.toLowerCase())),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let comp: ReactRenderer<MenuHandle, SuggestionProps<SlashItem>> | null = null;
          return {
            onStart: (props) => {
              comp = new ReactRenderer(SlashMenu, { props, editor: props.editor });
              document.body.appendChild(comp.element);
              place(comp.element as HTMLElement, props.clientRect);
            },
            onUpdate: (props) => {
              comp?.updateProps(props);
              if (comp) place(comp.element as HTMLElement, props.clientRect);
            },
            onKeyDown: (props: SuggestionKeyDownProps) => {
              if (props.event.key === 'Escape') {
                comp?.element.remove();
                return true;
              }
              return comp?.ref?.onKeyDown(props.event) ?? false;
            },
            onExit: () => {
              comp?.element.remove();
              comp?.destroy();
              comp = null;
            },
          };
        },
      }),
    ];
  },
});

interface Props {
  fragment: Y.XmlFragment;
  provider: WebsocketProvider;
  user: { name: string; color: string } | null;
  readOnly?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
}

export function RichText({ fragment, provider, user, readOnly, onFocus, onBlur }: Props) {
  const editor = useEditor(
    {
      editable: !readOnly,
      extensions: [
        StarterKit.configure({ history: false }),
        Link.configure({ openOnClick: false }),
        Placeholder.configure({ placeholder: 'Write something… type / for blocks' }),
        Collaboration.configure({ fragment }),
        ...(user ? [CollaborationCursor.configure({ provider, user })] : []),
        SlashCommand,
      ],
      onFocus: () => onFocus?.(),
      onBlur: () => onBlur?.(),
    },
    [fragment, provider],
  );

  if (!editor) return <div className="rte" style={{ minHeight: 220 }} />;

  const btn = (label: string, active: boolean, run: () => void, title?: string) => (
    <button type="button" title={title ?? label} className={active ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); run(); }}>
      {label}
    </button>
  );
  const c = () => editor.chain().focus();

  return (
    <div className="rte">
      {!readOnly && (
        <div className="rte-toolbar">
          {btn('B', editor.isActive('bold'), () => c().toggleBold().run(), 'Bold (⌘B)')}
          {btn('I', editor.isActive('italic'), () => c().toggleItalic().run(), 'Italic (⌘I)')}
          {btn('S', editor.isActive('strike'), () => c().toggleStrike().run(), 'Strikethrough')}
          {btn('<>', editor.isActive('code'), () => c().toggleCode().run(), 'Inline code')}
          <span style={{ width: 1, background: 'var(--line)', margin: '4px 4px' }} />
          {btn('H1', editor.isActive('heading', { level: 1 }), () => c().toggleHeading({ level: 1 }).run())}
          {btn('H2', editor.isActive('heading', { level: 2 }), () => c().toggleHeading({ level: 2 }).run())}
          {btn('H3', editor.isActive('heading', { level: 3 }), () => c().toggleHeading({ level: 3 }).run())}
          <span style={{ width: 1, background: 'var(--line)', margin: '4px 4px' }} />
          {btn('• List', editor.isActive('bulletList'), () => c().toggleBulletList().run())}
          {btn('1. List', editor.isActive('orderedList'), () => c().toggleOrderedList().run())}
          {btn('“ Quote', editor.isActive('blockquote'), () => c().toggleBlockquote().run())}
          {btn('{ } Code', editor.isActive('codeBlock'), () => c().toggleCodeBlock().run())}
          {btn('Link', editor.isActive('link'), () => {
            const prev = editor.getAttributes('link').href;
            const href = prompt('Link URL', prev ?? 'https://');
            if (href === null) return;
            if (!href) c().unsetLink().run();
            else c().extendMarkRange('link').setLink({ href }).run();
          })}
          <span style={{ flex: 1 }} />
          {btn('↶', false, () => c().undo().run(), 'Undo (⌘Z)')}
          {btn('↷', false, () => c().redo().run(), 'Redo (⌘⇧Z)')}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
