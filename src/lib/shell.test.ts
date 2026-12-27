import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COMMANDS,
  complete,
  dir,
  file,
  resolvePath,
  run,
  type ShellState,
} from "./shell.ts";

const root = dir("", [
  file(".hidden", "shh"),
  file("about.txt", "hello\nworld\nastro rules"),
  dir(
    "blog",
    [
      file("first.md", "one\ntwo", "/blog/first"),
      file("astro-notes.md", "three"),
    ],
    "/blog",
  ),
]);

const state = (cwd = "/"): ShellState => ({ root, cwd, history: [] });

describe("resolvePath", () => {
  it("resolves relative, absolute, . and ..", () => {
    assert.equal(resolvePath("/blog", "first.md"), "/blog/first.md");
    assert.equal(resolvePath("/blog", "/about.txt"), "/about.txt");
    assert.equal(resolvePath("/blog", ".."), "/");
    assert.equal(resolvePath("/blog", "../about.txt"), "/about.txt");
    assert.equal(resolvePath("/", "../../.."), "/");
  });
});

describe("run", () => {
  it("lists a directory", () => {
    const result = run(state(), "ls");
    assert.deepEqual(result.output, ["about.txt", "blog/"]);
    assert.equal(result.failed, false);
  });

  it("prints nothing for a line that is only a comment", () => {
    const result = run(state(), "# hello");
    assert.deepEqual(result.output, []);
    assert.equal(result.failed, false);
    assert.equal(run(state(), "ls |").failed, true);
  });

  it("hides dot-entries until -a", () => {
    assert.deepEqual(run(state(), "ls -a").output, [
      ".hidden",
      "about.txt",
      "blog/",
    ]);
  });

  it("hides them in tree too, or hiding them in ls would be moot", () => {
    assert.ok(!run(state(), "tree").output.some((l) => l.includes(".hidden")));
    assert.ok(run(state(), "tree -a").output.some((l) => l.includes(".hidden")));
  });

  it("counts a hidden entry only under -a", () => {
    assert.deepEqual(run(state(), "ls | wc -l").output, ["      2"]);
    assert.deepEqual(run(state(), "ls -a | wc -l").output, ["      3"]);
  });

  it("still finds a dot-entry by name, the way find does", () => {
    assert.deepEqual(run(state(), "find / -name .hidden").output, ["/.hidden"]);
  });

  it("lists a dot-entry named outright", () => {
    assert.deepEqual(run(state(), "ls .hidden").output, [".hidden"]);
    assert.deepEqual(run(state(), "sl .hidden").output, ["neddih."]);
  });

  it("lists every path, files first and each directory under its name", () => {
    assert.deepEqual(run(state(), "ls blog about.txt / blog/first.md").output, [
      "about.txt",
      "blog/first.md",
      "",
      "/:",
      "about.txt",
      "blog/",
      "",
      "blog:",
      "astro-notes.md",
      "first.md",
    ]);
  });

  it("reports a missing path after the first", () => {
    for (const command of ["ls", "sl"]) {
      const result = run(state(), `${command} blog nope`);
      assert.equal(result.failed, true);
      assert.deepEqual(result.output, [
        `${command}: nope: No such file or directory`,
      ]);
    }
  });

  it("reverses what ls prints", () => {
    const forward = run(state(), "ls").output;
    const backward = run(state(), "sl").output;

    assert.deepEqual(
      backward,
      forward.map((name) => [...name].reverse().join("")),
    );
    assert.ok(backward.includes("/golb"));
  });

  it("reverses the whole line under sl -l", () => {
    const forward = run(state(), "ls -l").output;
    const backward = run(state(), "sl -l").output;

    assert.deepEqual(
      backward,
      forward.map((line) => [...line].reverse().join("")),
    );
  });

  it("changes directory and reports it", () => {
    const cd = run(state(), "cd blog");
    assert.equal(cd.cwd, "/blog");
    assert.deepEqual(run(state("/blog"), "pwd").output, ["/blog"]);
  });

  it("refuses to cd into a file", () => {
    const result = run(state(), "cd about.txt");
    assert.equal(result.failed, true);
    assert.match(result.output[0], /Not a directory/);
  });

  it("cats a file", () => {
    assert.deepEqual(run(state(), "cat about.txt").output, [
      "hello",
      "world",
      "astro rules",
    ]);
  });

  it("reports a missing file the way coreutils does", () => {
    const result = run(state(), "cat nope.txt");
    assert.equal(result.failed, true);
    assert.match(result.output[0], /No such file or directory/);
  });

  it("honours grep -v and -i", () => {
    assert.deepEqual(run(state(), "cat about.txt | grep -v o").output, []);
    assert.deepEqual(run(state(), "cat about.txt | grep -v hello").output, [
      "world",
      "astro rules",
    ]);
    assert.deepEqual(run(state(), "cat about.txt | grep -i HELLO").output, [
      "hello",
    ]);
  });

  it("takes head -n", () => {
    assert.deepEqual(run(state(), "cat about.txt | head -n 2").output, [
      "hello",
      "world",
    ]);
  });

  it("greps a file named like the pattern", () => {
    const named: ShellState = {
      root: dir("", [file("astro", "astro one\nnone\nastro two")]),
      cwd: "/",
      history: [],
    };
    assert.deepEqual(run(named, "grep astro astro").output, [
      "astro one",
      "astro two",
    ]);
  });

  it("numbers grep matches with -n instead of taking -n's value", () => {
    assert.deepEqual(run(state(), "grep -n astro about.txt").output, [
      "3:astro rules",
    ]);
    assert.deepEqual(run(state(), "cat about.txt | grep -n o").output, [
      "1:hello",
      "2:world",
      "3:astro rules",
    ]);
  });

  it("takes head -n and tail -n with files", () => {
    assert.deepEqual(run(state(), "head -n 1 about.txt").output, ["hello"]);
    assert.deepEqual(run(state(), "tail -n 2 about.txt").output, [
      "world",
      "astro rules",
    ]);
    assert.deepEqual(run(state(), "tail -n 1 about.txt blog/first.md").output, [
      "two",
    ]);
  });

  it("takes a count joined to -n, or given as -N", () => {
    for (const count of ["-n 1", "-n1", "-1"]) {
      assert.deepEqual(run(state(), `head ${count} about.txt`).output, ["hello"]);
      assert.deepEqual(run(state(), `tail ${count} about.txt`).output, [
        "astro rules",
      ]);
    }
  });

  it("prints nothing for a count of 0, and everything for one past the end", () => {
    for (const command of ["head", "tail"]) {
      assert.deepEqual(run(state(), `${command} -n 0 about.txt`).output, []);
      assert.equal(run(state(), `${command} -n 9 about.txt`).output.length, 3);
    }
  });

  it("refuses a count that is missing or not a number", () => {
    for (const command of ["head", "tail"]) {
      for (const [args, message] of [
        ["-n abc about.txt", "invalid number of lines: 'abc'"],
        ["-n -3 about.txt", "invalid number of lines: '-3'"],
        ["-n", "option requires an argument -- 'n'"],
      ]) {
        const result = run(state(), `${command} ${args}`);
        assert.equal(result.failed, true, args);
        assert.deepEqual(result.output, [`${command}: ${message}`]);
      }
    }
  });

  it("refuses a flag it does not implement", () => {
    for (const [line, message] of [
      ["grep -c astro about.txt", "grep: invalid option -- 'c'"],
      ["grep --count astro about.txt", "grep: unrecognized option '--count'"],
      ["cat -n about.txt", "cat: invalid option -- 'n'"],
      ["ls -lR", "ls: invalid option -- 'R'"],
      ["ls --help", "ls: unrecognized option '--help'"],
      ["wc -z about.txt", "wc: invalid option -- 'z'"],
      ["head -c 3 about.txt", "head: invalid option -- 'c'"],
      ["find . -type f", "find: unknown predicate `-type'"],
      ["find . -name", "find: missing argument to `-name'"],
    ]) {
      const result = run(state(), line);
      assert.equal(result.failed, true, line);
      assert.deepEqual(result.output, [message]);
    }
  });

  it("refuses any flag on every command but echo", () => {
    for (const name of Object.keys(COMMANDS).filter((name) => name !== "echo")) {
      const result = run(state(), `${name} -Z`);
      assert.equal(result.failed, true, name);
      assert.equal(result.cleared, false, name);
      assert.match(result.output[0], /invalid option -- 'Z'|unknown predicate/);
    }
  });

  it("takes what follows -- as an operand", () => {
    assert.deepEqual(run(state(), "echo -x | grep -- -x").output, ["-x"]);
  });

  it("respects quoting", () => {
    assert.deepEqual(run(state(), 'echo "one   two"').output, ["one   two"]);
  });

  it("finds by glob", () => {
    const result = run(state(), "find / -name *.md");
    assert.deepEqual(result.output.sort(), [
      "/blog/astro-notes.md",
      "/blog/first.md",
    ]);
  });

  it("finds under a path given without -name", () => {
    for (const path of ["blog", "/blog"]) {
      assert.deepEqual(run(state(), `find ${path}`).output, [
        "/blog",
        "/blog/first.md",
        "/blog/astro-notes.md",
      ]);
    }
    assert.deepEqual(run(state(), "find nope").output, [
      "find: nope: No such file or directory",
    ]);
  });

  it("expands the variables env lists", () => {
    assert.deepEqual(run(state("/blog"), "env").output, [
      "USER=guest",
      "HOME=/",
      "SHELL=/bin/sh",
      "HOSTNAME=rcn.sh",
      "PWD=/blog",
    ]);
    assert.deepEqual(
      run(state("/blog"), `echo "$USER" $HOME $SHELL \${HOSTNAME} $PWD`).output,
      ["guest / /bin/sh rcn.sh /blog"],
    );
    assert.deepEqual(run(state(), "echo a$constructor '$HOME'").output, [
      "a $HOME",
    ]);
  });

  it("does not take Object.prototype's members for commands", () => {
    for (const name of ["constructor", "toString", "__proto__"]) {
      assert.deepEqual(run(state(), name).output, [
        `sh: ${name}: command not found`,
      ]);
      assert.deepEqual(run(state(), `which ${name}`).output, [
        `which: no ${name} in (/bin)`,
      ]);
      assert.deepEqual(run(state(), `man ${name}`).output, [
        `No manual entry for ${name}`,
      ]);
    }
  });

  it("reports an unknown command", () => {
    const name = "frobnicate";
    assert.ok(!Object.hasOwn(COMMANDS, name), `${name} is a real command now — rename it`);

    const result = run(state(), name);
    assert.equal(result.failed, true);
    assert.deepEqual(result.output, [`sh: ${name}: command not found`]);
  });

  it("rejects unsupported operators rather than ignoring them", () => {
    const result = run(state(), "ls > out.txt");
    assert.equal(result.failed, true);
    assert.match(result.output[0], /not supported/);
  });

  it("opens a file that maps to a page", () => {
    const result = run(state(), "xdg-open blog/first.md");
    assert.equal(result.navigate, "/blog/first");
  });

  it("refuses to open a file with no page behind it", () => {
    const result = run(state(), "xdg-open blog/astro-notes.md");
    assert.equal(result.failed, true);
    assert.equal(result.navigate, undefined);
  });

  it("signals clear without printing anything", () => {
    const result = run(state(), "clear");
    assert.equal(result.cleared, true);
    assert.deepEqual(result.output, []);
  });

  it("does nothing for an empty line", () => {
    const result = run(state(), "   ");
    assert.deepEqual(result.output, []);
    assert.equal(result.failed, false);
  });
});

describe("complete", () => {
  const tab = (line: string, cwd = "/", cursor?: number) =>
    complete(state(cwd), line, cursor);

  it("completes a unique command and ends the word", () => {
    const result = tab("hel");
    assert.equal(result.line, "help ");
    assert.equal(result.cursor, 5);
    assert.deepEqual(result.candidates, []);
  });

  it("collapses several commands to their common prefix", () => {
    const result = tab("h");
    assert.equal(result.line, "h");
    assert.ok(result.candidates.includes("head"));
    assert.ok(result.candidates.includes("help"));
  });

  it("completes a directory with a slash and no space", () => {
    assert.equal(tab("cd bl").line, "cd blog/");
  });

  it("completes inside a directory prefix", () => {
    assert.equal(tab("cat blog/fir").line, "cat blog/first.md ");
  });

  it("lists matches when the common prefix adds nothing", () => {
    const result = tab("cat blog/");
    assert.deepEqual(result.candidates.sort(), ["astro-notes.md", "first.md"]);
    assert.equal(result.line, "cat blog/");
  });

  it("completes a command after a pipe", () => {
    assert.equal(tab("ls | gre").line, "ls | grep ");
  });

  it("respects the working directory", () => {
    assert.equal(tab("cat fir", "/blog").line, "cat first.md ");
  });

  it("completes the word under the caret, not the end of the line", () => {
    const line = "cat abo | wc -l";
    const result = tab(line, "/", 7);
    assert.equal(result.line, "cat about.txt  | wc -l");
    assert.equal(result.cursor, 14);
  });

  it("offers a dot-entry only once the dot is typed", () => {
    assert.ok(!tab("cat ").candidates.includes(".hidden"));
    assert.equal(tab("cat .hid").line, "cat .hidden ");
  });

  it("leaves the line alone when nothing matches", () => {
    assert.equal(tab("cat zzz").line, "cat zzz");
    assert.equal(tab("zzz").line, "zzz");
  });

  it("does not fall over on a path that is not a directory", () => {
    assert.equal(tab("cat about.txt/no").line, "cat about.txt/no");
  });
});
