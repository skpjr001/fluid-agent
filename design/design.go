// Package design holds the design system: tokens.json is the one place its
// values are written, and this package writes them out for each platform:
//
//   - native/nsh.json "theme": the app's colour tokens, light and dark
//     (desktop, Linux, Android, iOS all draw from it)
//   - native/src/design.gen.ts: the app's radii, glass, shadows and fonts
//   - ui/app.css, between its design markers: the console's variables
//
// `go test ./design` fails when any of them differs from tokens.json;
// `go test ./design -update` rewrites them.
package design

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
)

//go:embed tokens.json
var tokensJSON []byte

// Themed is a value for each appearance.
type Themed struct {
	Light string `json:"light"`
	Dark  string `json:"dark"`
}

// Tokens is tokens.json. Maps keep the file's order in Order fields.
type Tokens struct {
	Color    map[string]Themed `json:"color"`
	Radius   map[string]int    `json:"radius"`
	Glass    struct{ Blur, Saturate int }
	Shadow   map[string]Themed `json:"shadow"`
	Font     map[string]string `json:"font"`
	Shape    map[string]string `json:"shape"`
	Material map[string]string `json:"material"`
	Console  map[string]string `json:"console"`

	colorOrder, consoleOrder, radiusOrder, shadowOrder, shapeOrder, materialOrder []string
}

// Load reads the embedded tokens.json and checks that every console
// variable names a colour token.
func Load() (*Tokens, error) {
	var t Tokens
	if err := json.Unmarshal(tokensJSON, &t); err != nil {
		return nil, fmt.Errorf("tokens.json: %w", err)
	}
	var raw struct {
		Color, Console, Radius, Shadow, Shape, Material json.RawMessage
	}
	if err := json.Unmarshal(tokensJSON, &raw); err != nil {
		return nil, err
	}
	var err error
	for _, x := range []struct {
		src json.RawMessage
		dst *[]string
	}{{raw.Color, &t.colorOrder}, {raw.Console, &t.consoleOrder}, {raw.Radius, &t.radiusOrder}, {raw.Shadow, &t.shadowOrder}, {raw.Shape, &t.shapeOrder}, {raw.Material, &t.materialOrder}} {
		if *x.dst, err = keysInOrder(x.src); err != nil {
			return nil, err
		}
	}
	delete(t.Console, "$comment")
	delete(t.Shape, "$comment")
	delete(t.Material, "$comment")
	for surface, m := range t.Material {
		switch m {
		case "none", "regular", "clear", "regular interactive", "clear interactive":
		default:
			return nil, fmt.Errorf("tokens.json: material %q is %q; want none, regular, clear, or either with \" interactive\"", surface, m)
		}
	}
	for comp, step := range t.Shape {
		if _, ok := t.Radius[step]; !ok {
			return nil, fmt.Errorf("tokens.json: shape %q names radius %q, which is not in radius", comp, step)
		}
	}
	for name, tok := range t.Console {
		if _, ok := t.Color[tok]; !ok {
			return nil, fmt.Errorf("tokens.json: console --%s names %q, which is not a colour token", name, tok)
		}
	}
	for name, c := range t.Color {
		if c.Light == "" || c.Dark == "" {
			return nil, fmt.Errorf("tokens.json: colour %q needs both light and dark", name)
		}
	}
	return &t, nil
}

// keysInOrder lists an object's keys as written, without "$comment".
func keysInOrder(obj json.RawMessage) ([]string, error) {
	dec := json.NewDecoder(bytes.NewReader(obj))
	if _, err := dec.Token(); err != nil {
		return nil, err
	}
	var keys []string
	for dec.More() {
		k, err := dec.Token()
		if err != nil {
			return nil, err
		}
		var skip json.RawMessage
		if err := dec.Decode(&skip); err != nil {
			return nil, err
		}
		if s := k.(string); s != "$comment" {
			keys = append(keys, s)
		}
	}
	return keys, nil
}

const generated = "generated from design/tokens.json by `go test ./design -update`; do not edit"

// CSSBlock is the console's variables, light and dark.
func (t *Tokens) CSSBlock() string {
	var b strings.Builder
	vars := func(dark bool, indent string) {
		for _, name := range t.consoleOrder {
			c := t.Color[t.Console[name]]
			v := c.Light
			if dark {
				v = c.Dark
			}
			fmt.Fprintf(&b, "%s--%s: %s;\n", indent, name, v)
		}
		for _, name := range t.shadowOrder {
			v := t.Shadow[name].Light
			if dark {
				v = t.Shadow[name].Dark
			}
			fmt.Fprintf(&b, "%s--shadow-%s: %s;\n", indent, name, v)
		}
		fmt.Fprintf(&b, "%s--shadow: var(--shadow-overlay);\n", indent)
	}
	fmt.Fprintf(&b, "/* design: %s */\n:root {\n", generated)
	vars(false, "  ")
	for _, name := range t.radiusOrder {
		fmt.Fprintf(&b, "  --radius-%s: %dpx;\n", name, t.Radius[name])
	}
	for _, comp := range t.shapeOrder {
		fmt.Fprintf(&b, "  --shape-%s: var(--radius-%s);\n", comp, t.Shape[comp])
	}
	fmt.Fprintf(&b, "  --radius: var(--shape-lozenge);\n")
	fmt.Fprintf(&b, "  --glass-blur: %dpx;\n  --glass-saturate: %d%%;\n", t.Glass.Blur, t.Glass.Saturate)
	fmt.Fprintf(&b, "  --sans: %s;\n  --mono: %s;\n  color-scheme: light;\n}\n", t.Font["sans"], t.Font["mono"])
	b.WriteString("@media (prefers-color-scheme: dark) {\n  :root {\n")
	vars(true, "    ")
	b.WriteString("    color-scheme: dark;\n  }\n}\n/* design: end */")
	return b.String()
}

// AppTheme is native/nsh.json's theme.cssVars (key order as in tokens.json).
func (t *Tokens) AppTheme() orderedObject {
	mode := func(dark bool) orderedObject {
		o := orderedObject{}
		for _, name := range t.colorOrder {
			v := t.Color[name].Light
			if dark {
				v = t.Color[name].Dark
			}
			o = append(o, kv{name, v})
		}
		return o
	}
	return orderedObject{
		{"theme", orderedObject{{"radius", fmt.Sprintf("%gpx", float64(t.Radius["md"]))}}},
		{"light", mode(false)},
		{"dark", mode(true)},
	}
}

// AppTS is native/src/design.gen.ts: what the app's code reads besides the
// colour tokens (those it reads with token() and classes).
func (t *Tokens) AppTS() string {
	var b strings.Builder
	fmt.Fprintf(&b, "// The design system's scales for the app: %s.\n", generated)
	b.WriteString("// Colours are the theme's tokens (nsh.json, from the same file): use classes and token().\n\n")
	b.WriteString("/** Corner radii in points: concentric shapes step down by one from their container. */\nexport const RADIUS = {\n")
	for _, name := range t.radiusOrder {
		fmt.Fprintf(&b, "  %q: %d,\n", name, t.Radius[name])
	}
	b.WriteString("} as const;\n\n/** Each component's radius: a step of RADIUS. */\nexport const SHAPE = {\n")
	for _, comp := range t.shapeOrder {
		fmt.Fprintf(&b, "  %s: RADIUS[%q],\n", comp, t.Shape[comp])
	}
	b.WriteString("} as const;\n\n")
	b.WriteString("/** Each surface's Liquid Glass material (glassEffect). */\nexport const MATERIAL = {\n")
	for _, surface := range t.materialOrder {
		fmt.Fprintf(&b, "  %s: %q,\n", surface, t.Material[surface])
	}
	b.WriteString("} as const;\n\n")
	fmt.Fprintf(&b, "/** The glass material's fallback (where the system has no Liquid Glass): a backdrop blur. */\nexport const GLASS_BACKDROP = \"blur(%dpx) saturate(%d%%)\";\n\n", t.Glass.Blur, t.Glass.Saturate)
	b.WriteString("/** Elevations, per appearance. */\nexport const SHADOW = {\n")
	for _, name := range t.shadowOrder {
		fmt.Fprintf(&b, "  %s: { light: %q, dark: %q },\n", name, t.Shadow[name].Light, t.Shadow[name].Dark)
	}
	b.WriteString("} as const;\n\n/** Every colour token, so code can name only real ones. */\nexport const COLOR_TOKENS = [\n")
	names := append([]string(nil), t.colorOrder...)
	sort.Strings(names)
	for _, n := range names {
		fmt.Fprintf(&b, "  %q,\n", n)
	}
	b.WriteString("] as const;\nexport type ColorToken = (typeof COLOR_TOKENS)[number];\n")
	return b.String()
}

// ---- JSON that keeps its keys' order (for rewriting nsh.json in place)

type kv struct {
	Key string
	Val any
}

type orderedObject []kv

func (o orderedObject) MarshalJSON() ([]byte, error) {
	var b bytes.Buffer
	b.WriteByte('{')
	for i, p := range o {
		if i > 0 {
			b.WriteByte(',')
		}
		k, _ := json.Marshal(p.Key)
		v, err := marshal(p.Val)
		if err != nil {
			return nil, err
		}
		b.Write(k)
		b.WriteByte(':')
		b.Write(v)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

func marshal(v any) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}

// decodeOrdered reads JSON keeping object key order.
func decodeOrdered(dec *json.Decoder) (any, error) {
	tok, err := dec.Token()
	if err != nil {
		return nil, err
	}
	switch tok {
	case json.Delim('{'):
		o := orderedObject{}
		for dec.More() {
			k, err := dec.Token()
			if err != nil {
				return nil, err
			}
			v, err := decodeOrdered(dec)
			if err != nil {
				return nil, err
			}
			o = append(o, kv{k.(string), v})
		}
		_, err := dec.Token()
		return o, err
	case json.Delim('['):
		var a []any
		for dec.More() {
			v, err := decodeOrdered(dec)
			if err != nil {
				return nil, err
			}
			a = append(a, v)
		}
		if a == nil {
			a = []any{}
		}
		_, err := dec.Token()
		return a, err
	default:
		return tok, nil
	}
}

// WithAppTheme returns nsh.json with theme.cssVars replaced, everything
// else (and its order) kept, indented with two spaces.
func (t *Tokens) WithAppTheme(nshJSON []byte) ([]byte, error) {
	dec := json.NewDecoder(bytes.NewReader(nshJSON))
	dec.UseNumber()
	root, err := decodeOrdered(dec)
	if err != nil {
		return nil, fmt.Errorf("nsh.json: %w", err)
	}
	obj, ok := root.(orderedObject)
	if !ok {
		return nil, fmt.Errorf("nsh.json: not an object")
	}
	set := func(o orderedObject, key string, v any) orderedObject {
		for i := range o {
			if o[i].Key == key {
				o[i].Val = v
				return o
			}
		}
		return append(o, kv{key, v})
	}
	var theme orderedObject
	for _, p := range obj {
		if p.Key == "theme" {
			theme, _ = p.Val.(orderedObject)
		}
	}
	theme = set(theme, "cssVars", t.AppTheme())
	obj = set(obj, "theme", theme)
	flat, err := marshal(obj)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	if err := json.Indent(&out, flat, "", "  "); err != nil {
		return nil, err
	}
	out.WriteByte('\n')
	return out.Bytes(), nil
}

// Markers around the generated block in ui/app.css.
const (
	CSSBegin = "/* design: " + generated + " */"
	CSSEnd   = "/* design: end */"
)

// WithCSSBlock returns app.css with its generated block replaced.
func (t *Tokens) WithCSSBlock(css []byte) ([]byte, error) {
	s := string(css)
	i, j := strings.Index(s, CSSBegin), strings.Index(s, CSSEnd)
	if i < 0 || j < i {
		return nil, fmt.Errorf("app.css: no design block (between %q and %q)", CSSBegin, CSSEnd)
	}
	return []byte(s[:i] + t.CSSBlock() + s[j+len(CSSEnd):]), nil
}
