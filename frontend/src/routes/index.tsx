
import { Title } from '@solidjs/meta';
import { createSignal, onSettled } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { EditorView } from 'codemirror';
import CodeEditor from '../components/CodeEditor';

type OpenedFile = {
  path: string;
  contents: string;
};

export default function Home() {
  const [openedFile, setOpenedFile] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  let editorView: EditorView | undefined;

  async function openFile() {
    setError(null);

    try {
      const file = await invoke<OpenedFile | null>('open_file');

      if (file !== null && editorView) {
        editorView.dispatch({
          changes: {
            from: 0,
            to: editorView.state.doc.length,
            insert: file.contents,
          },
        });

        setOpenedFile(file.path);
      }
    } catch (error) {
      setError(String(error));
    }
  }

  onSettled(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void listen('menu-open-file', () => {
      void openFile();
    }).then((stopListening) => {
      if (disposed) {
        stopListening();
      } else {
        unlisten = stopListening;
      }
    }).catch((error) => {
      setError(String(error));
    });

    return () => {
      disposed = true;
      unlisten?.();
    };
  });

  return (
    <main
      style={{
        'text-align': 'left',
        'max-width': '1200px',
        margin: '0 auto',
      }}
    >
      <Title>dot</Title>

      {error() && <p role="alert">{error()}</p>}

      {openedFile() && <p>{openedFile()}</p>}

      <CodeEditor
        initialDoc=""
        onReady={(view) => {
          editorView = view;
        }}
      />
    </main>
  );
}
