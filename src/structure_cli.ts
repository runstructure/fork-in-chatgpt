import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface StructureCheckResult {
  ok: boolean;
  exitCode: number;
  rawJson: unknown;
  stdout: string;
  stderr: string;
}

export async function getStructureVersion(bin: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(bin, ["--version"], {
      timeout: 5_000,
      env: { ...process.env, STRUCTURE_NO_UPDATE_CHECK: "1", STRUCTURE_NO_COUNT: "1" },
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function runStructureCheck(
  bin: string,
  repoDir: string,
  targetPath?: string,
): Promise<StructureCheckResult> {
  const args = ["check", "--json"];
  if (targetPath) {
    args.push(targetPath);
  }
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd: repoDir,
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, STRUCTURE_NO_UPDATE_CHECK: "1", STRUCTURE_NO_COUNT: "1" },
    });
    return {
      ok: true,
      exitCode: 0,
      rawJson: safeJsonParse(stdout),
      stdout,
      stderr,
    };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
    const stdout = typeof e.stdout === "string" ? e.stdout : "";
    const stderr = typeof e.stderr === "string" ? e.stderr : (e.message ?? "");
    return {
      ok: false,
      exitCode: typeof e.code === "number" ? e.code : 1,
      rawJson: safeJsonParse(stdout),
      stdout,
      stderr,
    };
  }
}

export async function runStructureCompile(
  bin: string,
  repoDir: string,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, ["compile", "--write"], {
      cwd: repoDir,
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, STRUCTURE_NO_UPDATE_CHECK: "1", STRUCTURE_NO_COUNT: "1" },
    });
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: typeof e.stdout === "string" ? e.stdout : "",
      stderr: typeof e.stderr === "string" ? e.stderr : (e.message ?? ""),
    };
  }
}

function safeJsonParse(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}
