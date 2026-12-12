// `npm run rig:update -- [version] [--dir <folder>] [--dry-run]`: updates the rig, Decaid's
// prebuilt Windows release with its device simulation, to a release of decentespresso/decaid (no
// version: the latest). It reads the release's asset list from the GitHub releases API (no token)
// and takes the Windows ZIP and the checksum file found there, downloads the ZIP into the rig
// folder (kept when a file of that name has the right hash), checks its SHA-256 and stops on a
// mismatch, unpacks it into `decaid-<version>/` beside the old version (an existing folder of that
// name is reused, never written over), stops only the Decaid.exe that runs from inside the rig
// folder, starts the new one with `--bypass-onboarding` from its own folder, waits up to 60 s for
// the gateway to report the asked version, makes sure the simulated machine and scale are on,
// scans and prints a summary. Decaid's own data under %APPDATA% is left alone. `--dry-run` reads
// the release and the rig and prints what it would do, writing and starting nothing.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';

export const REPO = 'decentespresso/decaid';
export const GATEWAY = 'http://localhost:8080';
export const EXE = 'Decaid.exe';
/** How long the new Decaid has to answer with its version. */
export const START_TIMEOUT_MS = 60_000;
/** How long the old Decaid has to close before it is ended. */
const CLOSE_TIMEOUT_MS = 15_000;
const HEADERS = { 'User-Agent': 'pureflow-rig-update', Accept: 'application/vnd.github+json' };

/** The command line: an optional version, `--dir` (default `../decaid-rig`), `--dry-run`. */
export function parseArgs(argv) {
  const options = { version: undefined, dir: '../decaid-rig', dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--dir') {
      const value = argv[++i];
      if (!value) throw new Error('--dir needs a folder');
      options.dir = value;
    } else if (arg.startsWith('--dir=')) options.dir = arg.slice('--dir='.length);
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}`);
    else if (options.version) throw new Error(`one version only, not ${options.version} and ${arg}`);
    else options.version = normalizeVersion(arg);
  }
  return options;
}

/** `v0.9.4` and `0.9.4` are both `0.9.4`; anything that is not a version is an error. */
export function normalizeVersion(text) {
  const version = String(text).trim().replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`not a version: ${text}`);
  return version;
}

/** Negative, 0 or positive as version a is older, the same or newer than b; a pre-release is older than its release. */
export function compareVersions(a, b) {
  const split = (v) => {
    const [core, pre] = normalizeVersion(v).split(/-(.*)/s);
    return { core: core.split('.').map(Number), pre: pre === undefined ? undefined : pre.split('.') };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (x.pre === undefined || y.pre === undefined) return (x.pre === undefined ? 1 : 0) - (y.pre === undefined ? 1 : 0);
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const numeric = /^\d+$/;
    if (numeric.test(p) && numeric.test(q)) return Number(p) - Number(q);
    if (numeric.test(p) !== numeric.test(q)) return numeric.test(p) ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The Windows ZIP and the checksum file of one release, from its asset list: since 0.9.4
 * `decaid-windows-x64-v<version>.zip` and `decaid-v<version>-SHA256SUMS.txt`, before
 * `decaid-windows-x64-<version>.zip` and `decaid-<version>-SHA256SUMS.txt` or `SHA256SUMS.txt`.
 * The `latest` copies are never taken, so the file names carry the version.
 */
export function pickAssets(assets, version) {
  const v = escape(normalizeVersion(version));
  const names = assets.map((asset) => asset.name);
  const zip = assets.find((asset) => new RegExp(`^decaid-windows-x64-v?${v}\\.zip$`, 'i').test(asset.name));
  const sums =
    assets.find((asset) => new RegExp(`^decaid-v?${v}-SHA256SUMS\\.txt$`, 'i').test(asset.name)) ??
    assets.find((asset) => /^SHA256SUMS\.txt$/i.test(asset.name));
  if (!zip) throw new Error(`release ${version} has no Windows ZIP; its assets: ${names.join(', ') || 'none'}`);
  if (!sums) throw new Error(`release ${version} has no checksum file; its assets: ${names.join(', ') || 'none'}`);
  return { zip, sums };
}

/** The sums of a checksum file (`<hex>  <name>` or `<hex> *<name>` per line) by file name. */
export function parseSums(text) {
  const sums = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9a-f]{64}) [ *]?(.+)$/i.exec(line.trim());
    if (match) sums[match[2].trim()] = match[1].toLowerCase();
  }
  return sums;
}

/** Whether a file's sum is the one the checksum file gives for its name; `expected` is undefined without a line. */
export function checkSum(sums, name, actual) {
  const expected = sums[name];
  return { ok: expected !== undefined && expected === String(actual).toLowerCase(), expected };
}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Whether a file lies inside a folder (not the folder itself); Windows paths compare without case. */
export function insideDir(dir, file, p = path) {
  const fold = (text) => (p === path.win32 ? text.toLowerCase() : text);
  const rel = p.relative(fold(p.resolve(dir)), fold(p.resolve(file)));
  return rel !== '' && !rel.startsWith('..') && !p.isAbsolute(rel);
}

/** The JSON PowerShell gives for the Decaid processes (none, one object or a list) as `{ pid, path }`. */
export function parseProcessList(json) {
  if (!json || !json.trim()) return [];
  const data = JSON.parse(json);
  return (Array.isArray(data) ? data : [data])
    .filter((item) => item && typeof item.ProcessId === 'number')
    .map((item) => ({ pid: item.ProcessId, path: item.ExecutablePath ?? null }));
}

/** The rig's own Decaid processes: those whose executable lies inside the rig folder. */
export function rigProcesses(processes, dir, p = path) {
  return processes.filter((proc) => proc.path && insideDir(dir, proc.path, p));
}

/** The installed versions of the rig, from its `decaid-<version>` folders, newest first. */
export function installedVersions(names) {
  return names
    .map((name) => /^decaid-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.exec(name)?.[1])
    .filter(Boolean)
    .sort((a, b) => compareVersions(b, a));
}

/** The folder of an entry when it stays inside the target; a path that leaves it is an error. */
export function entryPath(target, name, p = path) {
  const file = p.resolve(target, name);
  if (!insideDir(target, file, p)) throw new Error(`the ZIP's entry ${name} lies outside ${target}`);
  return file;
}

// --- the side effects, each small and named ---

async function getJson(url, fetchImpl, timeout = 30_000) {
  const response = await fetchImpl(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    const error = new Error(`${url}: HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function getBytes(url, fetchImpl, timeout) {
  const response = await fetchImpl(url, { headers: { 'User-Agent': HEADERS['User-Agent'] }, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** The release of a version, or the latest; tags are `v<version>`, the bare version is tried second. */
export async function fetchRelease(version, fetchImpl = globalThis.fetch) {
  const api = `https://api.github.com/repos/${REPO}/releases`;
  if (!version) return getJson(`${api}/latest`, fetchImpl);
  try {
    return await getJson(`${api}/tags/v${version}`, fetchImpl);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  try {
    return await getJson(`${api}/tags/${version}`, fetchImpl);
  } catch (error) {
    if (error.status === 404) throw new Error(`${REPO} has no release ${version}`, { cause: error });
    throw error;
  }
}

/** Decaid's gateway: a JSON answer, or undefined when nothing answers. */
async function gateway(method, route, body, timeout = 5_000) {
  try {
    const response = await fetch(`${GATEWAY}${route}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    const text = await response.text();
    if (!response.ok) return { error: `HTTP ${response.status} ${text.slice(0, 200)}` };
    return text ? JSON.parse(text) : {};
  } catch {
    return undefined;
  }
}

function decaidProcesses() {
  if (process.platform !== 'win32') return [];
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='${EXE}'" | Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress`,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(`could not list the processes: ${result.stderr || result.error}`);
  return parseProcessList(result.stdout);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitGone(pid, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (!decaidProcesses().some((proc) => proc.pid === pid)) return true;
    await pause(500);
  }
  return false;
}

/** Closes one process by its id: first a close request to its window, then ended if it stays. */
async function stopProcess(proc, log) {
  log(`stopping ${EXE} (process ${proc.pid}) at ${proc.path}`);
  spawnSync('taskkill', ['/PID', String(proc.pid)], { encoding: 'utf8' });
  if (await waitGone(proc.pid, CLOSE_TIMEOUT_MS)) return;
  log(`process ${proc.pid} did not close within ${CLOSE_TIMEOUT_MS / 1000} s; ending it`);
  try {
    process.kill(proc.pid);
  } catch {
    // Already gone between the check and the kill.
  }
  if (!(await waitGone(proc.pid, CLOSE_TIMEOUT_MS))) throw new Error(`process ${proc.pid} is still running; stop it by hand`);
}

/** Polls `/api/v1/info` until it answers; the info, or undefined after the timeout. */
async function waitForInfo(timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const info = await gateway('GET', '/api/v1/info', undefined, 2_000);
    if (info && !info.error && info.version) return info;
    await pause(1_000);
  }
  return undefined;
}

/** The machine's state as `state` or `state/substate`, polled for a while until a machine is connected. */
async function machineState(timeout) {
  const end = Date.now() + timeout;
  let last = 'no answer';
  while (Date.now() < end) {
    const snapshot = await gateway('GET', '/api/v1/machine/state');
    const state = snapshot?.state?.state;
    if (state) {
      last = snapshot.state.substate ? `${state}/${snapshot.state.substate}` : state;
      if (state !== 'disconnected') return last;
    } else if (snapshot?.error) last = snapshot.error;
    await pause(1_000);
  }
  return last;
}

/** Unpacks a ZIP into a new folder through a temporary one, so a broken unpack never looks finished. */
function unpack(bytes, target) {
  const partial = `${target}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  const files = unzipSync(bytes);
  for (const [name, content] of Object.entries(files)) {
    const file = entryPath(partial, name);
    if (name.endsWith('/')) mkdirSync(file, { recursive: true });
    else {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }
  renameSync(partial, target);
  return Object.keys(files).length;
}

const MIGRATION_NOTE =
  'Decaid keeps its settings, database and skins in %APPDATA%/net.tadel/Decaid, which the update leaves alone; a newer Decaid may migrate them on its first start, so going back to an older one may not work. The old folder stays for going back.';

/** The whole update; returns the summary's fields. */
export async function updateRig({ version, dir, dryRun }, { log = console.log, fetchImpl = globalThis.fetch } = {}) {
  const rig = path.resolve(dir);
  if (!existsSync(rig)) throw new Error(`no rig folder at ${rig}; give it with --dir`);
  const release = await fetchRelease(version, fetchImpl);
  const target = normalizeVersion(release.tag_name);
  log(`release ${release.tag_name}${release.prerelease ? ' (pre-release)' : ''}: ${release.html_url ?? ''}`);
  const { zip, sums } = pickAssets(release.assets ?? [], target);
  log(`assets: ${zip.name} and ${sums.name}`);

  const sumsText = (await getBytes(sums.browser_download_url, fetchImpl, 60_000)).toString('utf8');
  const expected = parseSums(sumsText)[zip.name];
  if (!expected) throw new Error(`${sums.name} has no line for ${zip.name}`);
  const digest = typeof zip.digest === 'string' && zip.digest.startsWith('sha256:') ? zip.digest.slice(7).toLowerCase() : undefined;
  if (digest && digest !== expected)
    throw new Error(`${sums.name} gives ${expected} for ${zip.name}, the release API ${digest}; stopped`);

  const processes = decaidProcesses();
  const own = rigProcesses(processes, rig);
  const others = processes.filter((proc) => !own.includes(proc));
  const before = await gateway('GET', '/api/v1/info', undefined, 3_000);
  const installed = installedVersions(readdirSync(rig));
  const old = before?.version && own.length ? before.version : installed.find((v) => v !== target);
  if (before?.version && !own.length) {
    throw new Error(
      `a Decaid ${before.version} that is not the rig's answers on port 8080${others.length ? ` (${others.map((p) => p.path ?? p.pid).join(', ')})` : ''}; stop it first, the script stops only the rig's own`,
    );
  }
  if (old && compareVersions(target, old) < 0) log(`note: ${target} is older than ${old}; Decaid's data may already be migrated`);

  const zipFile = path.join(rig, zip.name);
  const folder = path.join(rig, `decaid-${target}`);
  const exe = path.join(folder, EXE);
  const zipOk = existsSync(zipFile) && sha256(readFileSync(zipFile)) === expected;
  const running = own.find((proc) => insideDir(folder, proc.path));
  const plan = [
    zipOk
      ? `keep ${zip.name} (its SHA-256 matches)`
      : `download ${zip.name} (${Math.round(zip.size / 1e6)} MB) and check its SHA-256 ${expected}`,
    existsSync(folder) ? `reuse ${path.basename(folder)}/ (already there)` : `unpack into ${path.basename(folder)}/`,
    ...(running && before?.version === target
      ? [`keep the running ${EXE} (process ${running.pid}), already ${target}`]
      : [
          ...own.map((proc) => `stop ${EXE} process ${proc.pid} at ${proc.path}`),
          `start ${exe} --bypass-onboarding and wait up to ${START_TIMEOUT_MS / 1000} s for version ${target} on ${GATEWAY}/api/v1/info`,
        ]),
    'make sure simulatedDevices has machine and scale, scan, read the machine state',
  ];
  if (others.length)
    log(`left alone: ${others.map((proc) => `${EXE} process ${proc.pid} at ${proc.path ?? 'an unknown path'}`).join('; ')}`);
  if (dryRun) {
    log('dry run; it would:');
    for (const step of plan) log(`  - ${step}`);
    return { old, target, folder, checksum: expected, state: 'not started (dry run)' };
  }
  if (process.platform !== 'win32') throw new Error('the rig is the Windows release; run this on Windows');

  if (zipOk) log(`${zip.name} is there with the right SHA-256`);
  else {
    log(`downloading ${zip.browser_download_url}`);
    const bytes = await getBytes(zip.browser_download_url, fetchImpl, 600_000);
    const actual = sha256(bytes);
    const check = checkSum({ [zip.name]: expected }, zip.name, actual);
    if (!check.ok) throw new Error(`SHA-256 mismatch for ${zip.name}: expected ${expected}, got ${actual}; nothing was kept`);
    writeFileSync(`${zipFile}.part`, bytes);
    renameSync(`${zipFile}.part`, zipFile);
    log(`saved ${zip.name}, SHA-256 ${actual} as ${sums.name} gives`);
  }
  writeFileSync(path.join(rig, sums.name), sumsText);

  if (existsSync(folder)) log(`${path.basename(folder)}/ is there; reused, not written over`);
  else log(`unpacked ${unpack(readFileSync(zipFile), folder)} entries into ${path.basename(folder)}/`);
  if (!existsSync(exe)) throw new Error(`${exe} is missing; remove the folder ${folder} and run again`);

  let info = before;
  if (running && before?.version === target) log(`${EXE} ${target} already runs from ${folder}`);
  else {
    for (const proc of own) await stopProcess(proc, log);
    log(`starting ${exe} --bypass-onboarding`);
    const child = spawn(exe, ['--bypass-onboarding'], { cwd: folder, detached: true, stdio: 'ignore' });
    child.unref();
    info = await waitForInfo(START_TIMEOUT_MS);
    if (!info) {
      const alive = decaidProcesses().some((proc) => insideDir(folder, proc.path ?? ''));
      throw new Error(
        alive
          ? `${EXE} ${target} runs but its gateway did not answer within ${START_TIMEOUT_MS / 1000} s although it was started with --bypass-onboarding; its window probably shows the setup (onboarding) flow: finish it there by hand, then run this again (it reuses the folder)`
          : `${EXE} ${target} ended within ${START_TIMEOUT_MS / 1000} s without its gateway answering; start ${exe} by hand to see why`,
      );
    }
    if (info.version !== target)
      throw new Error(`the gateway answers with version ${info.version}, not ${target}; is another Decaid on port 8080?`);
    log(`the gateway answers: Decaid ${info.version}${info.buildNumber ? ` build ${info.buildNumber}` : ''}`);
  }

  const settings = await gateway('GET', '/api/v1/settings');
  if (!settings || settings.error) throw new Error(`could not read ${GATEWAY}/api/v1/settings: ${settings?.error ?? 'no answer'}`);
  const simulated = Array.isArray(settings.simulatedDevices) ? settings.simulatedDevices : [];
  if (simulated.includes('machine') && simulated.includes('scale')) log(`simulation on: ${simulated.join(', ')}`);
  else {
    const wanted = [...new Set([...simulated, 'machine', 'scale'])];
    const answer = await gateway('POST', '/api/v1/settings', { simulatedDevices: wanted });
    if (!answer || answer.error) throw new Error(`could not switch the simulation on: ${answer?.error ?? 'no answer'}`);
    log(`simulation switched on: ${wanted.join(', ')}`);
  }
  const devices = await gateway('GET', '/api/v1/devices/scan', undefined, 30_000);
  if (Array.isArray(devices)) log(`scan: ${devices.map((d) => `${d.name ?? d.id} (${d.state ?? '?'})`).join(', ') || 'no devices'}`);
  else log(`scan: ${devices?.error ?? 'no answer'}`);
  const state = await machineState(20_000);
  log(`machine state: ${state}`);
  return { old, target, folder, checksum: expected, state, info };
}

function summary(result, log) {
  log('');
  log('summary');
  log(`  old version: ${result.old ?? 'none found'}`);
  log(`  new version: ${result.target}`);
  log(`  folder:      ${result.folder}`);
  log(`  SHA-256:     ${result.checksum}`);
  log(`  state:       ${result.state}`);
  log(`  ${MIGRATION_NOTE}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    summary(await updateRig(options), console.log);
  } catch (error) {
    console.error(`rig:update stopped: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
