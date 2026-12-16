// Export CSV: the agent writes the file (format=csv: every row matching the
// list's filters and sort, times in this device's zone, formulas
// neutralised), the app saves it. Desktops: the Downloads folder. Phones:
// the app's data folder, then the share sheet (to Files, mail or a chat).
import { platform } from "nsh";
import { mkdir, writeFile } from "fs/promises";
import { homedir } from "os";
import { type Agent, api, errText, type ListName, type ListQuery } from "./api";
import { T } from "./constants";
import { flash, share } from "./ui";

const phone = () => platform.os === "ios" || platform.os === "android";

const pad = (n: number) => String(n).padStart(2, "0");
/** fluid-<name>-20261215-093000.csv, as the console names it. */
export function csvName(name: string, d = new Date()): string {
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `fluid-${name}-${stamp}.csv`;
}

/** Where an export goes: Downloads on a desktop, the app's data folder on a phone. */
export function exportDir(): string {
  if (phone()) return "${dataDir}/exports";
  try {
    return `${homedir()}/Downloads`;
  } catch {
    return "${dataDir}/exports";
  }
}

/** Saves every row of `list` matching `q` as CSV and says where it went. */
export async function exportCsv(agent: Agent, list: ListName, q: ListQuery, name: string, rows?: number): Promise<string | null> {
  try {
    const csv = await api.csv(agent, list, q);
    const dir = exportDir();
    const path = `${dir}/${csvName(name)}`;
    await mkdir(dir, { recursive: true });
    await writeFile(path, csv);
    if (phone()) await share({ title: csvName(name), files: [path] });
    else flash(T.list.saved(rows ?? Math.max(0, csv.split("\n").filter((l) => l.trim()).length - 1), path), "ok");
    return path;
  } catch (e) {
    flash(T.list.exportFailed(errText(e)), "bad");
    return null;
  }
}
