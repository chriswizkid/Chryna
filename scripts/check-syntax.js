const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..", "src");
const files = [];

function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) collect(fullPath);
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(fullPath);
  }
}

if (!fs.existsSync(root)) {
  console.error("src directory does not exist.");
  process.exit(1);
}

collect(root);
let failed = false;

for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    failed = true;
    console.error(`Syntax error in ${path.relative(process.cwd(), file)}`);
    process.stderr.write(result.stderr || result.stdout || "");
  }
}

if (failed) process.exit(1);
console.log(`Syntax check passed for ${files.length} JavaScript file(s).`);
