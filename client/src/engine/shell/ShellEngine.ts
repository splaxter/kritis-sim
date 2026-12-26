/**
 * Shell Engine - Command parsing, execution, and shell features
 */

import {
  ShellEngineInterface,
  ShellState,
  ShellCommand,
  ParsedArgs,
  CommandResult,
  ExecutionContext,
  Completion,
  HistoryEntry,
  VirtualFilesystemInterface,
  CompletionContext,
  AnsibleRunRecord,
  AnsibleRunMode,
  CommandAttempt,
} from './types';
import { HostState, wrapVfsAsHost } from './hosts';
import { darfSchreiben, grund, mitRechten } from './rechte';
import { NetState, emptyNetState } from './netzwerk';
import {
  alsText, bloecke, freieZeichen, klammerEnde, leseFor, loeseKlammern, mitUmbruch,
  ohneLetztenUmbruch, rechne, trennzeichen, type ForSchleife,
} from './quoting';

/**
 * Canonical algo names for hash records: command names ('sha256sum') and
 * Get-FileHash algorithms ('SHA256') both normalize to 'sha256' etc., so
 * goals compare one vocabulary regardless of which tool produced the record.
 */
function normalizeHashAlgo(algo: string): string {
  return algo.toLowerCase().replace(/sum$/, '');
}

/**
 * Was an SSH login to `target` from a source with `sourceIp` admitted
 * specifically by a source-SCOPED allow — i.e. the target was already locked
 * to bastion-only (firewall up, default deny, NO global from-less allow-22,
 * and a from-scoped allow-22 matching the source)? Evaluated at login time so
 * a loggedIn goal can require the hop to have happened AFTER the lockdown.
 */
function admittedViaScopedRule(target: HostState, sourceIp?: string): boolean {
  const fw = target.firewall;
  if (!fw.enabled) return false;
  if (fw.defaultIncoming !== 'deny') return false;
  const rules22 = fw.rules.filter(r => r.port === 22 && (!r.proto || r.proto === 'tcp'));
  if (rules22.some(r => r.action === 'allow' && !r.from)) return false; // a global door is open
  return sourceIp !== undefined && rules22.some(r => r.action === 'allow' && r.from === sourceIp);
}

/** Ein- oder Ausgabeumlenkung; `file` ist noch das rohe Wort aus der Zeile. */
interface Redirect {
  type: '<' | '>' | '>>';
  strom: 'out' | 'err' | 'beide';
  file: string;
  dup?: 'out' | 'err';
}

/** Wohin ein Ausgabestrom fliesst. */
type Strom =
  | { art: 'out' | 'err' | 'null' }
  | { art: 'datei'; file: string; path: string; anhaengen: boolean };

const NULL_DEVICE = '/dev/null';
const SYNTAX_NEWLINE = "bash: syntax error near unexpected token `newline'";

/** Eine Ersetzung ist gescheitert (`$((1/0))`): Der Befehl laeuft nicht. */
class ExpansionError extends Error {}

export class ShellEngine implements ShellEngineInterface {
  private commands: Map<string, ShellCommand> = new Map();
  private aliases: Map<string, string> = new Map();
  private state: ShellState;
  private termCols = 80;
  private hosts = new Map<string, HostState>();
  /** Bottom entry is the local session; ssh pushes, exit pops (never below 1). */
  private sessionStack: { hostId: string; user: string }[] = [];
  /** Successful SSH logins as `${hostId}::${method}`; survives session pop. */
  private loginRecords = new Set<string>();
  /** Every ansible-playbook invocation (playbook stored as basename). */
  private ansibleRuns: AnsibleRunRecord[] = [];
  /** Set while a command waits for another input line (password prompt etc.). */
  private pendingContinuation: ((line: string) => CommandResult) | null = null;
  private pendingPrompt: { prompt: string; mask: boolean } | null = null;
  /** One CommandAttempt per outer player command, in issue order. */
  private executionLog: CommandAttempt[] = [];
  /** Re-entry counter: only the outermost execute (0→1) opens an attempt. */
  private executionDepth = 0;
  /** Monotonic, 1-based attempt sequence. */
  private attemptSeq = 0;
  /**
   * The attempt of the current/most-recent outer command. Stays non-null across
   * password prompts (execute→continueInput) until finalised, so it is NOT tied
   * to executionDepth.
   */
  private openAttempt: CommandAttempt | null = null;

  /**
   * Pipeline command that returned pendingInput (password prompt): its exit
   * code is unknown until the continuation settles, so it is parked here and
   * turned into a recorded stage by closeOpenAttempt with the final exit code.
   */
  private pendingStage: { command: string; host: string } | null = null;

  /**
   * Structured file-read record: every SUCCESSFUL content read a COMMAND
   * performed (via the instrumented ctx.vfs handed to implementations, plus
   * `< file` input redirection), with the canonical absolute path and host.
   * This is what `fileRead` stateGoals evaluate — role-independent semantics
   * that a regex over raw command lines cannot provide (`grep -v ziel.txt
   * andere.txt` uses the target name as a PATTERN and never reads the file).
   * Engine internals (append rewrites, ssh key checks, unit preconditions,
   * sshd refresh) use the raw host vfs and are never recorded.
   */
  private fileReads: { path: string; host: string }[] = [];

  /**
   * Operand-bound tool records: what cp/Copy-Item actually copied (final
   * resolved destination), what the hash tools actually digested, and which
   * mailbox Get-Mailbox actually resolved. These bind stateGoals to the REAL
   * operands — a cp of some unrelated file or a Get-Mailbox that resolved a
   * different identity can never satisfy a bound goal.
   */
  private fileCopies: { from: string; to: string; host: string }[] = [];
  /** Hash records store the NORMALIZED algo ('sha256' | 'sha1' | 'md5') and,
   *  when the producing stage redirected stdout, the canonical target file —
   *  the link between "digest was computed" and "digest landed in THIS list". */
  private hashesComputed: { path: string; algo: string; host: string; writtenTo?: string }[] = [];
  private mailboxesInspected: { name: string; host: string }[] = [];

  /**
   * Canonical stdout-redirect target of the CURRENTLY executing stage (null =
   * no redirect). This is the LAST `>`/`>>` of the stage — bash applies all of
   * them but only the last receives the content. Save/restored per stage so
   * records made inside a command note where their output actually goes.
   */
  private stageOutTarget: string | null = null;

  /**
   * Hash records made during a redirected stage are PENDING until the redirect
   * write succeeds: a `sha256sum kopie > hashes.txt` whose write FAILS must not
   * leave a writtenTo record behind (it would vouch for a hash list that was
   * never fed). null = current stage has no stdout redirect → records commit
   * directly. Save/restored per stage like stageOutTarget.
   */
  private pendingHashRecords:
    | { path: string; algo: string; host: string; writtenTo?: string }[]
    | null = null;

  /**
   * Das Netzbild des Levels — was `ping`, `nc`, `Test-NetConnection` und die
   * Namensaufloesung befragen. Ohne Saat gilt die Standardtabelle, damit
   * bestehende Level ihre Messungen behalten.
   */
  private net: NetState = emptyNetState();

  /** >0, solange `$(…)` laeuft: keine Terminalausgabe, Stroeme getrennt. */
  private captureDepth = 0;
  /** >0, solange eine Schleife laeuft, deren Stroeme verschiedene Ziele haben. */
  private getrennt = 0;
  private expansionErrors: string[] = [];

  constructor(
    vfs: VirtualFilesystemInterface,
    shellType: 'bash' | 'powershell' = 'bash'
  ) {
    const local = wrapVfsAsHost(vfs, undefined, shellType);
    this.hosts.set(local.id, local);
    this.sessionStack.push({ hostId: local.id, user: vfs.getUser() });
    this.state = {
      type: shellType,
      history: [],
      historyIndex: -1,
      aliases: {},
      exitCode: 0,
      env: {},
    };

    // Default aliases
    if (shellType === 'bash') {
      this.aliases.set('ll', 'ls -la');
      this.aliases.set('la', 'ls -a');
      this.aliases.set('l', 'ls -CF');
      this.aliases.set('..', 'cd ..');
      this.aliases.set('...', 'cd ../..');
    }
  }

  // ============================================================================
  // Command Registration
  // ============================================================================

  registerCommand(command: ShellCommand): void {
    this.commands.set(command.name, command);
    if (command.aliases) {
      for (const alias of command.aliases) {
        this.commands.set(alias, command);
      }
    }
  }

  registerCommands(commands: ShellCommand[]): void {
    for (const cmd of commands) {
      this.registerCommand(cmd);
    }
  }

  getCommand(name: string): ShellCommand | undefined {
    return this.commands.get(name);
  }

  getAllCommands(): ShellCommand[] {
    // Get unique commands (exclude aliases pointing to same command)
    const seen = new Set<ShellCommand>();
    const result: ShellCommand[] = [];
    for (const cmd of this.commands.values()) {
      if (!seen.has(cmd)) {
        seen.add(cmd);
        result.push(cmd);
      }
    }
    return result;
  }

  // ============================================================================
  // Execution
  // ============================================================================

  execute(input: string, initialStdin?: string): CommandResult {
    // While an input line is owed, refuse to run anything: re-show the prompt.
    // Callers should route the line through continueInput instead.
    if (this.pendingContinuation) {
      return { output: '', exitCode: 1, pendingInput: { ...this.pendingPrompt! } };
    }

    const trimmed = input.trim();

    if (!trimmed) {
      return { output: '', exitCode: 0 };
    }

    // Only the outermost execute opens an attempt. Internal re-entries
    // (sudo/source via ctx.execute) run at depth ≥1 and reuse the open attempt.
    const outer = this.executionDepth === 0;
    if (outer) {
      const hostId = this.getCurrentHost().id;
      this.openAttempt = {
        command: trimmed,
        sequence: ++this.attemptSeq,
        hostBefore: hostId,
        hostAfter: hostId,
        exitCode: 0,
        stages: [],
      };
    }
    this.executionDepth++;
    try {
      // Command chaining (;, &&, ||) has the lowest precedence, so split it
      // first. A single segment with no operators falls through to
      // executePipeline. initialStdin lets a wrapper (sudo) forward its own
      // piped stdin so `echo x | sudo tee f` reaches tee — the first stage
      // would otherwise get no stdin.
      const result = this.executeChain(trimmed, initialStdin);
      if (outer) this.settleAttempt(result);
      return result;
    } catch (err) {
      // Defensive: an unexpected throw in the stage plumbing (not a command,
      // which executeCommand already catches) must still close the attempt —
      // one entry per outer command, always. Degrades to a failed entry.
      if (outer) this.closeOpenAttempt(1);
      throw err;
    } finally {
      this.executionDepth--;
    }
  }

  /** Snapshot of the execution log (one entry per finalised outer command). */
  getExecutionLog(): CommandAttempt[] {
    return [...this.executionLog];
  }

  private recordFileRead(path: string, hostId: string): void {
    this.fileReads.push({ path, host: hostId });
  }

  /** Snapshot of all operand-bound hash records (canonical path + algo). */
  getHashesComputed(): { path: string; algo: string; host: string }[] {
    return [...this.hashesComputed];
  }

  /** All recorded copies (canonical from/to + host). */
  getFileCopies(): { from: string; to: string; host: string }[] {
    return [...this.fileCopies];
  }

  /** True iff a copy matching the provided fields was recorded (omitted = any). */
  hasFileCopy(from?: string, to?: string, hostId?: string): boolean {
    return this.fileCopies.some(
      (c) =>
        (!from || c.from === from) &&
        (!to || c.to === to) &&
        (!hostId || c.host === hostId)
    );
  }

  /**
   * True iff a hash was ACTUALLY computed for this canonical path — with the
   * given algorithm when provided ('sha256' | 'sha1' | 'md5', normalized) and,
   * when `writtenTo` is provided, with its stdout redirected into exactly that
   * canonical file (`>` or `>>`).
   */
  hasHashComputed(path: string, algorithm?: string, writtenTo?: string, hostId?: string): boolean {
    const wantedAlgo = algorithm ? normalizeHashAlgo(algorithm) : undefined;
    return this.hashesComputed.some(
      (h) =>
        h.path === path &&
        (!wantedAlgo || h.algo === wantedAlgo) &&
        (!writtenTo || h.writtenTo === writtenTo) &&
        (!hostId || h.host === hostId)
    );
  }

  /** True iff Get-Mailbox actually RESOLVED this identity (case-insensitive). */
  hasMailboxInspected(name: string, hostId?: string): boolean {
    const wanted = name.toLowerCase();
    return this.mailboxesInspected.some(
      (m) => m.name.toLowerCase() === wanted && (!hostId || m.host === hostId)
    );
  }

  /** Snapshot of all successful command file reads (canonical path + host). */
  getFileReads(): { path: string; host: string }[] {
    return [...this.fileReads];
  }

  /**
   * True iff a command successfully read this file's content during the
   * session. `path` is the canonical absolute path; `hostId` restricts the
   * match to reads ON that host (omitted = any host).
   */
  hasFileRead(path: string, hostId?: string): boolean {
    return this.fileReads.some((r) => r.path === path && (!hostId || r.host === hostId));
  }

  /**
   * VFS view handed to command implementations: forwards everything to the
   * current host's vfs and records each SUCCESSFUL readFile with its canonical
   * path — the source of truth for `fileRead` stateGoals. Only commands see
   * this view; engine internals keep using the raw host vfs.
   */
  private instrumentedVfs(): VirtualFilesystemInterface {
    const host = this.getCurrentHost();
    const vfs = host.vfs;
    const record = (path: string) => this.recordFileRead(path, host.id);
    // Windows-Rechte sind ein anderes Modell; hier gelten nur die von Linux.
    const geprueft: Partial<VirtualFilesystemInterface> = this.state.type === 'bash' ? mitRechten(vfs) : {};
    return new Proxy(vfs, {
      get(target, prop) {
        if (prop === 'readFile') {
          return (path: string) => {
            const res = target.readFile(path);
            if (res.ok) record(target.resolvePath(path));
            return res;
          };
        }
        if (Object.hasOwn(geprueft, prop)) return geprueft[prop as keyof VirtualFilesystemInterface];
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  }

  /** Close the open attempt with an explicit exit code (host captured now). */
  private closeOpenAttempt(exitCode: number): void {
    if (!this.openAttempt) return;
    // A segment that was still awaiting input (password prompt) settles with
    // the attempt's final exit code — it only becomes a recorded stage NOW,
    // when its true outcome is known.
    if (this.pendingStage) {
      this.openAttempt.stages?.push({ ...this.pendingStage, exitCode });
      this.pendingStage = null;
    }
    this.openAttempt.exitCode = exitCode;
    this.openAttempt.hostAfter = this.getCurrentHost().id;
    this.executionLog.push(this.openAttempt);
    this.openAttempt = null;
  }

  /** Finalise the open attempt unless the command is still awaiting input. */
  private settleAttempt(result: CommandResult): void {
    if (!this.openAttempt) return;
    if (result.pendingInput) return; // stays open across the prompt
    this.closeOpenAttempt(result.exitCode);
  }

  private executeChain(input: string, initialStdin?: string): CommandResult {
    // Split into segments, recording the operator that PRECEDES each segment.
    const segments = this.splitChain(input);

    let lastResult: CommandResult = { output: '', exitCode: 0 };
    let text = '';
    // Inside `$(…)` stderr must not end up in the captured text.
    const errors: string[] = [];
    const errorsApart = this.captureDepth > 0 || this.getrennt > 0;
    let clearScreen = false;
    let executedAny = false;
    // Forwarded stdin (from a sudo wrapper) feeds only the FIRST segment.
    let pendingInitialStdin = initialStdin;

    for (const { cmd, operator } of segments) {
      // Short-circuit based on the operator before this segment.
      if (operator === '&&' && lastResult.exitCode !== 0) {
        continue;
      }
      if (operator === '||' && lastResult.exitCode === 0) {
        continue;
      }

      // Stage recording happens per PIPELINE COMMAND inside executePipeline —
      // a short-circuited segment never reaches it and is never recorded.
      lastResult = this.executePipeline(cmd, pendingInitialStdin);
      pendingInitialStdin = undefined;
      executedAny = true;
      if (lastResult.clearScreen) {
        clearScreen = true;
        text = '';
      }
      text += lastResult.offen ? lastResult.output : mitUmbruch(lastResult.output);
      if (lastResult.error) {
        if (errorsApart) errors.push(lastResult.error);
        else text = mitUmbruch(text) + mitUmbruch(lastResult.error);
      }
      // A command awaiting input aborts the remaining chain segments —
      // deviation from bash, but keeps hasPendingInput() ⟺ result.pendingInput.
      if (lastResult.pendingInput) {
        break;
      }
    }

    // Single command (no chaining): preserve the raw result, including its
    // error field, so callers can render stderr separately from stdout.
    if (segments.length === 1 && executedAny) {
      return lastResult;
    }

    return {
      ...this.alsAusgabe(text),
      ...(clearScreen ? { clearScreen } : {}),
      ...(errors.length > 0 ? { error: errors.join('\n') } : {}),
      exitCode: lastResult.exitCode,
      ...(lastResult.pendingInput ? { pendingInput: lastResult.pendingInput } : {}),
    };
  }

  /** Exakten Text in die Schreibweise von CommandResult bringen. */
  private alsAusgabe(text: string): Pick<CommandResult, 'output' | 'offen'> {
    return { output: ohneLetztenUmbruch(text), ...(text && !text.endsWith('\n') ? { offen: true } : {}) };
  }

  private executePipeline(input: string, initialStdin?: string): CommandResult {
    const stages = this.splitPipes(input);

    // Real pipelines run EVERY stage, even when an earlier one fails:
    // `grep x missing.log | wc -l` prints grep's error on stderr AND wc's `0`.
    // A failing stage simply contributes empty stdout to the next stage.
    // The pipeline's exit code is the LAST stage's (bash without pipefail).
    // The first stage has NO stdin (undefined); later stages always have one,
    // even if it's empty — that difference matters to grep/wc/cat.
    let stdin: string | undefined = initialStdin;
    let result: CommandResult = { output: '', exitCode: 0 };
    const errors: string[] = [];

    for (let i = 0; i < stages.length; i++) {
      const isLast = i === stages.length - 1;
      // Host where THIS pipe command starts (a stage like `exit` pops the
      // session, but it ran on the host it was typed on).
      const stageHost = this.getCurrentHost().id;
      result = this.executeStage(stages[i], stdin, isLast);
      if (result.error) {
        errors.push(result.error);
      }
      // A stage awaiting input aborts the pipeline: later stages never run.
      if (result.pendingInput) {
        // Its exit code is unknown until the continuation settles — parked and
        // recorded by closeOpenAttempt with the final code.
        if (this.openAttempt) {
          this.pendingStage = { command: stages[i].trim(), host: stageHost };
        }
        this.state.exitCode = result.exitCode;
        return {
          ...result,
          error: errors.length > 0 ? errors.join('\n') : undefined,
        };
      }
      // Record each actually-executed PIPELINE COMMAND with its OWN exit code
      // and host — the granularity `commandRan` stateGoals match against. The
      // pipeline's overall exit code is the last stage's, so without this a
      // `cat missing | echo ok` would look like a successful cat.
      this.openAttempt?.stages?.push({
        command: stages[i].trim(),
        exitCode: result.exitCode,
        host: stageHost,
      });
      stdin = result.output;
    }

    this.state.exitCode = result.exitCode;
    return {
      ...result,
      error: errors.length > 0 ? errors.join('\n') : undefined,
    };
  }

  /**
   * Run a single simple command: expand aliases/env vars, apply I/O
   * redirection (`<`, `>`, `>>`), then execute. `pipedStdin` is the output of
   * the previous pipeline stage (overridden by an explicit `< file`).
   */
  private executeStage(input: string, pipedStdin: string | undefined, isLastStage = true): CommandResult {
    // stderr of `$(…)` belongs to the command that contains it.
    const vorher = this.expansionErrors;
    this.expansionErrors = [];
    try {
      const result = this.runStage(input, pipedStdin, isLastStage);
      const errors = [...this.expansionErrors, ...(result.error ? [result.error] : [])];
      return errors.length > 0 ? { ...result, error: errors.join('\n') } : result;
    } catch (e) {
      if (!(e instanceof ExpansionError)) throw e;
      this.state.exitCode = 1;
      return { output: '', exitCode: 1, error: `bash: ${e.message}` };
    } finally {
      this.expansionErrors = vorher;
    }
  }

  /** A single word after expansion and quote removal (redirect target, assigned value). */
  private expandWord(raw: string): string {
    return this.tokenizeRich(this.expandEnvVars(raw, true))[0]?.value ?? '';
  }

  private runStage(input: string, pipedStdin: string | undefined, isLastStage: boolean): CommandResult {
    // Captured once: redirects apply on the host the stage STARTED on, even
    // when the command itself pops the session (e.g. `exit > file`).
    const vfs = this.getVfs();
    const bash = this.state.type === 'bash';
    const { command: rawCommand, redirects } = this.parseRedirection(this.expandAliases(input));

    // Bare `VAR=value` (no command) is a shell variable assignment.
    // `VAR=1 cmd` is not handled here. The value is NOT split into words:
    // `X=$(cat f)` keeps every line.
    const assign = rawCommand.match(/^(\w+)=/);
    if (assign && !freieZeichen(rawCommand, bash).some((f, i) => f && /\s/.test(rawCommand[i]))) {
      const name = assign[1];
      const value = this.expandWord(rawCommand.slice(assign[0].length));
      this.state.env[name] = value;
      vfs.setEnv(name, value);
      return { output: '', exitCode: 0 };
    }

    const block = bash ? this.leseBlock(rawCommand) : null;
    if (block && 'fehler' in block) {
      return { output: '', exitCode: 2, error: `bash: ${block.fehler}` };
    }

    // A loop expands its words and its body itself, once per round.
    const cmdString = block ? rawCommand : this.expandEnvVars(bash ? this.klammern(rawCommand) : rawCommand);
    let stdin = pipedStdin;

    // Where stdout and stderr end up. Order matters, as in bash:
    // `>f 2>&1` sends both to f, `2>&1 >f` leaves stderr on the terminal.
    let out: Strom = { art: 'out' };
    let err: Strom = { art: 'err' };
    // Every file named by a redirect is created, even if a later one wins.
    const dateien: Extract<Strom, { art: 'datei' }>[] = [];

    for (const r of redirects) {
      const file = this.expandWord(r.file);
      if (r.type === '<') {
        if (!file) return { output: '', exitCode: 2, error: SYNTAX_NEWLINE };
        if (file === NULL_DEVICE) { stdin = ''; continue; }
        const path = vfs.resolvePath(file);
        const read = vfs.readFile(path);
        if (!read.ok) {
          return { output: '', exitCode: 1, error: `bash: ${file}: ${grund(read.error)}` };
        }
        // `< file` is a genuine user-initiated content read (`grep x < f`).
        this.recordFileRead(path, this.getCurrentHost().id);
        stdin = read.value;
        continue;
      }

      let ziel: Strom;
      if (r.dup) {
        ziel = r.dup === 'out' ? out : err;
      } else if (file === NULL_DEVICE || (!bash && /^\$?null$/i.test(r.file))) {
        ziel = { art: 'null' };
      } else if (!file) {
        return { output: '', exitCode: 2, error: SYNTAX_NEWLINE };
      } else {
        ziel = { art: 'datei', file, path: vfs.resolvePath(file), anhaengen: r.type === '>>' };
        // Die Shell oeffnet das Ziel selbst, VOR dem Befehl und mit den Rechten
        // des Angemeldeten: `sudo echo x > /etc/f` scheitert.
        if (bash && !darfSchreiben(vfs, ziel.path)) {
          return { output: '', exitCode: 1, error: `bash: ${file}: Permission denied` };
        }
        dateien.push(ziel);
      }
      if (r.strom !== 'err') out = ziel;
      if (r.strom !== 'out') err = ziel;
    }

    const parsed = this.parseCommand(cmdString);
    const outFile = out.art === 'datei' ? out.path : undefined;
    const isTty = isLastStage && out.art === 'out' && this.captureDepth === 0;
    // Expose THIS stage's canonical redirect target to records made inside the
    // command (hashComputed.writtenTo), and park such records as PENDING until
    // the redirect write actually succeeds. Only a stage WITH its own redirect
    // opens a new context — a nested execute without one (sudo sha256sum … ,
    // source script.sh) INHERITS the outer stage's target and pending buffer,
    // so `sudo sha256sum kopie > hashes.txt` records writtenTo correctly and
    // stays coupled to the OUTER redirect's success.
    const prevOutTarget = this.stageOutTarget;
    const prevPending = this.pendingHashRecords;
    if (outFile) {
      this.stageOutTarget = outFile;
      this.pendingHashRecords = [];
    }
    let result: CommandResult;
    let stagePendingHashes: { path: string; algo: string; host: string; writtenTo?: string }[];
    try {
      // `> datei` alone, or a line that expands to nothing, runs no command.
      result = bash && cmdString === ''
        ? { output: '', exitCode: 0 }
        : block
        ? this.runFor(block, stdin, isTty, out.art !== 'out' || err.art !== 'err')
        : this.executeCommand(parsed.command, parsed, stdin, isTty);
    } finally {
      // Only the redirect-owning stage collects and restores; an inheriting
      // stage leaves the outer context untouched.
      stagePendingHashes = outFile ? (this.pendingHashRecords ?? []) : [];
      this.stageOutTarget = prevOutTarget;
      this.pendingHashRecords = prevPending;
    }

    if (redirects.every(r => r.type === '<')) return result;

    // Deliver both streams. Substitution errors stay on the terminal: they
    // happened before this command's redirects were in place.
    const sammle = (passt: (s: Strom) => boolean): string => {
      let text = '';
      for (const [strom, inhalt] of [[out, result.output], [err, result.error ?? '']] as const) {
        if (!inhalt || !passt(strom)) continue;
        text += (text && !text.endsWith('\n') ? '\n' : '') + inhalt;
      }
      return text;
    };
    for (const d of dateien) {
      // `echo -n x > f` schreibt genau `x`.
      const text = sammle(s => s === d);
      const content = result.offen && d === out ? text : mitUmbruch(text);
      const write = d.anhaengen ? vfs.appendFile(d.path, content) : vfs.writeFile(d.path, content);
      if (!write.ok) {
        // The redirect FAILED — pending hash records are discarded: no list
        // was fed, so nothing may vouch for one.
        return { output: '', exitCode: 1, error: `bash: ${d.file}: ${grund(write.error)}` };
      }
    }
    // Every redirect landed — commit the stage's hash records now.
    this.hashesComputed.push(...stagePendingHashes);
    return {
      output: sammle(s => s.art === 'out'),
      exitCode: result.exitCode,
      error: sammle(s => s.art === 'err') || undefined,
      ...(result.offen && out.art === 'out' ? { offen: true } : {}),
      ...(result.clearScreen && out.art === 'out' ? { clearScreen: true } : {}),
      ...(result.pendingInput && !outFile ? { pendingInput: result.pendingInput } : {}),
    };
  }

  private klammern(text: string): string {
    try {
      return loeseKlammern(text);
    } catch (e) {
      throw new ExpansionError((e as Error).message);
    }
  }

  /** Ist das eine Schleife? Was nur so aussieht, bekommt EINE klare Meldung statt dreier. */
  private leseBlock(command: string): ForSchleife | { fehler: string } | null {
    const wort = command.match(/^[a-z]+(?=\s|$)/)?.[0] ?? '';
    if (/^(do|done|then|else|elif|fi)$/.test(wort)) {
      return { fehler: `syntax error near unexpected token \`${wort}'` };
    }
    if (!/^(for|while|until|if)$/.test(wort)) return null;
    const [block] = bloecke(command, freieZeichen(command, true));
    if (block.offen) return { fehler: 'syntax error: unexpected end of file' };
    if (wort !== 'for') return { fehler: `\`${wort}' gibt es in diesem Terminal nicht, nur \`for x in …; do …; done'` };
    const danach = command.slice(block.bis).trim();
    if (danach) return { fehler: `syntax error near unexpected token \`${danach.split(/\s/)[0]}'` };
    return leseFor(command);
  }

  /** `for`: laeuft in derselben Shell, die Variable behaelt danach ihren letzten Wert. */
  private runFor(schleife: ForSchleife, stdin: string | undefined, isTty: boolean, umgelenkt: boolean): CommandResult {
    const worte = this.worteVon(this.expandEnvVars(this.klammern(schleife.worte)));
    const vfs = this.getVfs();
    const errorsApart = !isTty || umgelenkt || this.captureDepth > 0 || this.getrennt > 0;
    let text = '';
    const errors: string[] = [];
    let last: CommandResult = { output: '', exitCode: 0 };
    let clearScreen = false;
    if (!isTty) this.captureDepth++;
    if (errorsApart) this.getrennt++;
    try {
      for (const [runde, wort] of worte.entries()) {
        this.state.env[schleife.name] = wort;
        vfs.setEnv(schleife.name, wort);
        last = this.execute(schleife.rumpf, runde === 0 ? stdin : undefined);
        if (last.clearScreen) {
          clearScreen = true;
          text = '';
        }
        text += last.offen ? last.output : mitUmbruch(last.output);
        if (last.error) {
          if (errorsApart) errors.push(last.error);
          else text = mitUmbruch(text) + mitUmbruch(last.error);
        }
        // Wie in der Befehlskette: Eine offene Eingabe beendet den Rest.
        if (last.pendingInput) break;
      }
    } finally {
      if (!isTty) this.captureDepth--;
      if (errorsApart) this.getrennt--;
    }
    return {
      ...this.alsAusgabe(text),
      exitCode: last.exitCode,
      ...(errors.length > 0 ? { error: errors.join('\n') } : {}),
      ...(clearScreen ? { clearScreen } : {}),
      ...(last.pendingInput ? { pendingInput: last.pendingInput } : {}),
    };
  }

  executeCommand(name: string, args: ParsedArgs, stdin?: string, isTty = true): CommandResult {
    const canonical = this.resolveName(name);
    const command = this.commands.get(canonical);

    if (!command) {
      // Match the real shells' wording exactly.
      const error = this.state.type === 'powershell'
        ? `${name} : The term '${name}' is not recognized as the name of a cmdlet, function, script file, or operable program, or was misspelled.`
        : `bash: ${name}: command not found`;
      return {
        output: '',
        exitCode: 127,
        error,
      };
    }

    // Every real tool answers `--help` (bash) or `-?` (PowerShell); generate it
    // from the command metadata so players' reflexes work on all commands.
    if ((args.flags['help'] || args.flags['?']) && canonical !== 'help' && canonical !== 'Get-Help') {
      return { output: this.formatHelp(command), exitCode: 0 };
    }

    // Commands get the INSTRUMENTED vfs so their successful content reads
    // land in the file-read record (fileRead stateGoals); engine internals
    // keep using the raw host vfs and are never recorded.
    const vfs = this.instrumentedVfs();
    const ctx: ExecutionContext = {
      vfs,
      env: { ...this.state.env },
      stdin,
      shell: this.state,
      cwd: vfs.getCurrentPath(),
      user: vfs.getUser(),
      isTty,
      termCols: this.termCols,
      commands: this.commands,
      // `sudo ls | wc -l`: Auch der innere Befehl schreibt dann nicht aufs Terminal.
      execute: (input: string, nestedStdin?: string) => {
        if (isTty) return this.execute(input, nestedStdin);
        this.captureDepth++;
        try {
          return this.execute(input, nestedStdin);
        } finally {
          this.captureDepth--;
        }
      },
      host: this.getCurrentHost(),
      net: this.net,
      resolveHost: (nameOrIp: string) => this.resolveHost(nameOrIp),
      pushSession: (hostId: string, user: string, method?: 'publickey' | 'password') =>
        this.pushSession(hostId, user, method),
      popSession: () => {
        const closing = this.getCurrentHost();
        return this.popSession() ? { closedHostname: closing.hostname } : null;
      },
      sessionDepth: this.sessionStack.length,
      sessionSourceHost:
        this.sessionStack.length > 1
          ? this.hosts.get(this.sessionStack[this.sessionStack.length - 2].hostId)
          : undefined,
      recordAnsibleRun: (run: AnsibleRunRecord) => this.recordAnsibleRun(run),
      recordFileCopy: (from: string, to: string) =>
        void this.fileCopies.push({ from, to, host: this.getCurrentHost().id }),
      recordHashComputed: (path: string, algo: string) => {
        const record = {
          path,
          algo: normalizeHashAlgo(algo),
          host: this.getCurrentHost().id,
          // Couples the record to the list it fed: the stage's EFFECTIVE
          // (last) redirect target.
          ...(this.stageOutTarget ? { writtenTo: this.stageOutTarget } : {}),
        };
        // Redirected stages park the record until the write succeeds.
        (this.pendingHashRecords ?? this.hashesComputed).push(record);
      },
      recordMailboxInspected: (name: string) =>
        void this.mailboxesInspected.push({ name, host: this.getCurrentHost().id }),
      requestInput: (prompt: string, mask: boolean, next: (line: string) => CommandResult) => {
        this.pendingContinuation = next;
        this.pendingPrompt = { prompt, mask };
        return { output: '', exitCode: 0, pendingInput: { prompt, mask } };
      },
    };

    try {
      const result = command.execute(args, ctx);
      this.state.exitCode = result.exitCode;
      return result;
    } catch (error) {
      // The command may have armed a continuation before throwing — drop it.
      // Only the pending state is cleared here (NOT the open attempt): the
      // outer execute still settles the attempt with the real exit code (1),
      // so a throwing command is logged as a failure, not a user cancel (130).
      this.pendingContinuation = null;
      this.pendingPrompt = null;
      this.state.exitCode = 1;
      return {
        output: '',
        exitCode: 1,
        error: `${name}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }

  // ============================================================================
  // Interactive input continuations
  // ============================================================================

  /**
   * Feed the pending continuation the line the player typed. Cleared BEFORE
   * the run so a continuation that calls ctx.requestInput again (chaining)
   * lands its new continuation cleanly.
   */
  continueInput(line: string): CommandResult {
    const next = this.pendingContinuation;
    this.pendingContinuation = null;
    this.pendingPrompt = null;
    if (!next) {
      return { output: '', exitCode: 1, error: 'shell: no pending input' };
    }
    // The continuation runs at depth ≥1 so a nested execute it triggers never
    // opens a second attempt; it settles the SAME open attempt from execute.
    this.executionDepth++;
    let result: CommandResult;
    try {
      result = next(line);
      this.state.exitCode = result.exitCode;
    } catch (error) {
      // A throwing continuation must not wedge the engine — even one that
      // re-armed a new continuation before throwing. Close the owed attempt as
      // a failure (exit 1), NOT a user cancel (130), then clear pending state
      // WITHOUT re-closing.
      this.closeOpenAttempt(1);
      this.pendingContinuation = null;
      this.pendingPrompt = null;
      this.state.exitCode = 1;
      this.executionDepth--;
      return {
        output: '',
        exitCode: 1,
        error: `shell: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
    this.executionDepth--;
    this.settleAttempt(result); // closes the attempt unless another prompt is owed
    return result;
  }

  hasPendingInput(): boolean {
    return this.pendingContinuation !== null;
  }

  getPendingPrompt(): { prompt: string; mask: boolean } | null {
    return this.pendingPrompt ? { ...this.pendingPrompt } : null;
  }

  cancelPendingInput(): void {
    this.pendingContinuation = null;
    this.pendingPrompt = null;
    // A genuine user cancel finalises the owed attempt as SIGINT (130).
    this.closeOpenAttempt(130);
  }

  // ============================================================================
  // Quote-aware operator splitting
  // ============================================================================

  /** Split on free-standing `;`, `&&`, `||`, tagging each segment with the operator before it. */
  private splitChain(input: string): { cmd: string; operator: string }[] {
    const frei = trennzeichen(input, this.state.type === 'bash');
    const segments: { cmd: string; operator: string }[] = [];
    let start = 0;
    let operator = '';
    const schneide = (ende: number, next: string) => {
      segments.push({ cmd: input.slice(start, ende).trim(), operator });
      operator = next;
      start = ende + next.length;
    };
    for (let i = 0; i < input.length; i++) {
      if (!frei[i]) continue;
      const zwei = input.slice(i, i + 2);
      if (input[i] === ';') {
        schneide(i, ';');
      } else if (zwei === '&&' || zwei === '||') {
        schneide(i, zwei);
        i++;
      }
    }
    schneide(input.length, '');
    return segments.filter(s => s.cmd.length > 0);
  }

  /** Split on a free-standing single `|` (`||` is handled upstream). */
  private splitPipes(input: string): string[] {
    const frei = trennzeichen(input, this.state.type === 'bash');
    const parts: string[] = [];
    let start = 0;
    for (let i = 0; i < input.length; i++) {
      if (!frei[i] || input[i] !== '|') continue;
      if (input[i + 1] === '|') { i++; continue; }
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
    parts.push(input.slice(start).trim());
    const stages = parts.filter(s => s.length > 0);
    return stages.length > 0 ? stages : [''];
  }

  /**
   * Extract redirections from a simple command: `<`, `>`, `>>`, each output one
   * also as `2>` (stderr), `1>`, `&>` (both) and `2>&1` / `>&2` (join streams).
   * Runs BEFORE expansion, so a `>` inside a variable stays text; `file` is
   * therefore still the raw, unexpanded word.
   */
  private parseRedirection(input: string): { command: string; redirects: Redirect[] } {
    const frei = trennzeichen(input, this.state.type === 'bash');
    const redirects: Redirect[] = [];
    let command = '';
    let i = 0;

    while (i < input.length) {
      const char = input[i];
      if (!frei[i] || (char !== '>' && char !== '<')) {
        command += char;
        i++;
        continue;
      }

      let type: Redirect['type'] = char;
      let strom: Redirect['strom'] = 'out';
      if (char === '>') {
        // Die Stromnummer steht direkt davor und ist ein eigenes Wort:
        // `cat f 2>x` lenkt um, `echo a2>x` schreibt „a2".
        const vorn = command.match(/(^|\s)([12&])$/);
        if (vorn) {
          strom = vorn[2] === '1' ? 'out' : vorn[2] === '2' ? 'err' : 'beide';
          command = command.slice(0, -1);
        }
      }
      i++;
      if (char === '>' && input[i] === '>') {
        type = '>>';
        i++;
      }
      const dup = char === '>' ? input.slice(i).match(/^&([12])(?=\s|$|[<>])/) : null;
      if (dup) {
        redirects.push({ type, strom, file: '', dup: dup[1] === '1' ? 'out' : 'err' });
        i += dup[0].length;
        continue;
      }
      while (input[i] === ' ') i++;
      const start = i;
      while (i < input.length && !(frei[i] && /[\s<>]/.test(input[i]))) i++;
      redirects.push({ type, strom, file: input.slice(start, i) });
    }

    return { command: command.trim(), redirects };
  }

  /** GNU-style --help text generated from a command's own metadata. */
  private formatHelp(command: ShellCommand): string {
    const lines = [`Usage: ${command.usage}`, command.description];
    if (command.options && command.options.length > 0) {
      lines.push('');
      lines.push('Options:');
      for (const opt of command.options) {
        const names = [
          opt.short ? `-${opt.short}` : '',
          opt.long ? `--${opt.long}` : '',
        ].filter(Boolean).join(', ');
        lines.push(`  ${names.padEnd(26)} ${opt.description}`);
      }
    }
    return lines.join('\n');
  }

  // ============================================================================
  // Parsing
  // ============================================================================

  /**
   * Resolve a command name to a registered command. PowerShell is
   * case-insensitive (`get-process` === `Get-Process`), so fall back to a
   * case-folded match there. Bash stays case-sensitive.
   */
  private resolveName(name: string): string {
    if (!name || this.commands.has(name)) return name;
    if (this.state.type === 'powershell') {
      const lower = name.toLowerCase();
      for (const key of this.commands.keys()) {
        if (key.toLowerCase() === lower) return key;
      }
    }
    return name;
  }

  /** Words of an expanded line; unquoted wildcards become paths (from word `ab` on). */
  private worteVon(input: string, ab = 0): string[] {
    return this.tokenizeRich(input).flatMap((tok, index) =>
      index >= ab && !tok.quoted && /[*?]/.test(tok.value) ? this.expandGlob(tok.value) : [tok.value]);
  }

  parseCommand(input: string): ParsedArgs {
    // The command name itself is not glob-expanded.
    const tokens = this.worteVon(input, 1);
    const command = this.resolveName(tokens[0] || '');
    const positional: string[] = [];
    const flags: Record<string, boolean> = {};
    const options: Record<string, string> = {};

    const spec = this.commands.get(command)?.options ?? [];

    // PowerShell parses `-ParameterName value` (single dash, long name,
    // case-insensitive, prefix-abbreviated). Handle it separately from the
    // bash getopt path so `-ComputerName 10.0.0.1` binds instead of turning
    // into a cluster of one-letter flags.
    if (this.state.type === 'powershell') {
      this.parsePowerShellParams(tokens, spec, positional, flags, options);
      return { command, positional, flags, options, raw: input, argv: tokens };
    }

    // Only options the target command declares with `takesValue: true` consume
    // the following token. Without this, a boolean flag greedily swallows the
    // next argument — e.g. `grep -n "185" auth.log` would treat "185" as the
    // value of -n and lose the filename. getopt behaviour, driven by metadata.
    const shortTakesValue = new Set(
      spec.filter(o => o.takesValue && o.short).map(o => o.short as string)
    );
    const longTakesValue = new Set(
      spec.filter(o => o.takesValue && o.long).map(o => o.long as string)
    );

    // echo kennt nur -n und -e, und nur ganz vorne. Alles andere ist Text:
    // `echo "- Punkt"` und `echo -3` duerfen nichts verschlucken.
    if (command === 'echo' && tokens[1] !== '--help') {
      let text = 1;
      while (/^-[neE]+$/.test(tokens[text] ?? '')) {
        for (const char of tokens[text].slice(1)) flags[char] = true;
        text++;
      }
      return { command, positional: tokens.slice(text), flags, options, raw: input, argv: tokens };
    }

    let i = 1;
    while (i < tokens.length) {
      const token = tokens[i];

      if (token.startsWith('--')) {
        // Long option
        const [key, value] = token.slice(2).split('=');
        if (value !== undefined) {
          options[key] = value;
        } else if (
          longTakesValue.has(key) &&
          i + 1 < tokens.length &&
          !tokens[i + 1].startsWith('-')
        ) {
          // `--lines 10` form — only when the command declares a value.
          options[key] = tokens[i + 1];
          i++;
        } else {
          flags[key] = true;
        }
      } else if (token.startsWith('-') && token.length > 1) {
        // Short option(s), possibly clustered (e.g. -in)
        const chars = token.slice(1);
        for (let j = 0; j < chars.length; j++) {
          const char = chars[j];
          if (shortTakesValue.has(char)) {
            const rest = chars.slice(j + 1);
            if (rest.length > 0) {
              // Attached value: -n10
              options[char] = rest;
            } else if (i + 1 < tokens.length) {
              // Separated value: -n 10
              options[char] = tokens[i + 1];
              i++;
            } else {
              flags[char] = true;
            }
            break;
          }
          flags[char] = true;
        }
      } else {
        // Positional argument
        positional.push(token);
      }
      i++;
    }

    return {
      command,
      positional,
      flags,
      options,
      raw: input,
      argv: tokens,
    };
  }

  /**
   * PowerShell-style parameter binding: `-Name value`, `-Name:value`, switch
   * parameters (`-Force`), case-insensitive matching, and unambiguous prefix
   * abbreviation (`-Comp` → `-ComputerName`). Values that don't match a
   * declared parameter fall through as positional arguments, matching how
   * PowerShell binds positional parameters. Results are written under the
   * parameter's declared (canonical) name so handlers read `options['Name']`.
   */
  private parsePowerShellParams(
    tokens: string[],
    spec: { short?: string; long?: string; takesValue?: boolean }[],
    positional: string[],
    flags: Record<string, boolean>,
    options: Record<string, string>
  ): void {
    const longParams = spec.filter(o => o.long).map(o => o.long as string);

    const resolveParam = (typed: string): string | null => {
      const lower = typed.toLowerCase();
      // Exact (case-insensitive) match wins.
      const exact = longParams.find(p => p.toLowerCase() === lower);
      if (exact) return exact;
      // Otherwise an unambiguous prefix, like real PowerShell abbreviation.
      const prefixed = longParams.filter(p => p.toLowerCase().startsWith(lower));
      return prefixed.length === 1 ? prefixed[0] : null;
    };

    let i = 1;
    while (i < tokens.length) {
      const token = tokens[i];

      // `-?` is PowerShell's help switch.
      if (token === '-?') {
        flags['?'] = true;
        i++;
        continue;
      }

      // A parameter looks like `-Word` (letter after the dash). `-5` or a bare
      // `-` is treated as a positional value.
      if (token.length > 1 && token[0] === '-' && /[A-Za-z]/.test(token[1])) {
        const body = token.slice(1);
        const colon = body.indexOf(':');
        const typedName = colon >= 0 ? body.slice(0, colon) : body;
        const inlineValue = colon >= 0 ? body.slice(colon + 1) : undefined;

        const canonical = resolveParam(typedName);
        const declared = canonical
          ? spec.find(o => o.long === canonical)
          : undefined;
        const key = canonical ?? typedName;

        if (inlineValue !== undefined) {
          // `-Param:value` — switches take `:$true/$false`, others a value.
          if (declared && !declared.takesValue) {
            flags[key] = /^(true|\$true)$/i.test(inlineValue);
          } else {
            options[key] = inlineValue;
          }
        } else if (declared?.takesValue && i + 1 < tokens.length && !/^-[A-Za-z]/.test(tokens[i + 1])) {
          options[key] = tokens[i + 1];
          i++;
        } else {
          // Switch parameter, or an unknown `-Flag`.
          flags[key] = true;
        }
      } else {
        positional.push(token);
      }
      i++;
    }
  }

  private tokenize(input: string): string[] {
    return this.tokenizeRich(input).map(t => t.value);
  }

  /**
   * Like tokenize, but records whether each token was (at least partly) quoted.
   * Quoted tokens are exempt from glob expansion, matching shell behaviour
   * (e.g. `grep "a*b" file` must not expand `a*b`).
   */
  private tokenizeRich(input: string): { value: string; quoted: boolean }[] {
    const tokens: { value: string; quoted: boolean }[] = [];
    let current = '';
    let started = false;
    let quotedSoFar = false;
    let inQuote: string | null = null;
    let escape = false;

    const flush = () => {
      if (started) {
        tokens.push({ value: current, quoted: quotedSoFar });
        current = '';
        started = false;
        quotedSoFar = false;
      }
    };

    for (let i = 0; i < input.length; i++) {
      const char = input[i];

      if (escape) {
        current += char;
        started = true;
        // A backslash-escaped wildcard is literal, like a quoted one.
        if (char === '*' || char === '?') quotedSoFar = true;
        escape = false;
        continue;
      }

      // Bash escapes with backslash; PowerShell escapes with backtick — there
      // a backslash is an ordinary character (the PATH separator: C:\inetpub).
      // Without this distinction, typed Windows paths lose every backslash.
      // Inside single quotes it is plain text, inside double quotes it only
      // escapes `$`, `"`, `\`` and itself: `printf 'a\n'` must reach printf intact.
      if (char === '\\' && this.state.type !== 'powershell' && inQuote !== "'") {
        if (inQuote !== '"' || /[$`"\\]/.test(input[i + 1] ?? '')) {
          escape = true;
          continue;
        }
      }

      if (char === '"' || char === "'") {
        started = true;
        quotedSoFar = true;
        if (inQuote === char) {
          inQuote = null;
        } else if (!inQuote) {
          inQuote = char;
        } else {
          current += char;
        }
        continue;
      }

      if (char === ' ' && !inQuote) {
        flush();
        continue;
      }

      current += char;
      started = true;
    }

    flush();
    return tokens;
  }

  /** Expand a glob pattern to matching paths, preserving the directory prefix. */
  private expandGlob(token: string): string[] {
    // `*/` meint nur Ordner und behaelt den Schraegstrich.
    if (this.state.type === 'bash' && /[^/]\/$/.test(token)) {
      const ordner = this.expandGlob(token.slice(0, -1)).filter(p => this.getVfs().isDirectory(p));
      return ordner.length > 0 ? ordner.map(p => `${p}/`) : [token];
    }
    let matches = this.getVfs().glob(token);
    if (this.state.type === 'bash') {
      // Gross und klein zaehlen, und `*` meint keine versteckten Dateien.
      const muster = token.slice(token.lastIndexOf('/') + 1);
      const re = new RegExp(`^${muster.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
      matches = matches.filter(m => {
        const name = this.getVfs().basename(m);
        return re.test(name) && (muster.startsWith('.') || !name.startsWith('.'));
      });
      if (matches.length === 0) return [token];
    }
    // VFS.glob returns the original pattern unchanged when nothing matches;
    // in that case bash leaves the literal pattern in place.
    if (matches.length === 1 && matches[0] === token) {
      return [token];
    }
    // glob() returns absolute paths; re-attach the pattern's directory prefix
    // so `*.txt` expands to bare names and `logs/*.log` keeps the `logs/` part.
    const slash = token.lastIndexOf('/');
    const prefix = slash >= 0 ? token.slice(0, slash + 1) : '';
    return matches.map(m => prefix + this.getVfs().basename(m)).sort();
  }

  private expandAliases(input: string): string {
    // Nur das erste Wort: der Rest behaelt seine Leerzeichen in `"a  b"`.
    const cmd = input.match(/^\S*/)![0];
    const alias = this.aliases.get(cmd);
    return alias === undefined ? input : alias + input.slice(cmd.length);
  }

  /** Run `$(…)`: its stdout without trailing newlines; stderr goes to the stage. */
  private substitute(command: string): string {
    const vfs = this.getVfs();
    const cwd = vfs.getCurrentPath();
    const depth = this.sessionStack.length;
    const target = this.stageOutTarget;
    this.stageOutTarget = null;
    this.captureDepth++;
    try {
      const result = this.execute(command);
      if (result.error) this.expansionErrors.push(result.error);
      if (result.pendingInput) {
        // Nobody could answer the prompt in here.
        this.pendingContinuation = null;
        this.pendingPrompt = null;
        this.pendingStage = null;
        throw new ExpansionError('Eine Eingabe innerhalb von $(…) ist hier nicht möglich.');
      }
      return result.output.replace(/\n+$/, '');
    } finally {
      this.captureDepth--;
      this.stageOutTarget = target;
      // A subshell: `cd` or `ssh` inside does not move the player.
      while (this.sessionStack.length > depth) this.popSession();
      vfs.setCurrentPath(cwd);
    }
  }

  /**
   * $?, $VAR, ${VAR}, $(command), `command` and $((1+2)). Nothing inside single
   * quotes. In bash the inserted value is protected (`alsText`), so that its
   * quotes and operators stay text; `einWort` also keeps its whitespace.
   */
  private expandEnvVars(input: string, einWort = false): string {
    const bash = this.state.type === 'bash';
    let quote: string | null = null;
    let result = '';
    const setzeEin = (wert: string) => {
      if (!bash) result += wert;
      else if (einWort && !quote) result += `"${alsText(wert, true)}"`;
      else result += alsText(wert, quote === '"');
    };
    const variable = (name: string) => this.getVfs().getEnv(name) || this.state.env[name] || '';
    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      if (bash && char === '\\' && quote !== "'") {
        // `\$HOME` stays text; the tokenizer removes the backslash.
        result += input.slice(i, i + 2);
        i++;
        continue;
      }
      if (bash && quote !== "'" && (char === '`' || (char === '$' && input[i + 1] === '('))) {
        const start = i + (char === '`' ? 1 : 2);
        const ende = char === '`' ? input.indexOf('`', start) : klammerEnde(input, start);
        if (ende >= 0) {
          const inhalt = input.slice(start, ende);
          if (char === '$' && inhalt.startsWith('(') && inhalt.endsWith(')')) {
            const ausdruck = this.expandEnvVars(inhalt.slice(1, -1)).replace(/\\([()])/g, '$1');
            try {
              setzeEin(rechne(ausdruck, variable));
            } catch (e) {
              throw new ExpansionError((e as Error).message);
            }
          } else {
            setzeEin(this.substitute(inhalt));
          }
          i = ende;
          continue;
        }
      }
      if (quote === "'") {
        result += char;
        if (char === "'") quote = null;
        continue;
      }
      if (char === "'" && !quote) {
        quote = "'";
        result += char;
        continue;
      }
      if (char === '"') {
        quote = quote === '"' ? null : '"';
        result += char;
        continue;
      }
      if (char === '$') {
        if (input[i + 1] === '?') {
          // bash's $? is the numeric exit code; PowerShell's is a boolean.
          result += this.state.type === 'powershell'
            ? (this.state.exitCode === 0 ? 'True' : 'False')
            : this.state.exitCode.toString();
          i++;
          continue;
        }
        // PowerShell automatic booleans: $true/$false expand to True/False
        // (case-insensitive). Without this they'd fall through to the generic
        // $name lookup and vanish to '', so e.g. `-AuditEnabled $true` could not
        // be distinguished from `$false`.
        if (this.state.type === 'powershell') {
          const boolVar = input.slice(i + 1).match(/^(true|false)\b/i);
          if (boolVar) {
            result += boolVar[1].toLowerCase() === 'true' ? 'True' : 'False';
            i += boolVar[0].length;
            continue;
          }
        }
        const braced = input.slice(i + 1).match(/^\{(\w+)\}/);
        const plain = input.slice(i + 1).match(/^(\w+)/);
        const name = braced?.[1] ?? plain?.[1];
        if (name) {
          setzeEin(variable(name));
          i += (braced ? braced[0].length : plain![0].length);
          continue;
        }
      }
      result += char;
    }
    return result;
  }

  // ============================================================================
  // Completion
  // ============================================================================

  complete(input: string, cursorPos: number): Completion[] {
    const beforeCursor = input.slice(0, cursorPos);
    const tokens = this.tokenize(beforeCursor);

    // Empty input - show all commands
    if (tokens.length === 0 || (tokens.length === 1 && !beforeCursor.endsWith(' '))) {
      const prefix = tokens[0] || '';
      return this.getCommandCompletions(prefix);
    }

    // Completing arguments
    const currentArg = beforeCursor.endsWith(' ') ? '' : tokens[tokens.length - 1];
    const commandName = tokens[0];
    // Resolve case-insensitively so PowerShell (`get-content -<tab>`) completes.
    const command = this.commands.get(this.resolveName(commandName));

    const ctx: CompletionContext = {
      vfs: this.getVfs(),
      input,
      cursorPos,
      args: tokens.slice(1),
      argIndex: beforeCursor.endsWith(' ') ? tokens.length - 1 : tokens.length - 2,
      currentArg,
    };

    // Check if completing an option
    if (currentArg.startsWith('-')) {
      return this.getOptionCompletions(currentArg, command);
    }

    // Try command-specific completion
    if (command?.getCompletions) {
      const completions = command.getCompletions(currentArg, ctx);
      if (completions.length > 0) {
        return completions;
      }
    }

    // Default to path completion
    return this.getVfs().getPathCompletions(currentArg);
  }

  private getCommandCompletions(prefix: string): Completion[] {
    const seen = new Set<string>();
    const completions: Completion[] = [];

    for (const [name, cmd] of this.commands.entries()) {
      if (name.toLowerCase().startsWith(prefix.toLowerCase()) && !seen.has(name)) {
        seen.add(name);
        completions.push({
          value: name,
          display: name,
          type: 'command',
          description: cmd.description,
        });
      }
    }

    // Also include aliases
    for (const [alias] of this.aliases) {
      if (alias.toLowerCase().startsWith(prefix.toLowerCase()) && !seen.has(alias)) {
        seen.add(alias);
        completions.push({
          value: alias,
          display: alias,
          type: 'command',
          description: `Alias for: ${this.aliases.get(alias)}`,
        });
      }
    }

    return completions.sort((a, b) => a.value.localeCompare(b.value));
  }

  private getOptionCompletions(partial: string, command?: ShellCommand): Completion[] {
    if (!command?.options) return [];

    // PowerShell parameters are single-dash long names, matched
    // case-insensitively: `-Comp` → `-ComputerName`.
    if (this.state.type === 'powershell') {
      const prefix = partial.replace(/^-+/, '').toLowerCase();
      return command.options
        .filter(opt => opt.long && opt.long.toLowerCase().startsWith(prefix))
        .map(opt => ({
          value: `-${opt.long}`,
          display: `-${opt.long}`,
          type: 'option' as const,
          description: opt.description,
        }));
    }

    const isLong = partial.startsWith('--');
    const prefix = isLong ? partial.slice(2) : partial.slice(1);

    return command.options
      .filter(opt => {
        if (isLong && opt.long) {
          return opt.long.startsWith(prefix);
        }
        if (!isLong && opt.short) {
          return opt.short.startsWith(prefix);
        }
        return false;
      })
      .map(opt => ({
        value: isLong ? `--${opt.long}` : `-${opt.short}`,
        display: isLong ? `--${opt.long}` : `-${opt.short}`,
        type: 'option' as const,
        description: opt.description,
      }));
  }

  // ============================================================================
  // History
  // ============================================================================

  addToHistory(command: string): void {
    const trimmed = command.trim();
    if (!trimmed) return;

    // Don't add duplicates of the last command
    if (this.state.history.length > 0 &&
        this.state.history[this.state.history.length - 1].command === trimmed) {
      return;
    }

    this.state.history.push({
      command: trimmed,
      timestamp: new Date(),
    });

    // Keep history limited
    if (this.state.history.length > 1000) {
      this.state.history.shift();
    }

    // Reset navigation index
    this.state.historyIndex = this.state.history.length;
  }

  getHistory(): HistoryEntry[] {
    return [...this.state.history];
  }

  navigateHistory(direction: 'up' | 'down'): string | undefined {
    if (this.state.history.length === 0) return undefined;

    if (direction === 'up') {
      if (this.state.historyIndex > 0) {
        this.state.historyIndex--;
        return this.state.history[this.state.historyIndex].command;
      }
    } else {
      if (this.state.historyIndex < this.state.history.length - 1) {
        this.state.historyIndex++;
        return this.state.history[this.state.historyIndex].command;
      } else {
        this.state.historyIndex = this.state.history.length;
        return '';
      }
    }

    return undefined;
  }

  /**
   * Bash history expansion: `!!` (previous command), `!N` (history entry N,
   * matching the numbers `history` prints), `!$` (last word of the previous
   * command). Single-quoted text is left alone. Callers should echo the
   * expanded line before running it, like real bash does.
   */
  expandHistory(input: string): { expanded: string; changed: boolean } {
    const history = this.state.history;
    if (history.length === 0 || !input.includes('!')) {
      return { expanded: input, changed: false };
    }

    const last = history[history.length - 1].command;
    const lastWord = last.trim().split(/\s+/).pop() || '';

    let result = '';
    let changed = false;
    let quote: string | null = null;

    for (let i = 0; i < input.length; i++) {
      const char = input[i];

      if (quote) {
        result += char;
        if (char === quote) quote = null;
        continue;
      }
      if (char === "'" || char === '"') {
        // Bash expands history inside double quotes too, but keeping it
        // literal there avoids surprises; single quotes are always literal.
        quote = char;
        result += char;
        continue;
      }

      if (char === '!') {
        if (input[i + 1] === '!') {
          result += last;
          changed = true;
          i++;
          continue;
        }
        if (input[i + 1] === '$') {
          result += lastWord;
          changed = true;
          i++;
          continue;
        }
        const num = input.slice(i + 1).match(/^\d+/);
        if (num) {
          const entry = history[parseInt(num[0], 10) - 1];
          if (!entry) {
            return { expanded: `!${num[0]}: event not found`, changed: false };
          }
          result += entry.command;
          changed = true;
          i += num[0].length;
          continue;
        }
      }

      result += char;
    }

    return { expanded: result, changed };
  }

  searchHistory(query: string): HistoryEntry[] {
    return this.state.history.filter(entry =>
      entry.command.includes(query)
    );
  }

  // ============================================================================
  // State
  // ============================================================================

  getState(): ShellState {
    return { ...this.state };
  }

  getVfs(): VirtualFilesystemInterface {
    return this.getCurrentHost().vfs;
  }

  // ============================================================================
  // Hosts & sessions
  // ============================================================================

  /** Das Netzbild saeen (einmal beim Bauen der Shell aus dem Level-Kontext). */
  setNet(net: NetState): void {
    this.net = net;
  }

  getNet(): NetState {
    return this.net;
  }

  registerHost(host: HostState): void {
    if (this.hosts.has(host.id)) {
      throw new Error(`registerHost: duplicate host id '${host.id}'`);
    }
    this.hosts.set(host.id, host);
  }

  getHost(id: string): HostState | undefined {
    return this.hosts.get(id);
  }

  getBaseHost(): HostState {
    return this.hosts.get(this.sessionStack[0].hostId)!;
  }

  getCurrentHost(): HostState {
    return this.hosts.get(this.sessionStack[this.sessionStack.length - 1].hostId)!;
  }

  /** Match a host by id, full hostname, short hostname (before first '.'), or IP. */
  resolveHost(nameOrIp: string): HostState | undefined {
    const byId = this.hosts.get(nameOrIp);
    if (byId) return byId;
    for (const host of this.hosts.values()) {
      if (host.hostname === nameOrIp) return host;
      if (host.hostname.split('.')[0] === nameOrIp) return host;
      if (host.ip === nameOrIp) return host;
    }
    return undefined;
  }

  pushSession(hostId: string, user: string, method?: 'publickey' | 'password'): void {
    const host = this.hosts.get(hostId);
    if (!host) {
      throw new Error(`pushSession: unknown host '${hostId}'`);
    }
    // An SSH login opens a session AND is recorded (with its auth method, the
    // SOURCE host it was launched from, and whether it was admitted via a
    // source-scoped firewall rule) so a loggedIn stateGoal can assert the
    // player actually logged in — via fromHost that they came through the
    // right door, and via viaScopedRule that the target was ALREADY locked
    // down at that moment (order-aware proof).
    if (method) {
      const source = this.getCurrentHost();
      const viaScoped = admittedViaScopedRule(host, source.ip);
      this.recordLogin(hostId, method, source.id, viaScoped);
    }
    host.vfs.setUser(user);
    this.sessionStack.push({ hostId, user });
    // Annotate the open attempt with the auth method that opened this session,
    // so the execution log distinguishes publickey from password logins.
    if (method && this.openAttempt) this.openAttempt.authMethod = method;
  }

  /**
   * Record a successful SSH login (target, auth method, source host it was
   * launched from, and whether a source-scoped firewall rule admitted it).
   * Persists across session pop (`exit`). `fromHostId` defaults to '' for
   * hand-built calls that don't track a source.
   */
  recordLogin(
    hostId: string,
    method: 'publickey' | 'password',
    fromHostId = '',
    viaScopedRule = false
  ): void {
    this.loginRecords.add(JSON.stringify({ host: hostId, method, from: fromHostId, scoped: viaScopedRule }));
  }

  /**
   * Has the player logged into `hostId` (any when omitted) via `method` (any),
   * from `fromHostId` (any), admitted via a source-scoped rule when
   * `viaScopedRule` is set? Used by the loggedIn stateGoal evaluator.
   */
  hasLoggedIn(
    hostId?: string,
    method?: 'publickey' | 'password',
    fromHostId?: string,
    viaScopedRule?: boolean
  ): boolean {
    for (const rec of this.loginRecords) {
      let parsed: { host: string; method: string; from: string; scoped?: boolean };
      try {
        parsed = JSON.parse(rec);
      } catch {
        continue;
      }
      if (hostId !== undefined && parsed.host !== hostId) continue;
      if (method !== undefined && parsed.method !== method) continue;
      if (fromHostId !== undefined && parsed.from !== fromHostId) continue;
      if (viaScopedRule !== undefined && !!parsed.scoped !== viaScopedRule) continue;
      return true;
    }
    return false;
  }

  /**
   * Record an ansible-playbook invocation. The playbook is normalized to its
   * BASENAME (authors assert 'harden-fleet.yml', the player may type any
   * path). Like loginRecords, the list survives for the whole session.
   */
  recordAnsibleRun(run: AnsibleRunRecord): void {
    const basename = run.playbook.split('/').pop() ?? run.playbook;
    this.ansibleRuns.push({ ...run, playbook: basename });
  }

  /**
   * Has a recorded ansible-playbook run matching ALL provided fields? The
   * playbook query is basename-matched; omitted fields match anything. Used
   * by the ansibleRan stateGoal evaluator.
   */
  hasAnsibleRun(query: { playbook?: string; mode?: AnsibleRunMode; ok?: boolean }): boolean {
    const wantedPlaybook = query.playbook?.split('/').pop();
    return this.ansibleRuns.some(run =>
      (wantedPlaybook === undefined || run.playbook === wantedPlaybook)
      && (query.mode === undefined || run.mode === query.mode)
      && (query.ok === undefined || run.ok === query.ok)
    );
  }

  /** Returns false at depth 1 — the base session is never popped. */
  popSession(): boolean {
    if (this.sessionStack.length <= 1) return false;
    this.sessionStack.pop();
    // Restore the resumed session's user — the closed session may have logged
    // into the same host as a different user.
    const top = this.sessionStack[this.sessionStack.length - 1];
    this.hosts.get(top.hostId)!.vfs.setUser(top.user);
    return true;
  }

  getSessionDepth(): number {
    return this.sessionStack.length;
  }

  getPromptInfo(): { hostname: string; username: string; path: string; home: string } {
    const top = this.sessionStack[this.sessionStack.length - 1];
    const host = this.getCurrentHost();
    const vfs = host.vfs;
    return {
      hostname: host.hostname,
      username: top.user,
      path: vfs.getCurrentPath(),
      home: vfs.getEnv('HOME') ?? vfs.getEnv('USERPROFILE') ?? '',
    };
  }

  setTermCols(cols: number): void {
    if (cols > 0) this.termCols = cols;
  }

  getEnv(): Record<string, string> {
    return { ...this.state.env };
  }

  setEnv(key: string, value: string): void {
    this.state.env[key] = value;
    this.getVfs().setEnv(key, value);
  }

  setAlias(name: string, value: string): void {
    this.aliases.set(name, value);
    this.state.aliases[name] = value;
  }

  removeAlias(name: string): boolean {
    const had = this.aliases.has(name);
    this.aliases.delete(name);
    delete this.state.aliases[name];
    return had;
  }
}
