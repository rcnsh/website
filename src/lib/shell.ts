import { parse, type ParseEntry } from "shell-quote";

type VFile = {
  type: "file";
  name: string;
  content: string;
  href?: string;
};

export type VDir = {
  type: "dir";
  name: string;
  children: VNode[];
  href?: string;
};

export type VNode = VFile | VDir;

export const dir = (name: string, children: VNode[], href?: string): VDir => ({
  type: "dir",
  name,
  children,
  href,
});

export const file = (name: string, content: string, href?: string): VFile => ({
  type: "file",
  name,
  content,
  href,
});

const sizeOf = (node: VNode): number =>
  node.type === "file"
    ? new TextEncoder().encode(node.content).length
    : node.children.reduce((total, child) => total + sizeOf(child), 0);

export function resolvePath(cwd: string, target: string): string {
  const segments = (target.startsWith("/") ? target : `${cwd}/${target}`).split(
    "/",
  );
  const out: string[] = [];

  for (const segment of segments) {
    if (!segment || segment === ".") continue;
    if (segment === "..") out.pop();
    else out.push(segment);
  }

  return `/${out.join("/")}`;
}

function lookup(root: VDir, path: string): VNode | null {
  let node: VNode = root;

  for (const segment of path.split("/").filter(Boolean)) {
    if (node.type !== "dir") return null;
    const next: VNode | undefined = node.children.find(
      (child) => child.name === segment,
    );
    if (!next) return null;
    node = next;
  }

  return node;
}

export type ShellState = {
  root: VDir;
  cwd: string;
  history: string[];
};

type RunResult = {
  output: string[];
  failed: boolean;
  cwd: string;
  cleared: boolean;
  navigate?: string;
};

type Context = {
  state: ShellState;
  cwd: string;
  stdin: string[];
  setCwd: (path: string) => void;
  navigate: (href: string) => void;
  clear: () => void;
};

type Command = {
  usage: string;
  summary: string;
  run: (args: string[], ctx: Context) => string[];
};

class ShellError extends Error {}

function fail(message: string): never {
  throw new ShellError(message);
}

function parseArgs(command: string, args: string[], allowed = "", valued = "") {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const operands: string[] = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--") {
      operands.push(...args.slice(i + 1));
      break;
    }

    if (!arg.startsWith("-") || arg === "-") {
      operands.push(arg);
      continue;
    }

    if (arg.startsWith("--")) fail(`${command}: unrecognized option '${arg}'`);

    for (let j = 1; j < arg.length; j += 1) {
      const char = arg[j];
      if (valued.includes(char)) {
        const value = arg.slice(j + 1) || args[i + 1];
        if (value === undefined) {
          fail(`${command}: option requires an argument -- '${char}'`);
        }
        if (j + 1 === arg.length) i += 1;
        values.set(char, value);
        break;
      }
      if (!allowed.includes(char)) fail(`${command}: invalid option -- '${char}'`);
      flags.add(char);
    }
  }

  return { flags, values, operands };
}

function parseCount(command: string, args: string[]) {
  const { values, operands } = parseArgs(
    command,
    args.map((arg, i) => (i === 0 ? arg.replace(/^-(?=\d+$)/, "-n") : arg)),
    "",
    "n",
  );
  const count = values.get("n") ?? "10";
  if (!/^\d+$/.test(count)) fail(`${command}: invalid number of lines: '${count}'`);
  return { count: Number(count), operands };
}

const nodeAt = (ctx: Context, target: string, command: string): VNode => {
  const path = resolvePath(ctx.cwd, target);
  const node = lookup(ctx.state.root, path);
  if (!node) fail(`${command}: ${target}: No such file or directory`);
  return node;
};

function inputLines(
  operands: string[],
  ctx: Context,
  command: string,
): string[] {
  if (operands.length === 0) return ctx.stdin;

  return operands.flatMap((target) => {
    const node = nodeAt(ctx, target, command);
    if (node.type === "dir") fail(`${command}: ${target}: Is a directory`);
    return node.content.split("\n");
  });
}

const environment = (cwd: string) =>
  new Map([
    ["USER", "guest"],
    ["HOME", "/"],
    ["SHELL", "/bin/sh"],
    ["HOSTNAME", "rcn.sh"],
    ["PWD", cwd],
  ]);

const hidden = (node: VNode) => node.name.startsWith(".");

function list(args: string[], ctx: Context, command: string): string[] {
  const { flags, operands } = parseArgs(command, args, "la");

  const format = (entries: VNode[]) => {
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const width = Math.max(
      ...entries.map((entry) => String(sizeOf(entry)).length),
      1,
    );

    return entries.map((entry) => {
      const name = entry.type === "dir" ? `${entry.name}/` : entry.name;
      if (!flags.has("l")) return name;
      const mode = entry.type === "dir" ? "drwxr-xr-x" : "-rw-r--r--";
      return `${mode} ${String(sizeOf(entry)).padStart(width)} ${name}`;
    });
  };

  const files: VNode[] = [];
  const dirs: { target: string; children: VNode[] }[] = [];
  for (const target of operands.length > 0 ? operands : ["."]) {
    const node = nodeAt(ctx, target, command);
    if (node.type === "dir") dirs.push({ target, children: node.children });
    else files.push({ ...node, name: target });
  }
  dirs.sort((a, b) => a.target.localeCompare(b.target));

  const blocks = files.length > 0 ? [format(files)] : [];
  for (const { target, children } of dirs) {
    const lines = format(
      children.filter((child) => flags.has("a") || !hidden(child)),
    );
    blocks.push(operands.length > 1 ? [`${target}:`, ...lines] : lines);
  }

  return blocks.flatMap((block, i) => (i === 0 ? block : ["", ...block]));
}

const commandNamed = (name: string): Command | undefined =>
  Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;

export const COMMANDS: Record<string, Command> = {
  ls: {
    usage: "ls [-l] [-a] [path...]",
    summary: "list directory contents",
    run: (args, ctx) => list(args, ctx, "ls"),
  },

  sl: {
    usage: "sl [-l] [-a] [path...]",
    summary: "list directory contents backwards",
    run: (args, ctx) =>
      list(args, ctx, "sl").map((line) => Array.from(line).reverse().join("")),
  },

  cd: {
    usage: "cd [path]",
    summary: "change the working directory",
    run: (args, ctx) => {
      const { operands } = parseArgs("cd", args);
      const target = operands[0] ?? "/";
      const path = resolvePath(ctx.cwd, target);
      const node = lookup(ctx.state.root, path);

      if (!node) fail(`cd: ${target}: No such file or directory`);
      if (node.type !== "dir") fail(`cd: ${target}: Not a directory`);

      ctx.setCwd(path);
      return [];
    },
  },

  pwd: {
    usage: "pwd",
    summary: "print the working directory",
    run: (args, ctx) => {
      parseArgs("pwd", args);
      return [ctx.cwd];
    },
  },

  cat: {
    usage: "cat [file...]",
    summary: "concatenate files to standard output",
    run: (args, ctx) => inputLines(parseArgs("cat", args).operands, ctx, "cat"),
  },

  echo: {
    usage: "echo [text...]",
    summary: "write arguments to standard output",
    run: (args) => [args.join(" ")],
  },

  head: {
    usage: "head [-n count] [file...]",
    summary: "output the first part of a file",
    run: (args, ctx) => {
      const { count, operands } = parseCount("head", args);
      return inputLines(operands, ctx, "head").slice(0, count);
    },
  },

  tail: {
    usage: "tail [-n count] [file...]",
    summary: "output the last part of a file",
    run: (args, ctx) => {
      const { count, operands } = parseCount("tail", args);
      const lines = inputLines(operands, ctx, "tail");
      return lines.slice(Math.max(lines.length - count, 0));
    },
  },

  wc: {
    usage: "wc [-l] [-w] [-c] [file...]",
    summary: "count lines, words and bytes",
    run: (args, ctx) => {
      const { flags, operands } = parseArgs("wc", args, "lwc");
      const lines = inputLines(operands, ctx, "wc");
      const text = lines.join("\n");

      const counts = {
        l: lines.length,
        w: text.split(/\s+/).filter(Boolean).length,
        c: new TextEncoder().encode(text).length,
      };

      const wanted = (["l", "w", "c"] as const).filter((key) =>
        flags.size === 0 ? true : flags.has(key),
      );

      return [wanted.map((key) => String(counts[key]).padStart(7)).join("")];
    },
  },

  grep: {
    usage: "grep [-i] [-v] [-n] pattern [file...]",
    summary: "search for a pattern",
    run: (args, ctx) => {
      const { flags, operands } = parseArgs("grep", args, "ivn");
      const pattern = operands[0];
      if (pattern === undefined) fail("usage: grep [-ivn] pattern [file...]");

      const lines = inputLines(operands.slice(1), ctx, "grep");

      let regex: RegExp;
      try {
        regex = new RegExp(pattern, flags.has("i") ? "i" : "");
      } catch {
        return fail(`grep: ${pattern}: invalid regular expression`);
      }

      return lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => regex.test(line) !== flags.has("v"))
        .map(({ line, index }) =>
          flags.has("n") ? `${index + 1}:${line}` : line,
        );
    },
  },

  find: {
    usage: "find [path] [-name pattern]",
    summary: "walk a directory tree",
    run: (args, ctx) => {
      const nameIndex = args.indexOf("-name");
      const pattern = nameIndex === -1 ? null : args[nameIndex + 1];
      if (pattern === undefined) fail("find: missing argument to `-name'");

      const rest = nameIndex === -1 ? args : args.toSpliced(nameIndex, 2);
      const unknown = rest.find((arg) => arg.startsWith("-"));
      if (unknown) fail(`find: unknown predicate \`${unknown}'`);
      const target = rest[0] ?? ".";

      const start = resolvePath(ctx.cwd, target);
      const node = nodeAt(ctx, target, "find");

      const matcher = pattern
        ? new RegExp(
            `^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`,
          )
        : null;

      const out: string[] = [];
      const walk = (current: VNode, path: string) => {
        if (!matcher || matcher.test(current.name)) out.push(path);
        if (current.type === "dir") {
          for (const child of current.children) {
            walk(child, path === "/" ? `/${child.name}` : `${path}/${child.name}`);
          }
        }
      };

      walk(node, start);
      return out;
    },
  },

  tree: {
    usage: "tree [-a] [path]",
    summary: "list contents as a tree",
    run: (args, ctx) => {
      const { flags, operands } = parseArgs("tree", args, "a");
      const target = operands[0] ?? ".";
      const node = nodeAt(ctx, target, "tree");

      const out: string[] = [target === "." ? ctx.cwd : target];
      let dirs = 0;
      let files = 0;

      const walk = (current: VNode, prefix: string) => {
        if (current.type !== "dir") return;
        const children = current.children.filter(
          (child) => flags.has("a") || !hidden(child),
        );
        children.forEach((child, index) => {
          const last = index === children.length - 1;
          out.push(
            `${prefix}${last ? "└── " : "├── "}${child.name}${child.type === "dir" ? "/" : ""}`,
          );
          if (child.type === "dir") {
            dirs += 1;
            walk(child, `${prefix}${last ? "    " : "│   "}`);
          } else {
            files += 1;
          }
        });
      };

      walk(node, "");
      out.push("", `${dirs} directories, ${files} files`);
      return out;
    },
  },

  file: {
    usage: "file [path...]",
    summary: "describe file type",
    run: (args, ctx) => {
      const { operands } = parseArgs("file", args);
      if (operands.length === 0) fail("usage: file [path...]");

      return operands.map((target) => {
        const node = nodeAt(ctx, target, "file");
        if (node.type === "dir") return `${target}: directory`;
        const text = node.content;
        return `${target}: ASCII text${text.endsWith("\n") ? "" : ", with no newline at end of file"}`;
      });
    },
  },

  du: {
    usage: "du [-s] [path]",
    summary: "estimate file space usage",
    run: (args, ctx) => {
      const { flags, operands } = parseArgs("du", args, "s");
      const target = operands[0] ?? ".";
      const node = nodeAt(ctx, target, "du");

      const out: string[] = [];
      const walk = (current: VNode, path: string) => {
        if (current.type === "dir" && !flags.has("s")) {
          for (const child of current.children) {
            walk(child, path === "/" ? `/${child.name}` : `${path}/${child.name}`);
          }
        }
        out.push(`${String(sizeOf(current)).padStart(7)} ${path}`);
      };

      walk(node, target === "." ? ctx.cwd : target);
      return out;
    },
  },

  df: {
    usage: "df",
    summary: "report filesystem usage",
    run: (args, ctx) => {
      parseArgs("df", args);
      const used = sizeOf(ctx.state.root);
      return [
        "Filesystem      1K-blocks   Used Available Use% Mounted on",
        `rcn.sh              ${String(Math.ceil(used / 1024) + 64).padStart(6)} ${String(Math.ceil(used / 1024)).padStart(6)} ${"64".padStart(9)}  ${String(Math.round((used / (used + 65536)) * 100)).padStart(3)}% /`,
      ];
    },
  },

  whoami: {
    usage: "whoami",
    summary: "print the effective user",
    run: (args) => {
      parseArgs("whoami", args);
      return ["guest"];
    },
  },

  hostname: {
    usage: "hostname",
    summary: "print the hostname",
    run: (args) => {
      parseArgs("hostname", args);
      return ["rcn.sh"];
    },
  },

  uname: {
    usage: "uname [-a]",
    summary: "print system information",
    run: (args) => {
      const { flags } = parseArgs("uname", args, "a");
      return flags.has("a")
        ? ["Workers rcn.sh 1.0.0 v8 workerd x86_64 Cloudflare"]
        : ["Workers"];
    },
  },

  date: {
    usage: "date",
    summary: "print the current date and time",
    run: (args) => {
      parseArgs("date", args);
      return [new Date().toString()];
    },
  },

  env: {
    usage: "env",
    summary: "print the environment",
    run: (args, ctx) => {
      parseArgs("env", args);
      return Array.from(environment(ctx.cwd), ([name, value]) => `${name}=${value}`);
    },
  },

  which: {
    usage: "which name...",
    summary: "locate a command",
    run: (args) => {
      const { operands } = parseArgs("which", args);
      if (operands.length === 0) fail("usage: which name...");
      return operands.map((name) =>
        commandNamed(name) ? `/bin/${name}` : `which: no ${name} in (/bin)`,
      );
    },
  },

  history: {
    usage: "history",
    summary: "show command history",
    run: (args, ctx) => {
      parseArgs("history", args);
      return ctx.state.history.map(
        (entry, index) => `${String(index + 1).padStart(4)}  ${entry}`,
      );
    },
  },

  man: {
    usage: "man command",
    summary: "show a command's manual",
    run: (args) => {
      const { operands } = parseArgs("man", args);
      const name = operands[0];
      if (!name) fail("What manual page do you want?");

      const command = commandNamed(name);
      if (!command) fail(`No manual entry for ${name}`);

      return [
        "NAME",
        `    ${name} — ${command.summary}`,
        "",
        "SYNOPSIS",
        `    ${command.usage}`,
      ];
    },
  },

  help: {
    usage: "help",
    summary: "list available commands",
    run: (args) => {
      parseArgs("help", args);
      const names = Object.keys(COMMANDS).sort();
      const width = Math.max(...names.map((name) => name.length));
      return [
        "Real commands, mostly. `man <name>` for one of them.",
        "",
        ...names.map((name) => `  ${name.padEnd(width)}  ${COMMANDS[name].summary}`),
        "",
        "Pipes work: ls /blog | grep astro | wc -l",
      ];
    },
  },

  clear: {
    usage: "clear",
    summary: "clear the screen",
    run: (args, ctx) => {
      parseArgs("clear", args);
      ctx.clear();
      return [];
    },
  },

  "xdg-open": {
    usage: "xdg-open path",
    summary: "open a path in the browser",
    run: (args, ctx) => {
      const { operands } = parseArgs("xdg-open", args);
      const target = operands[0];
      if (!target) fail("usage: xdg-open path");

      const node = nodeAt(ctx, target, "xdg-open");
      const href = node.href;
      if (!href) fail(`xdg-open: ${target}: no application to open it with`);

      ctx.navigate(href);
      return [`Opening ${href}…`];
    },
  },
};

type Completion = {
  line: string;
  cursor: number;
  candidates: string[];
};

function commonPrefix(values: string[]): string {
  let prefix = values[0];
  for (const value of values.slice(1)) {
    while (prefix && !value.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  return prefix;
}

export function complete(
  state: ShellState,
  line: string,
  cursor: number = line.length,
): Completion {
  const unchanged: Completion = { line, cursor, candidates: [] };

  const before = line.slice(0, cursor);
  const after = line.slice(cursor);

  const wordStart =
    Math.max(
      before.lastIndexOf(" "),
      before.lastIndexOf("\t"),
      before.lastIndexOf("|"),
    ) + 1;

  const word = before.slice(wordStart);

  const isCommand = /(^|\|)\s*$/.test(before.slice(0, wordStart));

  let head = "";
  let tails: string[];

  if (isCommand) {
    tails = Object.keys(COMMANDS)
      .filter((name) => name.startsWith(word))
      .sort();
  } else {
    const slash = word.lastIndexOf("/");
    head = slash === -1 ? "" : word.slice(0, slash + 1);
    const prefix = word.slice(head.length);

    const parent = lookup(state.root, resolvePath(state.cwd, head || "."));
    if (parent?.type !== "dir") return unchanged;

    tails = parent.children
      .filter(
        (child) =>
          child.name.startsWith(prefix) &&
          (prefix.startsWith(".") || !hidden(child)),
      )
      .map((child) => (child.type === "dir" ? `${child.name}/` : child.name))
      .sort();
  }

  if (tails.length === 0) return unchanged;

  const typed = word.slice(head.length);
  let insert: string;

  if (tails.length === 1) {
    const only = tails[0];
    insert = only.endsWith("/") ? only : `${only} `;
  } else {
    const shared = commonPrefix(tails);
    if (shared.length <= typed.length) {
      return { line, cursor, candidates: tails };
    }
    insert = shared;
  }

  const replacement = head + insert;
  const start = line.slice(0, wordStart);

  return {
    line: start + replacement + after,
    cursor: wordStart + replacement.length,
    candidates: [],
  };
}

export function run(state: ShellState, line: string): RunResult {
  const trimmed = line.trim();
  if (!trimmed) {
    return { output: [], failed: false, cwd: state.cwd, cleared: false };
  }

  let cwd = state.cwd;
  let cleared = false;
  let navigate: string | undefined;

  const ctxFor = (stdin: string[]): Context => ({
    state,
    cwd,
    stdin,
    setCwd: (path) => {
      cwd = path;
    },
    navigate: (href) => {
      navigate = href;
    },
    clear: () => {
      cleared = true;
    },
  });

  const failure = (message: string): RunResult => ({
    output: [message],
    failed: true,
    cwd,
    cleared: false,
  });

  const variables = environment(cwd);
  let tokens: ParseEntry[];
  try {
    tokens = parse(trimmed, (name) => variables.get(name));
  } catch {
    return failure("sh: syntax error");
  }

  const stages: string[][] = [[]];
  for (const token of tokens) {
    if (typeof token === "string") stages[stages.length - 1].push(token);
    else if ("comment" in token) continue;
    else if (token.op === "glob") stages[stages.length - 1].push(token.pattern);
    else if (token.op === "|") stages.push([]);
    else return failure(`sh: ${token.op}: not supported`);
  }

  if (stages.length === 1 && stages[0].length === 0) {
    return { output: [], failed: false, cwd, cleared: false };
  }

  let stdin: string[] = [];

  for (const stage of stages) {
    const [name, ...args] = stage;
    if (!name) return failure("sh: syntax error");

    const command = commandNamed(name);
    if (!command) return failure(`sh: ${name}: command not found`);

    try {
      stdin = command.run(args, ctxFor(stdin));
    } catch (error) {
      return failure(
        error instanceof ShellError
          ? error.message
          : `sh: ${name}: unexpected failure`,
      );
    }
  }

  return { output: stdin, failed: false, cwd, cleared, navigate };
}
