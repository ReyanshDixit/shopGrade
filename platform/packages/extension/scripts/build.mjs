import { execFileSync } from "node:child_process";
import { access, cp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createZipArchive } from "./zip.mjs";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(packageRoot, "dist");

function run(command, args) {
  execFileSync(command, args, { cwd: packageRoot, stdio: "inherit" });
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  await rm(dist, { recursive: true, force: true });
  run("pnpm", ["exec", "tsup"]);
  run("pnpm", ["exec", "vite", "build"]);

  const targets = ["chrome", "firefox"];
  for (const target of targets) {
    const out = path.join(dist, target);
    await cp(path.join(dist, "pages"), out, { recursive: true });
    for (const script of ["background.js", "content.js"]) {
      await cp(path.join(dist, "scripts", script), path.join(out, script));
    }
    await cp(path.join(packageRoot, "public", "icons"), path.join(out, "icons"), { recursive: true });
    const manifestSource = path.join(packageRoot, "src", "manifests", `manifest.${target}.json`);
    const manifestText = await readFile(manifestSource, "utf8");
    const manifest = JSON.parse(manifestText);
    await mkdir(out, { recursive: true });
    await cp(manifestSource, path.join(out, "manifest.json"));

    const referenced = new Set();
    for (const page of [manifest.action?.default_popup, "popup.html", "report.html"]) if (page) referenced.add(page);
    const background = manifest.background?.service_worker ?? manifest.background?.scripts?.[0];
    if (background) referenced.add(background);
    for (const entry of manifest.content_scripts ?? []) for (const js of entry.js ?? []) referenced.add(js);
    for (const icon of Object.values(manifest.icons ?? {})) referenced.add(icon);
    for (const icon of Object.values(manifest.action?.default_icon ?? {})) referenced.add(icon);
    for (const file of referenced) {
      if (!(await exists(path.join(out, file)))) {
        throw new Error(`Manifest for ${target} references missing file: ${file}`);
      }
    }
    if (manifest.manifest_version !== 3) throw new Error(`Expected MV3 manifest for ${target}`);
    console.log(`Built ${target} extension ${manifest.version} -> dist/${target} (${referenced.size} referenced files verified)`);

    const zipPath = path.join(dist, `shopgrade-${target}.zip`);
    const archive = await createZipArchive(out, zipPath);
    console.log(`Packaged ${target} store zip -> dist/shopgrade-${target}.zip (${archive.bytes} bytes)`);
  }
  await rm(path.join(dist, "pages"), { recursive: true, force: true });
  await rm(path.join(dist, "scripts"), { recursive: true, force: true });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
