// electron-builder never copies node_modules through extraResources, so the
// app's runtime dependencies are copied here. Vite needs real files on disk.
const fs = require('node:fs');
const path = require('node:path');

const SKIP = new Set(['.vite', 'puppeteer', 'puppeteer-core', '@puppeteer', 'typescript', 'prettier', '.cache']);

exports.default = async function afterPack(context) {
  const source = path.resolve(__dirname, '..', 'node_modules');
  const isMac = context.electronPlatformName === 'darwin';
  const resources = isMac
    ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources');
  const target = path.join(resources, 'gev', 'node_modules');
  fs.cpSync(source, target, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => {
      const rel = path.relative(source, src);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      if (SKIP.has(top)) return false;
      // A link into a skipped package (.bin/puppeteer) would dangle, and
      // macOS signing stops at a dangling link.
      if (fs.lstatSync(src).isSymbolicLink()) {
        const to = path.relative(source, path.resolve(path.dirname(src), fs.readlinkSync(src)));
        return !SKIP.has(to.split(path.sep)[0]);
      }
      return true;
    },
  });
  // Tells the installed Mac app that its working copy is out of date.
  if (isMac) {
    fs.writeFileSync(
      path.join(resources, 'gev', '.desktop-build'),
      `${context.packager.appInfo.version} ${new Date().toISOString()}\n`,
    );
  }
  console.log(`  • copied runtime node_modules to ${target}`);
};
