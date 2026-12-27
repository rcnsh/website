const TERMS = [
  "anal", "anus", "arse", "ass", "bastard", "bitch", "bollock", "boner",
  "bullshit", "chink", "clit", "cock", "coon", "cum", "cunt", "dick", "dildo",
  "dumbass", "dyke", "fag", "faggot", "fuck", "goatse", "jizz", "kike",
  "motherfuck", "nigga", "nigger", "paki", "penis", "piss", "prick", "pussy",
  "rape", "retard", "shit", "slut", "spastic", "spic", "twat", "vagina",
  "wank", "whore",
];

const SUFFIX = /^(s|es|ed|d|er|ers|ing|y|ies|in|head|heads)?$/;

const EXCEPTIONS = new Set([
  "spices", "spiced", "spicing", "spicy", "cumin",
  "cocked", "cocker", "cockers",
]);

const LEETSPEAK: Record<string, string> = {
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b",
  "@": "a", $: "s", "!": "i", "|": "i", "+": "t",
};

const PLAIN_NUMBER = /^[\p{N}!|+]+s?$/iu;

function canonicalise(word: string): string {
  return word
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split("")
    .map((char) => LEETSPEAK[char] ?? char)
    .join("")
    .replace(/[^a-z]/g, "")
    .replace(/(.)\1{2,}/g, "$1");
}

function isTerm(word: string): boolean {
  if (EXCEPTIONS.has(word)) return false;

  return TERMS.some((term) => {
    if (word.startsWith(term)) {
      const rest = word.slice(term.length);
      if (SUFFIX.test(rest)) return true;

      if (rest.startsWith(term.at(-1)!) && SUFFIX.test(rest.slice(1))) {
        return true;
      }
    }

    return term.endsWith("e") && word === `${term.slice(0, -1)}ing`;
  });
}

type Token = { text: string; number: boolean };

function padded(tokens: Token[]): string[] {
  const runs: Token[][] = [[]];
  for (const token of tokens) {
    if (token.text.length === 1) runs.at(-1)!.push(token);
    else runs.push([]);
  }
  return runs
    .filter((run) => !run.every(({ number }) => number))
    .map((run) => run.map(({ text }) => text).join(""));
}

function hasTerm(words: string[]): boolean {
  const tokens = words
    .map((word) => ({ text: canonicalise(word), number: PLAIN_NUMBER.test(word) }))
    .filter(({ text }) => text);

  if (tokens.some(({ text, number }) => !number && isTerm(text))) return true;

  return padded(tokens).some((run) => TERMS.some((term) => run.includes(term)));
}

const READINGS = [
  /[^\p{L}\p{N}@$!|+]+/u,
  /[!|+]*(?:[^\p{L}\p{N}@$!|+]+|$)/u,
  /[^\p{L}\p{N}]+/u,
];

export function containsProfanity(message: string): boolean {
  return READINGS.some((separator) => hasTerm(message.split(separator)));
}
