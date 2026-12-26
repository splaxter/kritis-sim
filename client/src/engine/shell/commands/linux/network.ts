/**
 * Linux Network Commands
 * ping, ifconfig, ip, netstat, ss, dig, nslookup, curl, wget
 */

import { ShellCommand, ParsedArgs, ExecutionContext, CommandResult, NetworkConfig } from '../../types';
import { emptyNetState, pingZiel, portMessen, aufloese, dnsAntwortet, dienstName } from '../../netzwerk';

// Default network configuration
const defaultNetworkConfig: NetworkConfig = {
  hostname: 'server',
  interfaces: [
    { name: 'lo', ipv4: '127.0.0.1', ipv6: '::1', mac: '00:00:00:00:00:00', status: 'up', type: 'loopback' },
    { name: 'eth0', ipv4: '10.0.0.50', ipv6: 'fe80::1', mac: '02:42:ac:11:00:02', status: 'up', type: 'ethernet' },
    { name: 'eth1', ipv4: '192.168.1.100', mac: '02:42:ac:11:00:03', status: 'up', type: 'ethernet' },
  ],
  dnsServers: ['8.8.8.8', '8.8.4.4'],
  hosts: {
    'localhost': '127.0.0.1',
    'server': '10.0.0.50',
  },
  pingResponses: {
    '127.0.0.1': { reachable: true, latency: 0.05, ttl: 64 },
    'localhost': { reachable: true, latency: 0.05, ttl: 64 },
    '8.8.8.8': { reachable: true, latency: 15, ttl: 117 },
    '1.1.1.1': { reachable: true, latency: 12, ttl: 57 },
    '10.0.0.1': { reachable: true, latency: 1, ttl: 64 },
    '192.168.1.1': { reachable: true, latency: 2, ttl: 64 },
    'google.com': { reachable: true, latency: 18, ttl: 117 },
    'example.com': { reachable: true, latency: 25, ttl: 56 },
  },
  portResponses: {
    '8.8.8.8:53': { open: true, service: 'domain' },
    '10.0.0.1:22': { open: true, service: 'ssh' },
    '10.0.0.1:80': { open: true, service: 'http' },
    '10.0.0.1:443': { open: true, service: 'https' },
    '192.168.1.1:80': { open: true, service: 'http' },
  },
};

export const pingCommand: ShellCommand = {
  name: 'ping',
  description: 'Send ICMP ECHO_REQUEST to network hosts',
  usage: 'ping [OPTIONS] HOST',
  options: [
    { short: 'c', long: 'count', description: 'Stop after sending COUNT packets', takesValue: true },
    { short: 'i', long: 'interval', description: 'Seconds between packets', takesValue: true },
  ],

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    if (args.positional.length === 0) {
      return { output: '', exitCode: 1, error: 'ping: usage: ping [-c count] host' };
    }

    const host = args.positional[0];
    const count = parseInt(args.options['c'] || args.options['count'] || '4', 10);
    // Ein Modell fuer alle Messbefehle — siehe netzwerk.ts. Ohne gesaetes
    // Netzbild gilt dieselbe Standardtabelle wie frueher.
    const net = ctx.net ?? emptyNetState();
    const mess = pingZiel(net, ctx.resolveHost, host);

    if (mess.namensfehler) {
      return {
        output: '',
        exitCode: 2,
        error: `ping: ${host}: Name or service not known`,
      };
    }

    if (!mess.erreichbar) {
      // Eine Zeitueberschreitung je Paket, damit ein unerreichbarer Host sich
      // auch anfuehlt, als wuerde wirklich geklopft.
      const lines = [`PING ${host} (${mess.ip}): 56 data bytes`];
      for (let i = 0; i < count; i++) {
        lines.push(`Request timeout for icmp_seq ${i}`);
      }
      lines.push('');
      lines.push(`--- ${host} ping statistics ---`);
      lines.push(`${count} packets transmitted, 0 packets received, 100.0% packet loss`);
      return { output: lines.join('\n'), exitCode: 1 };
    }

    const lines = [`PING ${host} (${mess.ip}): 56 data bytes`];
    for (let i = 0; i < count; i++) {
      // Deterministisch: die gleiche Messung liefert die gleiche Zahl. Ein
      // Beweis, der bei jedem Aufruf anders ausfaellt, ist keiner.
      const latenz = mess.latenz + i * 0.05;
      lines.push(`64 bytes from ${mess.ip}: icmp_seq=${i} ttl=${mess.ttl} time=${latenz.toFixed(3)} ms`);
    }
    lines.push('');
    lines.push(`--- ${host} ping statistics ---`);
    lines.push(`${count} packets transmitted, ${count} packets received, 0.0% packet loss`);
    lines.push(
      `round-trip min/avg/max/stddev = ${mess.latenz.toFixed(3)}/${(mess.latenz + 0.1).toFixed(3)}/${(mess.latenz + 0.2).toFixed(3)}/0.050 ms`
    );
    return { output: lines.join('\n'), exitCode: 0 };
  },
};

/**
 * `nc -z host port` — der Portklopfer.
 *
 * Er misst gegen dasselbe Netzbild wie `ping` und `Test-NetConnection`, und
 * er unterscheidet die beiden Faelle, um die es fachlich geht: `refused` heisst
 * „da ist eine Kiste, aber kein Dienst", `timed out` heisst „da haengt ein
 * Filter davor". Wer das verwechselt, sucht den Fehler an der falschen Stelle.
 */
export const ncCommand: ShellCommand = {
  name: 'nc',
  aliases: ['netcat'],
  description: 'Arbitrary TCP and UDP connections and listens',
  usage: 'nc [-zv] [-w timeout] [-u] host port',
  options: [
    { short: 'z', description: 'Scan for listening daemons, without sending data' },
    { short: 'v', description: 'Verbose' },
    { short: 'u', description: 'Use UDP instead of TCP' },
    { short: 'w', description: 'Connection timeout in seconds', takesValue: true },
  ],

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    const [host, portRoh] = args.positional;
    if (!host || portRoh === undefined) {
      return { output: '', exitCode: 1, error: 'usage: nc [-zv] [-w timeout] [-u] hostname port' };
    }
    const port = parseInt(portRoh, 10);
    if (!Number.isFinite(port) || port < 1 || port > 65535) {
      return { output: '', exitCode: 1, error: `nc: port number invalid: ${portRoh}` };
    }
    if (!args.flags['z']) {
      return {
        output: '',
        exitCode: 1,
        error: 'nc: Dieses Terminal kann nur prüfen, ob ein Port offen ist — nimm nc -z (ggf. mit -v).',
      };
    }

    const proto = args.flags['u'] ? 'udp' : 'tcp';
    const net = ctx.net ?? emptyNetState();
    const mess = portMessen(net, ctx.resolveHost, ctx.host, host, port, proto);
    const leise = !args.flags['v'];
    const dienst = mess.dienst ?? dienstName(port) ?? '*';
    const anschrift = `${host} (${mess.ip}) ${port} port [${proto}/${dienst}]`;

    if (mess.namensfehler) {
      return { output: '', exitCode: 1, error: `nc: getaddrinfo for host "${host}" port ${port}: Name or service not known` };
    }
    if (mess.lage === 'offen') {
      return { output: leise ? '' : `Connection to ${anschrift} succeeded!`, exitCode: 0 };
    }
    const grund = mess.lage === 'abgelehnt' ? 'Connection refused' : 'Operation timed out';
    return { output: '', exitCode: 1, error: leise ? '' : `nc: connect to ${anschrift} failed: ${grund}` };
  },
};

export const ifconfigCommand: ShellCommand = {
  name: 'ifconfig',
  description: 'Configure network interface parameters',
  usage: 'ifconfig [interface]',

  execute(args: ParsedArgs, _ctx: ExecutionContext): CommandResult {
    const config = defaultNetworkConfig;
    const specificInterface = args.positional[0];

    const interfaces = specificInterface
      ? config.interfaces.filter(i => i.name === specificInterface)
      : config.interfaces;

    if (interfaces.length === 0) {
      return { output: '', exitCode: 1, error: `ifconfig: interface ${specificInterface} does not exist.` };
    }

    const lines: string[] = [];

    for (const iface of interfaces) {
      lines.push(`${iface.name}: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500`);
      if (iface.ipv4) {
        lines.push(`        inet ${iface.ipv4}  netmask 255.255.255.0  broadcast ${iface.ipv4.replace(/\.\d+$/, '.255')}`);
      }
      if (iface.ipv6) {
        lines.push(`        inet6 ${iface.ipv6}  prefixlen 64  scopeid 0x20<link>`);
      }
      lines.push(`        ether ${iface.mac}  txqueuelen 1000  (Ethernet)`);
      lines.push(`        RX packets 12345  bytes 1234567 (1.2 MB)`);
      lines.push(`        TX packets 6789  bytes 567890 (567.8 KB)`);
      lines.push('');
    }

    return { output: lines.join('\n').trim(), exitCode: 0 };
  },
};

export const ipCommand: ShellCommand = {
  name: 'ip',
  description: 'Show/manipulate routing, network devices, interfaces',
  usage: 'ip [OPTIONS] OBJECT { COMMAND | help }',

  execute(args: ParsedArgs, _ctx: ExecutionContext): CommandResult {
    const config = defaultNetworkConfig;
    const object = args.positional[0] || 'addr';
    const command = args.positional[1] || 'show';

    if (object === 'addr' || object === 'a' || object === 'address') {
      const lines: string[] = [];
      let idx = 1;

      for (const iface of config.interfaces) {
        const state = iface.status === 'up' ? 'UP' : 'DOWN';
        lines.push(`${idx}: ${iface.name}: <BROADCAST,MULTICAST,${state}> mtu 1500 qdisc fq_codel state ${state}`);
        lines.push(`    link/ether ${iface.mac} brd ff:ff:ff:ff:ff:ff`);
        if (iface.ipv4) {
          lines.push(`    inet ${iface.ipv4}/24 brd ${iface.ipv4.replace(/\.\d+$/, '.255')} scope global ${iface.name}`);
        }
        if (iface.ipv6) {
          lines.push(`    inet6 ${iface.ipv6}/64 scope link`);
        }
        idx++;
      }

      return { output: lines.join('\n'), exitCode: 0 };
    }

    if (object === 'route' || object === 'r') {
      const lines = [
        'default via 10.0.0.1 dev eth0 proto static',
        '10.0.0.0/24 dev eth0 proto kernel scope link src 10.0.0.50',
        '192.168.1.0/24 dev eth1 proto kernel scope link src 192.168.1.100',
      ];
      return { output: lines.join('\n'), exitCode: 0 };
    }

    if (object === 'link' || object === 'l') {
      const lines: string[] = [];
      let idx = 1;

      for (const iface of config.interfaces) {
        const state = iface.status === 'up' ? 'UP' : 'DOWN';
        lines.push(`${idx}: ${iface.name}: <BROADCAST,MULTICAST,${state}> mtu 1500 qdisc fq_codel state ${state}`);
        lines.push(`    link/ether ${iface.mac} brd ff:ff:ff:ff:ff:ff`);
        idx++;
      }

      return { output: lines.join('\n'), exitCode: 0 };
    }

    return { output: '', exitCode: 1, error: `ip: object "${object}" is unknown` };
  },
};

export const netstatCommand: ShellCommand = {
  name: 'netstat',
  description: 'Print network connections, routing tables, interface statistics',
  usage: 'netstat [OPTIONS]',
  options: [
    { short: 't', description: 'Show TCP connections' },
    { short: 'u', description: 'Show UDP connections' },
    { short: 'l', description: 'Show only listening sockets' },
    { short: 'p', description: 'Show PID and program name' },
    { short: 'n', description: 'Show numerical addresses' },
  ],

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    const showTcp = args.flags['t'];
    const showUdp = args.flags['u'];
    const listeningOnly = args.flags['l'];
    const showProgram = args.flags['p'];
    const numeric = args.flags['n'];

    // Source the socket table from the live host so levels can author rogue
    // listeners/backchannels and `kill <pid>` can make them disappear.
    const host = ctx.host;
    const localIp = host?.ip ?? '0.0.0.0';
    const listenerRows = (host?.listeners ?? []).map(l => ({
      proto: l.proto,
      recv: 0,
      send: 0,
      local: `${l.address ?? '0.0.0.0'}:${l.port}`,
      foreign: l.proto === 'udp' ? '0.0.0.0:*' : '0.0.0.0:*',
      state: l.proto === 'udp' ? '' : 'LISTEN',
      pid: l.pid !== undefined ? String(l.pid) : '-',
      program: l.program ?? '-',
    }));
    const connectionRows = (host?.connections ?? []).map(c => ({
      proto: c.proto,
      recv: 0,
      send: 0,
      local: `${localIp}:${c.localPort}`,
      foreign: c.peer,
      state: c.state ?? 'ESTAB',
      pid: c.pid !== undefined ? String(c.pid) : '-',
      program: c.program ?? '-',
    }));
    const connections = [...listenerRows, ...connectionRows];

    let filtered = connections;
    if (showTcp && !showUdp) {
      filtered = filtered.filter(c => c.proto === 'tcp');
    } else if (showUdp && !showTcp) {
      filtered = filtered.filter(c => c.proto === 'udp');
    }

    if (listeningOnly) {
      filtered = filtered.filter(c => c.state === 'LISTEN' || c.proto === 'udp');
    }

    const header = showProgram
      ? 'Proto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name'
      : 'Proto Recv-Q Send-Q Local Address           Foreign Address         State';

    const lines = [header];

    for (const conn of filtered) {
      const local = numeric ? conn.local : conn.local;
      const foreign = numeric ? conn.foreign : conn.foreign;
      const program = showProgram ? `${conn.pid}/${conn.program}` : '';

      let line = `${conn.proto.padEnd(5)} ${conn.recv.toString().padStart(6)} ${conn.send.toString().padStart(6)} ${local.padEnd(24)} ${foreign.padEnd(24)} ${conn.state.padEnd(11)}`;
      if (showProgram) {
        line += ` ${program}`;
      }
      lines.push(line);
    }

    return { output: lines.join('\n'), exitCode: 0 };
  },
};

export const ssCommand: ShellCommand = {
  name: 'ss',
  description: 'Another utility to investigate sockets',
  usage: 'ss [OPTIONS]',
  options: [
    { short: 't', description: 'Show TCP sockets' },
    { short: 'u', description: 'Show UDP sockets' },
    { short: 'l', description: 'Show listening sockets' },
    { short: 'n', description: 'Do not resolve service names' },
    { short: 'p', description: 'Show process using socket' },
  ],

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    // ss uses similar output to netstat
    return netstatCommand.execute(args, ctx);
  },
};

export const digCommand: ShellCommand = {
  name: 'dig',
  description: 'DNS lookup utility',
  usage: 'dig [OPTIONS] name [type]',

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    if (args.positional.length === 0) {
      return { output: '', exitCode: 1, error: 'dig: usage: dig name [type]' };
    }

    const name = args.positional[0];
    const type = (args.positional[1] || 'A').toUpperCase();

    // Simulated DNS responses
    const dnsRecords: Record<string, Record<string, string[]>> = {
      'google.com': {
        'A': ['142.250.185.78'],
        'AAAA': ['2a00:1450:4001:82a::200e'],
        'MX': ['10 smtp.google.com.', '20 smtp2.google.com.'],
        'NS': ['ns1.google.com.', 'ns2.google.com.'],
      },
      'example.com': {
        'A': ['93.184.216.34'],
        'AAAA': ['2606:2800:220:1:248:1893:25c8:1946'],
        'NS': ['a.iana-servers.net.', 'b.iana-servers.net.'],
      },
    };

    const records = dnsRecords[name.toLowerCase()];
    // A-Records kommen aus DEMSELBEN Netzbild wie nslookup; die Tabelle oben
    // liefert nur, was das Modell nicht kennt (MX, NS).
    const net = ctx.net ?? emptyNetState();
    const ausModell = type === 'A' ? aufloese(net, ctx.resolveHost, name).ip : undefined;
    const answers = ausModell ? [ausModell] : (records?.[type] || []);

    const lines = [
      '',
      `; <<>> DiG 9.18.18-0ubuntu0.22.04.1-Ubuntu <<>> ${name} ${type}`,
      ';; global options: +cmd',
      ';; Got answer:',
      `;; ->>HEADER<<- opcode: QUERY, status: ${answers.length > 0 ? 'NOERROR' : 'NXDOMAIN'}, id: ${Math.floor(Math.random() * 65535)}`,
      `;; flags: qr rd ra; QUERY: 1, ANSWER: ${answers.length}, AUTHORITY: 0, ADDITIONAL: 1`,
      '',
      ';; QUESTION SECTION:',
      `;${name}.\t\t\tIN\t${type}`,
      '',
    ];

    if (answers.length > 0) {
      lines.push(';; ANSWER SECTION:');
      for (const answer of answers) {
        lines.push(`${name}.\t\t300\tIN\t${type}\t${answer}`);
      }
    }

    lines.push('');
    lines.push(`;; Query time: ${Math.floor(Math.random() * 50) + 10} msec`);
    lines.push(';; SERVER: 8.8.8.8#53(8.8.8.8) (UDP)');
    lines.push(`;; WHEN: ${new Date().toString()}`);
    lines.push(`;; MSG SIZE  rcvd: ${128 + answers.length * 20}`);

    return { output: lines.join('\n'), exitCode: answers.length > 0 ? 0 : 1 };
  },
};

export const nslookupCommand: ShellCommand = {
  name: 'nslookup',
  description: 'Query Internet name servers',
  usage: 'nslookup name [server]',

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    if (args.positional.length === 0) {
      return { output: '', exitCode: 1, error: 'nslookup: usage: nslookup name [server]' };
    }

    const name = args.positional[0];
    const net = ctx.net ?? emptyNetState();
    const server = args.positional[1] || net.dnsServers[0] || '8.8.8.8';

    // Ein Resolver, der nicht antwortet, sagt nicht NXDOMAIN — er schweigt.
    // Genau dieser Unterschied ist die Diagnose bei einem DNS-Ausfall.
    if (net.dnsDown.includes(server) || !dnsAntwortet(net)) {
      return {
        output: [
          ';; communications error to ' + server + '#53: timed out',
          ';; communications error to ' + server + '#53: timed out',
          '',
          ';; no servers could be reached',
        ].join('\n'),
        exitCode: 1,
      };
    }

    const auf = aufloese(net, ctx.resolveHost, name);
    if (!auf.ip) {
      return {
        output: `Server:\t\t${server}\nAddress:\t${server}#53\n\n** server can't find ${name}: NXDOMAIN`,
        exitCode: 1,
      };
    }

    return {
      output: [
        `Server:\t\t${server}`,
        `Address:\t${server}#53`,
        '',
        'Non-authoritative answer:',
        `Name:\t${name}`,
        `Address: ${auf.ip}`,
      ].join('\n'),
      exitCode: 0,
    };
  },
};

interface WebAntwort { status: number; headers: string[]; body: string }

/**
 * Eine Adresse ohne feste Antwort fragt dasselbe Netzbild wie `nc`: Lauscht
 * dort ein Webserver, antwortet er; sonst kommt der Fehler, den der Port hergibt.
 */
function messeWebserver(
  url: string,
  ctx: ExecutionContext,
): WebAntwort | { exitCode: number; error: string } {
  const teile = url.match(/^(?:(https?):\/\/)?([^/:?#]+)(?::(\d+))?/i);
  if (!teile) return { exitCode: 3, error: 'URL using bad/illegal format or missing URL' };
  const [, schema, name, portRoh] = teile;
  const port = portRoh ? Number(portRoh) : schema?.toLowerCase() === 'https' ? 443 : 80;
  const mess = portMessen(ctx.net ?? emptyNetState(), ctx.resolveHost, ctx.host, name, port);

  if (mess.namensfehler) return { exitCode: 6, error: `Could not resolve host: ${name}` };
  if (mess.lage === 'abgelehnt') {
    return { exitCode: 7, error: `Failed to connect to ${name} port ${port} after 0 ms: Connection refused` };
  }
  if (mess.lage !== 'offen') {
    return { exitCode: 28, error: `Failed to connect to ${name} port ${port}: Connection timed out` };
  }

  const eigene = name.toLowerCase() === 'localhost' || /^127\./.test(name);
  const kiste = eigene ? ctx.host : ctx.resolveHost?.(name);
  const programm = kiste?.listeners.find(l => l.port === port && l.proto === 'tcp')?.program;
  if (programm ? !/apache|httpd|nginx|caddy|node|java|python|gunicorn/i.test(programm) : ![80, 443, 8080, 8443].includes(port)) {
    return { exitCode: 52, error: 'Empty reply from server' };
  }
  const body = '<html><body><h1>It works!</h1></body></html>';
  return {
    status: 200,
    headers: [
      'HTTP/1.1 200 OK',
      ...(programm ? [`Server: ${/apache/i.test(programm) ? 'Apache' : programm}`] : []),
      'Content-Type: text/html',
      `Content-Length: ${body.length}`,
    ],
    body,
  };
}

export const curlCommand: ShellCommand = {
  name: 'curl',
  description: 'Transfer data from or to a server',
  usage: 'curl [OPTIONS] URL',
  options: [
    { short: 'I', long: 'head', description: 'Show document info only' },
    { short: 'v', long: 'verbose', description: 'Make the operation more talkative' },
    { short: 's', long: 'silent', description: 'Silent mode' },
    { short: 'o', long: 'output', description: 'Write to file instead of stdout', takesValue: true },
    { short: 'm', long: 'max-time', description: 'Maximum time allowed for transfer', takesValue: true },
  ],

  execute(args: ParsedArgs, ctx: ExecutionContext): CommandResult {
    if (args.positional.length === 0) {
      return { output: '', exitCode: 1, error: 'curl: try \'curl --help\' for more information' };
    }

    const url = args.positional[0];
    const headOnly = args.flags['I'] || args.flags['head'];
    const verbose = args.flags['v'] || args.flags['verbose'];

    // Simulated responses
    const responses: Record<string, WebAntwort | undefined> = {
      'http://example.com': {
        status: 200,
        headers: [
          'HTTP/1.1 200 OK',
          'Content-Type: text/html; charset=UTF-8',
          'Content-Length: 1256',
          'Connection: keep-alive',
          'Date: Fri, 14 Mar 2026 10:00:00 GMT',
          'Server: ECS (dcb/7F84)',
        ],
        body: '<!doctype html>\n<html>\n<head>\n    <title>Example Domain</title>\n</head>\n<body>\n<div>\n    <h1>Example Domain</h1>\n    <p>This domain is for use in illustrative examples in documents.</p>\n</div>\n</body>\n</html>',
      },
      'https://api.example.com/health': {
        status: 200,
        headers: [
          'HTTP/1.1 200 OK',
          'Content-Type: application/json',
          'Content-Length: 15',
        ],
        body: '{"status":"ok"}',
      },
    };

    const response = responses[url] ?? messeWebserver(url, ctx);
    if ('exitCode' in response) {
      const { exitCode, error } = response;
      return { output: '', exitCode, error: args.flags['s'] || args.flags['silent'] ? undefined : `curl: (${exitCode}) ${error}` };
    }

    if (headOnly) {
      return { output: response.headers.join('\n'), exitCode: 0 };
    }

    if (verbose) {
      const lines = [
        `* Trying ${url}...`,
        '* Connected',
        '> GET / HTTP/1.1',
        `> Host: ${url.replace(/^https?:\/\//, '').split('/')[0]}`,
        '> User-Agent: curl/7.81.0',
        '> Accept: */*',
        '>',
        ...response.headers.map(h => `< ${h}`),
        '<',
        response.body,
      ];
      return { output: lines.join('\n'), exitCode: 0 };
    }

    return { output: response.body, exitCode: 0 };
  },
};

export const wgetCommand: ShellCommand = {
  name: 'wget',
  description: 'Non-interactive network downloader',
  usage: 'wget [OPTIONS] URL',
  options: [
    { short: 'O', long: 'output-document', description: 'Write to FILE', takesValue: true },
    { short: 'q', long: 'quiet', description: 'Quiet mode' },
  ],

  execute(args: ParsedArgs, _ctx: ExecutionContext): CommandResult {
    if (args.positional.length === 0) {
      return { output: '', exitCode: 1, error: 'wget: missing URL' };
    }

    const url = args.positional[0];
    const quiet = args.flags['q'] || args.flags['quiet'];
    const output = args.options['O'] || args.options['output-document'] || url.split('/').pop() || 'index.html';

    // Simulate download
    const lines: string[] = [];

    if (!quiet) {
      lines.push(`--2026-03-14 10:00:00--  ${url}`);
      lines.push(`Resolving ${url.replace(/^https?:\/\//, '').split('/')[0]}... done.`);
      lines.push('Connecting... connected.');
      lines.push('HTTP request sent, awaiting response... 200 OK');
      lines.push('Length: 1256 (1.2K) [text/html]');
      lines.push(`Saving to: '${output}'`);
      lines.push('');
      lines.push(`${output}              100%[===================>]   1.23K  --.-KB/s    in 0s`);
      lines.push('');
      lines.push('2026-03-14 10:00:00 (12.3 MB/s) - \'index.html\' saved [1256/1256]');
    }

    return { output: lines.join('\n'), exitCode: 0 };
  },
};

export const networkCommands: ShellCommand[] = [
  pingCommand,
  ncCommand,
  ifconfigCommand,
  ipCommand,
  netstatCommand,
  ssCommand,
  digCommand,
  nslookupCommand,
  curlCommand,
  wgetCommand,
];
