# Probespiel — Befundprotokoll

Fortlaufend. Was beim **Spielen** gefunden wurde, nicht beim Testen: die
Prüfungen waren in jedem dieser Fälle grün.

Werkzeug: `?level` (Level-Ansicht, jedes Level direkt erreichbar) und
`npm run test:e2e:sichtung` (vier Sichtungen durch die echte Oberfläche).

---

## Runde 1 — 18.09.2026: die Oberfläche baute eine andere Shell

**Befund.** `useTerminal` hat seine `ShellEngine` gebaut, indem es elf Felder
des `TerminalContext` einzeln abgeschrieben hat — und sieben vergessen:
`services`, `journal`, `firewall`, `nft`, `listeners`, `connections`,
`mailboxes`. Jede Motor-Prüfung baut die Shell aus dem **vollen** Kontext. Alle
waren grün, während der Spieler im Spiel gegen einen ungesäten Host lief.

**Ausmaß.** 13 Level, acht davon seit Monaten. Schlimmster Fall:
`learn_net_01_open_doors` — der Lauscher auf Port 31337, den man finden und
beenden soll, existierte nie; „kein Lauscher auf 31337" war von Anfang an wahr,
und das Level löste sich beim ersten Enter selbst.

**Behoben.** `createShellFromContext` nimmt `templateIds` selbst entgegen,
`useTerminal` übergibt den ganzen Kontext. Ein Argument, nichts zu vergessen.

**Lehre.** Ein Wächter, der den kaputten Pfad teilt, kann ihn nicht sehen.
`levelStart.test.ts` (kein Level ist im Ausgangszustand gelöst) hätte den
Fehler **nicht** gefunden — nur das Durchspielen fand ihn.

---

## Runde 2 — 21.09.2026: vier Befunde aus Sichtungen und Varianten-Proben

### 1. Eingaben gingen verloren — lautlos
Der Wächter im Kopf von `handleData` hat Tastendrücke während gestreamter
Ausgabe verworfen. Wer während eines `ping` seinen nächsten Befehl tippte, sah
weder Echo noch Meldung, und die Zeile war weg.
**Behoben:** gepuffert und nachgespielt, wie ein echtes Terminal. Mit Deckel
(512 Zeichen); der Puffer wird verworfen, wenn die Ausgabe im Erfolg endete —
sonst klickt ein mitgetipptes Enter den Abschlussbildschirm weg.
*Gefunden in:* `evt_tutorial_network`, betrifft jedes Level mit `scheduleDrip`.

### 2. Das OT-Level wies die bessere Lösung ab
`nft add chain … '{ policy drop; }'` gab es nicht. Die Grundhaltung einer
Basiskette zu ändern ist der kanonische Weg, eine Grenze zu schließen.
**Behoben:** unterstützt, samt ehrlicher Absage für Regelketten ohne Hook.

### 3. `ufw allow dns` meldete das falsche Problem
„Wrong number of arguments" schickt auf die Suche nach einem Tippfehler,
obwohl der NAME das Problem ist (/etc/services kennt `domain`).
**Behoben:** die Meldung des Originals; `domain`, `smtp`, `ntp` ergänzt.

### 4. Die Schreibweise entschied über die Antwort
`reportFields.matches` war groß/klein-empfindlich, Schlüssel und Listenwerte
aber nicht: `angriff: Nein` fiel durch, `angriff: nein` ging durch.
**Behoben:** Werte werden schreibungsblind geprüft. Dass falsche Antworten
falsch bleiben, ist eigens festgehalten.

---

## Runde 3 — 21.09.2026: Bedienung ohne Maus

### 5. Zwei Apps brachen den Vertrag, den sie selbst ankündigen
`EventViewer` und `TaskManager` tragen `role="listbox"` mit `role="option"`-
Zeilen — aber **ohne Pfeilnavigation**. Explorer und Kataster hatten sie. Für
den Spieler fühlt sich das an, als wäre die Tastatur in dieser einen App
kaputt. Zusätzlich war jede Zeile ein eigener Tabstopp, was dem Muster
widerspricht: Eine Liste hat EINEN Tabstopp, Pfeile bewegen darin.
**Behoben:** rovender Tabstopp plus ↑ ↓ Home Ende, wie im Explorer.

### 6. Und dieselbe Lücke im Explorer selbst
Der Explorer hat drei Listen. Nur die Dateiliste hatte Pfeilnavigation — die
**Berechtigungsliste** nicht, also ausgerechnet die, um die es in
`gui_explorer_open_share` und `gui_explorer_auth_users` geht.
**Behoben:** dasselbe Muster.

*Gefunden, weil der erste Wächter zu naiv war:* Er verlangte, dass jede Zeile
per Tab erreichbar ist — das ist für eine Liste gerade falsch. Erst die
Fassung, die den **Vertrag** prüft (ein Tabstopp, dann Pfeile), fand die
echten Fälle.

### Kein Befund, aber notiert
Die Fensterknöpfe „Minimieren"/„Maximieren" sind absichtlich `tabIndex={-1}`
und ohne Funktion — reine Dekoration. Für die Bedienung richtig; sie melden
sich aber als Schaltflächen bei Hilfstechnik. Ein `aria-hidden` wäre sauberer.

---

## Runde 4 — 21.09.2026: die Ereignisliste war ein Schlitz

### 7. 44 Pixel Liste bei 55 bis 117 Pixel Zeilenhöhe
Die Ereignisanzeige zeigte auf **jedem** Bildschirm ein Bruchstück einer
Zeile — auch auf dem Desktop mit 800 px Höhe. Das Level verlangt, ein
bestimmtes Ereignis am Zeitstempel zu erkennen.

**Ursache, und sie war strukturell:** `flexBasis: 0` mit `flexGrow: 1`
verteilt nur **freien** Platz. Das Fenster hatte aber gar keine Höhe, nur eine
Obergrenze (`maxHeight`) — also gab es nie freien Platz, und die Liste war
immer exakt ihre Mindesthöhe. Die 44 px stammten aus einem früheren Fix fürs
Querformat, wo die Fußleiste aus dem Fenster gedrängt wurde. Als Notbremse
gedacht, zur Regel geworden.

**Behoben:** Die Liste trägt ihren Inhalt (`flexBasis: auto`) und gibt bei
Enge nach; die Obergrenze des Fensters deckelt, die Fußleiste weicht nie.
Dazu Medienabfragen für die beiden engen Fälle.

| Format | vorher | nachher |
|---|---:|---:|
| 320×568 | 0,4 Zeilen | 2,0 |
| 375×667 | 0,5 | 3,3 |
| 667×375 quer | 0,8 | 2,3 |
| 1280×800 Desktop | 0,8 | 5,1 |

Der Wächter (`e2e/ereignisliste.spec.ts`) prüft beides **gegeneinander**: genug
Liste UND Fußleiste im Rahmen. Wer das eine repariert und das andere vergisst,
fällt auf.

### Drei Fehlalarme auf dem Weg dorthin
Mein Prüfer für schmale Bildschirme lag dreimal daneben, bevor er traf — jedes
Mal, weil er **scrollbar** mit **abgeschnitten** verwechselte:
1. `overflow-x: hidden` + `overflow-y: auto` ist ein scrollbarer Kasten (25 von
   26 Leveln gemeldet).
2. Auch wenn kein Kasten scrollt, scrollt die Seite (22 von 26).
3. `scrollIntoViewIfNeeded` scrollt minimal; „nicht vollständig im Bild" heißt
   nicht „unerreichbar".
Entschieden hat es am Ende ein **Bildschirmfoto**, nicht eine weitere Messung.

---

## Runde 5 — 21.09.2026: ohne Maus bis zur Lösung

### 8. Drei Kästchen, eine ID, zwei ohne Namen
Im Meldeformular teilten sich die drei Auswahlkästchen der Mehrfachauswahl
**dieselbe `id`**. Ursache: Fluents `Field` reicht seine Beschriftung und seine
`id` an sein Kind weiter — gedacht für EIN Bedienelement. Bei drei Kindern
bekamen alle drei dieselbe ID, das erste wurde als *„Betroffene Dienste und
Systeme"* angesagt statt als *„Dateiserver Disposition"*, die anderen beiden
hatten gar keinen Namen.

Für jemanden mit Hilfstechnik heißt das: die Frage dreimal, die Antworten nie.

**Behoben:** kein `Field` um die Gruppe, sondern eine echte
`role="group"`-Gruppe mit eigener Beschriftung; jedes Kästchen behält seinen
Namen. Der Wächter (`e2e/bedienelemente.spec.ts`) prüft beides über alle
26 GUI-Level: keine doppelten IDs, kein Bedienelement ohne Namen.

### Kein Befund: alle neun Apps sind ohne Maus lösbar
`e2e/nur-tastatur.spec.ts` spielt je ein Level pro App komplett mit der
Tastatur durch — Task-Manager, Ereignisanzeige, Explorer, Core-Firewall,
Windows-Sicherheit, Perimeter-WebAdmin, UAC, Pflichtenkataster (samt Menü) und
Meldeformular (samt Auswahllisten und Radiogruppen). Alle neun lösen.

### Vier Fehlalarme, alle in meinem Werkzeug
Kein einziger davon war ein Fehler der App:
- Ein Kontrollkästchen schaltet mit der **Leertaste**, nicht mit Enter.
- Ein Eingabefeld hat keinen `innerText`; sein Name steht in `aria-labelledby`.
- `Control+a` ist auf macOS „an den Zeilenanfang", nicht „alles markieren" —
  das Getippte wurde angehängt statt ersetzt.
- In einem geöffneten Menü wandert man mit **Pfeilen**; Tab verlässt es.
- Pfeiltasten auf einer nativen Auswahlliste ändern im Headless-Browser nichts
  (dort öffnet sich ein Systemmenü). Die Anfangsbuchstaben zu tippen geht.

---

## Runde 6 — 24.12.2026: gespielt wie ein Neuling

Einsteigermodus bis Woche 2, drei Story-Tage, Lernbereich bis Lektion 1.

**Behoben:**
- **Tasten wirkten durch Dialoge hindurch.** Enter auf „Run fortsetzen" traf
  dahinter eine Entscheidung, und der Dialog blieb offen; `S` dann Enter
  speicherte und waehlte zugleich Antwort 1.
- **Das erste Tutorial bestrafte Neugier.** `ls` zeigte vier Ordner, nur der im
  Hinweis genannte liess sich betreten; `ls -la` sah aus wie `ls`.
- **`pwdd` galt als `pwd`** — vorbereitete Befehle passten per blossem Praefix.
- **`[A]`, `[H]` und `[ESC]` standen nur da.** Szenariokarten hatten gar keine
  Tastatur, xterm verschluckte Escape.
- **Der Story-Text steckte in einem 280-px-Kasten** (erste Karte: 536 px
  Inhalt), ohne Scroll-Hinweis; „[M] Sound" lag ueber der dritten Antwort. Jetzt
  scrollt die Seite, `e2e/story-text.spec.ts` misst vier Formate.
- **`**fett**`, Backticks und Code-Zaeune standen roh im Text.** Spieltexte laufen
  jetzt durch `components/NarrativeText`; Absaetze in Ergebnistexten bleiben
  dabei erhalten.
- **„Auswirkungen" nannte Zahlen aus dem Inhalt, nicht die gebuchten.** Es
  fehlten Modus-Multiplikator und Skillgewinn der geloesten Aufgabe. Jetzt wird
  die Differenz vorher/nachher gemessen (`engine/effektDifferenz.ts`).
- **`useGuiLevel` startete seinen Timer in einem State-Updater** — unter
  StrictMode (nur Dev) wurde die Belohnung doppelt gebucht.
- **15 Terminal-Level starteten ohne Auftrag im Aufgabenfeld**, darunter
  Lektion 1 und alle vier Einsteiger-Tutorials. `engine/auftragImTerminal.test.ts`
  prueft den ganzen Bestand.
- **Jens' Tipps zeigten rohe Backticks und ein doppeltes 💡.** Beides erledigt
  `engine/hinweisText.ts`; Befehle stehen jetzt fett.

---

## Was sauber war

Ein Nichtbefund ist auch ein Ergebnis — und er sagt, wo nicht mehr gesucht
werden muss:

| Sichtung | Umfang | Ergebnis |
|---|---|---|
| Abschreibbar durchgespielt | 82 Terminal-Level | nur die 19 dokumentierten Ausnahmen |
| Hinweise bis „0 übrig" | alle Level mit Hinweisen | kein Zähler im Minus, kein fehlender Hinweis |
| Aufgabentext bei 320 px | 91 Level | kein unerreichbarer Text |
| GUI-Level geöffnet | 26 | jede App rendert, keins vorab gelöst |
| Listen per Pfeiltaste | 26 GUI-Level | nach Runde 3 alle, vorher 3 Apps ohne |
| Terminaltasten | History, Tab, Cursor, Strg+C | alles trägt, auch Vervollständigung für `nft`/`openssl` |
| Zweiter Anlauf eines Levels | Abbrechen und neu öffnen | frischer Zustand, nichts hält |
| Schaltflächen bei 320 px | 26 GUI-Level | alle erreichbar (nach Runde 4) |
| Ohne Maus bis zur Lösung | 9 Apps, je ein Level | alle lösbar |
| Namen und IDs | 26 GUI-Level | nach Runde 5 sauber |

## Zwei Verdachtsfälle, die keine waren

Beide gingen auf mein eigenes Werkzeug, nicht auf das Spiel — notiert, damit
sie nicht nochmal Zeit kosten:

- **Ein leeres Listenfeld ist kein Bedienfehler.** `kt_l2_erster_eintrag`
  startet mit leerem Kataster und wird über den Fundstapel daneben bedient.
- **`locator.isVisible()` prüft SOFORT** und ignoriert eine `timeout`-Option.
  Gemessen wurde gegen den noch nicht geladenen Lazy-Chunk; 63 Level galten als
  „Terminal startet nicht". Richtig ist `waitFor({ state: 'visible' })`.
- **250 ms reichen nicht für gestreamte Ausgabe.** `ping` tropft über Timer;
  wer früher tippt, tippt in eine beschäftigte Sitzung.

---

## Erledigt seit der letzten Runde

- **Die gedosten Fälle sind weg.** Es waren sechzehn, nicht fünfzehn — der
  Eintrag oben sprach von „AMSE (6) und dem Rest von KRITIS", und der Rest von
  KRITIS sind zehn Fälle. Alle 23 Terminal-Szenarien der Packs
  arbeiten jetzt mit echtem Zustand; vorgefertigte Ausgaben auf Befehlsmuster
  gibt es in keinem Pack mehr. Dabei kam ein Befund heraus, den keine der
  bisherigen Sichtungen finden konnte, weil er nur auf Windows-Level wirkte:
  `Test-NetConnection` hatte eine kleine feste Porttabelle und fiel für alles
  außerhalb auf `Math.random() > 0.5` zurück. Zwei Messungen desselben Ports
  konnten sich widersprechen — in einem Level, dessen ganzer Zweck der Beweis
  gegenüber einem Dienstleister ist. Die Gegenprobe steht in
  `netzwerk.test.ts`: zwölf Messungen, eine Antwort.
  Zwei kleinere aus derselben Ecke: `Stop-Process` meldete Erfolg, ohne etwas
  zu ändern (der „beendete" Prozess stand beim nächsten `Get-Process` wieder
  da), und eine Windows-Arbeitsstation zeigte als offene Sockets die
  Linux-Grundausstattung an — sshd, apache2, mysqld.

- **Der Modal-Vertrag galt für vier von fünf.** „Arrows/Enter/Escape treiben
  alle Modale, mit Fokusfalle" stand in CLAUDE.md und wurde je Modal in dessen
  eigenem Test geprüft — und genau deshalb fiel nicht auf, dass eines den
  Vertrag gar nicht kennt. Das `SaveLoadModal` hatte nur Escape: kein
  `role="dialog"`, keinen Namen, keinen Fokus im Modal, keine Falle, keine
  Rückgabe. Wer „Spielstand laden" mit der Tastatur öffnete, sah das Modal und
  tabbte durch das Menü DAHINTER; die Pfeiltasten färbten derweil eine Zeile
  im Modal ein. Auge und Tastatur in zwei verschiedenen Räumen.
  Dieselbe Klasse wie bei den Listen im Windows-Level, eine Ebene höher:
  Die Speicherplätze waren eingefärbte `div`s ohne Rolle und ohne Zustand.
  Der Wächter ist jetzt eine Reihe über den ganzen Bestand
  (`components/modalVertrag.browser.test.tsx`), kein weiterer Einzeltest —
  beim ersten Lauf 4 rot von 26.

- **Im Level stand die Statistik vor dem Auftrag.** Auf 1280×800 begannen
  Terminal und Windows-Level erst bei 341 px, weil Skills und Beziehungen offen
  darüber lagen. Im Level sind sie jetzt auf jeder Breite eingeklappt (Beginn
  bei 211 px); beim Entscheiden bleiben sie auf dem Desktop offen, Stress,
  Budget, Compliance und Warnungen immer. Der Auftragstext im Terminal hatte
  2,4:1 Kontrast (`green-muted` auf `bg-secondary`), jetzt über 4,5:1.
  Gemessen in `e2e/level-hat-vorrang.spec.ts`. Der Rest der Klasse
  steht im nächsten Punkt.

- **Leiser Text war unlesbarer Text.** `green-muted` (#006600) stand an rund 90
  Stellen, der Story-Modus hatte dasselbe Dunkel als `green/40` und `green/50`.
  Der Farbwert ist zentral auf #009900 gehoben, die Transparenzen auf `/70`.
  `e2e/lesbarkeit.spec.ts` misst zwölf Bildschirme: vorher elf mit Text unter
  4,5:1, jetzt keiner. Auf hervorgehobenem Grund (`bg-highlight`) reicht
  `green-muted` nicht, dort gehört `green-dim` hin.

- **Ein ruhender Mauszeiger wählte aus.** Erschien ein Bildschirm unter dem
  Zeiger, feuerte `mouseenter`, und Enter traf die Option unter der Maus: im
  Hauptmenü nachgestellt (Lernbereich statt Neues Spiel). Karten, Menü und die
  drei Auswahlfenster nutzen jetzt `hooks/mausauswahl.ts`, das eine echte
  Bewegung verlangt. Gespielt in `e2e/ruhende-maus.spec.ts`.

- **Text frei auf dem Bild.** „Kapitel 1", der Sound-Hinweis und die
  Statusleiste im Story-Modus hingen vom Hintergrundbild ab (1,3:1 bis 3,8:1
  auf hellem Bild). Sie haben jetzt dunklen Grund, und `e2e/lesbarkeit.spec.ts`
  rechnet dort mit Weiß statt Schwarz.

- **[ESC] warf eine angefangene Terminal-Aufgabe ohne Rückfrage weg.** Sobald
  getippt wurde, fragt ein Dialog nach; Enter und Escape bleiben in der Aufgabe,
  die angefangene Zeile bleibt stehen. Ein unberührtes Terminal schließt sofort.
  Windows-Level fragen genauso, sobald etwas angeklickt oder eingegeben wurde;
  [ESC] in einem offenen Menü schließt dort nur das Menü.

- **Dialoge ließen den Text dahinter durchscheinen.** Der gemeinsame Rahmen
  (`AsciiFrame`) hatte keinen eigenen Grund. Er ist jetzt deckend, und
  `e2e/lesbarkeit.spec.ts` meldet jeden Dialogtext ohne deckenden Grund.

- **Kampagnen-Nummern sprangen von 1 auf 3.** Die geheime Kampagne trug die 2.
  Die offenen zählen jetzt durch, die geheime steht dahinter. Das Kataster
  schickte Einsteiger für Terminal-Grundlagen in Kampagne 1, die kein einziges
  Terminal-Level hat; genannt wird jetzt die Einsteiger-Simulation. Beides
  bewacht `campaignMenu.test.ts`.

- **„Aenderung", „Kaemmerer", „weiss", „Massnahme".** Rund 90 Stellen. Die
  Rechtschreibwache las nur `content/` und kannte weder diese Wörter noch ss
  statt ß; sie prüft jetzt alle Texte im Client. ASCII bleiben Pfade, Kennungen
  und getippte Berichtsfelder. Eine Dateisumme in KRITIS-SC-006 hing am Text
  und wurde nachgerechnet.

- **Sprüche passten nicht zur Szene.** Die Szenariokarte würfelte einen
  Standardspruch der Figur, auch wenn sie gar nicht dabei war. Jetzt trägt das
  Szenario seinen Satz selbst (`npcBark`); wer fehlt, schweigt.

- **Terminal-Meldungen waren zu dunkel.** Fehler standen mit 3,4:1 da, der
  Start-Tipp mit 2,7:1. xterm hält jetzt mindestens 4,5:1 ein. Übersehen
  wurde es, weil `e2e/lesbarkeit.spec.ts` das Terminal ausließ. Die Wache misst
  jetzt auch Impressum, Datenschutz, je ein Level pro Windows-App, beide Shells,
  die drei Abspänne und die Niederlage; dort war sonst nichts zu beanstanden.

- **Der Lauf endete nicht, wenn er enden sollte.** „Weiter" auf dem Ergebnis
  meldete die Niederlage und setzte sofort wieder den nächsten Tag. Mit
  Compliance 0 % spielte man einfach weiter, ebenso nach dem letzten Tag. Nur der echte Browser zeigte das;
  bewacht in `e2e/lesbarkeit.spec.ts` („Laufende").

- **Burnout war nicht erreichbar, und Warnungen kamen zu spät.** Stress ist bei
  100 gedeckelt, und die Nacht baute ihn vor der Prüfung ab. Geprüft wird jetzt
  vorher (`finishDay`). In je 1000 simulierten Läufen trifft das gute Spieler in
  höchstens 0,2 % der Fälle, nachlässige in 23 % (Standard) und 58 % (KRITIS).
  Dazu warnt das Spiel zweistufig, auch im Story-Modus, wo die Warnung fehlte.

- **Blinkender Text.** „KRITISCH" und die Burnout-Warnung blendeten auf halbe
  Deckkraft ab, auch bei reduzierten Animationen. Jetzt pulsiert nur noch das
  Zeichen daneben, und mit der Systemeinstellung steht alles still.

- **Fehlende Porträts lösten eine Anfrageschleife aus.** Die Bilddateien gab es
  nie; ein Feld stellte 780 Anfragen in 3 Sekunden und zeigte „...". Jetzt
  stehen dort die Textporträts, ohne Bildanfrage.

## Offen — hier weitersuchen

- **Nutzertest mit Terminal-Einsteigern.** Steht seit PR #20 offen und wird von
  keiner Sichtung ersetzt: Sie prüfen Erreichbarkeit, nicht Gefühl.
- **Last-Flake in den jsdom-Tests — jetzt mit Zahl.** Zweimal in dieser Runde
  aufgetreten, beide Male bei einer Lastkennzahl zwischen 180 und 237 (eine
  laufende virtuelle Maschine zog dauerhaft 100 % einer Kernleistung).
  Betroffen sind ausschließlich die `WindowsLevel`-Spezifikationen und
  `App.menuKeyboard`: Einzellaufzeiten von 15 bis 47 Sekunden gegen ein
  Zeitlimit von 15 Sekunden — reine Überschreitungen, keine
  Zusicherungsfehler. Dieselben Dateien allein gefahren: grün. Damit ist die
  Frage beantwortet, und es bleibt eine Betriebsnotiz statt eines Befundes:
  **Unter Last über ~50 sind diese Messungen wertlos, nicht rot.**
