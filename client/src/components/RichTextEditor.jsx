import { useEffect, useRef, useState } from 'react';
import { LinkIcon } from './Icons.jsx';

function ToolButton({ label, title, active, onClick, children }) {
  return (
    <button
      type="button"
      className={`rte-btn ${active ? 'is-active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={Boolean(active)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children ?? label}
    </button>
  );
}

export default function RichTextEditor({
  value,
  onChange,
  placeholder = 'Add a description…',
}) {
  const editorRef = useRef(null);
  const [active, setActive] = useState({});
  const [isEmpty, setIsEmpty] = useState(!value);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && editor.innerHTML !== (value || '')) {
      editor.innerHTML = value || '';
    }
  }, [value]);

  const refreshActive = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (
      !editor ||
      !selection ||
      selection.rangeCount === 0 ||
      !editor.contains(selection.anchorNode)
    ) {
      return;
    }

    try {
      const block = String(
        document.queryCommandValue('formatBlock') || ''
      ).toLowerCase();
      setActive({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
        insertUnorderedList: document.queryCommandState('insertUnorderedList'),
        insertOrderedList: document.queryCommandState('insertOrderedList'),
        h2: block === 'h2' || block === 'heading 2',
      });
    } catch {
      /* command state is best-effort */
    }
  };

  useEffect(() => {
    document.addEventListener('selectionchange', refreshActive);
    return () => document.removeEventListener('selectionchange', refreshActive);
  }, []);

  const emit = () => {
    const editor = editorRef.current;
    if (!editor) return;
    setIsEmpty(!editor.textContent.trim() && !editor.querySelector('img'));
    onChange(editor.innerHTML);
  };

  const run = (command, argument) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    try {
      document.execCommand(command, false, argument);
    } catch {
      /* unsupported command */
    }
    emit();
    refreshActive();
  };

  const addLink = () => {
    const url = window.prompt('Enter a link URL', 'https://');
    if (url && url !== 'https://') run('createLink', url);
  };

  const clearFormatting = () => {
    run('removeFormat');
    run('formatBlock', '<p>');
  };

  return (
    <div className="rte">
      <div className="rte-toolbar" role="toolbar" aria-label="Text formatting">
        <ToolButton title="Bold" active={active.bold} onClick={() => run('bold')}>
          <strong>B</strong>
        </ToolButton>
        <ToolButton title="Italic" active={active.italic} onClick={() => run('italic')}>
          <em>I</em>
        </ToolButton>
        <ToolButton
          title="Underline"
          active={active.underline}
          onClick={() => run('underline')}
        >
          <span style={{ textDecoration: 'underline' }}>U</span>
        </ToolButton>
        <ToolButton
          title="Strikethrough"
          active={active.strikeThrough}
          onClick={() => run('strikeThrough')}
        >
          <span style={{ textDecoration: 'line-through' }}>S</span>
        </ToolButton>

        <span className="rte-sep" />

        <ToolButton title="Heading" active={active.h2} onClick={() => run('formatBlock', '<h2>')}>
          H2
        </ToolButton>
        <ToolButton title="Bulleted list" active={active.insertUnorderedList} onClick={() => run('insertUnorderedList')}>
          • List
        </ToolButton>
        <ToolButton title="Numbered list" active={active.insertOrderedList} onClick={() => run('insertOrderedList')}>
          1. List
        </ToolButton>
        <ToolButton title="Insert link" onClick={addLink}>
          <LinkIcon width={15} height={15} />
        </ToolButton>

        <span className="rte-sep" />

        <ToolButton title="Clear formatting" onClick={clearFormatting}>
          Clear
        </ToolButton>
      </div>

      <div
        ref={editorRef}
        className={`rte-body ${isEmpty ? 'is-empty' : ''}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Task description"
        data-placeholder={placeholder}
        onInput={emit}
        onKeyUp={refreshActive}
        onMouseUp={refreshActive}
        onBlur={emit}
      />
    </div>
  );
}
