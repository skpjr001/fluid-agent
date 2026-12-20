// The whole configuration as JSON, read-only: config.json after FLUID_*
// overrides and each dynamic file as loaded (GET /api/config). Pick one file
// or everything; copy or share it. Secrets come masked from the agent.
import { signal, Text, View } from "nsh";
import { type Agent, api } from "../api";
import { loader } from "../load";
import { T } from "../constants";
import { Btn, Code, ErrorBox, fmtTime, PageHeader, ShareButton } from "../ui";

const C = T.config;

export function ConfigJson(props: { agent: Agent }) {
  const a = props.agent;
  const view = loader(() => api.config(a));
  const pick = signal("");
  const v = () => view.data();
  const files = () => (v() ? Object.keys(v()!.dynamic.files).sort() : []);
  const doc = (): unknown => {
    const c = v();
    if (!c) return null;
    if (pick() === "") return c;
    if (pick() === C.staticFile) return c.static.config;
    return c.dynamic.files[pick()];
  };
  const text = () => JSON.stringify(doc(), null, 2) ?? "";
  const errors = () => Object.entries(v()?.errors ?? {});
  const choices = () => [["", C.everything], [C.staticFile, C.staticFile], ...files().map((f) => [f, f])];

  return (
    <View class="gap-4">
      <PageHeader
        title={C.title}
        subtitle={C.subtitle}
        right={
          <>
            <If when={v()}>
              <ShareButton title={`${a.name}: ${pick() || C.everything}`} text={text()} />
            </If>
            <Btn label={T.common.refresh} onPress={() => void view.reload()} testID="config-refresh" />
          </>
        }
      />
      <If when={view.error()}>
        <ErrorBox text={view.error()} />
      </If>
      <If when={v()}>
        <If
          when={errors().length > 0}
          else={<ErrorBox tone="ok" text={C.allValid(v()?.dynamic.dir ?? "", fmtTime(v()?.dynamic.loaded_at))} testID="config-valid" />}
        >
          <ErrorBox text={`${C.errors}\n${errors().map(([f, e]) => `${f}: ${e}`).join("\n")}`} testID="config-errors" />
        </If>
        <If when={(v()?.static.from_env.length ?? 0) > 0}>
          <ErrorBox tone="warn" text={C.fromEnv(v()?.static.from_env ?? [])} testID="config-env" />
        </If>
        <View class="gap-1.5">
          <Text class="text-sm font-semibold text-foreground">{C.files}</Text>
          <View class="flex-row flex-wrap gap-2">
            {choices().map(([key, label]) => (
              <Btn small label={label} variant={pick() === key ? "primary" : "secondary"} onPress={() => pick.set(key)} testID={`config-file-${key || "all"}`} />
            ))}
          </View>
        </View>
        <If when={pick() === C.staticFile || pick() === ""}>
          <Text class="text-xs text-muted-foreground">{C.restartNote(v()?.static.path ?? "")}</Text>
        </If>
        <Code text={text()} title={pick() || C.everything} what={C.what} testID="config-json" />
      </If>
    </View>
  );
}
