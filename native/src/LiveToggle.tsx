// The console's Live switch: on, the screens that follow the agent's event
// stream refresh as calls arrive; off (kept), they change only on Refresh.
import { Text, View } from "nsh";
import type { Agent } from "./api";
import { T } from "./constants";
import { liveState } from "./live";
import { liveOn, setLive } from "./store";
import { compact } from "./ui";

export function LiveToggle(props: { agent: Agent }) {
  const st = () => liveState()[props.agent.id];
  const label = () => (!liveOn() ? T.live.paused : st()?.on ? T.live.on : T.live.reconnecting);
  const dot = () => (!liveOn() ? "bg-muted-foreground" : st()?.on ? "bg-success" : "bg-warning");
  return (
    <View
      role="switch"
      testID="live-toggle"
      accessibilityLabel={T.live.toggle}
      accessibilityState={{ checked: liveOn() }}
      onPress={() => setLive(!liveOn())}
      class={`flex-row items-center gap-1.5 border border-border px-2.5 ${compact() ? "h-8 rounded-full border-transparent bg-secondary" : "h-8 rounded"} hover:bg-accent`}
    >
      <View class={`h-2 w-2 rounded-full ${dot()}`} />
      <Text testID="live-label" class="text-xs font-medium text-foreground">
        {label()}
      </Text>
    </View>
  );
}
