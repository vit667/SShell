# Implementation Plan: Agent Feature Expansion

## Overview

Implement 14 new capabilities for the Ollama Agent Electron app in TypeScript/React, following the existing IPC pattern (main-process handlers, renderer `window.api.*` calls, push events via `win.webContents.send`). Tasks are ordered to build foundational types and main-process infrastructure first, then renderer components, then wiring.

## Tasks

- [x] 1. Extend shared types and preload bridge
  - [x] 1.1 Add new types to `renderer/src/types.d.ts`
    - Add `TunnelInfo`, `SFTPEntry`, `ServerMetrics`, `ServerSnapshot`, `ReviewItem`, `TestResult`, `TestRunResult`, `Chunk`, `Workspace` interfaces
    - Extend the `Window.api` declaration with all new IPC methods for features 1–14
    - _Requirements: 1.8, 2.1, 3.3, 4.4, 7.3, 8.2, 9.2, 10.4, 11.3, 12.2, 14.2_

  - [x] 1.2 Extend `src/preload.ts` with new IPC bridge entries
    - Add `sshOpenTunnel`, `sshCloseTunnel`, `sshGetTunnels`, `sshOnTunnelUpdate`
    - Add `sshSftpList`, `sshSftpUpload`, `sshSftpDownload`, `sshSftpClose`
    - Add `sshOnMetrics`, `sshCollectSnapshot`, `sshOnSnapshot`, `sshGenerateScript`
    - Add `gitStatus`, `gitDiff`, `gitCommit`, `gitPush`, `gitIsRepo`
    - Add `agentReviewCode`, `agentRunTests`, `agentExportChat`
    - Add `workspaceSave`, `workspaceLoad`
    - _Requirements: 1.8, 2.1, 3.3, 4.1, 7.3, 8.2, 9.1, 10.2, 12.3, 14.2_

- [x] 2. Port Forwarding / Tunnels — main process
  - [x] 2.1 Add tunnel management to `SSHManager` (`src/ssh/manager.ts`)
    - Add `Tunnel` interface and `tunnels: Map<string, Tunnel[]>` field
    - Implement `openTunnel(sessionId, localPort, remoteHost, remotePort)` using `ssh2` `forwardOut` and `net.createServer`
    - Implement `closeTunnel(sessionId, tunnelId)` destroying the `net.Server`
    - Implement `getTunnels(sessionId)` returning serialisable `TunnelInfo[]`
    - Close all session tunnels inside `disconnect()` and `destroyAll()`
    - _Requirements: 1.3, 1.6, 1.7_

  - [x] 2.2 Register tunnel IPC handlers in `src/main.ts`
    - `ssh:openTunnel` → `ssh.openTunnel`, emit `ssh:tunnelUpdate` on success/failure
    - `ssh:closeTunnel` → `ssh.closeTunnel`, emit `ssh:tunnelUpdate`
    - `ssh:getTunnels` → `ssh.getTunnels`
    - Forward `SSHManager` `tunnelUpdate` event to renderer
    - _Requirements: 1.3, 1.4, 1.8_

  - [ ]* 2.3 Write property test for tunnel registration (Property 1)
    - **Property 1: Tunnel registration**
    - **Validates: Requirements 1.3**
    - Use fast-check to generate valid `(localPort, remoteHost, remotePort)` combinations and assert the tunnel appears in `getTunnels` with correct fields

  - [ ]* 2.4 Write property test for tunnel cleanup on disconnect (Property 2)
    - **Property 2: Tunnel cleanup on disconnect**
    - **Validates: Requirements 1.7**
    - Generate sessions with arbitrary numbers of tunnels; assert `getTunnels` returns empty after `disconnect`

  - [ ]* 2.5 Write property test for tunnel IPC event emission (Property 3)
    - **Property 3: Tunnel IPC event emission**
    - **Validates: Requirements 1.8**
    - Assert `ssh:tunnelUpdate` is emitted for every open/close operation using a mock event emitter

- [x] 3. Port Forwarding — renderer `TunnelPanel` component
  - [x] 3.1 Create `renderer/src/components/TunnelPanel.tsx`
    - "Forward Port" button visible only when session is `connected`
    - Form with local port, remote host, remote port inputs; submit calls `window.api.sshOpenTunnel`
    - Active tunnel list showing local port → remote host:port with a close button per tunnel
    - Inline error display for failed `openTunnel` calls
    - Subscribe to `sshOnTunnelUpdate` to keep list in sync
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6_

  - [x] 3.2 Integrate `TunnelPanel` into `SSHView`
    - Mount `TunnelPanel` inside the session header area when a session is selected and connected
    - _Requirements: 1.1_

- [x] 4. SFTP Panel — main process
  - [x] 4.1 Add SFTP methods to `SSHManager`
    - `sftpOpen(sessionId)` — opens SFTP subsystem, stores channel per session
    - `sftpList(sessionId, remotePath)` — calls `readdir`, returns `SFTPEntry[]`
    - `sftpUpload(sessionId, localPath, remotePath)` — calls `fastPut`
    - `sftpDownload(sessionId, remotePath)` — calls `fastGet` to OS temp dir, returns local path
    - `sftpClose(sessionId)` — ends the SFTP channel
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.7_

  - [x] 4.2 Register SFTP IPC handlers in `src/main.ts`
    - `ssh:sftpList`, `ssh:sftpUpload`, `ssh:sftpDownload`, `ssh:sftpClose`
    - Wrap each in try/catch; return `{ ok: false, error }` on failure
    - _Requirements: 2.2, 2.6_

- [x] 5. SFTP Panel — renderer `SFTPPanel` component
  - [x] 5.1 Create `renderer/src/components/SFTPPanel.tsx`
    - Toggle button in session header; opens panel and calls `sshSftpList` on the remote home directory
    - Breadcrumb navigation; clicking a directory calls `sshSftpList` on the new path
    - File/directory entries list; clicking a file calls `sshSftpDownload`
    - Drag-and-drop upload zone calling `sshSftpUpload` then refreshing the listing
    - Inline error display; close button calls `sshSftpClose`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_

  - [x] 5.2 Integrate `SFTPPanel` into `SSHView`
    - _Requirements: 2.1_

- [x] 6. Real-Time Server Monitoring — main process
  - [x] 6.1 Create `src/ssh/metrics-monitor.ts` — `MetricsMonitor` class
    - `start(sessionId)` — sets a 10-second `setInterval` running the metrics command via `ssh.execCommand`
    - `stop(sessionId)` / `stopAll()` — clears intervals
    - Parser: extract CPU idle from vmstat, used/total RAM from free, disk% from df; compute `cpu = 100 - idle`
    - On success emit `ssh:metrics` to renderer; on error/timeout skip silently
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6_

  - [x] 6.2 Wire `MetricsMonitor` into `src/main.ts`
    - Start monitor when `ssh:connect` succeeds; stop on `ssh:disconnect`
    - Forward `ssh:metrics` events to renderer
    - _Requirements: 3.1, 3.5_

  - [ ]* 6.3 Write property test for metrics parsing correctness (Property 4)
    - **Property 4: Metrics parsing correctness**
    - **Validates: Requirements 3.2**
    - Use fast-check to generate vmstat/free/df-shaped strings with numeric fields; assert `cpu ∈ [0,100]`, `ramUsedMB ≤ ramTotalMB`, `diskPct ∈ [0,100]`

- [x] 7. Real-Time Monitoring — renderer `MetricsSparkline` component
  - [x] 7.1 Create `renderer/src/components/MetricsSparkline.tsx`
    - Accepts `metrics: ServerMetrics[]` (last 20 points)
    - Renders three inline SVG sparklines for CPU%, RAM%, and disk%
    - _Requirements: 3.4_

  - [x] 7.2 Integrate sparklines into `SSHView` server sidebar
    - Subscribe to `sshOnMetrics` in `SSHView`; store per-session metrics arrays (capped at 20) in state
    - Pass metrics to `MetricsSparkline` for each sidebar entry
    - Clear metrics array on session disconnect
    - _Requirements: 3.4, 3.5_

- [x] 8. State Snapshots — main process
  - [x] 8.1 Create `src/ssh/snapshot-manager.ts` — `SnapshotManager` class
    - `scheduleSnapshot(sessionId, profileId)` — sets a 60-second `setTimeout`; skips if today's snapshot already exists (checked via IPC reply from renderer)
    - `collectSnapshot(sessionId)` — runs 7 commands sequentially via `ssh.execCommand`; records error strings for failed commands
    - Sends raw output to Ollama with structured JSON prompt; emits `ssh:snapshot` with result
    - _Requirements: 4.1, 4.2, 4.3, 4.7_

  - [x] 8.2 Register snapshot IPC handlers in `src/main.ts`
    - `ssh:collectSnapshot` → `snapshotManager.collectSnapshot`
    - Forward `ssh:snapshot` push event to renderer
    - Trigger `scheduleSnapshot` after successful connect
    - _Requirements: 4.1, 4.3_

  - [ ]* 8.3 Write property test for snapshot persistence round-trip (Property 5)
    - **Property 5: Snapshot persistence round-trip**
    - **Validates: Requirements 4.4**
    - Use fast-check to generate arbitrary `ServerSnapshot` objects; assert `JSON.parse(JSON.stringify(snapshot))` deep-equals the original

- [x] 9. State Snapshots — renderer integration
  - [x] 9.1 Add snapshot persistence helpers to `SSHView`
    - Subscribe to `sshOnSnapshot`; persist to `localStorage` under `ssh:snapshots:{profileId}:{YYYY-MM-DD}`
    - On session connect, check if a previous-day snapshot exists; if so show "What changed?" button in session header
    - "What changed?" click sends both snapshots to Ollama via `window.api.sshAskAI` and displays result in a modal
    - _Requirements: 4.4, 4.5, 4.6_

- [x] 10. Auto Anomaly Detection — renderer
  - [x] 10.1 Create `renderer/src/lib/anomaly-detector.ts`
    - Export `detectAnomalies(chunk: string, patterns: AnomalyPattern[]): AnomalyPattern[]`
    - Define the 5 built-in patterns: `cpu-high`, `disk-full`, `oom`, `service-fail`, `perm-denied`
    - _Requirements: 5.1, 5.2_

  - [ ]* 10.2 Write property test for anomaly detection coverage (Property 6)
    - **Property 6: Anomaly detection coverage**
    - **Validates: Requirements 5.1, 5.2**
    - Use fast-check to generate strings containing injected anomaly patterns; assert at least one match is returned

  - [x] 10.3 Add rate-limiting state and wiring in `SSHView`
    - Track `Map<sessionId, Map<patternId, { count; firstSeen; suppressedUntil }>>` in state
    - On each `ssh:data` chunk, call `detectAnomalies`; apply rate-limit logic (suppress after 3 fires in 5 min for 10 min)
    - Emit matched anomalies as hints into the existing `hints` mechanism
    - _Requirements: 5.3, 5.4, 5.5_

  - [ ]* 10.4 Write property test for anomaly rate limiting (Property 7)
    - **Property 7: Anomaly rate limiting**
    - **Validates: Requirements 5.3, 5.5**
    - Use fast-check to generate sequences of anomaly events with timestamps; assert suppression kicks in after 3 fires within 5 minutes

- [x] 11. Server Comparison — renderer
  - [x] 11.1 Add "Compare Servers" button and selection UI to `SSHView`
    - Show button only when ≥ 2 sessions are connected
    - Selection UI: two dropdowns listing connected sessions
    - _Requirements: 6.1, 6.2_

  - [x] 11.2 Implement comparison logic in `SSHView`
    - For each selected session, reuse today's cached `localStorage` snapshot or trigger `sshCollectSnapshot`
    - Send both snapshots to Ollama via `window.api.sshAskAI`; display result in a modal
    - Show error if a session has no snapshot and is not connected
    - _Requirements: 6.3, 6.4, 6.5, 6.6_

- [x] 12. Script Generation from Investigation — renderer
  - [x] 12.1 Create `renderer/src/lib/script-validator.ts`
    - Export `isScriptEmpty(content: string): boolean` — strips blank lines and `#`-prefixed lines; returns true if nothing remains
    - _Requirements: 7.7_

  - [ ]* 12.2 Write property test for script emptiness validation (Property 8)
    - **Property 8: Script emptiness validation**
    - **Validates: Requirements 7.7**
    - Use fast-check to generate strings composed only of blank lines and `#`-prefixed lines; assert `isScriptEmpty` returns `true`

  - [x] 12.3 Add `ssh:generateScript` IPC handler in `src/main.ts`
    - Receives `{ sessionId, steps, scriptType: 'bash' | 'ansible' }`
    - Sends investigation steps to Ollama with a prompt requesting a complete runnable script
    - Returns `{ content: string }`
    - _Requirements: 7.3_

  - [x] 12.4 Create `renderer/src/components/ScriptGenPanel.tsx`
    - Shown after investigation `done` step; "Generate Script" button
    - Script type selector (Bash / Ansible)
    - Displays generated script in a read-only Monaco editor (language `shell` or `yaml`)
    - Copy button using `navigator.clipboard.writeText`
    - "Open in Editor" button — calls `AppLayout`'s `openFile` with a synthetic unsaved file
    - Empty script detection via `isScriptEmpty`; shows retry message if empty
    - _Requirements: 7.1, 7.2, 7.4, 7.5, 7.6, 7.7_

  - [x] 12.5 Integrate `ScriptGenPanel` into `AIPanel` in `SSHView`
    - _Requirements: 7.1_

- [x] 13. Checkpoint — SSH features complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 14. Git Integration — main process
  - [ ] 14.1 Register git IPC handlers in `src/main.ts`
    - `git:isRepo` — checks for `.git` folder in `agent.getCwd()`
    - `git:status` — runs `git status --porcelain && git log --oneline -10` via `agent:runCommand`
    - `git:diff` — runs `git diff -- <file>`
    - `git:commit` — runs `git add -A && git commit -m "<message>"` with message properly escaped
    - `git:push` — runs `git push`
    - _Requirements: 8.1, 8.2, 8.3, 8.5, 8.6, 8.8_

  - [ ]* 14.2 Write property test for git commit command construction (Property 9)
    - **Property 9: Git commit command construction**
    - **Validates: Requirements 8.5**
    - Use fast-check to generate arbitrary non-empty strings (including special chars, quotes); assert the constructed command correctly escapes the message

- [ ] 15. Git Integration — renderer `GitPanel` component
  - [ ] 15.1 Create `renderer/src/components/GitPanel.tsx`
    - Toggle in `SidebarCode`; calls `gitIsRepo` on mount — hides panel if not a git repo
    - File change list parsed from `git status --porcelain` output
    - Recent commit log parsed from `git log --oneline -10`
    - Diff viewer: read-only Monaco editor with `diff` language, shown when a file is selected
    - Commit message input + "Commit" button calling `gitCommit`
    - "Push" button calling `gitPush` with inline output display
    - Non-zero exit codes display stderr inline
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_

  - [ ] 15.2 Integrate `GitPanel` into `SidebarCode`
    - _Requirements: 8.1_

- [ ] 16. AI Code Review — main process and renderer
  - [ ] 16.1 Register `agent:reviewCode` IPC handler in `src/main.ts`
    - Receives `{ content: string, extension: string }`
    - Sends to Ollama requesting a JSON array of `ReviewItem`
    - Returns raw string (parsing done in renderer)
    - _Requirements: 9.1, 9.2_

  - [ ] 16.2 Create `renderer/src/lib/review-parser.ts`
    - Export `parseReviewItems(raw: string): { items: ReviewItem[] } | { error: true }`
    - Returns error state (not throw) for malformed JSON or empty string
    - _Requirements: 9.6_

  - [ ]* 16.3 Write property test for code review JSON parsing (Property 10)
    - **Property 10: Code review JSON parsing**
    - **Validates: Requirements 9.6**
    - Use fast-check to generate arbitrary non-JSON strings and empty strings; assert `parseReviewItems` returns error state without throwing

  - [ ]* 16.4 Write property test for review result replacement (Property 11)
    - **Property 11: Review result replacement**
    - **Validates: Requirements 9.7**
    - Use fast-check to generate sequences of file save events; assert the panel always shows results for the most recent save

  - [ ] 16.5 Create `renderer/src/components/AIReviewPanel.tsx`
    - Collapsible panel below Monaco editor in `CodeView`
    - Triggered on file save; shows loading indicator during review
    - Groups items by severity; line numbers as clickable buttons calling `editor.revealLineInCenter`
    - Displays "Review unavailable" on parse error
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7_

  - [ ] 16.6 Integrate `AIReviewPanel` into `CodeView`
    - Wire file save event to trigger review; pass Monaco editor ref for line navigation
    - _Requirements: 9.1, 9.7_

- [ ] 17. Test Runner — main process and renderer
  - [ ] 17.1 Create `renderer/src/lib/test-command-detector.ts`
    - Export `detectTestCommand(cwd: string, pkgJson: string | null, makefile: string | null): string | null`
    - Check `package.json` scripts for `test`, `vitest`, `jest` keys; check `Makefile` for `test:` target
    - Fall back to `localStorage` key `code:testCommand:{cwd}`
    - _Requirements: 10.2_

  - [ ]* 17.2 Write property test for test command detection (Property 12)
    - **Property 12: Test command detection**
    - **Validates: Requirements 10.2**
    - Use fast-check to generate arbitrary `package.json` objects with script fields; assert correct command is returned

  - [ ] 17.3 Register `agent:runTests` IPC handler in `src/main.ts`
    - Receives `{ cmd: string, cwd: string }`
    - Runs command via `execSync` with 60-second timeout; captures stdout + stderr
    - Returns `{ rawOutput: string }`
    - _Requirements: 10.3_

  - [ ] 17.4 Create `renderer/src/lib/test-output-parser.ts`
    - Export `parseTestOutput(raw: string): TestRunResult`
    - Regex-based extraction of test names and statuses from Jest/Vitest output
    - Falls back to `{ passed: 0, failed: 0, skipped: 0, tests: [], rawOutput: raw }` if parsing fails
    - _Requirements: 10.4_

  - [ ]* 17.5 Write property test for test output parsing (Property 13)
    - **Property 13: Test output parsing**
    - **Validates: Requirements 10.4**
    - Use fast-check to generate arbitrary test output strings; assert `passed + failed + skipped` equals total test entries found

  - [ ] 17.6 Create `renderer/src/components/TestResultsPanel.tsx`
    - "Run Tests" button in `CodeView` toolbar; disabled while running
    - Calls `detectTestCommand`; if none found, shows prompt with text input to save custom command
    - Calls `agentRunTests`; parses output with `parseTestOutput`
    - Displays pass/fail/skip counts and expandable test rows with failure messages
    - Progress indicator while running
    - _Requirements: 10.1, 10.4, 10.5, 10.6, 10.7_

  - [ ] 17.7 Integrate `TestResultsPanel` into `CodeView`
    - _Requirements: 10.1_

- [ ] 18. Checkpoint — Code view features complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 19. RAG over Project Files — renderer
  - [ ] 19.1 Create `renderer/src/lib/rag-indexer.ts`
    - Export `chunkFile(content: string, maxChars?: number): string[]` — splits into ≤ 2000-char chunks
    - Export `computeTfIdf(chunks: string[], vocab?: Map<string, number>): number[][]`
    - Export `cosineSimilarity(a: number[], b: number[]): number`
    - Export `buildIndex(files: { path: string; content: string }[]): Chunk[]`
    - Export `queryIndex(index: Chunk[], query: string, topK?: number): Chunk[]`
    - _Requirements: 11.2, 11.3, 11.4_

  - [ ]* 19.2 Write property test for RAG chunk size invariant (Property 14)
    - **Property 14: RAG chunk size invariant**
    - **Validates: Requirements 11.2**
    - Use fast-check to generate arbitrary file content strings; assert every chunk has ≤ 2000 characters

  - [ ]* 19.3 Write property test for RAG retrieval ordering (Property 15)
    - **Property 15: RAG retrieval ordering**
    - **Validates: Requirements 11.4**
    - Use fast-check to generate arbitrary query strings and chunk arrays; assert top-5 results all have similarity ≥ any non-top-5 chunk

  - [ ]* 19.4 Write property test for RAG partial failure tolerance (Property 16)
    - **Property 16: RAG partial failure tolerance**
    - **Validates: Requirements 11.7**
    - Use fast-check to generate file sets with random read-error subsets; assert index contains only chunks from successfully read files

  - [ ] 19.5 Integrate RAG indexer into `ChatView`
    - "Index Project" button (shown when `cwd` is set); calls `getFileTree` + `readFile` per file, filters excluded paths and files > 100 KB
    - Skips files that throw read errors (logs path to console)
    - Stores index in `ChatView` state; shows "Index active (N files)" badge
    - "Clear Index" button discards index
    - On message send, if index populated, retrieve top 5 chunks and prepend as `<context>` block to prompt
    - _Requirements: 11.1, 11.4, 11.5, 11.6, 11.7_

- [ ] 20. Export Chat to Markdown — main process and renderer
  - [ ] 20.1 Create `renderer/src/lib/chat-exporter.ts`
    - Export `formatChatAsMarkdown(chat: Chat, messages: Message[]): string`
    - Export `buildDefaultFilename(title: string, date: Date): string` — `{sanitised-title}-{YYYY-MM-DD}.md`
    - _Requirements: 12.2, 12.3_

  - [ ]* 20.2 Write property test for chat export Markdown format (Property 17)
    - **Property 17: Chat export Markdown format**
    - **Validates: Requirements 12.2**
    - Use fast-check to generate arbitrary `Message[]` arrays; assert output starts with `# {title}`, user messages have `**You:**` prefix, assistant messages have `**AI:**` prefix

  - [ ]* 20.3 Write property test for export filename format (Property 18)
    - **Property 18: Export filename format**
    - **Validates: Requirements 12.3**
    - Use fast-check to generate arbitrary chat title strings and dates; assert filename matches `{sanitised-title}-{YYYY-MM-DD}.md`

  - [ ] 20.4 Register `agent:exportChat` IPC handler in `src/main.ts`
    - Receives `{ markdown: string, defaultFilename: string }`
    - Calls `dialog.showSaveDialog` with `.md` filter
    - Writes file with `fs.writeFileSync`; on error calls `dialog.showErrorBox`
    - _Requirements: 12.3, 12.4, 12.5_

  - [ ] 20.5 Add "Export" button to `ChatView` toolbar
    - Visible when `messages.length > 0`
    - Calls `formatChatAsMarkdown` then `window.api.agentExportChat`
    - _Requirements: 12.1, 12.2_

- [ ] 21. Voice Input — renderer
  - [ ] 21.1 Create `renderer/src/lib/use-voice-recorder.ts` hook
    - Returns `{ recording, supported, start, stop }`
    - Uses `window.SpeechRecognition || window.webkitSpeechRecognition`; sets `continuous: false`, `interimResults: true`
    - Interim results update the composer textarea value; final result inserts transcript and stops
    - Sets `supported: false` if API unavailable or `getUserMedia` denied
    - _Requirements: 13.2, 13.3, 13.4, 13.5, 13.6_

  - [ ] 21.2 Add microphone button to `ChatView` composer row
    - Uses `useVoiceRecorder`; animates button while recording
    - Disabled with tooltip when `supported` is false
    - _Requirements: 13.1, 13.3, 13.6_

- [ ] 22. Workspace Profiles — renderer
  - [ ] 22.1 Create `renderer/src/lib/workspace-manager.ts`
    - Export `loadWorkspaces(): Workspace[]` and `saveWorkspaces(ws: Workspace[]): void`
    - _Requirements: 14.2_

  - [ ]* 22.2 Write property test for workspace persistence round-trip (Property 19)
    - **Property 19: Workspace persistence round-trip**
    - **Validates: Requirements 14.2**
    - Use fast-check to generate arbitrary `Workspace` objects; assert `loadWorkspaces` after `saveWorkspaces` deep-equals the original

  - [ ]* 22.3 Write property test for workspace deletion preserves underlying data (Property 20)
    - **Property 20: Workspace deletion preserves underlying data**
    - **Validates: Requirements 14.5**
    - Use fast-check to generate arbitrary workspace lists with deletion targets; assert SSH profiles, chat IDs, and file paths remain accessible after deletion

  - [ ]* 22.4 Write property test for single workspace delete protection (Property 21)
    - **Property 21: Single workspace delete protection**
    - **Validates: Requirements 14.6**
    - Assert that when exactly one workspace exists, the delete button is in a disabled state

  - [ ] 22.5 Create `renderer/src/components/WorkspaceSelector.tsx`
    - Dropdown in `AppLayout` titlebar showing active workspace name
    - Options: create new (prompts for name), switch, save current state, delete
    - Delete disabled when only one workspace exists
    - _Requirements: 14.1, 14.3, 14.6, 14.7_

  - [ ] 22.6 Wire workspace switching in `AppLayout`
    - On switch: call `setCwd`, `setCurrentChatId`, `setOpenFiles`, `loadFileTree`
    - Filter SSH profiles to those in `sshProfileIds`
    - "Save current state" updates active workspace fields
    - _Requirements: 14.4, 14.5, 14.7_

- [ ] 23. Final checkpoint — Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Property tests use [fast-check](https://github.com/dubzzz/fast-check) with minimum 100 iterations
- Tag format for property tests: `// Feature: agent-feature-expansion, Property {N}: {property_text}`
- Properties 1–3 (tunnel management) are integration-level; covered by integration tests against mock `net.Server` and mock `ssh2` client
- Checkpoints at task 13 and 23 ensure incremental validation
