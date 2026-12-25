// The server writes next to its own files (.env, .gev-cache, Vite's dependency
// cache). A Mac app must not change its own bundle: that breaks the signature,
// and macOS may run it from a read-only location. So the packaged app runs from
// a copy in the user's profile, refreshed when a new build is installed.
const fs = require('node:fs');
const path = require('node:path');

const STAMP = '.desktop-build';

const readStamp = (dir) => {
  try {
    return fs.readFileSync(path.join(dir, STAMP), 'utf8');
  } catch {
    return null;
  }
};

/** Returns the folder to run the server from, copying the bundle there if needed. */
async function prepareRuntime({ bundled, userData }) {
  const live = path.join(userData, 'app');
  const wanted = readStamp(bundled);
  if (wanted && readStamp(live) === wanted) return live;

  // Copied under another name first, so an interrupted copy is never used.
  const next = path.join(userData, 'app-next');
  await fs.promises.rm(next, { recursive: true, force: true });
  await fs.promises.cp(bundled, next, {
    recursive: true,
    verbatimSymlinks: true,
    // On APFS this shares the blocks, so the copy is quick and takes no space.
    mode: fs.constants.COPYFILE_FICLONE,
  });
  const keys = path.join(live, '.env');
  if (fs.existsSync(keys)) await fs.promises.copyFile(keys, path.join(next, '.env'));
  await fs.promises.rm(live, { recursive: true, force: true });
  await fs.promises.rename(next, live);
  return live;
}

module.exports = { prepareRuntime };
