// A small tokenizer that reproduces the reference site's Shiki theme.
import type { Lang } from "@/lib/docs/blocks";

export type TokenKind = "kw" | "punct" | "ident" | "str" | "num" | "comment" | "plain";
export type Token = { kind: TokenKind; text: string };

export const TOKEN_COLORS: Record<TokenKind, string> = {
  kw: "#D8A35C",
  punct: "#8D8E93",
  ident: "#ECEBE8",
  str: "#C9B58A",
  num: "#808289",
  comment: "#808289",
  plain: "#ECEBE8",
};

const KEYWORDS = new Set([
  "import",
  "from",
  "export",
  "default",
  "const",
  "let",
  "var",
  "await",
  "using",
  "async",
  "function",
  "return",
  "new",
  "for",
  "of",
  "in",
  "if",
  "else",
  "throw",
  "try",
  "catch",
  "finally",
  "type",
  "interface",
  "as",
  "typeof",
  "instanceof",
  "class",
  "extends",
  "while",
  "break",
  "continue",
  "switch",
  "case",
  "satisfies",
]);
const LITERALS = new Set(["true", "false", "null", "undefined", "this"]);

function tokenizeTs(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (kind: TokenKind, text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind !== "kw") last.text += text;
    else out.push({ kind, text });
  };
  // Template literals can nest `${}` expressions; track the brace depth for each one.
  const templateStack: number[] = [];
  let braceDepth = 0;

  const readTemplate = () => {
    // Reads template text starting after a backtick or after a closing `}` of an expression.
    let text = "";
    while (i < src.length) {
      const ch = src[i];
      if (ch === "\\") {
        text += src.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (ch === "`") {
        text += ch;
        i++;
        push("str", text);
        return;
      }
      if (ch === "$" && src[i + 1] === "{") {
        push("str", text);
        push("punct", "${");
        i += 2;
        templateStack.push(braceDepth);
        braceDepth++;
        return;
      }
      text += ch;
      i++;
    }
    push("str", text);
  };

  while (i < src.length) {
    const ch = src[i];
    const rest = src.slice(i);
    if (ch === "/" && src[i + 1] === "/") {
      const end = src.indexOf("\n", i);
      const text = end === -1 ? rest : src.slice(i, end);
      push("comment", text);
      i += text.length;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      const text = end === -1 ? rest : src.slice(i, end + 2);
      push("comment", text);
      i += text.length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== ch && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      push("str", src.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (ch === "`") {
      i++;
      push("str", "`");
      readTemplate();
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      push("punct", ch);
      i++;
      continue;
    }
    if (ch === "}") {
      braceDepth--;
      if (templateStack.length && templateStack[templateStack.length - 1] === braceDepth) {
        templateStack.pop();
        push("punct", "}");
        i++;
        readTemplate();
        continue;
      }
      push("punct", ch);
      i++;
      continue;
    }
    if (rest.startsWith("=>")) {
      out.push({ kind: "kw", text: "=>" });
      i += 2;
      continue;
    }
    const num = /^(?:0x[\da-f]+|\d[\d_]*(?:\.\d+)?)/i.exec(rest);
    if (num) {
      push("num", num[0]);
      i += num[0].length;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(rest);
    if (word) {
      const w = word[0];
      if (w === "await" && /^await\s+using\b/.test(rest)) {
        const m = /^await\s+using/.exec(rest)!;
        out.push({ kind: "kw", text: m[0] });
        i += m[0].length;
        continue;
      }
      if (KEYWORDS.has(w)) out.push({ kind: "kw", text: w });
      else if (LITERALS.has(w)) push("num", w);
      else push("ident", w);
      i += w.length;
      continue;
    }
    if (/\s/.test(ch)) {
      // Whitespace takes the colour of the token it follows, which keeps the DOM small.
      const ws = /^\s+/.exec(rest)![0];
      const last = out[out.length - 1];
      if (last && last.kind !== "kw") last.text += ws;
      else out.push({ kind: "plain", text: ws });
      i += ws.length;
      continue;
    }
    push("punct", ch);
    i++;
  }
  return out;
}

function tokenizeBash(src: string): Token[] {
  const out: Token[] = [];
  for (const [n, line] of src.split("\n").entries()) {
    if (n > 0) out.push({ kind: "plain", text: "\n" });
    const trimmed = line.trimStart();
    if (trimmed.startsWith("#")) {
      out.push({ kind: "comment", text: line });
      continue;
    }
    const m = /^(\s*)([^\s=]+=\S*|\S+)(.*)$/.exec(line);
    if (!m) {
      out.push({ kind: "plain", text: line });
      continue;
    }
    const [, lead, first, rest] = m;
    if (lead) out.push({ kind: "plain", text: lead });
    if (first.includes("=")) {
      const [key, ...value] = first.split("=");
      out.push({ kind: "ident", text: key }, { kind: "punct", text: "=" }, { kind: "str", text: value.join("=") });
    } else {
      out.push({ kind: "ident", text: first });
    }
    if (rest) {
      const comment = rest.indexOf(" #");
      if (comment >= 0) {
        out.push({ kind: "str", text: rest.slice(0, comment) }, { kind: "comment", text: rest.slice(comment) });
      } else {
        out.push({ kind: "str", text: rest });
      }
    }
  }
  return out;
}

function tokenizeJson(src: string): Token[] {
  const out: Token[] = [];
  const re = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?|true|false|null)|([{}[\],:])|(\s+)|(.)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m[1]) {
      out.push({ kind: m[2] ? "ident" : "str", text: m[1] });
      if (m[2]) out.push({ kind: "punct", text: m[2] });
    } else if (m[3]) out.push({ kind: "num", text: m[3] });
    else if (m[4]) out.push({ kind: "punct", text: m[4] });
    else out.push({ kind: "plain", text: m[0] });
  }
  return out;
}

export function tokenize(lang: Lang, src: string): Token[][] {
  const tokens =
    lang === "ts" || lang === "tsx"
      ? tokenizeTs(src)
      : lang === "bash"
        ? tokenizeBash(src)
        : lang === "json"
          ? tokenizeJson(src)
          : [{ kind: "plain" as const, text: src }];
  // Split into lines so each renders as its own `.line` span, like Shiki.
  const lines: Token[][] = [[]];
  for (const token of tokens) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ kind: token.kind, text: part });
    });
  }
  return lines;
}

export const LANG_LABEL: Record<Lang, string> = {
  ts: "TypeScript",
  tsx: "TSX",
  bash: "Bash",
  json: "JSON",
  text: "Text",
};
