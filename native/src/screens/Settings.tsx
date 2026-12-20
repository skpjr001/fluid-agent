// The desktop's settings: appearance (system, light or dark), the agents,
// where tokens are kept, and the app's version. Phones have their own
// Settings tab (src/mobile.tsx).
import { appInfo, Image, Text, View } from "nsh";
import logo from "../../assets/logo.svg";
import { agentActions } from "../actions";
import { T } from "../constants";
import { agents, appearance, editing, healthOf, setAppearance } from "../store";
import { canLaunchAtLogin, launchAtLogin, notifyOn, readLaunchAtLogin, setLaunchAtLogin, setNotify } from "../platform";
import { Actions, Btn, Card, Dot, Empty, flash, PageHeader, Segmented, Toggle } from "../ui";

export function Settings() {
  void readLaunchAtLogin(); // the user may have changed it in the system's settings
  return (
    <View testID="settings-screen" class="max-w-[760px] gap-4">
      <PageHeader title={T.settings.title} subtitle={T.settings.subtitle} />
      <Card title={T.settings.appearance}>
        <Segmented
          value={appearance()}
          onChange={setAppearance}
          options={[
            { value: "system", label: T.settings.system },
            { value: "light", label: T.settings.light },
            { value: "dark", label: T.settings.dark },
          ]}
        />
        <Text class="text-xs text-muted-foreground">{T.settings.appearanceHelp}</Text>
      </Card>
      <Card title={T.platform.notifications}>
        <Toggle label={T.platform.notify} checked={notifyOn()} onChange={(on) => void setNotify(on).then((why) => why && flash(why, "warn"))} testID="settings-notify" />
        <Text class="text-xs text-muted-foreground">{T.platform.notifyHelp}</Text>
      </Card>
      <If when={canLaunchAtLogin}>
        <Card title={T.platform.startup}>
          <Toggle
            label={T.platform.launchAtLogin}
            checked={launchAtLogin() ?? false}
            disabled={launchAtLogin() === null}
            onChange={(on) => void setLaunchAtLogin(on).then((why) => why && flash(why, "bad"))}
            testID="settings-login"
          />
          <Text class="text-xs text-muted-foreground">{T.platform.launchAtLoginHelp}</Text>
        </Card>
      </If>
      <Card title={T.settings.agents} right={<Btn label={T.settings.addAgent} small variant="primary" onPress={() => editing.set({ mode: "add" })} testID="settings-add" />}>
        <If when={agents().length > 0} else={<Empty text={T.settings.noAgents} />}>
          <View class="gap-px overflow-hidden rounded border border-border bg-border">
            {agents().map((a) => (
              <Actions title={a.name} actions={agentActions(a)}>
                <View class="flex-row items-center gap-3 bg-card px-3 py-2">
                  <Dot state={healthOf(a.id).state} />
                  <View class="flex-1 gap-0.5">
                    <Text class="text-sm font-medium text-card-foreground">{a.name}</Text>
                    <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1 }}>
                      {a.url}
                    </Text>
                  </View>
                  <Btn label={T.common.edit} small variant="ghost" onPress={() => editing.set({ mode: "edit", agent: a })} testID={`settings-edit-${a.name}`} />
                </View>
              </Actions>
            ))}
          </View>
        </If>
        <Text class="text-xs text-muted-foreground">{T.settings.agentsHelp}</Text>
      </Card>
      <Card title={T.settings.security}>
        <Text class="text-sm text-foreground">{T.settings.securityText}</Text>
      </Card>
      <Card title={T.settings.about}>
        <View class="flex-row items-center gap-4">
          <Image src={logo} accessibilityLabel={T.app.name} style={{ width: 48, height: 48 }} />
          <View class="flex-1 gap-0.5">
            <Text class="text-base font-semibold text-card-foreground">{T.app.name}</Text>
            <Text testID="settings-version" class="text-sm text-muted-foreground">
              {T.app.version(appInfo().version ?? "dev", appInfo().build)}
            </Text>
            <Text class="text-sm text-muted-foreground">{T.app.about}</Text>
          </View>
        </View>
      </Card>
    </View>
  );
}
