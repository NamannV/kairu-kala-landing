'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const WORKPROFILE_DIR = path.join(ROOT_DIR, 'workprofile');
const LOCAL_CONFIG_PATH = path.join(WORKPROFILE_DIR, 'config.js');

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const accessKey = (process.env.WEB3FORMS_ACCESS_KEY || '').trim();

if (isVercel && !accessKey) {
  console.error(
    'Build error: WEB3FORMS_ACCESS_KEY environment variable is required for Vercel deployment.'
  );
  process.exit(1);
}

const effectiveKey = accessKey || 'YOUR_WEB3FORMS_ACCESS_KEY';

// Write workprofile/config.js when WEB3FORMS_ACCESS_KEY is provided, or if missing locally.
// Never overwrite an existing local workprofile/config.js when env var is unset.
fs.mkdirSync(WORKPROFILE_DIR, { recursive: true });
if (accessKey || !fs.existsSync(LOCAL_CONFIG_PATH)) {
  const configContent = [
    '// Auto-generated during build. Do not commit this file.',
    'window.KAIRU_WORKPROFILE_CONFIG = {',
    `  web3formsAccessKey: ${JSON.stringify(effectiveKey)},`,
    "  recipientEmail: 'projects@kairukala.com',",
    "  endpoint: 'https://api.web3forms.com/submit',",
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(LOCAL_CONFIG_PATH, configContent, 'utf8');
}

// Build clean static output in dist/ excluding private/, backup/, server.js, .git, etc.
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

const PUBLIC_ITEMS = [
  'index.html',
  'css',
  'js',
  'assets',
  path.join('workprofile', 'index.html'),
  path.join('workprofile', 'style.css'),
  path.join('workprofile', 'script.js'),
  path.join('workprofile', 'config.js'),
  path.join('links', 'index.html'),
];

for (const rel of PUBLIC_ITEMS) {
  const srcPath = path.join(ROOT_DIR, rel);
  if (!fs.existsSync(srcPath)) {
    console.error(`Build error: Expected public file/directory missing: ${rel}`);
    process.exit(1);
  }
  copyRecursive(srcPath, path.join(DIST_DIR, rel));
}

console.log(
  `Static build complete -> dist/ (WEB3FORMS_ACCESS_KEY ${accessKey ? 'configured' : 'placeholder'}).`
);
