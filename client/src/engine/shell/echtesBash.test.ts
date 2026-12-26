import { describe, expect, it } from 'vitest';
import { createShellFromContext } from './index';

/**
 * Die Spiel-Shell gegen das echte Bash.
 *
 * Die Sollwerte sind nicht ausgedacht: Jede Zeile lief in `/bin/bash` (macOS,
 * BSD-Werkzeuge) mit denselben vier Dateien, und die Ausgabe steht hier. Vor
 * dem Umbau wichen 59 der ersten 98 Zeilen ab, und zwar still: `tail -n 1` gab
 * eine leere Zeile, `2>/dev/null` selbst einen Fehler. Verglichen wird ohne
 * Farben, ohne Umbrueche am Ende und ohne Einrueckung vor Zahlen.
 */
const DATEIEN = {
  'a.txt': 'eins\nzwei\ndrei\n',
  'b.log': 'x error 1\ny ok\nz error 2\n',
  'ohne.txt': 'p:q:r\ns:t\nohnetrenner',
  'c.csv': 'id;name\n1;Bert\n2;Jens\n',
};

/** [Zeile, Ausgabe samt Fehlern, erfolgreich] */
const ECHT: [string, string, boolean][] = [
  ["tail -n 1 a.txt", "drei", true],
  ["tail -n 2 b.log", "y ok\nz error 2", true],
  ["tail -1 a.txt", "drei", true],
  ["tail -n +2 a.txt", "zwei\ndrei", true],
  ["tail -n 1 ohne.txt", "ohnetrenner", true],
  ["cat a.txt | tail -n 1", "drei", true],
  ["tail -n 1 a.txt b.log", "==> a.txt <==\ndrei\n\n==> b.log <==\nz error 2", true],
  ["head -n 1 a.txt", "eins", true],
  ["head -n 2 a.txt | tail -n 1", "zwei", true],
  ["cat fehlt.txt 2>/dev/null", "", false],
  ["cat fehlt.txt 2>/dev/null; echo $?", "1", true],
  ["cat a.txt > /dev/null", "", true],
  ["cat fehlt.txt > /dev/null 2>&1; echo $?", "1", true],
  ["cat fehlt.txt &>/dev/null || echo weg", "weg", true],
  ["cat fehlt.txt a.txt 2>/dev/null", "eins\nzwei\ndrei", false],
  ["cat a.txt fehlt.txt 2>/dev/null | wc -l", "3", true],
  ["cat fehlt.txt 2>&1 | wc -l", "1", true],
  ["cat a.txt 2>/dev/null | wc -l", "3", true],
  ["grep zwei a.txt >/dev/null && echo da", "da", true],
  ["echo x 1>/dev/null", "", true],
  ["echo 2 > n.txt; cat n.txt", "2", true],
  ["echo a2>n.txt; cat n.txt", "a2", true],
  ["echo eins >> n.txt 2>&1; cat n.txt", "eins", true],
  ["printf 'a\\nb\\n'", "a\nb", true],
  ["printf \"a\\nb\\n\"", "a\nb", true],
  ["printf 'a\\nb\\n' | wc -l", "2", true],
  ["printf '%s\\n' a b c", "a\nb\nc", true],
  ["printf '%s=%d\\n' x 5", "x=5", true],
  ["printf '%05d|%-5s|%5s|\\n' 42 ab cd", "00042|ab   |   cd|", true],
  ["printf '100%%\\n'", "100%", true],
  ["printf 'a\\\\nb\\n'", "a\\nb", true],
  ["echo 'a\\b'", "a\\b", true],
  ["echo \"a\\b\"", "a\\b", true],
  ["echo \"a \\\"b\\\" c\"", "a \"b\" c", true],
  ["echo \"\\$HOME\"", "$HOME", true],
  ["echo '$HOME'", "$HOME", true],
  ["echo a\\ b", "a b", true],
  ["echo a b | tr ' ' '\\n'", "a\nb", true],
  ["printf 'a\\tb\\n' | tr '\\t' ' '", "a b", true],
  ["cat a.txt | tr '\\n' ' '", "eins zwei drei ", true],
  ["grep 'e\\.r' b.log; echo $?", "1", true],
  ["grep \"error [0-9]\" b.log", "x error 1\nz error 2", true],
  ["sed 's/error \\([0-9]\\)/E\\1/' b.log", "x E1\ny ok\nz E2", true],
  ["echo $(echo hallo)", "hallo", true],
  ["echo \"Zeilen: $(cat a.txt | wc -l | tr -d ' ')\"", "Zeilen: 3", true],
  ["echo \"$(cat a.txt)\"", "eins\nzwei\ndrei", true],
  ["echo $(cat a.txt)", "eins zwei drei", true],
  ["X=$(cat a.txt | head -n 1); echo $X", "eins", true],
  ["X=\"$(cat a.txt)\"; echo \"$X\"", "eins\nzwei\ndrei", true],
  ["X='a \"b\" c'; echo \"$X\"", "a \"b\" c", true],
  ["X='a;b|c>d'; echo $X", "a;b|c>d", true],
  ["echo `echo innen`", "innen", true],
  ["echo \"$(echo \"a b\")\"", "a b", true],
  ["echo $(echo $(echo tief))", "tief", true],
  ["echo $(cd / && pwd); ls a.txt", "/\na.txt", true],
  ["echo '$(echo nicht)'", "$(echo nicht)", true],
  ["echo $((2+3))", "5", true],
  ["echo $((7/2)) $((7%3)) $((-7/2))", "3 1 -3", true],
  ["X=5; echo $((X*2)) $(($X+1))", "10 6", true],
  ["echo $(( (1+2)*3 ))", "9", true],
  ["echo $((2**10)) $((3>2)) $((3==4))", "1024 1 0", true],
  ["echo \"Summe: $((1+1))\"", "Summe: 2", true],
  ["cut -d' ' -f2 b.log", "error\nok\nerror", true],
  ["cut -d: -f2 ohne.txt", "q\nt\nohnetrenner", true],
  ["cut -d';' -f1,2 c.csv", "id;name\n1;Bert\n2;Jens", true],
  ["cut -c1-2 a.txt", "ei\nzw\ndr", true],
  ["cat b.log | cut -d' ' -f1", "x\ny\nz", true],
  ["cat a.txt b.log", "eins\nzwei\ndrei\nx error 1\ny ok\nz error 2", true],
  ["cat a.txt b.log | wc -l", "6", true],
  ["sort a.txt", "drei\neins\nzwei", true],
  ["sort -r a.txt", "zwei\neins\ndrei", true],
  ["sort a.txt | uniq -c", "1 drei\n1 eins\n1 zwei", true],
  ["grep -c error b.log", "2", true],
  ["grep -v error b.log", "y ok", true],
  ["grep -n ok b.log", "2:y ok", true],
  ["wc -l < a.txt", "3", true],
  ["awk '{print $1}' b.log", "x\ny\nz", true],
  ["awk -F';' '{print $2}' c.csv", "name\nBert\nJens", true],
  ["sed 's/eins/1/' a.txt", "1\nzwei\ndrei", true],
  ["sed '1d' a.txt", "zwei\ndrei", true],
  ["cat a.txt | sed 's/$/!/'", "eins!\nzwei!\ndrei!", true],
  ["echo \"a|b;c\"", "a|b;c", true],
  ["echo 'a > b'", "a > b", true],
  ["echo \"it's\"", "it's", true],
  ["echo a && echo b || echo c", "a\nb", true],
  ["echo a;echo b", "a\nb", true],
  ["echo -n x", "x", true],
  ["echo hallo > neu.txt; cat neu.txt", "hallo", true],
  ["echo \"eins zwei\" > neu.txt; wc -w < neu.txt", "2", true],
  ["F=a.txt; cat $F", "eins\nzwei\ndrei", true],
  ["F=a.txt; cat \"$F\" | tail -n 1", "drei", true],
  ["echo \"${HOSTNAMEX}ende\"", "ende", true],
  ["grep -E '^(eins|drei)$' a.txt", "eins\ndrei", true],
  ["grep '\\d' a.txt; echo $?", "1", true],
  ["echo \"a\tb\" | cut -f2", "b", true],
  ["echo \"- Punkt eins\"", "- Punkt eins", true],
  ["echo -3", "-3", true],
  ["echo --- x", "--- x", true],
  ["echo -n -e 'a\\tb'", "a\tb", true],
  ["echo -x y", "-x y", true],
  ["echo a -n", "a -n", true],
  ["echo \"- eins\" > l.txt; echo \"- zwei\" >> l.txt; cat l.txt", "- eins\n- zwei", true],
  ["sed -E 's/(error) ([0-9])/\\2 \\1/' b.log", "x 1 error\ny ok\nz 2 error", true],
  ["sed 's/[0-9]/<&>/' b.log", "x error <1>\ny ok\nz error <2>", true],
  ["sed 's/ok/$1/' b.log", "x error 1\ny $1\nz error 2", true],
  ["sed 's/a(b)/x/' a.txt", "eins\nzwei\ndrei", true],
  ["sed '/ok/d' b.log", "x error 1\nz error 2", true],
  ["sed -n '/error/p' b.log", "x error 1\nz error 2", true],
  ["sed 's/o\\+k/K/' ohne.txt", "p:q:r\ns:t\nohnetrenner", true],
  ["find . -name \\*.log", "./b.log", true],
  ["find . -name '*.log' 2>/dev/null", "./b.log", true],
  ["echo \"$(grep -c error b.log) Fehler\" > r.txt; cat r.txt", "2 Fehler", true],
  ["echo \"$(cat b.log)\" | wc -l", "3", true],
  ["cat $(echo a.txt)", "eins\nzwei\ndrei", true],
  ["echo \"a $(echo b) c\" \"$((1+1))\"", "a b c 2", true],
  ["echo 'x' 2>&1 >/dev/null", "", true],
  ["cat fehlt.txt 2>&1 >/dev/null", "cat: fehlt.txt: No such file or directory", false],
  ["echo fehler >&2", "fehler", true],
  ["grep x < /dev/null; echo $?", "1", true],
  ["echo \"x > y\" >> z.txt; cat z.txt", "x > y", true],
  ["grep 'eins\\|drei' a.txt", "eins\ndrei", true],
  ["grep 'eins|drei' a.txt; echo $?", "1", true],
  ["grep -E 'eins|drei' a.txt", "eins\ndrei", true],
  ["grep -E \"(e|o)k\" b.log; echo $?", "y ok\n0", true],
  ["grep -F 'e.r' b.log; echo $?", "1", true],
  ["grep -w ok b.log", "y ok", true],
  ["grep -c '^x' b.log", "1", true],
  ["grep 'r\\{2\\}' b.log", "x error 1\nz error 2", true],
  ["grep 'er+' b.log; echo $?", "1", true],
  ["grep -i EINS a.txt", "eins", true],
  ["grep -o 'error [0-9]' b.log", "error 1\nerror 2", true],
  ["grep \"it's\\|zwei\" a.txt", "zwei", true],
  ["grep -v '^#\\|^$' a.txt", "eins\nzwei\ndrei", true],
  ["grep -Ev '^(#|$)' a.txt", "eins\nzwei\ndrei", true],
];

const linux = (mehr: Partial<Parameters<typeof createShellFromContext>[0]> = {}) =>
  createShellFromContext({
    type: 'linux', hostname: 'srv01', username: 'admin', currentPath: '/home/admin',
    vfsOverlay: { files: Object.entries(DATEIEN).map(([n, content]) => ({ path: `/home/admin/${n}`, content })) },
    ...mehr,
  });

const glatt = (s: string) =>
  // eslint-disable-next-line no-control-regex
  s.replace(/\x1b\[[0-9;]*m/g, '').replace(/\n+$/, '').replace(/^ +(\d)/gm, '$1');

describe('die Shell antwortet wie das echte Bash', () => {
  it.each(ECHT)('%s', (zeile, soll, erfolg) => {
    const r = linux().execute(zeile);
    expect(glatt([r.output, r.error].filter(Boolean).join('\n'))).toBe(soll);
    expect(r.exitCode === 0).toBe(erfolg);
  });
});

describe('Ersetzung und Umlenkung im Spiel', () => {
  it('$(…) bewegt den Spieler nicht', () => {
    const sh = linux();
    sh.execute('echo $(cd /etc && pwd)');
    expect(sh.execute('pwd').output).toBe('/home/admin');
  });

  it('ein Fehler in $(…) steht auf dem Terminal, nicht im Text', () => {
    const r = linux().execute('echo "x$(cat fehlt.txt; echo y)"');
    expect(r.output).toBe('xy');
    expect(r.error).toContain('fehlt.txt: No such file');
  });

  it('sudo wertet eine Zeile nicht doppelt aus', () => {
    const sh = linux();
    sh.execute("X='a > b $HOME'");
    const r = sh.execute('sudo echo "$X"');
    expect(r.output).toBe('a > b $HOME');
  });

  it('eine Umlenkung ohne Ziel ist ein Syntaxfehler', () => {
    expect(linux().execute('echo x >')).toMatchObject({ exitCode: 2, error: expect.stringContaining('syntax error') });
  });
});

describe('PowerShell behaelt den Backslash', () => {
  const ps = () => createShellFromContext({ type: 'windows', hostname: 'WS01', username: 'admin', currentPath: 'C:\\Users\\admin' });
  it('in Pfaden, mit und ohne Anfuehrungszeichen', () => {
    expect(ps().execute('Write-Output "C:\\temp\\neu"').output).toBe('C:\\temp\\neu');
    expect(ps().execute('Write-Output C:\\temp\\neu').output).toBe('C:\\temp\\neu');
  });
  it('2>$null verschluckt den Fehler', () => {
    const r = ps().execute('Get-Content fehlt.txt 2>$null');
    expect(r.error).toBeUndefined();
    expect(r.exitCode).not.toBe(0);
  });
});

describe('curl misst dasselbe wie ss und nc', () => {
  it('ein lauschender Webserver antwortet', () => {
    const sh = linux();
    expect(sh.execute('ss -tln').output).toContain(':80');
    expect(sh.execute('curl -I http://localhost').output).toContain('HTTP/1.1 200 OK');
    expect(sh.execute('curl localhost').output).toContain('<html>');
    expect(sh.execute('nc -zv localhost 80').exitCode).toBe(0);
  });

  it('ohne Dienst: refused, und zwar fuer beide', () => {
    const sh = linux({ listeners: [{ proto: 'tcp', port: 22, program: 'sshd' }] });
    expect(sh.execute('curl http://localhost')).toMatchObject({ exitCode: 7, error: expect.stringContaining('Connection refused') });
    expect(sh.execute('nc -zv localhost 80').error).toContain('Connection refused');
    expect(sh.execute('nc -zv localhost 22').exitCode).toBe(0);
  });

  it('ein Dienst, der kein Webserver ist, liefert keine Seite', () => {
    expect(linux().execute('curl http://localhost:22').exitCode).toBe(52);
  });

  it('ein unbekannter Name bleibt unbekannt', () => {
    expect(linux().execute('curl http://gibtsnicht.example').exitCode).toBe(6);
    expect(linux().execute('curl -s http://gibtsnicht.example').error).toBeUndefined();
  });
});
