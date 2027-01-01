import fs from 'node:fs';
import path from 'node:path';

let envRootDir = process.cwd();

export function getEnvRootDir() {
  return envRootDir;
}

export function loadEnvFile(rootDir) {
  envRootDir = rootDir;
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) {
      process.env[key] = val;
    }
  }
}

export function updateEnvVars(updates) {
  const envPath = path.join(envRootDir, '.env');
  const map = new Map();
  if (fs.existsSync(envPath)) {
    for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq > 0) {
        map.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
      }
    }
  }
  for (const [k, v] of Object.entries(updates)) {
    if (v !== undefined && v !== null && String(v).length > 0) {
      map.set(k, String(v));
      process.env[k] = String(v);
    }
  }
  const out = [...map.entries()].map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  fs.writeFileSync(envPath, out, 'utf8');
}
