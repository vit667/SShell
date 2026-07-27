# Design Document: Agent Feature Expansion

## Overview

This document describes the technical design for 14 new capabilities added to the Ollama Agent Electron desktop app. The app is built on Electron with a main process (`src/main.ts`), a renderer process (`renderer/src/`), and IPC bridged via `src/preload.ts`. SSH sessions are managed by `SSHManager` (`src/ssh/manager.ts`) using the `ssh2` library. AI calls go through the existing `Agent` / Ollama infrastructure.

The 14 features are grouped into five areas:
1. **SSH/Server Management** — Port Forwarding, SFTP Panel, Real-Time Monitoring, State Snapshots, Anomaly Detection, Server Comparison
2. **AI Investigation** — Script Generation from Investigation
3. **Code Tooling** — Git Integration, AI Code Review, Test Runner, RAG over Project Files
4. **Chat/Brain Enhancements** — Export Chat to Markdown, Voice Input
5. **Workspace Organization** — Workspace Profiles

All features follow the existing IPC pattern: main-process handlers registered with `ipcMain.handle`, renderer calls via `window.api.*`, and push events via `win.webContents.send`.

---

## Architecture

```mermaid
graph TD
  subgraph Renderer
    AppLayout --> ChatView
    AppLayout --> CodeView
    AppLayout --> SSHView
    ChatView --> VoiceRecorder
    ChatView --> RAGIndexer
    ChatView --> ExportChat
    CodeView --> GitPanel
    CodeView --> AIReviewPanel
    CodeView --> TestResultsPanel
    SSHView --> TunnelPanel
    SSHView --> SFTPPanel
    SSHView --> MetricsSparkline
    SSHView --> ScriptGenPanel
    AppLayout --> WorkspaceSelector
  end

  subgraph MainProcess
    SSHManager --> TunnelManager
    SSHManager --> SFTPClient
    SSHManager --> MetricsMonitor
    SSHManager --> SnapshotManager
    SSHManager --> AnomalyDetector
    SSHManager --> Comparator
    MainIPC --> GitClient
    MainIPC --> TestRunner
    MainIPC --> ExportHandler
  end

  Renderer -- IPC --> MainProcess
```

### Key Design Decisions

- **Tunnel management lives in SSHManager**: tunnels are net.Server instances tied to a session; they are cleaned up on disconnect.
- **SFTP subsystem is opened on demand**: one SFTP channel per session, opened when the panel is first shown and closed when the panel is hidden.
- **Metrics polling runs in main process**: `setInterval` per connected session, forwarded to renderer via `ssh:metrics` IPC push.
- **Snapshots and workspaces persist in `localStorage`**: consistent with existing patterns (`ssh:profiles`, `ssh:serverMemory`).
- **RAG index is in-memory in the renderer**: no external embedding API; TF-IDF cosine similarity is sufficient for project-scale retrieval.
- **Voice input is renderer-only**: uses the Web Speech API, no main-process involvement.
- **Git and test commands use the existing `agent:runCommand` IPC handler**: no new main-process code needed for those operations.

---

## Components and Interfaces

### 1. Port Forwarding / Tunnels

**Main process — `SSHManager` additions:**

```typescript
interface Tunnel {
  id: string;           // uuid
  sessionId: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  server: net.Server;   // not serialised to renderer
}

// New methods on SSHManager
openTunnel(sessionId: string, localPort: number, remoteHost: string, remotePort: number): Promise<void>
closeTunnel(sessionId: string, tunnelId: string): void
getTunnels(sessionId: string): Omit<Tunnel, 'server'>[]
```

**IPC handlers (main):**
- `ssh:openTunnel` → `SSHManager.openTunnel`
- `ssh:closeTunnel` → `SSHManager.closeTunnel`
- `ssh:getTunnels` → `SSHManager.getTunnels`

**IPC push events:**
- `ssh:tunnelUpdate` → `{ sessionId, tunnels: Omit<Tunnel, 'server'>[] }`

**Renderer — `window.api` additions:**
```typescript
sshOpenTunnel: (sessionId: string, localPort: number, remoteHost: string, remotePort: number) => Promise<{ ok: boolean; error?: string }>
sshCloseTunnel: (sessionId: string, tunnelId: string) => Promise<string>
sshGetTunnels: (sessionId: string) => Promise<Omit<Tunnel, 'server'>[]>
sshOnTunnelUpdate: (cb: (sessionId: string, tunnels: TunnelInfo[]) => void) => void
```

**Renderer — `TunnelPanel` component** (inside `SSHView`): shown when session is connected; contains the "Forward Port" button, the form, and the active tunnel list.

---

### 2. SFTP Panel

**Main process — `SSHManager` additions:**

```typescript
sftpList(sessionId: string, remotePath: string): Promise<SFTPEntry[]>
sftpUpload(sessionId: string, localPath: string, remotePath: string): Promise<void>
sftpDownload(sessionId: string, remotePath: string): Promise<string>  // returns local temp path
sftpClose(sessionId: string): void
```

```typescript
interface SFTPEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: number;
}
```

**IPC handlers:** `ssh:sftpList`, `ssh:sftpUpload`, `ssh:sftpDownload`, `ssh:sftpClose`

**Renderer — `SFTPPanel` component**: toggle button in session header; directory listing with breadcrumb navigation; drag-and-drop upload zone; click-to-download file entries; inline error display.

---

### 3. Real-Time Server Monitoring

**Main process — `MetricsMonitor`:**

```typescript
interface ServerMetrics {
  sessionId: string;
  cpu: number;        // 0–100 (100 - idle%)
  ramUsedMB: number;
  ramTotalMB: number;
  diskPct: number;    // 0–100
  ts: number;
}

class MetricsMonitor {
  start(sessionId: string): void   // begins 10s polling
  stop(sessionId: string): void    // clears interval
  stopAll(): void
}
```

The monitor runs `vmstat 1 2 | tail -1 && free -m | grep Mem && df -h / | tail -1` via `SSHManager.execCommand` and parses the output with regex. On success it emits `ssh:metrics` to the renderer. On error/timeout it silently skips.

**Renderer — `MetricsSparkline` component**: renders three sparklines (last 20 points) for CPU%, RAM%, and disk% in the server sidebar entry. Data is stored in a `Map<sessionId, ServerMetrics[]>` in `SSHView` state.

---

### 4. State Snapshots

**Main process — `SnapshotManager`:**

```typescript
interface ServerSnapshot {
  profileId: string;
  date: string;       // YYYY-MM-DD
  os: string;
  uptime: string;
  diskSummary: string;
  ramSummary: string;
  topProcesses: string[];
  failedServices: string[];
  ipAddresses: string[];
  collectedAt: number;
}
```

- Triggered 60 seconds after a session connects (via `setTimeout` in main process).
- Runs 7 commands sequentially via `execCommand`; errors are recorded as the field value.
- Sends raw output to Ollama with a structured JSON prompt.
- Persists result to renderer via IPC push `ssh:snapshot`; renderer stores in `localStorage` under `ssh:snapshots:{profileId}:{YYYY-MM-DD}`.

**IPC push:** `ssh:snapshot` → `{ sessionId, snapshot: ServerSnapshot }`

**Renderer:** "What changed?" button appears in session header when a previous-day snapshot exists. Clicking opens a modal that sends both snapshots to Ollama and displays the diff.

---

### 5. Auto Anomaly Detection

**Renderer-side `AnomalyDetector`** (pure function, no main-process involvement):

```typescript
interface AnomalyPattern {
  id: string;
  regex: RegExp;
  hint: string;
  cmd: string;
}

function detectAnomalies(chunk: string, patterns: AnomalyPattern[]): AnomalyPattern[]
```

Patterns:
| id | regex | hint | cmd |
|----|-------|------|-----|
| `cpu-high` | `/cpu\s+id\s+(\d+)/` (idle < 10) | "High CPU usage detected" | `ps aux --sort=-%cpu \| head -10` |
| `disk-full` | `/(\d+)%\s+\/` (> 90) | "Disk usage above 90%" | `du -sh /* 2>/dev/null \| sort -rh \| head -10` |
| `oom` | `/Out of memory/i` | "OOM killer triggered" | `dmesg \| grep -i oom \| tail -20` |
| `service-fail` | `/failed/i` (systemctl context) | "Service failure detected" | `systemctl --failed` |
| `perm-denied` | `/permission denied/i` | "Permission denied" | `sudo !!` |

Rate limiting is tracked in a `Map<sessionId, Map<patternId, { count: number; firstSeen: number; suppressedUntil: number }>>` in `SSHView` state.

---

### 6. Server Comparison

**Renderer-side `Comparator`**: collects or reuses snapshots for two sessions, sends both to Ollama with a diff prompt, displays result in a modal.

**IPC:** reuses existing `ssh:snapshot` data from `localStorage`; if no cached snapshot, triggers a fresh collection via a new IPC handler `ssh:collectSnapshot`.

---

### 7. Script Generation from Investigation

**Renderer-side `ScriptGenPanel`** (shown after investigation `done` step):

```typescript
type ScriptType = 'bash' | 'ansible';

interface GeneratedScript {
  type: ScriptType;
  content: string;
}
```

Sends investigation steps + chosen type to Ollama via a new IPC handler `ssh:generateScript`. The response is displayed in a Monaco `Editor` (read-only, language set to `shell` or `yaml`). Copy button uses `navigator.clipboard.writeText`. "Open in Editor" calls `AppLayout`'s `openFile` with a synthetic unsaved file.

**Validation:** a script is considered empty if, after stripping lines that start with `#` or are blank, no content remains.

---

### 8. Git Integration in Code View

**Main process — new IPC handlers** (all use `agent:runCommand` pattern with `execSync`):
- `git:status` → runs `git status --porcelain && git log --oneline -10`
- `git:diff` → runs `git diff -- <file>`
- `git:commit` → runs `git add -A && git commit -m "<message>"`
- `git:push` → runs `git push`
- `git:isRepo` → checks for `.git` folder existence

**Renderer — `GitPanel` component** (toggle in `SidebarCode`):
- File change list parsed from `git status --porcelain` output
- Recent commit log parsed from `git log --oneline -10`
- Diff viewer: read-only Monaco editor with `diff` language
- Commit message input + Commit button
- Push button with inline output display
- Non-zero exit codes display stderr inline

---

### 9. AI Code Review on File Save

**Renderer-side `AIReviewPanel`** (below Monaco editor in `CodeView`):

```typescript
interface ReviewItem {
  line: number | null;
  severity: 'error' | 'warning' | 'info';
  message: string;
}
```

On file save, sends content + file extension to Ollama via a new IPC handler `agent:reviewCode`. The handler constructs a prompt requesting a JSON array of `ReviewItem`. The renderer parses the response; on malformed JSON it shows "Review unavailable". Items are grouped by severity in a collapsible panel. Line numbers are rendered as buttons that call `editor.revealLineInCenter(line)` on the Monaco instance.

---

### 10. Run Tests and Show Results Inline

**Main process — `agent:runTests` IPC handler:**

```typescript
interface TestResult {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  duration?: number;
  failureMessage?: string;
  stackTrace?: string;
}

interface TestRunResult {
  passed: number;
  failed: number;
  skipped: number;
  tests: TestResult[];
  rawOutput: string;
}
```

Test command detection order:
1. `package.json` → `scripts.test`, `scripts.vitest`, `scripts.jest`
2. `Makefile` → `test:` target
3. `localStorage` key `code:testCommand:{cwd}`

Output parsing: regex-based extraction of test names and statuses from common formats (Jest/Vitest TAP-like output). Falls back to showing raw output if parsing fails.

**Renderer — `TestResultsPanel`** (below editor in `CodeView`): pass/fail/skip counts, expandable test rows, progress indicator while running, disabled "Run Tests" button during execution.

---

### 11. RAG over Project Files

**Renderer-side `RAGIndexer`** (in-memory, no main-process involvement):

```typescript
interface Chunk {
  path: string;
  chunk: string;
  embedding: number[];  // TF-IDF bag-of-words vector
}
```

**Indexing pipeline:**
1. Call `window.api.getFileTree()` to enumerate files
2. Filter: exclude `node_modules`, `.git`, `out`, `dist`; skip files > 100 KB
3. Read each file via `window.api.readFile()`
4. Split into chunks of ≤ 500 tokens (approximate: 1 token ≈ 4 chars → 2000 chars per chunk)
5. Compute TF-IDF embedding per chunk against the corpus vocabulary

**Retrieval:** cosine similarity between query TF-IDF vector and each chunk embedding; return top 5. Prepend as a `<context>` block to the Ollama prompt.

**Renderer additions to `ChatView`:** "Index Project" button (shown when `cwd` is set), "Index active (N files)" badge, "Clear Index" button.

---

### 12. Export Chat to Markdown

**Main process — `agent:exportChat` IPC handler:**
- Receives formatted Markdown string + default filename
- Calls `dialog.showSaveDialog` with `.md` filter
- Writes file with `fs.writeFileSync`
- On error, calls `dialog.showErrorBox`

**Renderer — `ExportChat`** utility function:
```typescript
function formatChatAsMarkdown(chat: Chat, messages: Message[]): string
function buildDefaultFilename(title: string, date: Date): string  // {title}-{YYYY-MM-DD}.md
```

"Export" button added to `ChatView` toolbar, visible when `messages.length > 0`.

---

### 13. Voice Input

**Renderer-side `VoiceRecorder`** (hook):

```typescript
function useVoiceRecorder(onTranscript: (text: string) => void): {
  recording: boolean;
  supported: boolean;
  start: () => void;
  stop: () => void;
}
```

Uses `window.SpeechRecognition || window.webkitSpeechRecognition`. Sets `continuous: false`, `interimResults: true`. Interim results update the composer textarea value. Final result inserts the transcript and stops. If the API is unavailable or `getUserMedia` is denied, `supported` is `false` and the button is disabled with a tooltip.

Microphone button added to `ChatView` composer row.

---

### 14. Workspace Profiles

**Renderer-side `WorkspaceManager`:**

```typescript
interface Workspace {
  id: string;
  name: string;
  sshProfileIds: string[];
  chatIds: string[];
  openFilePaths: string[];
  cwd: string;
}

const WORKSPACES_KEY = 'workspaces:list';

function loadWorkspaces(): Workspace[]
function saveWorkspaces(ws: Workspace[]): void
```

**`WorkspaceSelector` component** in `AppLayout` titlebar: dropdown showing active workspace name; options to create, switch, save current state, and delete. Delete is disabled when only one workspace exists.

Switching a workspace calls existing `AppLayout` state setters: `setCwd`, `setCurrentChatId`, `setOpenFiles`, and triggers `loadFileTree`. SSH profiles are filtered to those in `sshProfileIds`.

---

## Data Models

### New types added to `renderer/src/types.d.ts`

```typescript
export interface TunnelInfo {
  id: string;
  sessionId: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
}

export interface SFTPEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: number;
}

export interface ServerMetrics {
  sessionId: string;
  cpu: number;
  ramUsedMB: number;
  ramTotalMB: number;
  diskPct: number;
  ts: number;
}

export interface ServerSnapshot {
  profileId: string;
  date: string;
  os: string;
  uptime: string;
  diskSummary: string;
  ramSummary: string;
  topProcesses: string[];
  failedServices: string[];
  ipAddresses: string[];
  collectedAt: number;
}

export interface ReviewItem {
  line: number | null;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface TestResult {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  duration?: number;
  failureMessage?: string;
  stackTrace?: string;
}

export interface TestRunResult {
  passed: number;
  failed: number;
  skipped: number;
  tests: TestResult[];
  rawOutput: string;
}

export interface Chunk {
  path: string;
  chunk: string;
  embedding: number[];
}

export interface Workspace {
  id: string;
  name: string;
  sshProfileIds: string[];
  chatIds: string[];
  openFilePaths: string[];
  cwd: string;
}
```

### localStorage keys

| Key | Content |
|-----|---------|
| `ssh:snapshots:{profileId}:{YYYY-MM-DD}` | `ServerSnapshot` JSON |
| `workspaces:list` | `Workspace[]` JSON |
| `code:testCommand:{cwd}` | custom test command string |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Tunnel registration

*For any* valid combination of `(localPort, remoteHost, remotePort)`, submitting the tunnel form should result in the tunnel appearing in the session's active tunnel list with the correct field values.

**Validates: Requirements 1.3**

---

### Property 2: Tunnel cleanup on disconnect

*For any* session with any number of active tunnels, disconnecting the session should result in the tunnel list for that session being empty.

**Validates: Requirements 1.7**

---

### Property 3: Tunnel IPC event emission

*For any* tunnel open or close operation, the `ssh:tunnelUpdate` IPC event should be emitted carrying the updated tunnel list for the affected session.

**Validates: Requirements 1.8**

---

### Property 4: Metrics parsing correctness

*For any* valid output string from `vmstat 1 2 | tail -1 && free -m | grep Mem && df -h / | tail -1`, the metrics parser should extract a `cpu` value in [0, 100], a `ramUsedMB` ≤ `ramTotalMB`, and a `diskPct` in [0, 100].

**Validates: Requirements 3.2**

---

### Property 5: Snapshot persistence round-trip

*For any* `ServerSnapshot` object, serialising it to `localStorage` and then deserialising it should produce an object that is deeply equal to the original.

**Validates: Requirements 4.4**

---

### Property 6: Anomaly detection coverage

*For any* terminal data chunk containing one of the defined anomaly patterns (CPU idle < 10%, disk > 90%, OOM message, service failure, permission denied), the `detectAnomalies` function should return at least one matching anomaly.

**Validates: Requirements 5.1, 5.2**

---

### Property 7: Anomaly rate limiting

*For any* anomaly pattern that fires more than 3 times within a 5-minute window for the same session, subsequent detections within the 10-minute suppression window should not produce new hints.

**Validates: Requirements 5.3, 5.5**

---

### Property 8: Script emptiness validation

*For any* string that, after removing blank lines and lines starting with `#`, contains no remaining content, the script validator should classify it as empty and not display it as a valid generated script.

**Validates: Requirements 7.7**

---

### Property 9: Git commit command construction

*For any* non-empty commit message string `m`, the Git client should construct the command `git add -A && git commit -m "<m>"` with `m` correctly escaped.

**Validates: Requirements 8.5**

---

### Property 10: Code review JSON parsing

*For any* string that is not valid JSON or is an empty string, the review parser should return an error state (not throw) and the review panel should display "Review unavailable".

**Validates: Requirements 9.6**

---

### Property 11: Code review result replacement

*For any* sequence of file save events, the review panel should always display the review results corresponding to the most recently saved file, not any earlier file.

**Validates: Requirements 9.7**

---

### Property 12: Test command detection

*For any* project directory containing a `package.json` with a `test`, `vitest`, or `jest` script, or a `Makefile` with a `test:` target, the test command detector should return the correct command string.

**Validates: Requirements 10.2**

---

### Property 13: Test output parsing

*For any* test runner output string, the parser should extract `passed + failed + skipped` counts that sum to the total number of test entries found in the output.

**Validates: Requirements 10.4**

---

### Property 14: RAG chunk size invariant

*For any* file content string, every chunk produced by the RAG indexer should contain at most 500 tokens (approximated as 2000 characters).

**Validates: Requirements 11.2**

---

### Property 15: RAG retrieval ordering

*For any* query string and non-empty chunk index, the top-5 retrieved chunks should all have cosine similarity ≥ the similarity of any chunk not in the top 5.

**Validates: Requirements 11.4**

---

### Property 16: RAG partial failure tolerance

*For any* set of files where a subset throws read errors, the indexer should index all non-failing files and the resulting index should contain chunks only from the successfully read files.

**Validates: Requirements 11.7**

---

### Property 17: Chat export Markdown format

*For any* chat with a non-empty message list, the exported Markdown should begin with `# {chat title}`, every user message should be prefixed with `**You:**`, and every assistant message should be prefixed with `**AI:**`.

**Validates: Requirements 12.2**

---

### Property 18: Export filename format

*For any* chat title string and date, the generated default filename should match the pattern `{sanitised-title}-{YYYY-MM-DD}.md`.

**Validates: Requirements 12.3**

---

### Property 19: Workspace persistence round-trip

*For any* `Workspace` object, saving it to `localStorage` and then loading it should produce an object that is deeply equal to the original.

**Validates: Requirements 14.2**

---

### Property 20: Workspace deletion preserves underlying data

*For any* workspace deletion, the workspace should be removed from the list, but all SSH profiles, chat IDs, and file paths that were referenced by that workspace should remain accessible in their respective stores.

**Validates: Requirements 14.5**

---

### Property 21: Single workspace delete protection

*For any* app state where exactly one workspace exists, the delete button for that workspace should be in a disabled state.

**Validates: Requirements 14.6**

---

## Error Handling

| Scenario | Handling |
|----------|----------|
| `forwardOut` fails (port in use, ssh2 error) | Display error message in `TunnelPanel`; do not crash |
| SFTP operation fails | Display error inline in `SFTPPanel`; keep panel open |
| Metrics `execCommand` timeout/error | Skip sample silently; continue polling |
| Snapshot command failure | Record error string in that field; proceed with remaining commands |
| AI returns malformed JSON (snapshot, review, script) | Show fallback message; offer retry where applicable |
| Git command non-zero exit | Display stderr inline in `GitPanel` |
| Test runner timeout (60s) | Return partial output with a timeout notice |
| RAG file read error | Skip file; log path to console; continue indexing |
| File export write failure | `dialog.showErrorBox` with error message |
| SpeechRecognition unavailable / permission denied | Disable microphone button; show tooltip |

---

## Testing Strategy

### Unit Tests (example-based)

- `MetricsMonitor` parser: specific vmstat/free/df output strings → expected metric values
- `AnomalyDetector`: specific terminal chunks → expected anomaly types
- `RAGIndexer.chunk`: specific file content → expected chunk count and sizes
- `WorkspaceManager`: save/load round-trip with a concrete workspace object
- `formatChatAsMarkdown`: specific message array → expected Markdown string
- `buildDefaultFilename`: specific title + date → expected filename
- `detectTestCommand`: specific `package.json` content → expected command
- `parseTestOutput`: specific Jest/Vitest output → expected `TestRunResult`
- `parseReviewItems`: valid JSON, malformed JSON, empty string → expected outcomes

### Property-Based Tests

Property-based testing is appropriate here because several components are pure transformation functions (parsers, formatters, validators) with large input spaces where edge cases matter.

**Library:** [fast-check](https://github.com/dubzzz/fast-check) (TypeScript-native, no external dependencies)

**Configuration:** minimum 100 iterations per property test.

**Tag format:** `// Feature: agent-feature-expansion, Property {N}: {property_text}`

Each correctness property above maps to one property-based test:

| Property | Test description | Generator |
|----------|-----------------|-----------|
| P4 | Metrics parsing correctness | Arbitrary vmstat/free/df-shaped strings with numeric fields |
| P5 | Snapshot round-trip | Arbitrary `ServerSnapshot` objects |
| P6 | Anomaly detection coverage | Strings containing injected anomaly patterns |
| P7 | Anomaly rate limiting | Sequences of anomaly events with timestamps |
| P8 | Script emptiness validation | Strings composed only of blank lines and `#`-prefixed lines |
| P9 | Git commit command construction | Arbitrary non-empty strings (including special chars, quotes) |
| P10 | Review JSON parsing | Arbitrary non-JSON strings and empty strings |
| P11 | Review result replacement | Sequences of file save events |
| P12 | Test command detection | Arbitrary `package.json` objects with script fields |
| P13 | Test output parsing | Arbitrary test output strings with varying pass/fail counts |
| P14 | RAG chunk size invariant | Arbitrary file content strings of varying length |
| P15 | RAG retrieval ordering | Arbitrary query strings and chunk arrays |
| P16 | RAG partial failure tolerance | Arbitrary file sets with random read-error subsets |
| P17 | Chat export Markdown format | Arbitrary `Message[]` arrays |
| P18 | Export filename format | Arbitrary chat title strings and dates |
| P19 | Workspace round-trip | Arbitrary `Workspace` objects |
| P20 | Workspace deletion preserves data | Arbitrary workspace lists with deletion targets |
| P21 | Single workspace delete protection | App states with exactly one workspace |

Properties 1–3 (tunnel management) are integration-level and are covered by integration tests against a mock `net.Server` and mock `ssh2` client.

### Integration Tests

- Tunnel open/close lifecycle with mock `ssh2` client
- SFTP upload/download with mock SFTP subsystem
- Snapshot collection with mock `execCommand` responses
- Git panel operations with mock `agent:runCommand` responses
- Chat export with mock `dialog.showSaveDialog`
