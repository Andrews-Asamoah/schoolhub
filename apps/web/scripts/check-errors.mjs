#!/usr/bin/env node
/**
 * Error-display guard. Run by `pnpm lint:theme`.
 *
 * The global handler in lib/query-client.ts toasts every mutation error unless the mutation sets
 * `meta: { silent: true }` or its own `onError`. A screen that also renders the error inline would
 * therefore show it twice, and a `silent` mutation that renders nothing would swallow it. Queries
 * have no global toast for a failed first load, so a screen must show it or opt out.
 *
 *  1. A mutation whose error the screen uses (`x.error`, `x.isError`) must set `meta: { silent: true }`,
 *     so the same error is not also toasted. If the screen only branches on it (to show a button, say)
 *     and the toast is the message, say so with // errors-allow: <reason>.
 *  2. A `silent` mutation must use its error somewhere (render it or branch on it).
 *  3. A query must use its error, or declare `meta: { silent: true }` when a failed load is harmless.
 *
 * A call can opt out with a trailing  // errors-allow: <reason>  comment on its first line.
 * Use `--report` to list problems without failing, and `--src <dir>` to check another folder (the tests do).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcArg = process.argv.indexOf("--src");
const SRC = srcArg > -1 ? path.resolve(process.argv[srcArg + 1]) : path.join(ROOT, "src");
const REPORT_ONLY = process.argv.includes("--report");

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) yield full;
  }
}

/** The `{ ... }` argument of the call that starts at `open` (the index of its `{`). */
function block(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === "{") depth += 1;
    else if (char === "}" && (depth -= 1) === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const usesError = (source, name) => new RegExp(`\\b${escape(name)}\\.(error|isError|failureReason|status)\\b`).test(source);

/** A query handed whole to <QueryError>, which shows its failure with a Retry button. */
const shownByQueryError = (source, name) => new RegExp(`<QueryError[^>]*\\bquery=\\{${escape(name)}\\}`).test(source);

const problems = [];
for (const file of files(SRC)) {
  const source = fs.readFileSync(file, "utf8");
  const rel = path.relative(SRC, file).split(path.sep).join("/");
  const lineOf = (index) => source.slice(0, index).split("\n").length;
  const allowed = (index) => /errors-allow:/.test(source.slice(index, source.indexOf("\n", index)));

  for (const match of source.matchAll(/(?:const\s+(\w+)\s*=\s*)?useMutation\(\s*(\{)/g)) {
    const name = match[1];
    if (!name || allowed(match.index)) continue;
    const body = block(source, match.index + match[0].length - 1);
    const silent = /silent\s*:\s*true/.test(body);
    const ownHandler = /\bonError\b/.test(body);
    if (!silent && !ownHandler && usesError(source, name)) {
      problems.push({ rule: 1, rel, line: lineOf(match.index), text: `mutation "${name}" shows its error inline and the global handler toasts it too. Add meta: { silent: true }, or // errors-allow: <reason> if the toast is the message.` });
    }
    if (silent && !ownHandler && !usesError(source, name)) {
      problems.push({ rule: 2, rel, line: lineOf(match.index), text: `mutation "${name}" is silent but its error is never shown. Render it, or remove silent.` });
    }
  }

  for (const match of source.matchAll(/const\s+(\{[^}]*\}|\w+)\s*=\s*useQuery\(\s*(\{)/g)) {
    if (allowed(match.index)) continue;
    const target = match[1];
    const body = block(source, match.index + match[0].length - 1);
    if (/silent\s*:\s*true/.test(body)) continue;
    const handled = target.startsWith("{") ? /\b(error|isError)\b/.test(target) : usesError(source, target) || shownByQueryError(source, target);
    if (!handled) {
      problems.push({ rule: 3, rel, line: lineOf(match.index), text: `query "${target.replace(/\s+/g, " ")}" never shows its error. Render it (InlineError), or add meta: { silent: true } if a failed load is harmless.` });
    }
  }
}

if (problems.length === 0) {
  console.log("error display check passed.");
} else {
  for (const problem of problems) console.log(`${problem.rel}:${problem.line}  [${problem.rule}] ${problem.text}`);
  const byRule = [1, 2, 3].map((rule) => `${problems.filter((problem) => problem.rule === rule).length} rule ${rule}`).join(", ");
  console.log(`\n${problems.length} problem${problems.length === 1 ? "" : "s"} (${byRule}).`);
  if (!REPORT_ONLY) process.exit(1);
}
