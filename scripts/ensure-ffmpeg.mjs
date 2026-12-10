#!/usr/bin/env node

import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const rootDir = resolve(scriptDir, "..");

if (process.platform !== "win32" || process.arch !== "x64") {
  console.log(`[FFmpegDevelopment] Windows x64 setup is not required on ${process.platform}/${process.arch}.`);
  process.exit(0);
}

const installRoot = resolve(rootDir, "vcpkg_installed", "x64-windows-static-md");
const libclangPath = resolve(rootDir, ".tools", "llvm-19.1.7", "bin", "libclang.dll");
const requiredFiles = [
  libclangPath,
  resolve(installRoot, "include", "libavutil", "avutil.h"),
  ...[
    "avcodec",
    "avdevice",
    "avfilter",
    "avformat",
    "avutil",
    "swresample",
    "swscale",
  ].map((name) => resolve(installRoot, "lib", `${name}.lib`)),
];

let ready = true;
for (const file of requiredFiles) {
  try {
    await access(file, constants.R_OK);
  } catch {
    ready = false;
    break;
  }
}

if (ready) {
  console.log(`[FFmpegDevelopment] Verified static FFmpeg development files in ${installRoot} and libclang.`);
  process.exit(0);
}

console.log("[FFmpegDevelopment] Static FFmpeg development files are missing; provisioning with pinned vcpkg...");
const result = spawnSync(
  "powershell.exe",
  ["-ExecutionPolicy", "Bypass", "-File", "scripts/setup-ffmpeg.ps1"],
  { cwd: rootDir, stdio: "inherit" },
);

if (result.status !== 0) {
  console.error(`[FFmpegDevelopment] Provisioning failed with exit code ${result.status ?? 1}.`);
  process.exit(result.status ?? 1);
}
