# Requirements Document

## Introduction

This document covers a comprehensive feature expansion for the Ollama Agent Electron desktop app. The app currently provides SSH terminal sessions with AI investigation mode, a chat view (Ollama LLM), a brain/memory view, and a code editor view. The expansion adds 14 new capabilities across SSH/server management, AI investigation, code tooling, chat/brain enhancements, and workspace organization — all built pragmatically on top of existing IPC patterns, the ssh2 library, and the Ollama AI infrastructure.

---

## Glossary

- **App**: The Ollama Agent Electron desktop application.
- **SSHManager**: The main-process class (`src/ssh/manager.ts`) that manages SSH connections via the ssh2 library.
- **Session**: An active or previously active SSH connection identified by a session ID.
- **Profile**: A saved SSH connection configuration (host, port, username, credentials).
- **Tunnel**: A local-to-remote or remote-to-local TCP port forwarding channel opened over an SSH connection.
- **SFTP_Client**: The SFTP subsystem opened over an existing SSH session via ssh2's `sftp()` method.
- **Monitor**: The background polling process that collects CPU, RAM, and disk metrics from a remote server.
- **Snapshot**: A point-in-time record of a server's key state metrics and running services.
- **Anomaly_Detector**: The component that scans terminal output for resource or error patterns and surfaces proactive suggestions.
- **Comparator**: The AI component that diffs two server snapshots and summarizes differences.
- **Script_Generator**: The AI component that produces Ansible playbooks or bash scripts from investigation findings.
- **Git_Client**: The main-process component that runs git commands via `child_process.execSync` in the current working directory.
- **Code_Reviewer**: The AI component that reviews a file's content and returns inline suggestions.
- **Test_Runner**: The main-process component that executes a project's test command and parses results.
- **RAG_Indexer**: The component that chunks and indexes project files into an in-memory vector store for retrieval-augmented generation.
- **Voice_Recorder**: The renderer-side component that captures microphone audio and transcribes it via the Web Speech API.
- **Workspace**: A named configuration bundle containing a set of SSH profiles, open chat IDs, open file paths, and a working directory.
- **Workspace_Manager**: The component that persists and restores Workspace configurations.
- **IPC**: Electron's inter-process communication channel between the main process and the renderer.

---

## Requirements

### Requirement 1: Port Forwarding / Tunnels UI

**User Story:** As a developer, I want to open and manage SSH port-forwarding tunnels from the UI, so that I can access remote services locally without using the terminal.

#### Acceptance Criteria

1. WHEN a Session is in the `connected` state, THE App SHALL display a "Forward Port" button in the SSH session header.
2. WHEN the user activates the "Forward Port" button, THE App SHALL present a form accepting local port (number), remote host (string), and remote port (number).
3. WHEN the user submits a valid tunnel form, THE SSHManager SHALL open a `forwardOut` channel via the ssh2 Client and register the tunnel under the Session.
4. IF the local port is already in use or the ssh2 `forwardOut` call fails, THEN THE App SHALL display the error message returned by ssh2 without crashing.
5. THE App SHALL display a list of active tunnels for each Session, showing local port, remote host, remote port, and a close button.
6. WHEN the user clicks the close button on a tunnel, THE SSHManager SHALL destroy the corresponding net.Server and remove the tunnel from the Session's tunnel list.
7. WHEN a Session is disconnected, THE SSHManager SHALL close all tunnels associated with that Session.
8. FOR ALL tunnel open/close operations, THE App SHALL emit an IPC event `ssh:tunnelUpdate` carrying the updated tunnel list for the Session.

---

### Requirement 2: SFTP Panel

**User Story:** As a developer, I want a file browser panel alongside the terminal, so that I can upload and download files via drag-and-drop without leaving the app.

#### Acceptance Criteria

1. WHEN a Session is in the `connected` state, THE App SHALL display a toggle button to show or hide the SFTP panel alongside the terminal.
2. WHEN the SFTP panel is opened, THE SFTP_Client SHALL open an SFTP subsystem on the existing SSH Client and list the contents of the remote home directory.
3. WHEN the user navigates to a directory in the SFTP panel, THE SFTP_Client SHALL call `readdir` on the selected path and display the resulting file and directory entries.
4. WHEN the user drags a local file onto the SFTP panel, THE SFTP_Client SHALL upload the file to the current remote directory using `fastPut` and refresh the directory listing on completion.
5. WHEN the user clicks a file entry in the SFTP panel, THE SFTP_Client SHALL download the file to the OS temp directory using `fastGet` and open it with `shell.openPath`.
6. IF an SFTP operation fails, THEN THE App SHALL display the error message inline in the SFTP panel without closing the panel.
7. WHEN the SFTP panel is closed, THE App SHALL end the SFTP subsystem channel to free resources.

---

### Requirement 3: Real-Time Server Monitoring

**User Story:** As a developer, I want to see live CPU, RAM, and disk usage mini-graphs in the server sidebar, so that I can spot resource issues at a glance.

#### Acceptance Criteria

1. WHEN a Session enters the `connected` state, THE Monitor SHALL begin polling the remote server every 10 seconds by executing `vmstat 1 2 | tail -1 && free -m | grep Mem && df -h / | tail -1` via `execCommand`.
2. THE Monitor SHALL parse the `vmstat` output to extract CPU idle percentage, the `free` output to extract used and total RAM in MB, and the `df` output to extract used disk percentage.
3. WHEN new metrics are parsed, THE Monitor SHALL emit an IPC event `ssh:metrics` carrying `{ sessionId, cpu: number, ramUsedMB: number, ramTotalMB: number, diskPct: number, ts: number }`.
4. THE App SHALL render a mini sparkline graph (last 20 data points) for CPU%, RAM%, and disk% in the server sidebar entry for each connected Session.
5. WHEN a Session is disconnected, THE Monitor SHALL stop polling for that Session and clear its metrics history.
6. IF the `execCommand` call for metrics times out or returns an error, THEN THE Monitor SHALL skip that sample and continue polling without surfacing an error to the user.

---

### Requirement 4: State Snapshots

**User Story:** As a developer, I want the AI to take a daily snapshot of each server's state, so that I can see what changed since yesterday.

#### Acceptance Criteria

1. WHEN a Session has been connected for 60 seconds, THE App SHALL trigger an initial Snapshot for that Session if no Snapshot exists for the current calendar day.
2. THE Snapshot SHALL collect the output of `uname -a`, `uptime`, `df -h`, `free -m`, `ps aux --sort=-%cpu | head -20`, `systemctl list-units --state=failed --no-pager`, and `ip addr` via sequential `execCommand` calls.
3. WHEN snapshot data is collected, THE App SHALL send the raw output to the Ollama AI with a prompt requesting a structured JSON summary containing `{ os, uptime, diskSummary, ramSummary, topProcesses: string[], failedServices: string[], ipAddresses: string[] }`.
4. THE App SHALL persist each Snapshot as a JSON entry in `localStorage` under the key `ssh:snapshots:{profileId}:{YYYY-MM-DD}`.
5. WHEN a Session has a Snapshot from a previous day, THE App SHALL display a "What changed?" button in the session header.
6. WHEN the user clicks "What changed?", THE App SHALL send both the previous and current Snapshot summaries to the AI and display the diff summary in a modal overlay.
7. IF snapshot collection fails for any individual command, THEN THE App SHALL record the error string in place of that field and proceed with the remaining commands.

---

### Requirement 5: Auto Anomaly Detection

**User Story:** As a developer, I want the AI to proactively flag high CPU, low disk, or error patterns in terminal output, so that I notice problems without having to ask.

#### Acceptance Criteria

1. WHILE a Session is connected, THE Anomaly_Detector SHALL scan each terminal data chunk received via the `ssh:data` IPC event against a set of anomaly patterns.
2. THE Anomaly_Detector SHALL detect the following conditions: CPU idle below 10% (from vmstat-style output), disk usage above 90% (from df-style output), OOM killer messages (`Out of memory`), service failures (`failed` in systemctl output), and permission denied errors.
3. WHEN an anomaly pattern is matched and the same pattern has not been surfaced in the last 60 seconds for the same Session, THE Anomaly_Detector SHALL emit a hint `{ text: string, cmd: string }` via the existing `hints` mechanism in the AI panel.
4. THE hint `cmd` field SHALL contain a relevant diagnostic command (e.g., `ps aux --sort=-%cpu | head -10` for high CPU).
5. IF the same anomaly pattern fires more than 3 times within 5 minutes for the same Session, THEN THE Anomaly_Detector SHALL suppress further hints for that pattern for 10 minutes.

---

### Requirement 6: Server Comparison

**User Story:** As a developer, I want to compare two servers side-by-side using AI, so that I can understand configuration differences between environments like prod and staging.

#### Acceptance Criteria

1. WHEN at least two Sessions are in the `connected` state, THE App SHALL display a "Compare Servers" button in the SSH view toolbar.
2. WHEN the user activates "Compare Servers", THE App SHALL present a selection UI allowing the user to choose two Sessions to compare.
3. WHEN two Sessions are selected, THE Comparator SHALL collect a Snapshot from each Session (reusing today's cached Snapshot if available, otherwise collecting fresh data).
4. WHEN both Snapshots are available, THE Comparator SHALL send both summaries to the Ollama AI with a prompt requesting a structured diff covering OS version, disk usage, RAM usage, running processes, failed services, and network interfaces.
5. THE App SHALL display the comparison result in a dedicated panel or modal, organized by category with differences highlighted.
6. IF either Session is not connected and has no cached Snapshot, THEN THE App SHALL display an error message stating which server's data is unavailable.

---

### Requirement 7: Script Generation from Investigation

**User Story:** As a developer, I want to generate Ansible playbooks or bash scripts from AI investigation results, so that I can automate fixes discovered during investigation.

#### Acceptance Criteria

1. WHEN an AI investigation session reaches a `done` step, THE App SHALL display a "Generate Script" button alongside the investigation summary.
2. WHEN the user clicks "Generate Script", THE App SHALL present a choice between "Bash script" and "Ansible playbook".
3. WHEN the user selects a script type, THE Script_Generator SHALL send the investigation steps (commands run, outputs, analysis) and the chosen type to the Ollama AI with a prompt requesting a complete, runnable script.
4. THE App SHALL display the generated script in a syntax-highlighted code block within the investigation panel.
5. THE App SHALL provide a "Copy" button that copies the generated script to the clipboard.
6. THE App SHALL provide an "Open in Editor" button that opens the generated script as a new unsaved file in the Code view.
7. IF the AI returns a script that is empty or contains only comments, THEN THE App SHALL display a message indicating the script could not be generated and offer a retry option.

---

### Requirement 8: Git Integration in Code View

**User Story:** As a developer, I want to perform basic git operations (diff, commit, push) directly in the Code view, so that I don't need to switch to a terminal for version control.

#### Acceptance Criteria

1. WHEN the current working directory contains a `.git` folder, THE App SHALL display a Git panel toggle in the Code view sidebar.
2. WHEN the Git panel is opened, THE Git_Client SHALL run `git status --porcelain` and `git log --oneline -10` and display the results as a structured file-change list and recent commit log.
3. WHEN the user selects a modified file in the Git panel, THE Git_Client SHALL run `git diff -- <file>` and display the unified diff in a read-only diff viewer within the Code view.
4. THE Git panel SHALL provide a text input for a commit message and a "Commit" button.
5. WHEN the user enters a commit message and clicks "Commit", THE Git_Client SHALL run `git add -A && git commit -m "<message>"` via `agent:runCommand` and refresh the Git panel status.
6. THE Git panel SHALL provide a "Push" button.
7. WHEN the user clicks "Push", THE Git_Client SHALL run `git push` via `agent:runCommand` and display the command output inline.
8. IF any git command returns a non-zero exit code, THEN THE App SHALL display the stderr output inline in the Git panel without closing the panel.

---

### Requirement 9: AI Code Review on File Save

**User Story:** As a developer, I want the AI to automatically review a file when I save it, so that I get instant feedback on code quality and potential bugs.

#### Acceptance Criteria

1. WHEN the user saves a file in the Code view, THE Code_Reviewer SHALL send the file's full content and file extension to the Ollama AI with a prompt requesting a code review.
2. THE Code_Reviewer SHALL request the AI to return a JSON array of review items, each containing `{ line: number | null, severity: 'error' | 'warning' | 'info', message: string }`.
3. THE App SHALL display review items in a collapsible "AI Review" panel below the editor, grouped by severity.
4. WHEN a review item has a non-null `line` value, THE App SHALL display the line number as a clickable link that scrolls the editor to that line.
5. THE App SHALL display a loading indicator in the review panel while the AI review is in progress.
6. IF the AI returns malformed JSON or an empty response, THEN THE App SHALL display a message "Review unavailable" in the review panel without surfacing a crash.
7. WHEN the user saves a different file, THE App SHALL replace the previous review results with the results for the newly saved file.

---

### Requirement 10: Run Tests and Show Results Inline

**User Story:** As a developer, I want to run the project's test suite from the Code view and see results inline, so that I can verify changes without leaving the app.

#### Acceptance Criteria

1. THE App SHALL display a "Run Tests" button in the Code view toolbar.
2. WHEN the user clicks "Run Tests", THE Test_Runner SHALL detect the test command by checking for `package.json` scripts (`test`, `vitest`, `jest`) or a `Makefile` target (`test`) in the current working directory.
3. WHEN a test command is detected, THE Test_Runner SHALL execute it via `agent:runCommand` with a 60-second timeout and capture stdout and stderr.
4. THE App SHALL display a test results panel showing pass/fail counts and a list of individual test names with their status (passed, failed, skipped).
5. WHEN a test fails, THE App SHALL display the failure message and stack trace for that test in an expandable row.
6. IF no test command is detected, THEN THE App SHALL display a message prompting the user to configure a test command, with a text input to save a custom command to `localStorage` under `code:testCommand:{cwd}`.
7. WHILE tests are running, THE App SHALL display a progress indicator and disable the "Run Tests" button.

---

### Requirement 11: RAG over Project Files

**User Story:** As a developer, I want the AI chat to read my codebase before answering questions, so that I get context-aware answers about my project.

#### Acceptance Criteria

1. THE Chat view SHALL display a "Index Project" button when a working directory is set.
2. WHEN the user clicks "Index Project", THE RAG_Indexer SHALL read all non-binary files under the current working directory (excluding `node_modules`, `.git`, `out`, `dist`, files larger than 100 KB) and split them into chunks of at most 500 tokens.
3. THE RAG_Indexer SHALL store chunks in memory as an array of `{ path, chunk, embedding: number[] }` objects, computing embeddings using a simple TF-IDF bag-of-words representation (no external embedding API required).
4. WHEN the user sends a chat message and the index is populated, THE App SHALL retrieve the top 5 most relevant chunks by cosine similarity to the message text and prepend them as context to the Ollama prompt.
5. THE App SHALL display an "Index active" badge in the Chat view toolbar when the RAG index is populated, showing the number of indexed files.
6. WHEN the user clicks "Clear Index", THE RAG_Indexer SHALL discard all stored chunks and remove the badge.
7. IF indexing fails for a specific file (e.g., read error), THEN THE RAG_Indexer SHALL skip that file, log the path to the console, and continue indexing remaining files.

---

### Requirement 12: Export Chat to Markdown

**User Story:** As a developer, I want to export a chat conversation to a Markdown file, so that I can save or share AI-assisted investigations.

#### Acceptance Criteria

1. THE Chat view SHALL display an "Export" button in the chat toolbar when the current chat contains at least one message.
2. WHEN the user clicks "Export", THE App SHALL format the chat messages as a Markdown document with the chat title as the H1 heading, each user message prefixed with `**You:**`, and each assistant message prefixed with `**AI:**`.
3. THE App SHALL invoke `dialog.showSaveDialog` with a default filename of `{chat-title}-{YYYY-MM-DD}.md` and a filter for `.md` files.
4. WHEN the user confirms a save path, THE App SHALL write the Markdown content to the selected file using `fs.writeFileSync`.
5. IF the file write fails, THEN THE App SHALL display the error message in a native dialog via `dialog.showErrorBox`.

---

### Requirement 13: Voice Input

**User Story:** As a developer, I want to dictate messages to the chat using my microphone, so that I can interact with the AI hands-free.

#### Acceptance Criteria

1. THE Chat view SHALL display a microphone button in the message composer.
2. WHEN the user clicks the microphone button, THE Voice_Recorder SHALL request microphone permission via the browser `getUserMedia` API and start a `SpeechRecognition` session with `continuous: false` and `interimResults: true`.
3. WHILE the `SpeechRecognition` session is active, THE App SHALL display interim transcript text in the composer input field and animate the microphone button to indicate recording.
4. WHEN the `SpeechRecognition` session produces a final result, THE Voice_Recorder SHALL insert the final transcript into the composer input field and stop recording.
5. WHEN the user clicks the microphone button again while recording, THE Voice_Recorder SHALL stop the `SpeechRecognition` session immediately.
6. IF the browser does not support the `SpeechRecognition` API or microphone permission is denied, THEN THE App SHALL display a tooltip on the microphone button explaining the limitation and disable the button.

---

### Requirement 14: Workspace Profiles

**User Story:** As a developer, I want to save and switch between named workspace profiles, so that I can quickly restore the right set of servers, chats, and files for each project.

#### Acceptance Criteria

1. THE App SHALL display a workspace selector in the title bar showing the name of the active Workspace.
2. THE Workspace_Manager SHALL persist Workspace configurations in `localStorage` under the key `workspaces:list` as a JSON array of `{ id, name, sshProfileIds: string[], chatIds: string[], openFilePaths: string[], cwd: string }`.
3. WHEN the user creates a new Workspace, THE App SHALL prompt for a name, create a Workspace entry with the current SSH profiles, open chat IDs, open file paths, and working directory, and save it via the Workspace_Manager.
4. WHEN the user switches to a different Workspace, THE App SHALL restore the SSH profile list, set the active chat to the first chat ID in the Workspace, restore the open file list, and set the working directory — all without requiring an app restart.
5. WHEN the user deletes a Workspace, THE Workspace_Manager SHALL remove the entry from `localStorage` but SHALL NOT delete the underlying SSH profiles, chats, or files.
6. IF only one Workspace exists, THEN THE App SHALL disable the delete button for that Workspace to prevent the user from having zero Workspaces.
7. THE App SHALL provide a "Save current state" button that updates the active Workspace's `sshProfileIds`, `chatIds`, `openFilePaths`, and `cwd` to reflect the current app state.
