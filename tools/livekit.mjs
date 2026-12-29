// Runs a LiveKit media server for local development, so calls and live rooms carry real audio and video.
//
//   npm run livekit            (chat-app-run-local.sh starts it for you)
//
// The first run downloads the official livekit-server release into .tools/livekit/ (ignored by git).
// The server uses the API's development key and secret (backend/internal/config), reports who is
// connected to the API's webhook, and announces this machine's LAN address so a phone on the same
// Wi-Fi and the Android emulator can both send media to it.
//
// Optional env: LIVEKIT_VERSION, LIVEKIT_NODE_IP (address to announce), API_PORT (default 8080).
// Ports: 7880 (signalling, TCP), 7881 (media, TCP), 7882 (media, UDP). Allow them through the firewall
// for a real phone.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const VERSION = process.env.LIVEKIT_VERSION || '1.14.1';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, '.tools', 'livekit');
const EXE = join(DIR, process.platform === 'win32' ? 'livekit-server.exe' : 'livekit-server');
const STAMP = join(DIR, `v${VERSION}`);

// Must match devLiveKitKey / devLiveKitSec in backend/internal/config/config.go.
const KEY = 'devkey';
const SECRET = 'secret-secret-secret-secret-secret';

async function download() {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
  const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
  if (!os || !arch) throw new Error(`no LiveKit release for ${process.platform}/${process.arch}`);
  const ext = os === 'windows' ? 'zip' : 'tar.gz';
  const url = `https://github.com/livekit/livekit/releases/download/v${VERSION}/livekit_${VERSION}_${os}_${arch}.${ext}`;
  console.log(`Downloading LiveKit server v${VERSION} (once)`);
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status}): ${url}`);
  const archive = join(DIR, `livekit.${ext}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(archive));
  // bsdtar (Windows 10+, macOS) and GNU tar both unpack these; Windows' tar also reads zip.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const out = spawnSync(tar, ['-xf', archive, '-C', DIR], { stdio: 'inherit' });
  if (out.status !== 0 || !existsSync(EXE)) throw new Error('could not unpack the LiveKit archive');
  rmSync(archive, { force: true });
  writeFileSync(STAMP, '');
}

/** The address other devices on the network reach this machine at. */
function lanAddress() {
  if (process.env.LIVEKIT_NODE_IP) return process.env.LIVEKIT_NODE_IP;
  const found = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      // Virtual adapters (WSL, Hyper-V, Docker, VPNs) are not where a phone can reach this machine.
      found.push({ address: a.address, virtual: /vEthernet|WSL|Hyper-V|Docker|VirtualBox|VMware|Loopback|tun|tap/i.test(name) });
    }
  }
  return (found.find((a) => !a.virtual) ?? found[0])?.address ?? '127.0.0.1';
}

if (!existsSync(EXE) || !existsSync(STAMP)) await download();

const nodeIp = lanAddress();
const apiPort = process.env.API_PORT || '8080';
// JSON is valid YAML, which is what the server's --config-body takes.
const config = {
  port: 7880,
  bind_addresses: [''],
  rtc: { tcp_port: 7881, udp_port: 7882, use_external_ip: false, node_ip: nodeIp },
  keys: { [KEY]: SECRET },
  webhook: { api_key: KEY, urls: [`http://127.0.0.1:${apiPort}/v1/livekit/webhook`] },
  logging: { level: 'info' },
};

console.log(`LiveKit server on ws://${nodeIp}:7880 (also ws://localhost:7880), key ${KEY}`);
const child = spawn(EXE, ['--config-body', JSON.stringify(config), '--node-ip', nodeIp], { stdio: 'inherit' });
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
