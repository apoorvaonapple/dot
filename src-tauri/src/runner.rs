use std::{collections::HashMap, process::Stdio, sync::Arc, time::Duration};

use process_wrap::tokio::{ChildWrapper, CommandWrap, ProcessGroup};
use tauri::{AppHandle, Emitter, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    sync::Mutex,
    task::JoinHandle,
    time::sleep,
};

#[cfg(windows)]
use process_wrap::tokio::JobObject;

#[derive(serde::Serialize)]
pub struct CommandOutput {
    pub stdout: String,
    pub stderr: String,
    pub success: bool,
    pub exit_code: Option<i32>,
}

#[derive(Clone, serde::Serialize)]
struct ProcessOutput {
    pid: u32,
    stream: String,
    text: String,
}

#[derive(Clone, serde::Serialize)]
struct ProcessExited {
    pid: u32,
    success: bool,
    exit_code: Option<i32>,
    stopped: bool,
}

#[derive(Clone, serde::Serialize)]
struct ProcessError {
    pid: u32,
    error: String,
}

struct ProcessEntry {
    child: Box<dyn ChildWrapper>,
    stdout_task: JoinHandle<()>,
    stderr_task: JoinHandle<()>,
    stop_requested: bool,
}

#[derive(Clone, Default)]
pub struct ProcessManager {
    processes: Arc<Mutex<HashMap<u32, ProcessEntry>>>,
}

async fn run_command(program: &str, args: &[String]) -> Result<CommandOutput, String> {
    let mut command = CommandWrap::with_new(program, |command| {
        command
            .args(args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
    });

    #[cfg(unix)]
    command.wrap(ProcessGroup::leader());

    #[cfg(windows)]
    command.wrap(JobObject);

    let child = command.spawn().map_err(|error| error.to_string())?;

    let output_future = child.wait_with_output();
    let output = Box::into_pin(output_future)
        .await
        .map_err(|error| error.to_string())?;

    Ok(CommandOutput {
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        success: output.status.success(),
        exit_code: output.status.code(),
    })
}

#[tauri::command]
pub async fn run_program(program: String, args: Vec<String>) -> Result<CommandOutput, String> {
    run_command(&program, &args).await
}

async fn forward_output<R>(reader: R, app: AppHandle, pid: u32, stream: &str)
where
    R: AsyncRead + Unpin + Send + 'static,
{
    let mut reader = BufReader::new(reader);
    let mut line = Vec::new();

    loop {
        line.clear();

        match reader.read_until(b'\n', &mut line).await {
            Ok(0) => break,
            Ok(_) => {
                let event = ProcessOutput {
                    pid,
                    stream: stream.to_string(),
                    text: String::from_utf8_lossy(&line).into_owned(),
                };

                let _ = app.emit("process-output", event);
            }
            Err(error) => {
                let _ = app.emit(
                    "process-error",
                    ProcessError {
                        pid,
                        error: error.to_string(),
                    },
                );
                break;
            }
        }
    }
}

async fn monitor_process(manager: ProcessManager, app: AppHandle, pid: u32) {
    loop {
        sleep(Duration::from_millis(100)).await;

        let result = {
            let mut processes = manager.processes.lock().await;

            let poll_result = match processes.get_mut(&pid) {
                Some(entry) => entry.child.try_wait(),
                None => return,
            };

            match poll_result {
                Ok(Some(status)) => processes.remove(&pid).map(|entry| {
                    (
                        Ok(status),
                        entry.stdout_task,
                        entry.stderr_task,
                        entry.stop_requested,
                    )
                }),
                Err(error) => processes.remove(&pid).map(|entry| {
                    (
                        Err(error.to_string()),
                        entry.stdout_task,
                        entry.stderr_task,
                        entry.stop_requested,
                    )
                }),
                Ok(None) => None,
            }
        };

        if let Some((status, stdout_task, stderr_task, stopped)) = result {
            let _ = stdout_task.await;
            let _ = stderr_task.await;

            match status {
                Ok(status) => {
                    let _ = app.emit(
                        "process-exited",
                        ProcessExited {
                            pid,
                            success: status.success(),
                            exit_code: status.code(),
                            stopped,
                        },
                    );
                }
                Err(error) => {
                    let _ = app.emit("process-error", ProcessError { pid, error });
                }
            }

            break;
        }
    }
}

#[tauri::command]
pub async fn start_program(
    app: AppHandle,
    manager: State<'_, ProcessManager>,
    program: String,
    args: Vec<String>,
) -> Result<u32, String> {
    let mut command = CommandWrap::with_new(program, |command| {
        command
            .args(args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
    });

    #[cfg(unix)]
    command.wrap(ProcessGroup::leader());

    #[cfg(windows)]
    command.wrap(JobObject);

    let mut child = command.spawn().map_err(|error| error.to_string())?;

    let pid = child
        .id()
        .ok_or_else(|| "Could not obtain process ID".to_string())?;

    let stdout = child
        .stdout()
        .take()
        .ok_or_else(|| "Could not capture process stdout".to_string())?;

    let stderr = child
        .stderr()
        .take()
        .ok_or_else(|| "Could not capture process stderr".to_string())?;

    let manager = manager.inner().clone();

    let stdout_task = tokio::spawn(forward_output(stdout, app.clone(), pid, "stdout"));

    let stderr_task = tokio::spawn(forward_output(stderr, app.clone(), pid, "stderr"));

    manager.processes.lock().await.insert(
        pid,
        ProcessEntry {
            child,
            stdout_task,
            stderr_task,
            stop_requested: false,
        },
    );

    tokio::spawn(monitor_process(manager, app, pid));

    Ok(pid)
}

#[tauri::command]
pub async fn stop_program(manager: State<'_, ProcessManager>, pid: u32) -> Result<(), String> {
    let mut processes = manager.processes.lock().await;

    let entry = processes
        .get_mut(&pid)
        .ok_or_else(|| format!("No running process with PID {pid}"))?;

    entry.stop_requested = true;

    if let Err(error) = Box::into_pin(entry.child.kill()).await {
        entry.stop_requested = false;
        return Err(error.to_string());
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn captures_stdout_and_stderr() {
        let args = vec![
            "-c".to_string(),
            "printf 'hello stdout'; printf 'hello stderr' >&2".to_string(),
        ];

        let output = tauri::async_runtime::block_on(run_command("/bin/sh", &args))
            .expect("command should run");

        assert_eq!(output.stdout, "hello stdout");
        assert_eq!(output.stderr, "hello stderr");
        assert!(output.success);
        assert_eq!(output.exit_code, Some(0));
    }

    #[cfg(unix)]
    #[test]
    fn captures_nonzero_exit_status() {
        let args = vec!["-c".to_string(), "printf 'failed'; exit 7".to_string()];

        let output = tauri::async_runtime::block_on(run_command("/bin/sh", &args))
            .expect("command should run");

        assert_eq!(output.stdout, "failed");
        assert!(!output.success);
        assert_eq!(output.exit_code, Some(7));
    }

    #[cfg(unix)]
    #[test]
    fn stopping_one_process_does_not_stop_another() {
        tauri::async_runtime::block_on(async {
            let mut first_command = CommandWrap::with_new("/bin/sleep", |command| {
                command.arg("30");
            });
            first_command.wrap(ProcessGroup::leader());

            let mut second_command = CommandWrap::with_new("/bin/sleep", |command| {
                command.arg("30");
            });
            second_command.wrap(ProcessGroup::leader());

            let mut first = first_command.spawn().expect("first process should start");

            let mut second = second_command.spawn().expect("second process should start");

            let first_pid = first.id().expect("first process should have a PID");
            let second_pid = second.id().expect("second process should have a PID");

            assert_ne!(first_pid, second_pid);

            Box::into_pin(first.kill())
                .await
                .expect("first process should stop");

            let first_status = loop {
                if let Some(status) = first
                    .try_wait()
                    .expect("first process status should be available")
                {
                    break status;
                }

                sleep(Duration::from_millis(10)).await;
            };

            assert!(!first_status.success());

            assert!(
                second
                    .try_wait()
                    .expect("second process status should be available")
                    .is_none(),
                "second process should still be running"
            );

            Box::into_pin(second.kill())
                .await
                .expect("second process should stop");
        });
    }
}
