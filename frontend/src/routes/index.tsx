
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

type CommandOutput = {
  stdout: string;
  stderr: string;
  success: boolean;
  exit_code: number | null;
};

export default function Home() {
  const [openedFile, setOpenedFile] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [commandOutput, setCommandOutput] = createSignal<CommandOutput | null>(null);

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

  async function saveFileAs() {
    const view = editorView;

    if (!view) {
      return;
    }

    setError(null);

    try {
      const path = await invoke<string | null>('save_file_as', {
        contents: view.state.doc.toString(),
      });

      if (path !== null) {
        setOpenedFile(path);
      }
    } catch (error) {
      setError(String(error));
    }
  }

  async function saveFile() {
    const path = openedFile();
    const view = editorView;

    if (!view) {
      return;
    }

    if (path === null) {
      await saveFileAs();
      return;
    }

    setError(null);

    try {
      await invoke('save_file', {
        path,
        contents: view.state.doc.toString(),
      });
    } catch (error) {
      setError(String(error));
    }
  }

  async function testRunner() {
    setError(null);
    setCommandOutput(null);

    try {
      const output = await invoke<CommandOutput>('run_program', {
        program: '/bin/echo',
        args: ['Hello from dot!'],
      });

      setCommandOutput(output);
    } catch (error) {
      setError(String(error));
    }
  }

  onSettled(() => {
    let disposed = false;
    let unlistenOpen: (() => void) | undefined;
    let unlistenSave: (() => void) | undefined;
    let unlistenSaveAs: (() => void) | undefined;

    void listen('menu-open-file', () => {
      void openFile();
    })
      .then((stopListening) => {
        if (disposed) {
          stopListening();
        } else {
          unlistenOpen = stopListening;
        }
      })
      .catch((error) => setError(String(error)));

    void listen('menu-save-file', () => {
      void saveFile();
    })
      .then((stopListening) => {
        if (disposed) {
          stopListening();
        } else {
          unlistenSave = stopListening;
        }
      })
      .catch((error) => setError(String(error)));

    void listen('menu-save-file-as', () => {
      void saveFileAs();
    })
      .then((stopListening) => {
        if (disposed) {
          stopListening();
        } else {
          unlistenSaveAs = stopListening;
        }
      })
      .catch((error) => setError(String(error)));

    return () => {
      disposed = true;
      unlistenOpen?.();
      unlistenSave?.();
      unlistenSaveAs?.();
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

      <section>
        <button onClick={testRunner}>Test process runner</button>

        {commandOutput() && (
          <pre>
            <code>{commandOutput()!.stdout}</code>
          </pre>
        )}
      </section>
    </main>
  );
}
