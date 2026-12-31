import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createZipArchive, zipCommandArgs } from "../scripts/zip.mjs";

function hasCommand(command: string, args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const hasZip = hasCommand("zip", ["-v"]);
const hasUnzip = hasCommand("unzip", ["-v"]);

describe("extension store zip packaging", () => {
  let dir = "";
  let sourceDir = "";

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "shopgrade-ext-zip-"));
    sourceDir = path.join(dir, "chrome");
    await mkdir(path.join(sourceDir, "icons"), { recursive: true });
    await mkdir(path.join(sourceDir, "pages"), { recursive: true });
    await writeFile(path.join(sourceDir, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "ShopGrade" }), "utf8");
    await writeFile(path.join(sourceDir, "background.js"), "console.log('bg');\n", "utf8");
    await writeFile(path.join(sourceDir, "icons", "icon-16.png"), "png", "utf8");
    await writeFile(path.join(sourceDir, "pages", "popup.html"), "<!doctype html><title>Popup</title>", "utf8");
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("builds zip arguments that place extension files at the archive root", () => {
    expect(zipCommandArgs("/tmp/shopgrade-chrome.zip")).toEqual(["-r", "-q", "/tmp/shopgrade-chrome.zip", "."]);
  });

  it("creates a zip archive containing the extension files at the root", async () => {
    if (!hasZip) return;
    const zipPath = path.join(dir, "out", "shopgrade-chrome.zip");
    const archive = await createZipArchive(sourceDir, zipPath, { stdio: "ignore" });
    expect(archive.path).toBe(zipPath);
    expect(archive.bytes).toBeGreaterThan(0);
    const info = await stat(zipPath);
    expect(info.size).toBe(archive.bytes);

    if (hasUnzip) {
      const listing = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" })
        .split("\n")
        .map((entry) => entry.trim())
        .filter(Boolean);
      expect(listing).toContain("manifest.json");
      expect(listing).toContain("background.js");
      expect(listing).toContain("icons/icon-16.png");
      expect(listing).toContain("pages/popup.html");
      expect(listing.every((entry) => !entry.startsWith("chrome/"))).toBe(true);
    }
  });

  it("replaces an existing zip and fails clearly when zip is unavailable", async () => {
    if (hasZip) {
      const zipPath = path.join(dir, "replace.zip");
      await writeFile(zipPath, "stale", "utf8");
      const archive = await createZipArchive(sourceDir, zipPath, { stdio: "ignore" });
      expect(archive.bytes).toBeGreaterThan(3);
    }
    const missing = new Error("spawn zip ENOENT");
    (missing as NodeJS.ErrnoException).code = "ENOENT";
    await expect(
      createZipArchive(sourceDir, path.join(dir, "never.zip"), {
        runImpl: () => {
          throw missing;
        },
      }),
    ).rejects.toThrow(/zip.*not found/);
  });
});
