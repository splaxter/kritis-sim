import { describe, expect, it } from 'vitest';
import { createShellFromContext } from './index';
import { alleTerminalLevel } from '../terminalLevelRegistry';
import { sollpfad } from '../sollpfad';
import { fahreSollpfad, fahreZeilen } from '../sollpfadFahrer';

type Kontext = Parameters<typeof createShellFromContext>[0];
const shell = (mehr: Partial<Kontext> = {}) =>
  createShellFromContext({
    type: 'linux', hostname: 'srv01', username: 'timo', currentPath: '/home/timo',
    vfsOverlay: {
      directories: ['/srv/doku', '/srv/fremd', '/home/ext/.ssh'],
      files: [
        { path: '/etc/app.conf', content: 'port 80\n' },
        { path: '/home/timo/notiz.txt', content: 'meins\n' },
        { path: '/home/ext/plan.txt', content: 'fremd\n' },
        { path: '/etc/geheim', content: 'psst\n', mode: '600' },
      ],
      owners: { '/srv/doku': 'timo' },
    },
    ...mehr,
  });
const lies = (sh: ReturnType<typeof shell>, pfad: string) => {
  const r = sh.getVfs().readFile(pfad);
  return r.ok ? r.value : null;
};

describe('Systemdateien gehoeren root', () => {
  it.each([
    ['echo x > /etc/app.conf', 'bash: /etc/app.conf: Permission denied'],
    ['echo x >> /etc/app.conf', 'bash: /etc/app.conf: Permission denied'],
    ['echo x | tee -a /etc/app.conf', 'tee: /etc/app.conf: Permission denied'],
    ["sed -i 's/80/81/' /etc/app.conf", "sed: couldn't open file /etc/app.conf: Permission denied"],
    ['rm /etc/app.conf', "rm: cannot remove '/etc/app.conf': Permission denied"],
    ['rm -f /etc/app.conf', "rm: cannot remove '/etc/app.conf': Permission denied"],
    ['mv /etc/app.conf /tmp/', "mv: cannot move '/etc/app.conf' to '/tmp/': Permission denied"],
    ['cp notiz.txt /etc/app.conf', "cp: cannot create regular file '/etc/app.conf': Permission denied"],
    ['chmod 777 /etc/app.conf', "chmod: changing permissions of '/etc/app.conf': Operation not permitted"],
    ['touch /etc/neu', "touch: cannot touch '/etc/neu': Permission denied"],
    ['mkdir /etc/neu', "mkdir: cannot create directory '/etc/neu': Permission denied"],
    ['mkdir -p /srv/fremd/a/b', "mkdir: cannot create directory '/srv/fremd/a/b': Permission denied"],
    ['mkdir /etc/fehlt/neu', "mkdir: cannot create directory '/etc/fehlt/neu': No such file or directory"],
    ['echo x > /etc/fehlt/neu', 'bash: /etc/fehlt/neu: No such file or directory'],
    ['cp /etc/geheim .', "cp: cannot open '/etc/geheim' for reading: Permission denied"],
    ['echo x > /home/ext/plan.txt', 'bash: /home/ext/plan.txt: Permission denied'],
  ])('%s', (zeile, fehler) => {
    const sh = shell();
    const r = sh.execute(zeile);
    expect(r.exitCode).not.toBe(0);
    expect(r.error).toBe(fehler);
    expect(lies(sh, '/etc/app.conf')).toBe('port 80\n');
    expect(lies(sh, '/home/ext/plan.txt')).toBe('fremd\n');
  });

  it('mit sudo geht es, und die Datei bleibt bei root', () => {
    const sh = shell();
    expect(sh.execute("sudo sed -i 's/80/81/' /etc/app.conf").exitCode).toBe(0);
    expect(sh.execute('echo "log an" | sudo tee -a /etc/app.conf').exitCode).toBe(0);
    expect(lies(sh, '/etc/app.conf')).toBe('port 81\nlog an\n');
    expect(sh.execute('ls -l /etc/app.conf').output).toMatch(/root +root/);
  });

  it('die Umlenkung laeuft nicht unter sudo, und der Befehl startet gar nicht erst', () => {
    const sh = shell();
    expect(sh.execute('sudo rm /etc/app.conf > /etc/protokoll').error).toBe('bash: /etc/protokoll: Permission denied');
    expect(lies(sh, '/etc/app.conf')).toBe('port 80\n');
  });
});

describe('Eigenes bleibt frei', () => {
  it('zuhause, in /tmp und im zugewiesenen Ordner', () => {
    const sh = shell();
    for (const z of ['echo a > x.txt', 'mkdir d', 'mv x.txt d/', 'rm -r d', 'echo b > /tmp/b', 'rm /tmp/b', 'echo c > /srv/doku/c', 'chmod 600 notiz.txt', 'echo d >> notiz.txt']) {
      expect(sh.execute(z), z).toMatchObject({ exitCode: 0 });
    }
  });

  it('eine Kopie gehoert dem, der kopiert', () => {
    const sh = shell();
    sh.execute('cp /etc/app.conf kopie.conf');
    expect(sh.execute('ls -l kopie.conf').output).toMatch(/timo +timo/);
    expect(sh.execute('echo x >> kopie.conf').exitCode).toBe(0);
  });

  it('in /tmp loescht man nur Eigenes', () => {
    const sh = shell();
    sh.execute('echo r | sudo tee /tmp/von-root');
    expect(sh.execute('rm /tmp/von-root').error).toContain('Permission denied');
    expect(sh.execute('ls -ld /tmp').output).toMatch(/^drwxrwxrwt/);
  });

  it('der Startordner gehoert dem Spieler, ein Systemordner nicht', () => {
    expect(shell({ currentPath: '/opt/arbeit' }).execute('echo x > notiz').exitCode).toBe(0);
    expect(shell({ currentPath: '/var/log' }).execute('echo x > notiz').exitCode).toBe(1);
    expect(shell({ currentPath: '/etc' }).execute('echo x > notiz').exitCode).toBe(1);
  });

  it('crontab schreibt in den Systemordner, weil das Werkzeug es darf', () => {
    const sh = shell();
    sh.execute('echo "0 1 * * * /bin/true" > cron');
    expect(sh.execute('crontab cron').exitCode).toBe(0);
    expect(sh.execute('crontab -l').output).toContain('/bin/true');
  });
});

describe('Zweiter Rechner', () => {
  const hosts: Kontext['hosts'] = [{ id: 'web01', hostname: 'web01', accounts: [{ name: 'admin', password: 'x' }] }];
  const angemeldet = () => {
    const sh = shell({ hosts });
    sh.execute('ssh admin@web01');
    if (sh.getPendingPrompt()?.mask === false) sh.continueInput('yes');
    sh.continueInput('x');
    expect(sh.getCurrentHost().id).toBe('web01');
    return sh;
  };
  it('gelten dieselben Regeln fuer den angemeldeten Nutzer', () => {
    const sh = angemeldet();
    expect(sh.execute('echo x > /etc/motd').error).toBe('bash: /etc/motd: Permission denied');
    expect(sh.execute('echo x > /home/admin/notiz').exitCode).toBe(0);
  });
});

describe('Kein Level verlangt etwas, das der Besitz verbietet', () => {
  it('jedes Linux-Level baut sich, und Systemdateien gehoeren nie dem Spieler', () => {
    const level = alleTerminalLevel().filter(e => e.terminalContext!.type === 'linux' && e.terminalContext!.username !== 'root');
    expect(level.length).toBeGreaterThanOrEqual(70);
    for (const e of level) {
      const sh = createShellFromContext(e.terminalContext!);
      expect(sh.execute('echo x >> /etc/passwd').exitCode, e.id).not.toBe(0);
      expect(sh.execute('echo x > ~/probe || echo x > /tmp/probe').exitCode, e.id).toBe(0);
    }
  });

  // Vor den Schreibrechten loeste derselbe Weg auch ohne sudo: Es war Zierde.
  it.each(['learn_sysd_02_time_travel', 'learn_net_02_backchannel', 'KRITIS-SC-011'])('%s braucht sein sudo wirklich', (id) => {
    const e = alleTerminalLevel().find(l => l.id === id)!;
    expect(fahreSollpfad(e).geloest).toBe(true);
    const ohne = sollpfad(e)!.zeilen.map(cmd => ({ cmd: cmd.replace(/\bsudo /g, ''), antworten: ['ja'] }));
    expect(fahreZeilen(e.terminalContext!, ohne).geloestNachZeile).toBeNull();
  });
});
