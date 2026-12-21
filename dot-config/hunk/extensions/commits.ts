// ctrl+n / ctrl+p: step the review through the branch's commits since its
// upstream, oldest first: the whole range, each commit, the range again.
import type { HunkExtensionAPI } from "hunkdiff/extension";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const out = async (cmd: string, args: string[]) =>
  (await exec(cmd, args)).stdout.trim();

// where the last step left each repo: -1 the whole range, else a commit index
const at = new Map<string, number>();

async function step(by: number) {
  // this window's session: its repo is the one loaded now, which a reload may have changed
  const { sessions } = JSON.parse(
    await out("hunk", ["session", "list", "--json"]),
  );
  const me = sessions.find((s: { pid: number }) => s.pid === process.pid);
  if (!me) throw new Error("this window has no Hunk session");
  const root: string = me.repoRoot;
  const base = await out("git", ["-C", root, "merge-base", "@{u}", "HEAD"]);
  const shas = (
    await out("git", ["-C", root, "rev-list", "--reverse", `${base}..HEAD`])
  )
    .split("\n")
    .filter(Boolean);
  const n = shas.length + 1; // the range, then each commit
  const i = (((((at.get(root) ?? -1) + 1 + by) % n) + n) % n) - 1;
  at.set(root, i);
  const what = i < 0 ? ["diff", base] : ["show", shas[i]];
  // async: Hunk serves the reload while this waits; a sync call deadlocks until it times out
  await exec("hunk", [
    "session",
    "reload",
    me.sessionId,
    "--source",
    root,
    "--",
    ...what,
  ]);
  return i < 0
    ? `all ${shas.length} commits`
    : `commit ${i + 1}/${shas.length}`;
}

export default function (hunk: HunkExtensionAPI) {
  const go = (by: number) => (ctx: { notify: (s: string) => void }) => {
    step(by).then(ctx.notify, (e) =>
      ctx.notify(`commits: ${e.stderr?.trim() || e.message}`),
    );
  };
  hunk.registerCommand(
    { id: "next-commit", title: "Next commit", key: "ctrl+n" },
    go(1),
  );
  hunk.registerCommand(
    { id: "prev-commit", title: "Previous commit", key: "ctrl+p" },
    go(-1),
  );
}
