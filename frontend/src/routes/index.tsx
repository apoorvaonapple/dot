
import { Title } from '@solidjs/meta';
import { For, createSignal, onSettled } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { confirm } from '@tauri-apps/plugin-dialog';
import type { EditorView } from 'codemirror';
import CodeEditor from '../components/CodeEditor';
import {
  createDocument,
  getDocumentName,
  isTabDirty,
  type DocumentTab,
} from '../document';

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
  const [documents, setDocuments] = createSignal<DocumentTab[]>([
    createDocument(1),
  ]);
  const [activeDocumentId, setActiveDocumentId] = createSignal<number | null>(1);
  const [error, setError] = createSignal<string | null>(null);
  const [processId, setProcessId] = createSignal<number | null>(null);
  const [output, setOutput] = createSignal<ProcessOutput[]>([]);
  const [processStatus, setProcessStatus] = createSignal<string | null>(null);

  let nextDocumentId = 2;
  let editorView: EditorView | undefined;

  const closingDocumentIds = new Set<number>();

  const activeDocument = () =>
    documents().find(
      (document) => document.id === activeDocumentId(),
    );

  function saveActiveViewState(): DocumentTab[] {
    const currentDocuments = documents();
    const activeId = activeDocumentId();
    const view = editorView;

    if (!view || activeId === null) {
      return currentDocuments;
    }

    const updatedDocuments = currentDocuments.map((document) =>
      document.id === activeId
        ? {
            ...document,
            state: view.state,
            scrollTop: view.scrollDOM.scrollTop,
          }
        : document,
    );

    setDocuments(updatedDocuments);

    return updatedDocuments;
  }

  function restoreDocument(document: DocumentTab) {
    const view = editorView;

    if (!view) {
      return;
    }

    view.setState(document.state);
    view.scrollDOM.scrollTop = document.scrollTop;
    view.focus();
  }

  function activateDocument(id: number) {
    if (id === activeDocumentId()) {
      return;
    }

    const updatedDocuments = saveActiveViewState();
    const document = updatedDocuments.find((item) => item.id === id);

    if (!document || !editorView) {
      return;
    }

    setActiveDocumentId(id);
    restoreDocument(document);
  }

  function createNewDocument() {
    const updatedDocuments = saveActiveViewState();
    const document = createDocument(nextDocumentId++);

    setDocuments([...updatedDocuments, document]);
    setActiveDocumentId(document.id);

    restoreDocument(document);
  }

  async function closeDocument(id: number) {
    if (closingDocumentIds.has(id)) {
      return;
    }

    const document = documents().find((item) => item.id === id);

    if (!document) {
      return;
    }

    closingDocumentIds.add(id);

    try {
      const isActive = id === activeDocumentId();
      const view = editorView;

      const documentToCheck =
        isActive && view
          ? {
              ...document,
              state: view.state,
              scrollTop: view.scrollDOM.scrollTop,
            }
          : document;

      if (isTabDirty(documentToCheck)) {
        const shouldDiscard = await confirm(
          `Discard unsaved changes in ${getDocumentName(documentToCheck.path)}?`,
          {
            title: 'Unsaved changes',
            kind: 'warning',
            okLabel: 'Discard',
            cancelLabel: 'Keep editing',
          },
        );

        if (!shouldDiscard) {
          return;
        }
      }

      const currentDocuments = documents();
      const closingIndex = currentDocuments.findIndex(
        (item) => item.id === id,
      );

      if (closingIndex === -1) {
        return;
      }

      const remainingDocuments = currentDocuments.filter(
        (item) => item.id !== id,
      );

      setDocuments(remainingDocuments);

      if (id !== activeDocumentId()) {
        return;
      }

      if (remainingDocuments.length === 0) {
        setActiveDocumentId(null);

        if (view) {
          view.setState(createDocument(-1).state);
          view.focus();
        }

        return;
      }

      const nextIndex = Math.min(
        closingIndex,
        remainingDocuments.length - 1,
      );

      const nextDocument = remainingDocuments[nextIndex];

      setActiveDocumentId(nextDocument.id);
      restoreDocument(nextDocument);
    } catch (error) {
      setError(String(error));
    } finally {
      closingDocumentIds.delete(id);
    }
  }

  async function openFile() {
    setError(null);

    try {
      const file = await invoke<OpenedFile | null>('open_file');

      if (file === null || !editorView) {
        return;
      }

      const existingDocument = documents().find(
        (document) => document.path === file.path,
      );

      if (existingDocument) {
        activateDocument(existingDocument.id);
        return;
      }

      const updatedDocuments = saveActiveViewState();

      const document = createDocument(
        nextDocumentId++,
        file.contents,
        file.path,
      );

      setDocuments([...updatedDocuments, document]);
      setActiveDocumentId(document.id);

      restoreDocument(document);
    } catch (error) {
      setError(String(error));
    }
  }

  async function saveFileAs() {
    const document = activeDocument();
    const view = editorView;

    if (!document || !view) {
      return;
    }

    setError(null);

    const state = view.state;
    const contents = state.doc.toString();

    try {
      const path = await invoke<string | null>('save_file_as', {
        contents,
      });

      if (path !== null) {
        const existingDocument = documents().find(
          (item) => item.id !== document.id && item.path === path,
        );

        if (existingDocument) {
          setError('That file is already open in another tab.');
          return;
        }

        setDocuments((previous) =>
          previous.map((item) =>
            item.id === document.id
              ? {
                  ...item,
                  path,
                  savedContents: contents,
                  state,
                }
              : item,
          ),
        );
      }
    } catch (error) {
      setError(String(error));
    }
  }

  async function saveFile() {
    const document = activeDocument();
    const view = editorView;

    if (!document || !view) {
      return;
    }

    if (document.path === null) {
      await saveFileAs();
      return;
    }

    setError(null);

    const state = view.state;
    const contents = state.doc.toString();
    const path = document.path;

    try {
      await invoke('save_file', {
        path,
        contents,
      });

      setDocuments((previous) =>
        previous.map((item) =>
          item.id === document.id
            ? {
                ...item,
                savedContents: contents,
                state,
              }
            : item,
        ),
      );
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

      <div class="tab-bar">
        <For each={documents()}>
          {(document) => (
            <div
              class={['tab', { active: document.id === activeDocumentId() }]}
            >
              <button
                class="tab-select"
                onClick={() => activateDocument(document.id)}
              >
                {getDocumentName(document.path)}
                {isTabDirty(document) && (
                  <span aria-label="Unsaved changes"> •</span>
                )}
              </button>

              <button
                class="tab-close"
                aria-label={`Close ${getDocumentName(document.path)}`}
                onClick={() => void closeDocument(document.id)}
              >
                ×
              </button>
            </div>
          )}
        </For>

        <button
          class="new-tab"
          onClick={createNewDocument}
          aria-label="New document"
        >
          +
        </button>
      </div>

      <CodeEditor
        initialState={createDocument(-1).state}
        onReady={(view) => {
          editorView = view;

          const document = activeDocument();

          if (document) {
            restoreDocument(document);
          }
        }}
        onStateChange={(state) => {
          const activeId = activeDocumentId();

          if (activeId === null) {
            return;
          }

          setDocuments((previous) =>
            previous.map((document) =>
              document.id === activeId
                ? { ...document, state }
                : document,
            ),
          );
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
