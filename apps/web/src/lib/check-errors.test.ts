import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const script = path.resolve(__dirname, "../../scripts/check-errors.mjs");

/** Runs the check over one file's source and returns its exit code and output. */
function check(source: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-errors-"));
  fs.writeFileSync(path.join(dir, "screen.tsx"), source);
  const result = spawnSync("node", [script, "--src", dir], { encoding: "utf8" });
  fs.rmSync(dir, { recursive: true, force: true });
  return { failed: result.status !== 0, output: result.stdout };
}

describe("error display check", () => {
  it("fails a mutation that shows its error inline and is also toasted", () => {
    const { failed, output } = check(`const save = useMutation({ mutationFn: run });\nconst x = <p>{save.error?.message}</p>;`);
    expect(failed).toBe(true);
    expect(output).toContain('mutation "save"');
  });
  it("accepts a silent mutation whose error is shown inline", () => {
    expect(check(`const save = useMutation({ meta: { silent: true }, mutationFn: run });\nconst x = <p>{save.error?.message}</p>;`).failed).toBe(false);
  });
  it("fails a silent mutation that never shows its error", () => {
    const { failed, output } = check(`const save = useMutation({ meta: { silent: true }, mutationFn: run });`);
    expect(failed).toBe(true);
    expect(output).toContain("never shown");
  });
  it("accepts a mutation that is only toasted", () => {
    expect(check(`const remove = useMutation({ mutationFn: run });\nremove.mutate();`).failed).toBe(false);
  });
  it("accepts a mutation with its own onError", () => {
    expect(check(`const save = useMutation({ onError: handle, mutationFn: run });\nconst x = save.error;`).failed).toBe(false);
  });
  it("honours an errors-allow opt-out on the call", () => {
    expect(check(`const save = useMutation({ // errors-allow: the toast is the message\n  mutationFn: run });\nconst x = save.error && 1;`).failed).toBe(false);
  });
  it("fails a query whose failure is never shown", () => {
    const { failed, output } = check(`const list = useQuery({ queryKey: ["a"], queryFn: load });\nconst rows = list.data ?? [];`);
    expect(failed).toBe(true);
    expect(output).toContain('query "list"');
  });
  it("accepts a query that shows its error, is passed to QueryError, or is silent", () => {
    expect(check(`const a = useQuery({ queryKey: ["a"], queryFn: l });\nif (a.error) return 1;`).failed).toBe(false);
    expect(check(`const b = useQuery({ queryKey: ["b"], queryFn: l });\nconst x = <QueryError query={b} what="Rows" />;`).failed).toBe(false);
    expect(check(`const c = useQuery({ meta: { silent: true }, queryKey: ["c"], queryFn: l });`).failed).toBe(false);
  });
  it("passes on the real source tree", () => {
    expect(() => execFileSync("node", [script], { encoding: "utf8" })).not.toThrow();
  });
});
