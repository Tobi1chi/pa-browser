const labels: Record<string, string> = {
  link: "链接", button: "按钮", clickable: "可点", editable: "输入框", textbox: "输入框", searchbox: "输入框", date: "输入框",
  dropzone: "上传", combobox: "下拉框", listbox: "列表框", checkbox: "复选框",
  radio: "单选项", tab: "标签", option: "选项", switch: "开关", slider: "滑块",
  spinbutton: "数字框", menuitem: "菜单项", menuitemcheckbox: "菜单项", menuitemradio: "菜单项",
};

export interface Row {
  text: string;
  role: string;
  ref?: string;
  value?: string;
  path?: string;
  placeholder?: string;
  selector?: string;
  context?: string;
  frame?: string;
  status?: string;
  submits?: boolean;
}

export interface ElementInfo {
  role: string;
  name: string;
  selector?: string;
  placeholder?: string;
  value?: string;
  path?: string;
  pressed?: string;
  submits?: boolean;
}

interface AX {
  level: number;
  row: Row;
  children: AX[];
}

export const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const inline = new Set(["statictext", "text", "inlinetextbox"]);
const containers = new Set(["dialog", "alertdialog", "form", "search"]);
const sections = new Set(["region", "article", "listitem"]);
const flat = (node: AX): string[] => [node.row.text, ...node.children.flatMap(flat)].filter(Boolean);
const control = (row: Row) => !!labels[row.role];
const hasControl = (node: AX): boolean => control(node.row) || node.children.some(hasControl);
function ownText(node: AX): string[] {
  if (control(node.row) || node.row.role === "listmarker") return [];
  const children = inline.has(node.row.role) ? [] : node.children.flatMap(ownText);
  if (children.length) return children;
  return node.row.text && !node.children.some(hasControl) ? [node.row.text] : [];
}

function statusOf(attributes: string): string {
  const active = (name: string) => new RegExp(`(?:[\\[, ]|^)${name}(?:=true)?(?=[,\\] ]|$)`, "i").test(attributes);
  return [active("checked") || active("selected") ? "已选" : /\bchecked=mixed\b/i.test(attributes) ? "半选" : "",
    active("pressed") ? "已按" : "", active("expanded") ? "展开" : "", active("disabled") ? "禁用" : ""].filter(Boolean).join(" ");
}

export function parseSnapshot(snapshot: string, elements: ElementInfo[] = []): Row[] {
  const root: AX = { level: -1, row: { text: "", role: "" }, children: [] };
  const parents = [root];
  let synthetic = 0;
  for (const line of snapshot.split("\n")) {
    const match = /^(\s*)-\s+(\S+)(?:\s+("(?:[^"\\]|\\.)*"))?(.*)$/.exec(line);
    if (!match) continue;
    const [, indent, rawRole, name, metadata] = match;
    let text = name?.slice(1, -1) ?? "";
    if (name) {
      try { text = JSON.parse(name) as string; } catch { /* Unescaped names can occur in snapshots. */ }
    }
    let role = rawRole.toLowerCase();
    const tail = /\]:\s*(.*)$/.exec(metadata);
    const attributes = tail ? metadata.slice(0, tail.index + 1) : metadata;
    const ref = /\bref=(e\d+)\b/.exec(attributes)?.[1];
    if (ref && !labels[role]) {
      if (/\]\s+editable\b/.test(attributes)) role = "editable";
      else if (/\]\s+clickable\b/.test(attributes)) role = "clickable";
    }
    const status = ref || role === "date" ? statusOf(attributes) : "";
    const node: AX = { level: indent.length, row: { role, text: clean(text), ref, value: tail?.[1], status }, children: [] };
    while (parents.at(-1)!.level >= node.level) parents.pop();
    parents.at(-1)!.children.push(node);
    parents.push(node);
  }

  const rows: Row[] = [];
  const matched = new Map<string, number>();
  function visit(node: AX, inherited?: string, parentFrame?: string, controlsOnly = false, parentSection?: string): void {
    const row = node.row;
    const enclosing = containers.has(row.role) ? flat(node).join(" ") : inherited;
    const section = sections.has(row.role) ? flat(node).join(" ") : parentSection;
    const context = enclosing ?? section;
    const frame = row.role === "iframe" && row.ref ? row.ref : parentFrame;
    if (row.role === "clickable" || row.role === "editable") {
      const own = node.children.flatMap(ownText).join(" ").replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, "");
      const wrapped = node.children.some(hasControl);
      if (row.role === "editable") row.value ||= own;
      else row.text = own || row.text;
      if (row.role === "editable" || own || !wrapped || row.text && !node.children.flatMap(flat).includes(row.text))
        rows.push({ ...row, context, frame });
      for (const child of node.children) visit(child, enclosing, frame, true, section);
      return;
    }
    if (!controlsOnly && (row.role === "listitem" || row.role === "paragraph" || row.role === "labeltext")) {
      let parts: string[] = [];
      function flush() {
        if (parts.length) rows.push({ role: "text", text: parts.join(" "), context });
        parts = [];
      }
      for (const child of node.children) {
        if (inline.has(child.row.role)) parts.push(child.row.text);
        else { flush(); visit(child, enclosing, frame, false, section); }
      }
      flush();
      return;
    }
    if (control(row) || !controlsOnly && (row.role === "heading" || inline.has(row.role) || containers.has(row.role))) {
      const key = (row.role === "date" && frame ? frame + "\0" : "") + row.role + "\0" + row.text;
      const index = matched.get(key) ?? 0;
      const peers = elements.filter(e => e.role === row.role && e.name === row.text);
      const element = row.role === "date" && frame ? undefined : peers[index];
      matched.set(key, index + 1);
      if (element) {
        row.path = element.path;
        row.selector = element.selector;
        row.placeholder = element.placeholder;
        if (element.value !== undefined) row.value = element.value;
        if (element.submits) row.submits = true;
        if (element.pressed && !row.status?.includes(element.pressed)) row.status = clean(`${element.pressed} ${row.status ?? ""}`);
      }
      if (row.role === "date" && !row.ref) row.ref = `e${900000 + synthetic++}`;
      if ((row.text || row.ref) && !(row.role === "heading" && node.children.some(child => child.row.role === "link" && child.row.text === row.text)))
        rows.push({ ...row, context, frame });
      if (row.role === "date" || inline.has(row.role)) return;
    }
    for (const child of node.children) {
      if ((control(row) || row.role === "heading" || containers.has(row.role)) && (inline.has(child.row.role) && child.row.text === row.text || row.role === "combobox" && child.row.role === "option")) continue;
      visit(child, enclosing, frame, controlsOnly, section);
    }
  }
  visit(root);
  return rows;
}

export function lineFor(row: Row): string {
  return clean([row.ref, labels[row.role], row.text || row.placeholder, row.value && "= " + row.value, row.status, row.path].filter(Boolean).join(" "));
}

export function resolveTarget(rows: Row[], on: string, previous?: Row[], suggest = false): Row {
  const choices = rows.filter(row => (row.ref || row.selector) && !!labels[row.role]);
  const ref = /^@?(e\d+)$/.exec(on)?.[1];
  if (ref) {
    const old = previous?.find(row => row.ref === ref);
    if (!old) throw new Error(`找不到 ${ref}，请先 browser_read。`);
    const candidates = choices.filter(row => row.role === old.role && row.text === old.text);
    const same = candidates.find(row => row.ref === ref);
    if (same && (candidates.length === 1 || same.context === old.context)) return same;
    if (candidates.length === 1) return candidates[0];
    throw new Error(`控件 ${ref} 已变化，请先 browser_read。`);
  }
  const query = clean(on).toLowerCase();
  const names = (row: Row) => [row.text, row.placeholder ?? "", row.role === "editable" ? row.value ?? "" : ""].map(name => name.toLowerCase()).filter(Boolean);
  const exact = choices.filter(row => names(row).includes(query));
  const found = exact.length ? exact : choices.filter(row => names(row).some(name => name.includes(query)));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new Error(`“${on}”有多个匹配：${found.slice(0, 5).map(lineFor).join("；")}`);
  const chars = new Set(query);
  const closest = suggest && query.length <= 40 ? choices.flatMap(row => {
    const score = Math.max(...names(row).map(name => {
      const common = [...chars].filter(char => name.includes(char)).length;
      return common >= 2 ? common / Math.max(query.length, name.length) : 0;
    }));
    return score >= 0.45 ? [{ row, score }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 5).map(({ row }) => lineFor(row).slice(0, 80)) : [];
  throw new Error(`找不到控件“${on}”。${closest.length ? `相近控件：${closest.join("；")}` : ""}`);
}

export function readRows(rows: Row[], { find, limit, from }: { find?: string; limit?: number; from?: number } = {}) {
  const terms = find?.toLowerCase().split("|").map(s => s.trim()).filter(Boolean);
  const matches = rows.filter((row, index) => {
    const previous = rows[index - 1];
    if (row.role === "link" && row.path && previous?.role === "link" && previous.path === row.path &&
        previous.text === row.text && previous.status === row.status) return false;
    const line = lineFor(row);
    return !!line && (!terms?.length || terms.some(term => line.toLowerCase().includes(term)));
  });
  const offset = Math.max(0, from ?? 0);
  const max = Math.max(0, limit ?? (terms?.length ? 20 : matches.length));
  return { matches, offset, max, filtered: !!terms?.length };
}

export function formatRead(title: string, rows: Row[], args?: { find?: string; limit?: number; from?: number }): string {
  const { matches, offset, max, filtered } = readRows(rows, args);
  const lines = [title];
  let size = title.length;
  let index = offset;
  for (const row of matches.slice(offset, offset + max)) {
    const line = lineFor(row).slice(0, 3900);
    if (size + line.length + 1 > 3960 && lines.length > 1) break;
    lines.push(line);
    size += line.length + 1;
    index++;
  }
  if (index < matches.length && (!filtered || index < offset + max)) lines.push(`还有 ${matches.length - index} 行，from=${index} 接着读`);
  return lines.join("\n");
}
