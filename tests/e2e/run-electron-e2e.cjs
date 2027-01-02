const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const distIndex = path.join(repoRoot, 'dist', 'index.html');

if (!fs.existsSync(distIndex)) {
  console.error('[E2E] Missing dist/index.html. Run `npm run build` first.');
  process.exit(1);
}

const electronBin = require('electron');
const smokeEntry = path.join(__dirname, 'smoke-main.cjs');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sumikoto-e2e-'));
const savesDir = path.join(tempDir, 'saves');
fs.mkdirSync(savesDir, { recursive: true });
fs.writeFileSync(
  path.join(savesDir, 'options.json'),
  JSON.stringify(
    {
      displayMode: 'windowed',
      resolution: '1280x720',
      disableTextAnimation: true,
      muted: true,
      showWordSelector: true,
    },
    null,
    2,
  ),
  'utf8',
);

const args = [smokeEntry];
if (process.platform === 'linux') {
  args.unshift('--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage');
}

const env = {
  ...process.env,
  SUMIKOTO_USER_DATA_DIR: tempDir,
  SUMIKOTO_E2E_HIDE_WINDOW: '1',
};
delete env.ELECTRON_RUN_AS_NODE;

let finished = false;
const child = spawn(electronBin, args, {
  cwd: repoRoot,
  env,
  stdio: 'inherit',
});

function cleanup() {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors on temp dir
  }
}

const timer = setTimeout(() => {
  if (!finished) {
    finished = true;
    console.error('[E2E] FAIL: Timed out after 60s');
    child.kill('SIGKILL');
    cleanup();
    process.exit(1);
  }
}, 60_000);

child.on('error', (err) => {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  console.error('[E2E] FAIL: Could not launch Electron:', err);
  cleanup();
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (finished) return;
  finished = true;
  clearTimeout(timer);
  cleanup();
  if (signal) {
    console.error(`[E2E] FAIL: Electron terminated by signal ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
