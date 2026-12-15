// The menu an agent offers wherever it is listed (held on a phone, right
// clicked on a desktop).
import type { Agent } from "./api";
import { T } from "./constants";
import { editing, go } from "./store";
import { type Action, copyAction, openAction, shareActions } from "./ui";

export const agentActions = (a: Agent): Action[] => [
  copyAction(a.url, T.agentMenu.url, T.agentMenu.copyUrl),
  copyAction(a.name, T.agentMenu.name, T.agentMenu.copyName),
  openAction(a.url),
  ...shareActions({ title: a.name, text: `${a.name}: ${a.url}`, url: /^https:/.test(a.url) ? a.url : undefined }),
  { label: T.agentMenu.openStatus, run: () => go({ kind: "agent", id: a.id, section: "system" }) },
  { label: T.agentMenu.edit, run: () => editing.set({ mode: "edit", agent: a }) },
];
