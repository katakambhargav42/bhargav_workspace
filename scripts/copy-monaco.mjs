import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const source = path.join(root, 'node_modules', 'monaco-editor', 'min', 'vs');
const target = path.join(root, 'public', 'monaco', 'vs');

if (!fs.existsSync(source)) {
  console.log('[copy-monaco] monaco-editor/min/vs not installed yet, skipping.');
  process.exit(0);
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(source, target, { recursive: true, force: true });
console.log('[copy-monaco] Copied monaco-editor assets to public/monaco/vs');
