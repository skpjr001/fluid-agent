// What every list screen shares with the console's tables: column filters,
// a sort by one or more columns, pages, and CSV export of every matching
// row. All of it runs on the agent through its list API (f.<column>, sort,
// offset, limit, format=csv), so the app and the console show the same rows.
import { signal, Text, View, type JSX } from "nsh";
import type { Agent, ListName, ListQuery } from "./api";
import { PAGE_SIZES, T, TIME_PRESETS } from "./constants";
import { exportCsv } from "./export";
import { Btn, Choice, compact, Field, Modal, Segmented } from "./ui";

/** How a column is filtered: a text, a number, a time range or one of some values. */
export type ColFilter = "text" | "num" | "time" | [value: string, label: string][];
export interface Col {
  key: string;
  label: string;
  filter?: ColFilter;
  sort?: boolean;
  /** Sorted from the highest (numbers) or the newest (times) first. */
  num?: boolean;
  time?: boolean;
}

export interface ListState {
  cols: Col[];
  filters: () => Record<string, string>;
  sort: () => { k: string; d: "asc" | "desc" }[];
  page: () => number;
  size: () => number;
  /** The list's parameters for the agent: filters (f., or h. for the summary), sort and page. */
  query: (extra?: ListQuery) => ListQuery;
  setFilters: (f: Record<string, string>) => void;
  setFilter: (k: string, v: string) => void;
  setSort: (s: { k: string; d: "asc" | "desc" }[]) => void;
  setPage: (p: number) => void;
  setSize: (n: number) => void;
  clear: () => void;
  /** Whether anything differs from the list as it opens. */
  changed: () => boolean;
  /** Runs after any change (the screen reloads). */
  onChange: (fn: () => void) => void;
}

const parseSort = (s: string) =>
  s
    .split(",")
    .filter(Boolean)
    .map((x) => {
      const [k, d] = x.split(":");
      return { k, d: d === "desc" ? ("desc" as const) : ("asc" as const) };
    });

/** A list's state. `initial` filters apply as it opens (a link from another
 * screen, or a default time range); `prefix` "h" for the summary's groups. */
export function listState(o: { cols: Col[]; defaultSort?: string; pageSize?: number; initial?: Record<string, string>; prefix?: "f" | "h" }): ListState {
  const filters = signal<Record<string, string>>({ ...(o.initial ?? {}) });
  const sort = signal(parseSort(o.defaultSort ?? ""));
  const page = signal(1);
  const size = signal(o.pageSize ?? 25);
  const listeners: (() => void)[] = [];
  const changed = () => listeners.forEach((f) => f());
  const sortText = () => sort().map((x) => `${x.k}:${x.d}`).join(",");
  return {
    cols: o.cols,
    filters,
    sort,
    page,
    size,
    query: (extra = {}) => ({
      ...extra,
      [o.prefix ?? "f"]: { ...filters() },
      sort: sortText() || undefined,
      offset: (page() - 1) * size(),
      limit: size(),
    }),
    setFilters: (f) => {
      filters.set(Object.fromEntries(Object.entries(f).filter(([, v]) => v)));
      page.set(1);
      changed();
    },
    setFilter: (k, v) => {
      const f = { ...filters() };
      if (v) f[k] = v;
      else delete f[k];
      filters.set(f);
      page.set(1);
      changed();
    },
    setSort: (s) => {
      sort.set(s);
      page.set(1);
      changed();
    },
    setPage: (p) => {
      page.set(Math.max(1, p));
      changed();
    },
    setSize: (n) => {
      size.set(n);
      page.set(1);
      changed();
    },
    clear: () => {
      filters.set({});
      sort.set(parseSort(o.defaultSort ?? ""));
      page.set(1);
      changed();
    },
    changed: () => Object.keys(filters()).length > 0 || sortText() !== (o.defaultSort ?? ""),
    onChange: (fn) => listeners.push(fn),
  };
}

// ---------------------------------------------------------------- texts of filters

/** A filter as a chip says it: "Last hour", "Delivered", "≥ 400". */
export function filterText(c: Col | undefined, v: string): string {
  if (c?.filter === "time") {
    const p = TIME_PRESETS.find(([x]) => x === v);
    if (p) return p[1];
    const [a, b] = v.split("..");
    return T.list.range(a ? fmtLocal(a) : T.list.start, b ? fmtLocal(b) : T.list.now);
  }
  if (c && Array.isArray(c.filter)) {
    const o = c.filter.find(([x]) => `=${x}` === v);
    if (o) return o[1];
  }
  return v;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** An instant as "2026-12-15 09:30", in this device's zone. */
export function fmtLocal(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** "2026-12-15 09:30" (this device's zone) as RFC3339 UTC; "" when it is not a time. */
export function localToIso(v: string): string {
  const t = v.trim();
  if (!t) return "";
  const d = new Date(t.replace(" ", "T"));
  return isNaN(d.getTime()) ? "" : d.toISOString();
}

// ---------------------------------------------------------------- the bar

/** Above a list: its active filters and sort as chips, Filter & sort, and
 * Export CSV of every matching row. */
export function ListBar(props: { agent: Agent; list: ListName; state: ListState; name: string; extra?: () => ListQuery; total?: number; children?: JSX.Element }) {
  const s = props.state;
  const editing = signal(false);
  const busy = signal(false);
  const chips = () => Object.entries(s.filters()).filter(([, v]) => v);
  const colOf = (k: string) => s.cols.find((c) => c.key === k);
  const run = async () => {
    busy.set(true);
    await exportCsv(props.agent, props.list, s.query(props.extra?.()), props.name, props.total);
    busy.set(false);
  };
  return (
    <View class="gap-2">
      <View class="flex-row flex-wrap items-center gap-2">
        {props.children}
        <Btn label={T.list.filterSort(chips().length)} small onPress={() => editing.set(true)} testID="list-filter" />
        <Btn label={T.list.export} small onPress={run} busy={busy()} testID="list-export" />
      </View>
      <If when={chips().length > 0 || s.changed()}>
        <View testID="list-chips" class="flex-row flex-wrap items-center gap-1.5">
          {chips().map(([k, v]) => (
            <View class={`flex-row items-center gap-1 border border-border bg-secondary pl-2 ${compact() ? "rounded-full" : "rounded"}`}>
              <Text class="text-xs text-secondary-foreground" style={{ numberOfLines: 1 }}>
                {`${colOf(k)?.label ?? k}: ${filterText(colOf(k), v)}`}
              </Text>
              <View role="button" testID={`chip-x-${k}`} accessibilityLabel={T.list.removeFilter(colOf(k)?.label ?? k)} hitSlop={6} onPress={() => s.setFilter(k, "")} class="px-1.5 py-0.5">
                <Text class="text-xs text-muted-foreground">✕</Text>
              </View>
            </View>
          ))}
          {s.sort().length ? (
            <Text class="text-xs text-muted-foreground">
              {T.list.sortedBy(s.sort().map((x) => `${colOf(x.k)?.label ?? x.k} ${x.d === "asc" ? "↑" : "↓"}`).join(", "))}
            </Text>
          ) : null}
          <View role="button" testID="list-clear" onPress={s.clear} class="rounded px-1.5 py-0.5 hover:bg-accent">
            <Text class="text-xs font-medium text-primary">{T.list.clearAll}</Text>
          </View>
        </View>
      </If>
      <If when={editing()}>
        <FilterSheet state={s} onClose={() => editing.set(false)} />
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- filter & sort

function FilterSheet(props: { state: ListState; onClose: () => void }) {
  const s = props.state;
  const draft = signal<Record<string, string>>({ ...s.filters() });
  const sorts = signal([...s.sort()]);
  const set = (k: string, v: string) => draft.set({ ...draft(), [k]: v });
  const apply = () => {
    s.setFilters(draft());
    s.setSort(sorts().filter((x) => x.k));
    props.onClose();
  };
  const sortable = () => s.cols.filter((c) => c.sort);
  return (
    <Modal
      open
      title={T.list.filterSortTitle}
      onClose={props.onClose}
      width={620}
      footer={
        <>
          <Btn label={T.list.clearAll} onPress={() => { draft.set({}); sorts.set([]); }} testID="filter-clear" />
          <View class="flex-1" />
          <Btn label={T.common.cancel} onPress={props.onClose} />
          <Btn label={T.list.apply} variant="primary" onPress={apply} testID="filter-apply" />
        </>
      }
    >
      <Text class="text-sm font-semibold text-foreground">{T.list.filters}</Text>
      {s.cols
        .filter((c) => c.filter)
        .map((c) => (
          <FilterField col={c} value={draft()[c.key] ?? ""} onChange={(v) => set(c.key, v)} />
        ))}
      <If when={sortable().length > 0}>
        <Text class="pt-2 text-sm font-semibold text-foreground">{T.list.sort}</Text>
        {sorts().map((x, i) => (
          <View class="flex-row flex-wrap items-center gap-2">
            <Text class="w-6 text-xs text-muted-foreground">{String(i + 1)}</Text>
            <View class={compact() ? "min-w-[150px] flex-1" : "w-[200px]"}>
              <Choice
                testID={`sort-col-${i}`}
                items={sortable().map((c) => ({ value: c.key, title: c.label }))}
                value={x.k}
                onChange={(value) => sorts.set(sorts().map((y, j) => (j === i ? { ...y, k: value || y.k } : y)))}
              />
            </View>
            <Segmented
              value={x.d}
              onChange={(d) => sorts.set(sorts().map((y, j) => (j === i ? { ...y, d } : y)))}
              options={[
                { value: "asc", label: T.list.asc },
                { value: "desc", label: T.list.desc },
              ]}
            />
            <Btn label={T.common.remove} small variant="ghost" onPress={() => sorts.set(sorts().filter((_, j) => j !== i))} testID={`sort-remove-${i}`} />
          </View>
        ))}
        <View class="flex-row">
          <Btn
            label={sorts().length ? T.list.thenBy : T.list.sortBy}
            small
            testID="sort-add"
            onPress={() => {
              const c = sortable().find((x) => !sorts().some((y) => y.k === x.key)) ?? sortable()[0];
              sorts.set([...sorts(), { k: c.key, d: c.num || c.time ? "desc" : "asc" }]);
            }}
          />
        </View>
      </If>
    </Modal>
  );
}

/** One column's filter control. */
function FilterField(props: { col: Col; value: string; onChange: (v: string) => void }) {
  const c = props.col;
  const id = `filter-${c.key}`;
  if (Array.isArray(c.filter)) {
    return (
      <View class="gap-1.5">
        <Text class="text-xs font-medium text-muted-foreground">{c.label}</Text>
        <Choice testID={id} items={[{ value: "", title: T.list.all }, ...c.filter.map(([v, t]) => ({ value: `=${v}`, title: t }))]} value={props.value} onChange={(value) => props.onChange(value)} />
      </View>
    );
  }
  if (c.filter === "time") return <TimeFilter col={c} value={props.value} onChange={props.onChange} />;
  return (
    <Field
      label={c.label}
      value={props.value}
      onChange={props.onChange}
      placeholder={c.filter === "num" ? T.list.numHint : T.list.textHint}
      testID={id}
    />
  );
}

function TimeFilter(props: { col: Col; value: string; onChange: (v: string) => void }) {
  const preset = () => (TIME_PRESETS.some(([v]) => v === props.value) ? props.value : props.value ? "custom" : "");
  const custom = signal(preset() === "custom");
  const [a0, b0] = props.value.includes("..") ? props.value.split("..") : ["", ""];
  const from = signal(a0 && !TIME_PRESETS.some(([v]) => v === props.value) ? fmtLocal(a0) : "");
  const to = signal(b0 ? fmtLocal(b0) : "");
  const range = () => {
    const a = localToIso(from()), b = localToIso(to());
    props.onChange(a || b ? `${a}..${b}` : "");
  };
  return (
    <View class="gap-1.5">
      <Text class="text-xs font-medium text-muted-foreground">{props.col.label}</Text>
      <Choice
        testID={`filter-${props.col.key}`}
        items={[...TIME_PRESETS.map(([value, title]) => ({ value, title })), { value: "custom", title: T.list.custom }]}
        value={custom() ? "custom" : preset()}
        onChange={(value) => {
          custom.set(value === "custom");
          if (value !== "custom") props.onChange(value);
        }}
      />
      <If when={custom()}>
        <View class="flex-row flex-wrap gap-2">
          <View class="min-w-[150px] flex-1">
            <Field label={T.list.from} value={from()} onChange={(v) => { from.set(v); range(); }} placeholder={T.list.timeHint} testID={`filter-${props.col.key}-from`} />
          </View>
          <View class="min-w-[150px] flex-1">
            <Field label={T.list.to} value={to()} onChange={(v) => { to.set(v); range(); }} placeholder={T.list.timeHint} testID={`filter-${props.col.key}-to`} />
          </View>
        </View>
      </If>
    </View>
  );
}

// ---------------------------------------------------------------- pager

/** Under a list: which rows are shown, rows per page, and the pages. */
export function Pager(props: { state: ListState; total: number }) {
  const s = props.state;
  const pages = () => Math.max(1, Math.ceil(props.total / s.size()));
  const from = () => (props.total ? (s.page() - 1) * s.size() + 1 : 0);
  const to = () => Math.min(props.total, s.page() * s.size());
  const jump = signal("");
  const go = (p: number) => {
    const n = Math.min(pages(), Math.max(1, p));
    if (n !== s.page()) s.setPage(n);
  };
  return (
    <View testID="pager" class="flex-row flex-wrap items-center gap-2">
      <Text testID="pager-info" class="text-xs text-muted-foreground">
        {props.total ? T.list.showing(from(), to(), props.total) : T.list.noResults}
      </Text>
      <View class="flex-1" />
      <View class="w-[78px]">
        <Choice testID="pager-size" accessibilityLabel={T.list.rowsPerPage} items={PAGE_SIZES.map((n) => ({ value: String(n), title: String(n) }))} value={String(s.size())} onChange={(value) => s.setSize(Number(value))} />
      </View>
      <Btn label="«" small onPress={() => go(1)} disabled={s.page() <= 1} testID="pager-first" />
      <Btn label="‹" small onPress={() => go(s.page() - 1)} disabled={s.page() <= 1} testID="pager-prev" />
      <Text testID="pager-page" class="text-xs text-foreground">{T.list.pageOf(s.page(), pages())}</Text>
      <Btn label="›" small onPress={() => go(s.page() + 1)} disabled={s.page() >= pages()} testID="pager-next" />
      <Btn label="»" small onPress={() => go(pages())} disabled={s.page() >= pages()} testID="pager-last" />
      <If when={pages() > 2}>
        <View class="w-[64px]">
          <Field value={jump()} onChange={jump.set} placeholder={T.list.goTo} onSubmit={() => { go(parseInt(jump(), 10) || 1); jump.set(""); }} testID="pager-jump" />
        </View>
      </If>
    </View>
  );
}
