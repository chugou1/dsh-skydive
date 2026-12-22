#!/usr/bin/env node
// 仅复制运行库，发现同名文件冲突时不写入。
import { copyFileSync, constants, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../assets/cursor/', import.meta.url));
const args = process.argv.slice(2);
if (args.length !== 1 || !args[0] || args[0].startsWith('-')) {
  console.error('用法  node scripts/add-cursor.mjs <目标目录>\n示例  node scripts/add-cursor.mjs ./src/cursor');
  process.exit(args[0] === '--help' ? 0 : 1);
}

const destination = resolve(args[0]);
const missing = [];
function inspect(path = '') {
  const from = join(source, path);
  const to = join(destination, path);
  const current = lstatSync(to, { throwIfNoEntry:false });
  const asset = lstatSync(from);
  if (asset.isDirectory()) {
    if (current && !current.isDirectory()) throw Error('目标不是普通目录 ' + to);
    for (const file of readdirSync(from)) {
      if (!file.startsWith('.') && file !== 'node_modules') inspect(join(path, file));
    }
  } else if (!asset.isFile()) {
    throw Error('源文件必须为普通文件 ' + from);
  } else if (!current) {
    missing.push({ from, to });
  } else if (!current.isFile() || !readFileSync(from).equals(readFileSync(to))) {
    throw Error('已存在不同内容，请选择新目录或先合并改动 ' + to);
  }
}

try {
  if (destination === process.cwd()) throw Error('请指定专用子目录，例如 ./src/cursor');
  inspect();
  for (const { from, to } of missing) {
    mkdirSync(dirname(to), { recursive:true });
    copyFileSync(from, to, constants.COPYFILE_EXCL);
  }
  console.log(`已复制 ${missing.length} 个文件。入口 ${relative(process.cwd(), join(destination, 'index.js'))}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
