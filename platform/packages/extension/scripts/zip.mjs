import { execFileSync } from "node:child_process";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";

/** Arguments used to archive a built extension directory (contents at the zip root). */
export function zipCommandArgs(zipPath) {
  return ["-r", "-q", zipPath, "."];
}

/**
 * Creates a store-ready zip whose root contains manifest.json, the HTML pages,
 * scripts and icons. Uses the system `zip` binary (present on macOS and Ubuntu
 * runners) so the package stays dependency-free.
 */
export async function createZipArchive(sourceDir, zipPath, options = {}) {
  const run = options.runImpl ?? execFileSync;
  await mkdir(path.dirname(zipPath), { recursive: true });
  await rm(zipPath, { force: true });
  try {
    run("zip", zipCommandArgs(zipPath), { cwd: sourceDir, stdio: options.stdio ?? "inherit" });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      throw new Error(
        "The `zip` command was not found. Install zip (macOS and Ubuntu runners include it) to build extension store packages.",
      );
    }
    throw error;
  }
  const info = await stat(zipPath).catch(() => null);
  if (!info || info.size === 0) {
    throw new Error(`Zip archive was not created or is empty: ${zipPath}`);
  }
  return { path: zipPath, bytes: info.size };
}
