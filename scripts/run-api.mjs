// Cross-platform launcher for the Python side, using the project's .venv:
//   node scripts/run-api.mjs          start the API on 127.0.0.1:8000
//   node scripts/run-api.mjs --test   run the API test suite
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const python = process.platform === "win32" ? join(root, ".venv", "Scripts", "python.exe") : join(root, ".venv", "bin", "python");
if (!existsSync(python)) {
  console.error("The Python environment is missing. Run scripts/setup first.");
  process.exit(1);
}
const args = process.argv.includes("--test")
  ? ["-m", "pytest", "apps/api", "-q", "-p", "no:cacheprovider"]
  : ["-m", "uvicorn", "app.main:create_app", "--factory", "--app-dir", "apps/api", "--host", "127.0.0.1", "--port", process.env.API_PORT ?? "8000"];
const result = spawnSync(python, args, { cwd: root, stdio: "inherit" });
process.exit(result.status ?? 1);