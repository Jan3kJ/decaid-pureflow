import path from 'node:path';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

// scripts/update-rig.mjs, its pure parts: the arguments, the asset choice from the asset lists of
// Decaid 0.8.8 and 0.9.4, the checksum parse and compare, the version compare, which Decaid
// process is the rig's and the ZIP's entries; no network and no process.

interface Asset {
  name: string;
}
interface Proc {
  pid: number;
  path: string | null;
}
interface UpdateRig {
  parseArgs(argv: string[]): { version?: string; dir: string; dryRun: boolean };
  normalizeVersion(text: string): string;
  compareVersions(a: string, b: string): number;
  pickAssets<A extends Asset>(assets: A[], version: string): { zip: A; sums: A };
  parseSums(text: string): Record<string, string>;
  checkSum(sums: Record<string, string>, name: string, actual: string): { ok: boolean; expected?: string };
  insideDir(dir: string, file: string, p?: typeof path): boolean;
  parseProcessList(json: string): Proc[];
  rigProcesses(processes: Proc[], dir: string, p?: typeof path): Proc[];
  installedVersions(names: string[]): string[];
  entryPath(target: string, name: string, p?: typeof path): string;
}

let rig: UpdateRig;
beforeAll(async () => {
  rig = (await import(pathToFileURL(join(import.meta.dirname, '..', 'scripts', 'update-rig.mjs')).href)) as UpdateRig;
});

const assets = (names: string[]) => names.map((name) => ({ name, browser_download_url: `https://example.org/${name}` }));

// The asset names of the two releases as the releases API lists them.
const V088 = assets([
  'decaid-0.8.8-SHA256SUMS.txt',
  'decaid-android-0.8.8.apk',
  'decaid-android-latest.apk',
  'decaid-latest-SHA256SUMS.txt',
  'decaid-linux-x64-0.8.8.tar.gz',
  'decaid-macos-0.8.8.zip',
  'decaid-macos-latest.zip',
  'decaid-windows-x64-0.8.8.zip',
  'decaid-windows-x64-latest.zip',
]);
const V094 = assets([
  'decaid-android-latest.apk',
  'decaid-android-v0.9.4.apk',
  'decaid-latest-SHA256SUMS.txt',
  'decaid-linux-x64-v0.9.4.tar.gz',
  'decaid-macos-latest.zip',
  'decaid-macos-v0.9.4.zip',
  'decaid-v0.9.4-SHA256SUMS.txt',
  'decaid-windows-x64-latest.zip',
  'decaid-windows-x64-v0.9.4.zip',
]);

const SUM_094 = '5d419274abcbf65784a412b847980bcb6bbeaef69bce169e3e131c25686a8fc6';
const SUMS_094 = [
  'a5c2a8dc43bbdc21ca1af1fbd7ed848bdcdd91e195259c6d3862aa1fc7971609  decaid-android-v0.9.4.apk',
  '7fcdf95b3647d5cd42e62200e2641a5cbdd114ccd63aae1ab64915c9531fa7f8  decaid-macos-v0.9.4.zip',
  `${SUM_094}  decaid-windows-x64-v0.9.4.zip`,
  '',
].join('\r\n');

describe('update-rig arguments', () => {
  it('defaults to the latest release in ../decaid-rig, for real', () => {
    expect(rig.parseArgs([])).toEqual({ version: undefined, dir: '../decaid-rig', dryRun: false });
  });

  it('takes a version with or without v, --dir in both forms and --dry-run', () => {
    expect(rig.parseArgs(['v0.9.4', '--dir', 'rig', '--dry-run'])).toEqual({ version: '0.9.4', dir: 'rig', dryRun: true });
    expect(rig.parseArgs(['--dir=other', '0.8.8'])).toEqual({ version: '0.8.8', dir: 'other', dryRun: false });
  });

  it('refuses an unknown option, a second version, a missing folder and what is no version', () => {
    expect(() => rig.parseArgs(['--force'])).toThrow(/unknown option/);
    expect(() => rig.parseArgs(['0.9.4', '0.8.8'])).toThrow(/one version/);
    expect(() => rig.parseArgs(['--dir'])).toThrow(/needs a folder/);
    expect(() => rig.parseArgs(['latest'])).toThrow(/not a version/);
  });
});

describe('update-rig asset choice', () => {
  it('takes the v-named Windows ZIP and checksum file of 0.9.4', () => {
    const { zip, sums } = rig.pickAssets(V094, '0.9.4');
    expect(zip.name).toBe('decaid-windows-x64-v0.9.4.zip');
    expect(sums.name).toBe('decaid-v0.9.4-SHA256SUMS.txt');
  });

  it('takes the bare-named Windows ZIP and checksum file of 0.8.8, never the latest copies', () => {
    const { zip, sums } = rig.pickAssets(V088, 'v0.8.8');
    expect(zip.name).toBe('decaid-windows-x64-0.8.8.zip');
    expect(sums.name).toBe('decaid-0.8.8-SHA256SUMS.txt');
  });

  it('falls back to a plain SHA256SUMS.txt', () => {
    const { sums } = rig.pickAssets(assets(['decaid-windows-x64-0.8.8.zip', 'SHA256SUMS.txt']), '0.8.8');
    expect(sums.name).toBe('SHA256SUMS.txt');
  });

  it('stops with the asset list when the release has no Windows ZIP or no checksum file of its version', () => {
    expect(() => rig.pickAssets(V094, '0.9.3')).toThrow(/no Windows ZIP; its assets: decaid-android-latest\.apk/);
    expect(() => rig.pickAssets(assets(['decaid-windows-x64-v0.9.4.zip', 'decaid-latest-SHA256SUMS.txt']), '0.9.4')).toThrow(
      /no checksum file/,
    );
    // A dot in the version is a dot, not any character.
    expect(() => rig.pickAssets(assets(['decaid-windows-x64-v0x9x4.zip', 'SHA256SUMS.txt']), '0.9.4')).toThrow(/no Windows ZIP/);
  });
});

describe('update-rig checksums', () => {
  it('reads a checksum file with CRLF lines, both separators, and skips other lines', () => {
    const sums = rig.parseSums(`${SUMS_094}not a line\n${'AB'.repeat(32)} *star.zip\n`);
    expect(sums['decaid-windows-x64-v0.9.4.zip']).toBe(SUM_094);
    expect(sums['star.zip']).toBe('ab'.repeat(32));
    expect(Object.keys(sums)).toHaveLength(4);
  });

  it('passes the right sum in any case and fails a wrong one or a file without a line', () => {
    const sums = rig.parseSums(SUMS_094);
    expect(rig.checkSum(sums, 'decaid-windows-x64-v0.9.4.zip', SUM_094.toUpperCase())).toEqual({ ok: true, expected: SUM_094 });
    expect(rig.checkSum(sums, 'decaid-windows-x64-v0.9.4.zip', '0'.repeat(64))).toEqual({ ok: false, expected: SUM_094 });
    expect(rig.checkSum(sums, 'decaid-windows-x64-0.8.8.zip', SUM_094)).toEqual({ ok: false, expected: undefined });
  });
});

describe('update-rig versions', () => {
  it('orders by number, not by text, with a pre-release before its release', () => {
    expect(rig.compareVersions('0.9.4', '0.8.8')).toBeGreaterThan(0);
    expect(rig.compareVersions('0.8.10', '0.8.9')).toBeGreaterThan(0);
    expect(rig.compareVersions('v0.9.4', '0.9.4')).toBe(0);
    expect(rig.compareVersions('0.9.4-beta.3', '0.9.4')).toBeLessThan(0);
    expect(rig.compareVersions('0.9.4-beta.10', '0.9.4-beta.3')).toBeGreaterThan(0);
    expect(rig.compareVersions('0.9.4-beta.3', '0.9.3')).toBeGreaterThan(0);
  });

  it('lists the installed versions from the rig folder, newest first', () => {
    expect(
      rig.installedVersions([
        'decaid-0.8.8',
        'decaid-windows-x64-0.8.8.zip',
        'log',
        'decaid-0.9.4',
        'decaid-0.9.4.partial',
        'decaid-0.10.0',
      ]),
    ).toEqual(['0.10.0', '0.9.4', '0.8.8']);
  });
});

describe('update-rig processes', () => {
  const dir = '\\\\host\\rigs\\decaid-rig';

  it('reads the process list as PowerShell gives it: nothing, one object or a list', () => {
    expect(rig.parseProcessList('')).toEqual([]);
    expect(rig.parseProcessList('{"ProcessId":12,"ExecutablePath":"/apps/Decaid.exe"}')).toEqual([
      { pid: 12, path: '/apps/Decaid.exe' },
    ]);
    expect(rig.parseProcessList('[{"ProcessId":1,"ExecutablePath":null},{"ProcessId":2,"ExecutablePath":"x"}]')).toEqual([
      { pid: 1, path: null },
      { pid: 2, path: 'x' },
    ]);
  });

  it("stops only a Decaid inside the rig folder, matched without case, never a neighbour's or one without a path", () => {
    const processes = [
      { pid: 1, path: '\\\\host\\RIGS\\DECAID-rig\\decaid-0.8.8\\Decaid.exe' },
      { pid: 2, path: '\\\\host\\rigs\\decaid-rig-old\\decaid-0.8.8\\Decaid.exe' },
      { pid: 3, path: '\\\\host\\apps\\Decaid\\Decaid.exe' },
      { pid: 4, path: null },
    ];
    expect(rig.rigProcesses(processes, dir, path.win32).map((proc) => proc.pid)).toEqual([1]);
    expect(rig.insideDir(dir, dir, path.win32)).toBe(false);
  });

  it('keeps every ZIP entry inside the new folder', () => {
    expect(rig.entryPath(dir, 'data/app.so', path.win32)).toBe('\\\\host\\rigs\\decaid-rig\\data\\app.so');
    expect(() => rig.entryPath(dir, '../escape.exe', path.win32)).toThrow(/outside/);
  });
});
