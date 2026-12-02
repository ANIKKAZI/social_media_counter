const fs = require('fs');

function loadEnv(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return {};
  const entries = [];
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    const index = trimmed.indexOf('=');
    if (!trimmed || trimmed.startsWith('#') || index < 1) continue;
    entries.push([trimmed.slice(0, index).trim(), trimmed.slice(index + 1).trim().replace(/^['"]|['"]$/g, '')]);
  }
  return Object.fromEntries(entries);
}

function isTruthy(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return !/^(false|0|no|off)$/i.test(String(value).trim());
}

module.exports = { loadEnv, isTruthy };
