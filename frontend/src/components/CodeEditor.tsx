
import { onSettled } from 'solid-js';
import { basicSetup, EditorView } from 'codemirror';
import './CodeEditor.css';

type Props = {
  initialDoc: string;
  onReady: (view: EditorView) => void;
};

export default function CodeEditor(props: Props) {
  let editorElement!: HTMLDivElement;

  onSettled(() => {
    const view = new EditorView({
      doc: props.initialDoc,
      extensions: [basicSetup],
      parent: editorElement,
    });

    props.onReady(view);

    return () => view.destroy();
  });

  return <div class="code-editor" ref={editorElement} />;
}
