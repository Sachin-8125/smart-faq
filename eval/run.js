import { readFile } from "node:fs/promises";
import { loadConfig, validateConfig } from "../src/config.js";
import { createFaq } from "../src/faq.js";

process.env.LOG = "off";
const config = loadConfig();
config.authDisabled = true; // not serving HTTP here
validateConfig(config);

const modeArg = process.argv.indexOf("--mode");
const mode = modeArg > -1 ? process.argv[modeArg + 1] : "keyword";
const faq = await createFaq(config);
await faq.ready;

const cases = JSON.parse(
  await readFile(new URL("./cases.json", import.meta.url), "utf8"),
);
let pass = 0;
for (const c of cases) {
  let res;
  try {
    res = await faq.ask(c.q, mode);
  } catch (err) {
    res = { status: "error", reason: err.message, passages: [] };
  }
  const okStatus = res.status === c.expect;
  const missing = (c.mustInclude || []).filter(
    (s) => !res.answer?.toLowerCase().includes(s.toLowerCase()),
  );
  const ok = okStatus && !missing.length;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.q}`);
  if (!ok)
    console.log(
      `      got ${res.status}${res.reason ? ` (${res.reason})` : ""}${missing.length ? `, missing ${JSON.stringify(missing)}` : ""}${res.answer ? `\n      answer: ${res.answer}` : ""}`,
    );
}
console.log(`\n${pass}/${cases.length} passed (mode: ${mode})`);
process.exit(pass === cases.length ? 0 : 1);
