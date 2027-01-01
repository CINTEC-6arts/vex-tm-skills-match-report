import { rm } from "node:fs/promises";

const typecheck = Bun.spawn(
    [
        "bun",
        "build",
        "--check",
        "--no-bundle",
        "--outdir",
        ".bun-typecheck",
        "./server.ts",
        "./scripts/build.ts",
        "./src/script.ts",
        "./src/ocr-worker.ts",
    ],
    {
        stdout: "inherit",
        stderr: "inherit",
    }
);
const typecheckExitCode = await typecheck.exited;
await rm("./.bun-typecheck", { recursive: true, force: true });
if (typecheckExitCode !== 0) {
    process.exitCode = typecheckExitCode;
    process.exit();
}

await rm("./dist", { recursive: true, force: true });

const build = Bun.spawn(
    [
        "bun",
        "build",
        "./index.html",
        "./src/ocr-worker.ts",
        "--outdir",
        "./dist",
        "--target",
        "browser",
        "--production",
    ],
    {
        stdout: "inherit",
        stderr: "inherit",
    }
);

process.exitCode = await build.exited;
