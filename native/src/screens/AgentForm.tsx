// Add or edit an agent: its name, console URL and admin token, with a
// connection test before saving.
import { signal, Text, View } from "nsh";
import { type Agent, api, errText, normalizeUrl } from "../api";
import { editing, newId, removeAgent, saveAgent, view } from "../store";
import { Badge, Btn, confirm, ErrorBox, Field, flash, Modal } from "../ui";

export function AgentForm() {
  return (
    <If when={editing()}>
      <Form />
    </If>
  );
}

function Form() {
  const e = editing()!;
  const orig: Agent | undefined = e.mode === "edit" ? e.agent : undefined;
  const name = signal(orig?.name ?? "");
  const url = signal(orig?.url ?? "");
  const token = signal(orig?.token ?? "");
  const error = signal("");
  const result = signal<{ ok: boolean; text: string } | null>(null);
  const testing = signal(false);
  const saving = signal(false);

  const draft = (): Agent => ({
    id: orig?.id ?? newId(),
    name: name().trim() || normalizeUrl(url()).replace(/^https?:\/\//, ""),
    url: normalizeUrl(url()),
    token: token().trim(),
  });
  const valid = () => normalizeUrl(url()) !== "" && token().trim() !== "";
  const close = () => editing.set(null);

  const test = async () => {
    testing.set(true);
    result.set(null);
    try {
      const a = draft();
      const [who, st] = await Promise.all([api.whoami(a), api.status(a)]);
      result.set({ ok: true, text: `Connected as ${who.name} (${who.role}) · fluid-agent ${st.version}` });
    } catch (err) {
      result.set({ ok: false, text: errText(err) });
    } finally {
      testing.set(false);
    }
  };

  const save = async () => {
    if (!valid()) {
      error.set("The console URL and the token are required.");
      return;
    }
    saving.set(true);
    try {
      const a = draft();
      await saveAgent(a);
      flash(orig ? `Saved ${a.name}` : `Added ${a.name}`);
      if (!orig) view.set({ kind: "agent", id: a.id, section: "overview" });
      close();
    } catch (err) {
      error.set(errText(err));
    } finally {
      saving.set(false);
    }
  };

  const remove = async () => {
    if (!orig) return;
    if (!(await confirm(`Remove ${orig.name}?`, "Its URL and token are deleted from this app. The agent itself is not changed.", "Remove"))) return;
    await removeAgent(orig.id);
    flash(`Removed ${orig.name}`);
    close();
  };

  return (
    <Modal
      open
      title={orig ? `Edit ${orig.name}` : "Add an agent"}
      onClose={close}
      width={560}
      footer={
        <>
          {orig ? <Btn label="Remove" variant="danger" onPress={remove} testID="agent-remove" /> : null}
          <View class="flex-1" />
          <Btn label="Test connection" onPress={test} busy={testing()} disabled={!valid()} testID="agent-test" />
          <Btn label={orig ? "Save" : "Add agent"} variant="primary" onPress={save} busy={saving()} testID="agent-save" />
        </>
      }
    >
      <Field label="Name" value={name()} onChange={name.set} placeholder="prod-mumbai-1" testID="agent-name" />
      <Field
        label="Console URL"
        value={url()}
        onChange={(v) => {
          url.set(v);
          result.set(null);
        }}
        placeholder="http://10.0.0.5:9000 or https://gw.example.com/fluid-admin"
        help="The agent's admin listener (admin_addr), including admin_base_path when it is behind a reverse proxy."
        testID="agent-url"
      />
      <Field
        label="Admin token"
        value={token()}
        onChange={(v) => {
          token.set(v);
          result.set(null);
        }}
        masked
        placeholder="from dynamic/admin.json on the agent"
        help="An editor token can change configuration; a viewer token can only read (credentials masked)."
        testID="agent-token"
      />
      <If when={result()}>
        <View class="flex-row items-center gap-2">
          <Badge text={result()?.ok ? "ok" : "failed"} tone={result()?.ok ? "ok" : "bad"} />
          <Text class="flex-1 text-sm text-foreground">{result()?.text ?? ""}</Text>
        </View>
      </If>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <Text class="text-xs text-muted-foreground">
        Tokens are kept in this app's storage file on this computer (storage.json in its data directory), readable by your user account.
      </Text>
    </Modal>
  );
}
