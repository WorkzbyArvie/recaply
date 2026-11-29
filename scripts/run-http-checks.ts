// Runs every live HTTP check in sequence against a running server.
// Usage: npm run check:http -- http://localhost:3000
import { spawnSync } from "node:child_process";

const base = process.argv[2] ?? "http://localhost:3000";
const scripts = ["check-loop2.ts", "check-loop3-http.ts", "check-loop4.ts", "check-loop5-http.ts", "check-idor.ts"];
let failed = 0;
for (const s of scripts) {
  const r = spawnSync(process.execPath, ["--env-file=.env", `scripts/${s}`, base], { stdio: "inherit" });
  if (r.status !== 0) {
    failed++;
    console.error(`FAILED: ${s}`);
  }
}
console.log(failed ? `${failed} HTTP check(s) failed` : `all ${scripts.length} HTTP checks passed`);
process.exit(failed ? 1 : 0);
