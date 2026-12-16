use std::process::Stdio;

use process_wrap::tokio::{CommandWrap, ProcessGroup};

#[cfg(windows)]
use process_wrap::tokio::JobObject;

#[derive(serde::Serialize)]
pub struct CommandOutput {
    pub stdout: String,
    pub stderr: String,
    pub success: bool,
    pub exit_code: Option<i32>,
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
