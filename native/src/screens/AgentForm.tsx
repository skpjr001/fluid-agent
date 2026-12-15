// Add or edit an agent: its name, console URL and admin token, with a
// connection test before saving.
import { signal, Text, View } from "nsh";
import { type Agent, api, errText, normalizeUrl } from "../api";
import { T } from "../constants";
import { editing, go, newId, removeAgent, saveAgent } from "../store";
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
      result.set({ ok: true, text: T.form.connected(who.name, who.role, st.version) });
    } catch (err) {
      result.set({ ok: false, text: errText(err) });
    } finally {
      testing.set(false);
    }
  };

  const save = async () => {
    if (!valid()) {
      error.set(T.form.required);
      return;
    }
    saving.set(true);
    try {
      const a = draft();
      await saveAgent(a);
      flash(orig ? T.form.saved(a.name) : T.form.added(a.name));
      if (!orig) go({ kind: "agent", id: a.id, section: "overview" });
      close();
    } catch (err) {
      error.set(errText(err));
    } finally {
      saving.set(false);
    }
  };

  const remove = async () => {
    if (!orig) return;
    if (!(await confirm(T.form.confirmRemove(orig.name), T.form.confirmRemoveText, T.common.remove))) return;
    await removeAgent(orig.id);
    flash(T.form.removed(orig.name));
    close();
  };

  return (
    <Modal
      open
      title={orig ? T.form.editTitle(orig.name) : T.form.addTitle}
      onClose={close}
      width={560}
      footer={
        <>
          {orig ? <Btn label={T.common.remove} variant="danger" onPress={remove} testID="agent-remove" /> : null}
          <View class="flex-1" />
          <Btn label={T.form.test} onPress={test} busy={testing()} disabled={!valid()} testID="agent-test" />
          <Btn label={orig ? T.common.save : T.form.add} variant="primary" onPress={save} busy={saving()} testID="agent-save" />
        </>
      }
    >
      <Field label={T.form.name} value={name()} onChange={name.set} placeholder={T.form.namePlaceholder} testID="agent-name" />
      <Field
        label={T.form.url}
        value={url()}
        onChange={(v) => {
          url.set(v);
          result.set(null);
        }}
        placeholder={T.form.urlPlaceholder}
        help={T.form.urlHelp}
        testID="agent-url"
      />
      <Field
        label={T.form.token}
        value={token()}
        onChange={(v) => {
          token.set(v);
          result.set(null);
        }}
        masked
        placeholder={T.form.tokenPlaceholder}
        help={T.form.tokenHelp}
        testID="agent-token"
      />
      <If when={result()}>
        <View class="flex-row items-center gap-2">
          <Badge text={result()?.ok ? T.form.ok : T.form.failed} tone={result()?.ok ? "ok" : "bad"} />
          <Text class="flex-1 text-sm text-foreground">{result()?.text ?? ""}</Text>
        </View>
      </If>
      <If when={error()}>
        <ErrorBox text={error()} />
      </If>
      <Text class="text-xs text-muted-foreground">
        {T.form.storageNote}
      </Text>
    </Modal>
  );
}
