import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const executable = new URL('../scripts/frondose.mjs', import.meta.url);
const dashboard = new URL('../scripts/frondose-tui.mjs', import.meta.url);
const metadata = new URL('../package.json', import.meta.url);
const blockSize = 512;
let cached;

function tarEntry(name, content, mode) {
  const header = Buffer.alloc(blockSize);
  const octal = (offset, width, value) => {
    const digits = value.toString(8);
    if (digits.length >= width) throw Error('CLI package entry is too large.');
    header.write(digits.padStart(width - 1, '0'), offset, width - 1, 'ascii');
  };
  header.write(name, 0, 100, 'ascii');
  octal(100, 8, mode);
  octal(108, 8, 0); // uid
  octal(116, 8, 0); // gid
  octal(124, 12, content.length);
  octal(136, 12, 0); // stable mtime: no runtime data in this artifact
  header.fill(0x20, 148, 156);
  header[156] = 0x30; // regular file
  header.write('ustar\0' + '00', 257, 8, 'ascii');
  octal(148, 7, header.reduce((sum, byte) => sum + byte, 0));
  header[154] = 0;
  return [header, content, Buffer.alloc((blockSize - content.length % blockSize) % blockSize)];
}

export function workspaceCliPackage() {
  if (cached) return cached;
  const { version, engines } = JSON.parse(readFileSync(metadata, 'utf8'));
  const cli = readFileSync(executable);
  const manifest = Buffer.from(JSON.stringify({
    name: 'frondose-workspace-cli', version, private: true, type: 'module',
    description: 'Control a running local Frondose workspace.',
    engines: { node: engines.node }, bin: { frondose: 'frondose.mjs' },
  }) + '\n');
  cached = gzipSync(Buffer.concat([
    ...tarEntry('package/package.json', manifest, 0o644),
    ...tarEntry('package/frondose.mjs', cli, 0o755),
    ...tarEntry('package/frondose-tui.mjs', readFileSync(dashboard), 0o644),
    Buffer.alloc(blockSize * 2),
  ]));
  return cached;
}
