# 0211. Language dots use a hand-tuned palette held to 3:1 contrast

The repos list marks each repo's language with a coloured dot. `COLOURS` in `src/lib/languages.ts` is tuned by hand, loosely after GitHub Linguist's colours, and every colour clears the 3:1 non-text contrast minimum against `--color-surface`. Languages not in the table get `NEUTRAL_DOT`, because a guessed colour would mislead.
