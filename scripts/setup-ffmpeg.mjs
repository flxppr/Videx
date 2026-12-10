#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const rootDir = resolve(scriptDir, "..");

let result;
if (process.platform === "win32") {
  result = spawnSync(
    "powershell.exe",
    ["-ExecutionPolicy", "Bypass", "-File", "scripts/setup-ffmpeg.ps1", ...process.argv.slice(2)],
    { cwd: rootDir, stdio: "inherit" },
  );
} else {
  result = spawnSync("bash", ["scripts/setup-ffmpeg.sh", ...process.argv.slice(2)], {
    cwd: rootDir,
    stdio: "inherit",
  });
}

process.exit(result.status ?? 1);
