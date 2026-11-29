const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
fs.rmSync(path.join(root, "dist"), { recursive: true, force: true });
execSync("tsc -p tsconfig.cjs.json", { cwd: root, stdio: "inherit" });
execSync("tsc -p tsconfig.esm.json", { cwd: root, stdio: "inherit" });
fs.writeFileSync(path.join(root, "dist/cjs/package.json"), '{"type":"commonjs"}\n');
fs.writeFileSync(path.join(root, "dist/esm/package.json"), '{"type":"module"}\n');
