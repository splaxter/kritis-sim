/**
 * Shell Engine Type Definitions
 */

import { Skills } from '@kritis/shared';

// ============================================================================
// Virtual Filesystem Types
// ============================================================================

export interface VFSPermissions {
  owner: { read: boolean; write: boolean; execute: boolean };
  group: { read: boolean; write: boolean; execute: boolean };
  other: { read: boolean; write: boolean; execute: boolean };
  /** Wie bei /tmp: Jeder darf anlegen, aber nur Eigenes loeschen. */
  sticky?: boolean;
}

export interface VFSNode {
  name: string;
  type: 'file' | 'directory' | 'symlink';
  permissions: VFSPermissions;
  owner: string;
  group: string;
  size: number;
  created: Date;
  modified: Date;
  content?: string;
  children?: Map<string, VFSNode>;
  target?: string;
}

export interface VFSState {
  root: VFSNode;
  currentPath: string;
  currentUser: string;
  currentGroup: string;
  homeDirectory: string;
  env: Record<string, string>;
}

// ============================================================================
// Result Type (for error handling)
// ============================================================================

export type Result<T, E = string> =
  | { ok: true; value: T }
  | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

// ============================================================================
// Command Types
// ============================================================================

export interface ParsedArgs {
  command: string;
  positional: string[];
  flags: Record<string, boolean>;
  options: Record<string, string>;
  raw: string;
  /** Alle Woerter samt Befehl, nach Anfuehrungszeichen und Platzhaltern (`xargs`, `sed -e … -e …`). */
  argv?: string[];
}

export interface CommandResult {
  /**
   * Der letzte Umbruch darf fehlen: `a` und `a\n` sind beide die Zeile „a",
   * `\n` ist eine leere Zeile, '' ist gar keine Ausgabe.
   */
  output: string;
  /** Die Ausgabe endet OHNE Umbruch (`echo -n`, `printf 'a'`). */
  offen?: boolean;
  exitCode: number;
  error?: string;
  sideEffects?: CommandSideEffect[];
  clearScreen?: boolean;
  /**
   * Set when the command wants ANOTHER input line (password prompt etc.).
   * The UI shows `prompt` (masking input if `mask`) and feeds the typed line
   * to ShellEngine.continueInput instead of executing it.
   */
  pendingInput?: { prompt: string; mask: boolean };
}

export interface CommandSideEffect {
  type: 'skill_gain' | 'flag_set' | 'stress_change' | 'solution';
  payload: Record<string, unknown>;
}

/**
 * One player-issued command line, as recorded by the ShellEngine execution log.
 * Exactly one attempt per OUTER execute() (chained `a && b` is one line; sudo
 * and other internal re-entries never open a second attempt). The attempt stays
 * open across password prompts and is finalised once no more input is owed.
 * Passwords are never stored — only the original command line.
 */
/**
 * One actually-EXECUTED pipeline command of an outer input. Short-circuited
 * chain segments (`a && b` with a failing, `a || b` with a succeeding) are
 * never recorded, and a pipeline is split into its individual commands, each
 * with ITS OWN exit code — the granularity `commandRan` stateGoals match
 * against. Neither a chained decoy (`ok-cmd || echo target-name`) nor a
 * pipeline decoy (`cat missing-target | echo ok`, whose pipeline exit code
 * comes from the succeeding echo) can satisfy a matcher via a combined
 * command string.
 */
export interface CommandStageAttempt {
  command: string;
  exitCode: number;
  /** Host id the stage started on. */
  host: string;
}

export interface CommandAttempt {
  command: string;
  sequence: number;
  hostBefore: string;
  hostAfter: string;
  exitCode: number;
  authMethod?: 'publickey' | 'password';
  /**
   * Executed pipeline commands (see CommandStageAttempt). Optional so
   * hand-constructed attempts in tests stay valid; the engine always fills it.
   * FeedbackRules keep matching the OUTER entry; `commandRan` matches stages.
   */
  stages?: CommandStageAttempt[];
}

// ============================================================================
// Ansible run records (for ansibleRan stateGoals)
// ============================================================================

export type AnsibleRunMode = 'syntax-check' | 'check' | 'apply';

/** One recorded ansible-playbook invocation; `playbook` is stored as basename. */
export interface AnsibleRunRecord {
  playbook: string;
  mode: AnsibleRunMode;
  ok: boolean;
}

export interface ExecutionContext {
  vfs: VirtualFilesystemInterface;
  env: Record<string, string>;
  stdin?: string;
  shell: ShellState;
  cwd: string;
  user: string;
  /**
   * True when stdout goes to the terminal (last pipeline stage, no redirect).
   * Commands use this like real tools use isatty(): colors and grid layouts
   * only when interactive, plain parseable output when piped/redirected.
   */
  isTty?: boolean;
  /** Terminal width in columns (for grid layouts); 80 when unknown. */
  termCols?: number;
  /** Registry of all commands, so which/type/man/help can answer truthfully. */
  commands?: Map<string, ShellCommand>;
  /**
   * Re-enter the shell (used by sudo/source to run nested commands). The
   * optional stdin lets a wrapper forward its own piped input so
   * `echo x | sudo tee f` reaches the wrapped command.
   */
  execute?: (input: string, stdin?: string) => CommandResult;
  /** Multi-host: state of the host this command runs on. */
  host?: import('./hosts').HostState;
  /**
   * Das Netzbild des Levels: Erreichbarkeit und Namensaufloesung. Alle
   * Messbefehle fragen DIESES Modell — siehe `netzwerk.ts`.
   */
  net?: import('./netzwerk').NetState;
  /** Resolve another registered host by id, hostname or IP. */
  resolveHost?: (nameOrIp: string) => import('./hosts').HostState | undefined;
  /**
   * Open a session on another host (ssh) / leave it (exit). An optional auth
   * `method` records the login (for loggedIn stateGoals) — pass it on ssh's
   * success paths so a passwordless key login is distinguishable from a
   * password login.
   */
  pushSession?: (hostId: string, user: string, method?: 'publickey' | 'password') => void;
  popSession?: () => { closedHostname: string } | null;
  sessionDepth?: number;
  /** Host of the PREVIOUS session frame (where the current ssh came from); undefined at depth 1. */
  sessionSourceHost?: import('./hosts').HostState;
  /**
   * Record an ansible-playbook invocation (for ansibleRan stateGoals) — the
   * command reports every run with its mode and exit status, like pushSession
   * records ssh logins for loggedIn goals.
   */
  recordAnsibleRun?: (run: AnsibleRunRecord) => void;
  /**
   * Structured operand-bound records for stateGoals (see fileCopied /
   * hashComputed / mailboxInspected): commands report what they ACTUALLY
   * operated on (canonical paths / resolved identity), so a goal can bind
   * "the copy was made with cp FROM the original TO the evidence dir" instead
   * of pattern-matching raw command lines.
   */
  recordFileCopy?: (from: string, to: string) => void;
  recordHashComputed?: (path: string, algo: string) => void;
  recordMailboxInspected?: (name: string) => void;
  /**
   * Ask the player for one more input line. Returns the pendingInput result
   * to hand back from execute(); `next` runs on the line typed. Chaining is
   * allowed — `next` may call requestInput again. Requesting input aborts any
   * remaining chain segments / pipeline stages of the current command line
   * (deviation from bash, acceptable for the simulation).
   */
  requestInput: (prompt: string, mask: boolean, next: (line: string) => CommandResult) => CommandResult;
}

export interface CompletionContext {
  vfs: VirtualFilesystemInterface;
  input: string;
  cursorPos: number;
  args: string[];
  argIndex: number;
  currentArg: string;
}

export interface Completion {
  value: string;
  display: string;
  type: 'command' | 'file' | 'directory' | 'option' | 'argument' | 'variable';
  description?: string;
}

export interface ShellCommand {
  name: string;
  aliases?: string[];
  description: string;
  usage: string;
  options?: CommandOption[];

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult;
  getCompletions?(partial: string, ctx: CompletionContext): Completion[];
}

export interface CommandOption {
  short?: string;
  long?: string;
  description: string;
  takesValue?: boolean;
}

// ============================================================================
// Shell State
// ============================================================================

export interface ShellState {
  type: 'bash' | 'powershell';
  history: HistoryEntry[];
  historyIndex: number;
  aliases: Record<string, string>;
  exitCode: number;
  env: Record<string, string>;
}

export interface HistoryEntry {
  command: string;
  timestamp: Date;
}

// ============================================================================
// Network Simulation
// ============================================================================

export interface NetworkConfig {
  hostname: string;
  interfaces: NetworkInterface[];
  dnsServers: string[];
  hosts: Record<string, string>;
  pingResponses: Record<string, PingResponse>;
  portResponses: Record<string, PortResponse>;
}

export interface NetworkInterface {
  name: string;
  ipv4?: string;
  ipv6?: string;
  mac?: string;
  status: 'up' | 'down';
  type: 'ethernet' | 'loopback' | 'wireless';
}

export interface PingResponse {
  reachable: boolean;
  latency?: number;
  ttl?: number;
  error?: string;
}

export interface PortResponse {
  open: boolean;
  service?: string;
}

// ============================================================================
// VFS Interface
// ============================================================================

export interface VirtualFilesystemInterface {
  // State
  getCurrentPath(): string;
  setCurrentPath(path: string): Result<void>;
  getUser(): string;
  setUser(user: string): void;
  getEnv(key: string): string | undefined;
  setEnv(key: string, value: string): void;

  // Path operations
  resolvePath(path: string): string;
  dirname(path: string): string;
  basename(path: string): string;
  join(...parts: string[]): string;

  // Node operations
  exists(path: string): boolean;
  isFile(path: string): boolean;
  isDirectory(path: string): boolean;
  stat(path: string): Result<VFSNode>;
  readFile(path: string): Result<string>;
  readDirectory(path: string): Result<VFSNode[]>;
  writeFile(path: string, content: string): Result<void>;
  appendFile(path: string, content: string): Result<void>;
  mkdir(path: string, recursive?: boolean): Result<void>;
  remove(path: string, recursive?: boolean): Result<void>;
  copy(src: string, dest: string, recursive?: boolean): Result<void>;
  move(src: string, dest: string): Result<void>;

  // Helper methods (used by index.ts)
  addDirectory(path: string): void;
  addFile(path: string, content: string): void;

  // Permissions
  checkPermission(path: string, action: 'read' | 'write' | 'execute'): boolean;
  chmod(path: string, mode: string): Result<void>;
  /** Omitting owner (undefined) changes only the group. */
  chown(path: string, owner: string | undefined, group?: string, recursive?: boolean): Result<void>;

  // Completion helpers
  getPathCompletions(partial: string): Completion[];

  // Glob
  glob(pattern: string): string[];
}

// ============================================================================
// Shell Engine Interface
// ============================================================================

export interface ShellEngineInterface {
  // Execution
  execute(input: string): CommandResult;
  executeCommand(name: string, args: ParsedArgs, stdin?: string, isTty?: boolean): CommandResult;
  getExecutionLog(): CommandAttempt[];

  // Interactive input continuations
  continueInput(line: string): CommandResult;
  hasPendingInput(): boolean;
  getPendingPrompt(): { prompt: string; mask: boolean } | null;
  cancelPendingInput(): void;

  // Completion
  complete(input: string, cursorPos: number): Completion[];

  // History
  addToHistory(command: string): void;
  getHistory(): HistoryEntry[];
  navigateHistory(direction: 'up' | 'down'): string | undefined;

  // State
  getState(): ShellState;
  getVfs(): VirtualFilesystemInterface;
  getEnv(): Record<string, string>;
  setEnv(key: string, value: string): void;
}
