/**
 * Wem gehoert was, und wer darf es aendern?
 *
 * Die Pruefung sitzt vor den BEFEHLEN (und den Umlenkungen), nicht im
 * Dateisystem: Das Bauen eines Levels, ansible oder ssh-copy-id arbeiten am
 * Dateisystem selbst und sind keine Handlung des angemeldeten Nutzers.
 */
import { VFSNode, VFSPermissions, VirtualFilesystemInterface } from './types';

/** Wer hier startet, arbeitet nicht in seinem eigenen Ordner. */
const SYSTEMORDNER = /^\/(etc|usr|bin|sbin|lib|boot|root|proc|sys|dev|run|var\/(log|lib|spool|cache|run|mail))(\/|$)/;

const ALLE = { read: true, write: true, execute: true };

/**
 * Besitzer nach Lage: `/home/<name>` gehoert <name>, `/tmp` allen, der
 * Arbeitsordner dem Spieler, der Rest root. Was ein Level mit `owners`
 * festlegt, gilt zuletzt.
 */
export function verteileBesitz(
  vfs: VirtualFilesystemInterface,
  opts: { spieler?: string; arbeitsordner?: string; owners?: Record<string, string> } = {}
): void {
  const setze = (knoten: VFSNode, wer: string) => {
    knoten.owner = wer;
    knoten.group = wer;
    for (const kind of knoten.children?.values() ?? []) setze(kind, wer);
  };
  const knoten = (pfad: string): VFSNode | null => {
    const stat = vfs.stat(pfad);
    return stat.ok ? stat.value : null;
  };

  const wurzel = knoten('/');
  if (!wurzel) return;
  setze(wurzel, 'root');
  for (const [name, heim] of knoten('/home')?.children ?? []) setze(heim, name);
  for (const pfad of ['/tmp', '/var/tmp']) {
    const tmp = knoten(pfad);
    if (tmp) tmp.permissions = { owner: { ...ALLE }, group: { ...ALLE }, other: { ...ALLE }, sticky: true };
  }

  const ordner = opts.arbeitsordner;
  if (opts.spieler && ordner && ordner !== '/' && !ordner.startsWith('/home') && !ordner.startsWith('/tmp') && !SYSTEMORDNER.test(ordner)) {
    const start = knoten(ordner);
    if (start) setze(start, opts.spieler);
  }
  for (const [pfad, wer] of Object.entries(opts.owners ?? {})) {
    const ziel = knoten(pfad);
    if (!ziel) throw new Error(`owners: ${pfad} gibt es in diesem Level nicht`);
    setze(ziel, wer);
  }
}

function darf(knoten: VFSNode, wer: string, was: keyof VFSPermissions['owner']): boolean {
  if (wer === 'root') return true;
  const p = knoten.permissions;
  return (knoten.owner === wer ? p.owner : knoten.group === wer ? p.group : p.other)[was];
}

const knotenVon = (vfs: VirtualFilesystemInterface, pfad: string): VFSNode | null => {
  const stat = vfs.stat(vfs.resolvePath(pfad));
  return stat.ok ? stat.value : null;
};

/** Der naechste Ordner darueber, den es gibt. Fehlt einer, meldet das der Befehl selbst. */
function ordnerUeber(vfs: VirtualFilesystemInterface, pfad: string): VFSNode | null {
  let p = vfs.dirname(vfs.resolvePath(pfad));
  while (p !== '/' && !vfs.exists(p)) p = vfs.dirname(p);
  return knotenVon(vfs, p);
}

/** Datei schreiben: Inhalt aendern braucht Recht an der Datei, anlegen am Ordner. */
export function darfSchreiben(vfs: VirtualFilesystemInterface, pfad: string, wer = vfs.getUser()): boolean {
  const datei = knotenVon(vfs, pfad);
  if (datei?.type === 'file') return darf(datei, wer, 'write');
  // Fehlt schon der Ordner, ist das der Fehler, nicht das Recht.
  const ordner = knotenVon(vfs, vfs.dirname(vfs.resolvePath(pfad)));
  return !ordner || darf(ordner, wer, 'write');
}

/** Mit `eltern` (mkdir -p) entscheidet der naechste Ordner, den es schon gibt. */
export function darfAnlegen(vfs: VirtualFilesystemInterface, pfad: string, eltern = false): boolean {
  const wer = vfs.getUser();
  const ordner = eltern ? ordnerUeber(vfs, pfad) : knotenVon(vfs, vfs.dirname(vfs.resolvePath(pfad)));
  return !!knotenVon(vfs, pfad) || !ordner || darf(ordner, wer, 'write');
}

/** Loeschen aendert den ORDNER, nicht die Datei. In /tmp nur Eigenes. */
export function darfEntfernen(vfs: VirtualFilesystemInterface, pfad: string): boolean {
  const wer = vfs.getUser();
  const ziel = knotenVon(vfs, pfad);
  const ordner = ordnerUeber(vfs, pfad);
  if (!ziel || !ordner || wer === 'root') return true;
  if (!darf(ordner, wer, 'write')) return false;
  if (ordner.permissions.sticky && ziel.owner !== wer && ordner.owner !== wer) return false;
  const leerbar = (k: VFSNode): boolean =>
    !k.children?.size || (darf(k, wer, 'write') && [...k.children.values()].every(leerbar));
  return leerbar(ziel);
}

const abgelehnt = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Die schreibenden Aufrufe eines Befehls, mit den Rechten des angemeldeten Nutzers. */
export function mitRechten(vfs: VirtualFilesystemInterface): Partial<VirtualFilesystemInterface> {
  const lesbar = (pfad: string): boolean => {
    const k = knotenVon(vfs, pfad);
    const alles = (n: VFSNode): boolean =>
      darf(n, vfs.getUser(), 'read') && [...(n.children?.values() ?? [])].every(alles);
    return !k || alles(k);
  };
  /** `cp a ordner` landet in `ordner/a`. */
  const endziel = (src: string, dest: string): string => {
    const ziel = vfs.resolvePath(dest);
    return vfs.isDirectory(ziel) ? vfs.join(ziel, vfs.basename(vfs.resolvePath(src))) : ziel;
  };
  return {
    writeFile: (pfad, inhalt) =>
      darfSchreiben(vfs, pfad) ? vfs.writeFile(pfad, inhalt) : abgelehnt('Permission denied'),
    appendFile: (pfad, inhalt) =>
      darfSchreiben(vfs, pfad) ? vfs.appendFile(pfad, inhalt) : abgelehnt('Permission denied'),
    mkdir: (pfad, eltern) =>
      darfAnlegen(vfs, pfad, eltern) ? vfs.mkdir(pfad, eltern) : abgelehnt(`mkdir: cannot create directory '${pfad}': Permission denied`),
    remove: (pfad, rekursiv) =>
      darfEntfernen(vfs, pfad) ? vfs.remove(pfad, rekursiv) : abgelehnt(`rm: cannot remove '${pfad}': Permission denied`),
    copy: (src, dest, rekursiv) => {
      if (!lesbar(src)) return abgelehnt(`cp: cannot open '${src}' for reading: Permission denied`);
      if (!darfSchreiben(vfs, endziel(src, dest))) {
        return abgelehnt(`cp: cannot create regular file '${dest}': Permission denied`);
      }
      return vfs.copy(src, dest, rekursiv);
    },
    move: (src, dest) => {
      const ziel = endziel(src, dest);
      if (!darfEntfernen(vfs, src) || !darfAnlegen(vfs, ziel) || !darfEntfernen(vfs, ziel)) {
        return abgelehnt(`mv: cannot move '${src}' to '${dest}': Permission denied`);
      }
      return vfs.move(src, dest);
    },
    chmod: (pfad, modus) => {
      const k = knotenVon(vfs, pfad);
      const wer = vfs.getUser();
      return !k || wer === 'root' || k.owner === wer
        ? vfs.chmod(pfad, modus)
        : abgelehnt(`chmod: changing permissions of '${pfad}': Operation not permitted`);
    },
  };
}

/** Nur der Grund, ohne den Wortlaut des Dateisystems davor. */
export function grund(fehler: string): string {
  if (fehler.startsWith('cannot overwrite directory')) return 'Is a directory';
  return fehler.slice(fehler.lastIndexOf(': ') + 1).trim();
}
