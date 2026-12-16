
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

type ProcessOutput = {
  pid: number;
  stream: 'stdout' | 'stderr';
  text: string;
};

type ProcessExited = {
  pid: number;
  success: boolean;
  exit_code: number | null;
  stopped: boolean;
};

type ProcessError = {
  pid: number;
  error: string;
};

export default function Home() {
  const [openedFile, setOpenedFile] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [processId, setProcessId] = createSignal<number | null>(null);
  const [output, setOutput] = createSignal<ProcessOutput[]>([]);
  const [processStatus, setProcessStatus] = createSignal<string | null>(null);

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

  async function startStreamingTest() {
    setError(null);
    setOutput([]);
    setProcessStatus(null);

    try {
      const pid = await invoke<number>('start_program', {
        program: '/bin/sh',
        args: [
          '-c',
          "printf 'Process started\\n'; sleep 10; printf 'Process finished\\n'",
        ],
      });

      setProcessId(pid);
      setProcessStatus(`Running (PID ${pid})`);
    } catch (error) {
      setError(String(error));
    }
  }

  async function stopProcess() {
    const pid = processId();

    if (pid === null) {
      return;
    }

    setError(null);

    try {
      await invoke('stop_program', { pid });
      setProcessStatus(`Stop requested (PID ${pid})`);
    } catch (error) {
      setError(String(error));
    }
  }

  onSettled(() => {
    let disposed = false;
    const unlistenFunctions: (() => void)[] = [];

    function registerListener<T>(
      eventName: string,
      callback: (payload: T) => void,
    ) {
      void listen<T>(eventName, (event) => {
        callback(event.payload);
      })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            unlistenFunctions.push(unlisten);
          }
        })
        .catch((error) => setError(String(error)));
    }

    registerListener<ProcessOutput>('process-output', (event) => {
      if (event.pid === processId() || processId() === null) {
        setOutput((previous) => [...previous, event]);
      }
    });

    registerListener<ProcessExited>('process-exited', (event) => {
      if (event.stopped) {
        setProcessStatus('Stopped by user');
      } else if (event.success) {
        setProcessStatus(`Finished successfully (exit code ${event.exit_code})`);
      } else {
        setProcessStatus(`Exited with failure (exit code ${event.exit_code})`);
      }

      setProcessId((current) => current === event.pid ? null : current);
    });

    registerListener<ProcessError>('process-error', (event) => {
      setError(`Process ${event.pid}: ${event.error}`);
    });

    registerListener<null>('menu-open-file', () => {
      void openFile();
    });

    registerListener<null>('menu-save-file', () => {
      void saveFile();
    });

    registerListener<null>('menu-save-file-as', () => {
      void saveFileAs();
    });

    return () => {
      disposed = true;

      for (const unlisten of unlistenFunctions) {
        unlisten();
      }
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
        <h2>Process runner test</h2>

        <button
          onClick={startStreamingTest}
          disabled={processId() !== null}
        >
          Start streaming process
        </button>

        <button
          onClick={stopProcess}
          disabled={processId() === null}
        >
          Stop process
        </button>

        {processStatus() && <p>{processStatus()}</p>}

        <pre>
          <code>
            {output().map((item) =>
              `[${item.stream}] ${item.text}`
            ).join('')}
          </code>
        </pre>
      </section>
    </main>
  );
}
