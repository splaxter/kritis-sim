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
  // Schleifen, xargs, find -exec, sed-Adressen, Umbrueche
  ["for i in 1 2 3; do echo $i; done", "1\n2\n3", true],
  ["for i in 1 2 3; do echo \"Nr. $i\"; echo -; done", "Nr. 1\n-\nNr. 2\n-\nNr. 3\n-", true],
  ["for f in *.txt; do echo \"== $f\"; head -n 1 \"$f\"; done", "== a.txt\neins\n== ohne.txt\np:q:r", true],
  ["for i in {1..4}; do echo $i; done", "1\n2\n3\n4", true],
  ["for i in a{1,2}b; do echo $i; done", "a1b\na2b", true],
  ["echo {a,b}{1,2} x{3..1}", "a1 a2 b1 b2 x3 x2 x1", true],
  ["echo \"{a,b}\" '{1..3}' {} {a} \\{a,b}", "{a,b} {1..3} {} {a} {a,b}", true],
  ["for w in \"a b\" c; do echo \"[$w]\"; done", "[a b]\n[c]", true],
  ["X=\"p q r\"; for w in $X; do echo \"[$w]\"; done", "[p]\n[q]\n[r]", true],
  ["for z in $(cat a.txt); do echo \"<$z>\"; done", "<eins>\n<zwei>\n<drei>", true],
  ["for i in $(seq 1 3); do echo $i; done", "1\n2\n3", true],
  ["for i in 3 1 2; do echo $i; done | sort", "1\n2\n3", true],
  ["for i in 1 2; do echo $i; done > n.txt; cat n.txt", "1\n2", true],
  ["for i in 1 2; do echo $i >> n.txt; done; wc -l < n.txt", "2", true],
  ["for f in a.txt fehlt.txt; do cat $f 2>/dev/null || echo \"weg: $f\"; done", "eins\nzwei\ndrei\nweg: fehlt.txt", true],
  ["for f in fehlt.txt a.txt; do cat $f; done 2>/dev/null", "eins\nzwei\ndrei", true],
  ["for f in fehlt.txt a.txt; do cat $f; echo ok; done 2>/dev/null | wc -l", "5", true],
  ["for i in 1 2; do for j in a b; do echo $i$j; done; done", "1a\n1b\n2a\n2b", true],
  ["for i in 1 2; do echo $i; done; echo \"danach $i\"", "1\n2\ndanach 2", true],
  ["for i in 1 2 3; do echo $((i*i)); done", "1\n4\n9", true],
  ["for i in 1 2; do false; done; echo $?", "1", true],
  ["for i in 1 2; do echo $i | tr 1 x; done && echo gut", "x\n2\ngut", true],
  ["for i in; do echo nie; done; echo $?", "0", true],
  ["for i in 1 2; do echo done; done", "done\ndone", true],
  ["echo $(for i in 1 2 3; do echo $i; done)", "1 2 3", true],
  ["for i in 1 2; do echo 'a;b|c'; done", "a;b|c\na;b|c", true],
  ["for i in 1 2 3; do echo -n \"$i \"; done; echo", "1 2 3 ", true],
  ["for i in 1 2; do printf '%s,' $i; done", "1,2,", true],
  ["for i in 1 2; do printf '%s\\n' $i; done", "1\n2", true],
  ["printf 'a\\n'; echo b", "a\nb", true],
  ["echo -n a; echo b", "ab", true],
  ["echo a; echo; echo b", "a\n\nb", true],
  ["echo | wc -l", "1", true],
  ["echo -n x > n.txt; echo y >> n.txt; cat n.txt", "xy", true],
  ["printf 'a\\nb' | tail -n 1", "b", true],
  ["echo for i in 1 2", "for i in 1 2", true],
  ["echo a | xargs echo b", "b a", true],
  ["cat a.txt | xargs", "eins zwei drei", true],
  ["cat a.txt | xargs echo", "eins zwei drei", true],
  ["cat a.txt | xargs -n 1 echo x", "x eins\nx zwei\nx drei", true],
  ["printf 'a b c d e\\n' | xargs -n 2", "a b\nc d\ne", true],
  ["printf 'a b c d e\\n' | xargs -n2 echo", "a b\nc d\ne", true],
  ["echo a.txt b.log | xargs cat", "eins\nzwei\ndrei\nx error 1\ny ok\nz error 2", true],
  ["cat a.txt | xargs -I {} echo \"<{}> {}\"", "<eins> eins\n<zwei> zwei\n<drei> drei", true],
  ["cat a.txt | xargs -I{} echo {}.txt", "eins.txt\nzwei.txt\ndrei.txt", true],
  ["printf 'x y\\nz\\n' | xargs -I {} echo \"[{}]\"", "[x y]\n[z]", true],
  ["echo '\"a b\" c' | xargs -n 1 echo", "a b\nc", true],
  ["echo a.txt fehlt.txt | xargs cat 2>/dev/null; echo ende", "eins\nzwei\ndrei\nende", true],
  ["ls *.txt | xargs grep -l zwei", "a.txt", true],
  ["find . -name '*.txt' | sort | xargs grep -c e", "./a.txt:3\n./ohne.txt:1", true],
  ["find . -name '*.txt' -print0 | xargs -0 grep -l drei", "./a.txt", true],
  ["echo a.txt | xargs -I {} grep -c \"ei\" {}", "3", true],
  ["echo a.txt | xargs head -n 1 | tr e E", "Eins", true],
  ["find . -name a.txt -exec cat {} \\;", "eins\nzwei\ndrei", true],
  ["find . -name a.txt -exec cat {} ';'", "eins\nzwei\ndrei", true],
  ["find . -name '*.log' -exec grep error {} \\;", "x error 1\nz error 2", true],
  ["find . -name '*.txt' -exec grep -l zwei {} +", "./a.txt", true],
  ["find . -name '*.txt' -exec grep -l zwei {} \\;", "./a.txt", true],
  ["find . -name a.txt -exec echo \"Datei: {}\" \\;", "Datei: ./a.txt", true],
  ["find . -name a.txt -exec echo {} {} \\;", "./a.txt ./a.txt", true],
  ["find . -name '*.log' -exec grep -c error {} \\; -print", "2\n./b.log", true],
  ["find . -name a.txt -exec grep nix {} \\; -print", "", true],
  ["find . -type f -name '*.csv' -exec head -n 1 {} \\; | cut -d ';' -f 2", "name", true],
  ["find . -name '*.log' -exec cp {} kopie.txt \\; ; cat kopie.txt", "x error 1\ny ok\nz error 2", true],
  ["find . -name nix -exec cat {} \\;", "", true],
  ["sed -n 2p a.txt", "zwei", true],
  ["sed -n '2p' a.txt", "zwei", true],
  ["sed -n 2,3p a.txt", "zwei\ndrei", true],
  ["sed -n '$p' a.txt", "drei", true],
  ["sed -n '2,$p' a.txt", "zwei\ndrei", true],
  ["sed -n '/zwei/p' a.txt", "zwei", true],
  ["sed -n '/eins/,/zwei/p' a.txt", "eins\nzwei", true],
  ["sed -n '/zwei/,$p' a.txt", "zwei\ndrei", true],
  ["sed -n '2!p' a.txt", "eins\ndrei", true],
  ["sed '2!d' a.txt", "zwei", true],
  ["sed 1d a.txt", "zwei\ndrei", true],
  ["sed '1,2d' a.txt", "drei", true],
  ["sed '$d' a.txt", "eins\nzwei", true],
  ["sed '/zwei/!d' a.txt", "zwei", true],
  ["sed 2q a.txt", "eins\nzwei", true],
  ["sed -n '1p;3p' a.txt", "eins\ndrei", true],
  ["sed -n -e 1p -e 3p a.txt", "eins\ndrei", true],
  ["sed -ne 2p a.txt", "zwei", true],
  ["sed -n '/error/=' b.log", "1\n3", true],
  ["sed 2p a.txt", "eins\nzwei\nzwei\ndrei", true],
  ["sed '2s/zwei/ZWEI/' a.txt", "eins\nZWEI\ndrei", true],
  ["sed '2,3s/e/E/' a.txt", "eins\nzwEi\ndrEi", true],
  ["sed 's/;/,/' c.csv", "id,name\n1,Bert\n2,Jens", true],
  ["sed 's/e/E/2' b.log", "x error 1\ny ok\nz error 2", true],
  ["sed -n 's/error/ERR/p' b.log", "x ERR 1\nz ERR 2", true],
  ["sed 's/[/]/x/; s/i/I/g' a.txt", "eIns\nzweI\ndreI", true],
  ["sed 's/\\(.*\\);\\(.*\\)/\\2=\\1/' c.csv", "name=id\nBert=1\nJens=2", true],
  ["sed -E 's/([0-9]);(.*)/\\2 (\\1)/' c.csv", "id;name\nBert (1)\nJens (2)", true],
  ["sed 's/ei/[&]/' a.txt", "[ei]ns\nzw[ei]\ndr[ei]", true],
  ["cat a.txt | sed -n 2p", "zwei", true],
  ["sed -n 9p a.txt", "", true],
  ["seq 3", "1\n2\n3", true],
  ["seq 2 4", "2\n3\n4", true],
  ["seq 1 2 7", "1\n3\n5\n7", true],
  // ls -d, basename, dirname, Lesefehler, Platzhalter
  ["mkdir -p d/u; echo x > d/i.txt; ls -d d", "d", true],
  ["mkdir d; ls -d d a.txt | cat", "a.txt\nd", true],
  ["mkdir d dd; ls -d d*/ | cat", "d/\ndd/", true],
  ["mkdir d; ls -d d/", "d/", true],
  ["ls -d .", ".", true],
  ["ls -d", ".", true],
  ["mkdir d; echo x > d/i.txt; ls d/i.txt", "d/i.txt", true],
  ["mkdir d; echo x > d/i.txt; ls d/*.txt | xargs cat", "x", true],
  ["mkdir d; echo x > d/i.txt; ls d a.txt", "a.txt\n\nd:\ni.txt", true],
  ["ls fehlt a.txt 2>/dev/null", "a.txt", false],
  ["basename /a/b/c.txt", "c.txt", true],
  ["basename /a/b/c.txt .txt", "c", true],
  ["basename c.txt", "c.txt", true],
  ["basename /a/b/", "b", true],
  ["basename /", "/", true],
  ["basename .txt .txt", ".txt", true],
  ["basename 'a b/c d'", "c d", true],
  ["dirname /a/b/c.txt", "/a/b", true],
  ["dirname c.txt", ".", true],
  ["dirname /a", "/", true],
  ["dirname a/b/", "a", true],
  ["dirname /", "/", true],
  ["for f in *.txt; do echo \"$(basename \"$f\" .txt).bak\"; done", "a.bak\nohne.bak", true],
  ["find . -name '*.log' -exec basename {} \\;", "b.log", true],
  ["ls *.log | xargs -n 1 basename", "b.log", true],
  ["head -n 1 fehlt a.txt 2>/dev/null", "==> a.txt <==\neins", false],
  ["tail -n 1 fehlt a.txt 2>/dev/null", "==> a.txt <==\ndrei", false],
  ["wc -l fehlt a.txt 2>/dev/null", "3 a.txt\n3 total", false],
  ["wc -l a.txt b.log", "3 a.txt\n3 b.log\n6 total", true],
  ["cut -c1 fehlt a.txt 2>/dev/null", "e\nz\nd", false],
  ["echo x > .versteckt; echo *.txt; echo .v*", "a.txt ohne.txt\n.versteckt", true],
  ["echo x > Gross.txt; echo g*", "g*", true],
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

describe('Schleifen im Spiel', () => {
  it('ohne `;` vor done oder mit `;` nach do: ein Syntaxfehler, nichts laeuft', () => {
    expect(linux().execute('for i in 1 2; do echo $i').error).toContain('unexpected end of file');
    expect(linux().execute('for i in 1 2; do; echo $i; done').error).toContain("unexpected token `;'");
    expect(linux().execute('for i in 1 2; echo $i; done').error).toContain("unexpected token `echo'");
    expect(linux().execute('for i in 1; do echo $i; done')).toMatchObject({ output: '1', exitCode: 0 });
  });

  it('while und if sagen in EINER Meldung, was es hier gibt', () => {
    for (const zeile of ['while true; do echo x; done', 'if true; then echo x; fi']) {
      const r = linux().execute(zeile);
      expect(r).toMatchObject({ output: '', exitCode: 2 });
      expect(r.error!.split('\n')).toHaveLength(1);
      expect(r.error).toContain('for x in');
    }
  });

  it('Fehler und Ausgabe stehen am Terminal in der Reihenfolge des Geschehens', () => {
    const r = linux().execute('for f in fehlt.txt a.txt; do cat $f | head -n 1; done');
    expect(r.output).toMatch(/fehlt\.txt: No such file.*\neins$/s);
  });

  it('jede Runde zaehlt als ausgefuehrter Befehl, das Lesen als Lesen', () => {
    const sh = linux();
    sh.execute('for f in a.txt b.log; do cat $f; done');
    expect(sh.hasFileRead('/home/admin/a.txt')).toBe(true);
    expect(sh.hasFileRead('/home/admin/b.log')).toBe(true);
    expect(sh.getExecutionLog()).toHaveLength(1);
    expect(sh.getExecutionLog()[0].stages!.filter(s => s.command === 'cat $f')).toHaveLength(2);
  });

  it('eine riesige Reihe haelt den Browser nicht an', () => {
    expect(linux().execute('for i in {1..99999999}; do echo $i; done')).toMatchObject({ output: '', exitCode: 1 });
  });

  it('{01..03} fuellt mit Nullen auf, {1..7..3} springt (Bash ab 4)', () => {
    expect(linux().execute('echo {01..03} {1..7..3}').output).toBe('01 02 03 1 4 7');
  });
});

describe('xargs und find -exec im Spiel', () => {
  it('ein Dateiname mit Leerzeichen zerfaellt bei xargs, nicht bei -0 und -exec', () => {
    const sh = linux();
    sh.execute('echo innen > "mein plan.txt"');
    expect(sh.execute("find . -name 'mein*' | xargs cat").exitCode).toBe(123);
    expect(sh.execute("find . -name 'mein*' -print0 | xargs -0 cat").output).toBe('innen');
    expect(sh.execute("find . -name 'mein*' -exec cat {} \\;").output).toBe('innen');
  });

  it('Text aus der Eingabe wird nie zum Befehl', () => {
    const sh = linux();
    sh.execute("echo 'a.txt; rm a.txt $(rm b.log)' > boese.txt");
    expect(sh.execute('cat boese.txt | xargs -I {} echo {}').output).toBe('a.txt; rm a.txt $(rm b.log)');
    expect(sh.execute('ls a.txt b.log').exitCode).toBe(0);
  });

  it('wie GNU: ohne Eingabe laeuft der Befehl einmal, mit -r gar nicht', () => {
    expect(linux().execute('true | xargs echo leer').output).toBe('leer');
    expect(linux().execute('true | xargs -r echo leer').output).toBe('');
  });

  it('ein unbekanntes Programm nennt den Aufrufer', () => {
    expect(linux().execute('echo a | xargs gibtsnicht')).toMatchObject({ exitCode: 127, error: 'xargs: gibtsnicht: No such file or directory' });
    expect(linux().execute('find . -name a.txt -exec cat {}').error).toBe("find: missing argument to `-exec'");
  });

  it('hinter einer Pipe gibt es keine Farben und keine Spalten', () => {
    expect(linux().execute('echo a.txt | xargs grep zwei | cat').output).toBe('zwei');
    expect(linux().execute('sudo ls | wc -l').output.trim()).toBe(linux().execute('ls | wc -l').output.trim());
  });
});

describe('sed im Spiel', () => {
  it('sagt, wo das Skript nicht stimmt', () => {
    expect(linux().execute('sed -n 2x a.txt').error).toBe("sed: -e expression #1, char 2: unknown command: `x'");
    expect(linux().execute("sed 's/a/b' a.txt").error).toContain("unterminated `s' command");
  });

  it('-i aendert genau die adressierte Zeile', () => {
    const sh = linux();
    sh.execute("sed -i '2s/.*/neu/' a.txt");
    expect(sh.execute('cat a.txt').output).toBe('eins\nneu\ndrei\n');
  });
});

describe('Fehler tragen den Namen des Befehls, der scheitert', () => {
  // Wortlaut der GNU-Werkzeuge; das Mac-Bash daneben formuliert anders.
  it.each([
    ['head fehlt', "head: cannot open 'fehlt' for reading: No such file or directory"],
    ['tail fehlt', "tail: cannot open 'fehlt' for reading: No such file or directory"],
    ['head /etc', "head: error reading '/etc': Is a directory"],
    ['wc -l fehlt', 'wc: fehlt: No such file or directory'],
    ['cut -c1 fehlt', 'cut: fehlt: No such file or directory'],
    ['uniq fehlt', 'uniq: fehlt: No such file or directory'],
    ['less fehlt', 'fehlt: No such file or directory'],
    ['ls fehlt', "ls: cannot access 'fehlt': No such file or directory"],
    ['ls -d fehlt', "ls: cannot access 'fehlt': No such file or directory"],
    ['basename', 'basename: missing operand'],
  ])('%s', (zeile, fehler) => {
    const r = linux().execute(zeile);
    expect(r.error).toBe(fehler);
    expect(r.exitCode).not.toBe(0);
  });

  it('ls -ld zeigt den Ordner selbst', () => {
    expect(linux().execute('ls -ld /etc').output).toMatch(/^d\S+ .*\/etc/);
    expect(linux().execute('ls -ld /etc').output.split('\n')).toHaveLength(1);
  });
});

describe('clear', () => {
  it('raeumt weg, was davor in der Zeile stand, und behaelt das Danach', () => {
    expect(linux().execute('echo vor; clear; echo nach')).toMatchObject({ output: 'nach', clearScreen: true });
  });
});
