
import { onSettled } from 'solid-js';
import { EditorView } from 'codemirror';
import { EditorState } from '@codemirror/state';
import './CodeEditor.css';

type Props = {
  initialState: EditorState;
  onReady: (view: EditorView) => void;
  onStateChange: (state: EditorState) => void;
};

export default function CodeEditor(props: Props) {
  let editorElement!: HTMLDivElement;

  onSettled(() => {
    const view = new EditorView({
      state: props.initialState,
      dispatchTransactions: (transactions, currentView) => {
        currentView.update(transactions);
        props.onStateChange(currentView.state);
      },
      parent: editorElement,
    });

    props.onReady(view);

    return () => view.destroy();
  });

  return <div class="code-editor" ref={editorElement} />;
}
