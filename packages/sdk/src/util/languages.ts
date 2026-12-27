/**
 * Tells which of a call's languages a text is in. Speech-to-text writes Hindi in Devanagari and English in Latin
 * letters, also within one sentence, so the script decides. What the provider detected only decides between
 * languages that share a script: on short turns it is often wrong.
 */

const SCRIPTS: [RegExp, string[]][] = [
  [/\p{Script=Devanagari}/u, ["hi", "mr", "ne", "sa", "mai", "doi", "kok", "brx"]],
  [/\p{Script=Bengali}/u, ["bn", "as"]],
  [/\p{Script=Gurmukhi}/u, ["pa"]],
  [/\p{Script=Gujarati}/u, ["gu"]],
  [/\p{Script=Oriya}/u, ["or"]],
  [/\p{Script=Tamil}/u, ["ta"]],
  [/\p{Script=Telugu}/u, ["te"]],
  [/\p{Script=Kannada}/u, ["kn"]],
  [/\p{Script=Malayalam}/u, ["ml"]],
  [/\p{Script=Sinhala}/u, ["si"]],
  [/\p{Script=Arabic}/u, ["ar", "ur", "fa", "ps", "sd", "ks"]],
  [/\p{Script=Hebrew}/u, ["he"]],
  [/\p{Script=Cyrillic}/u, ["ru", "uk", "bg", "sr", "mk", "be", "kk"]],
  [/\p{Script=Greek}/u, ["el"]],
  [/\p{Script=Georgian}/u, ["ka"]],
  [/\p{Script=Armenian}/u, ["hy"]],
  [/\p{Script=Thai}/u, ["th"]],
  [/\p{Script=Hangul}/u, ["ko"]],
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, ["ja"]],
  [/\p{Script=Han}/u, ["zh", "yue", "ja"]],
];
const LATIN = /\p{Script=Latin}/u;
/** Written without spaces, so a word is a few characters. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/gu;
/** In a mixed sentence like "order cancel कर दो", even a few words show which language holds it together. */
const ENOUGH = 0.25;

/** `"hi-IN"`, `"hin"` and `"HI"` are all `"hi"`. */
export function languageCode(language: string): string {
  let code = language;
  try {
    code = Intl.getCanonicalLocales(language.replace(/_/g, "-"))[0] ?? language;
  } catch {
    // Not a code that Intl knows.
  }
  const base = code.toLowerCase().split(/[-_]/)[0];
  // Odia is `or`, but Sarvam says `od`.
  return base === "od" ? "or" : base;
}

/** The entry of `languages` that means the same as `language`. */
export function pickLanguage(languages: readonly string[], language: string | undefined): string | undefined {
  if (!language) return undefined;
  const code = languageCode(language);
  return languages.find((known) => languageCode(known) === code);
}

/** The code for the English name of a language, such as `"Hindi"`, when it is one of `languages`. */
export function languageNamed(languages: readonly string[], name: string | undefined): string | undefined {
  return name === undefined ? undefined : languages.find((code) => languageName(languageCode(code)).toLowerCase() === name.toLowerCase());
}

export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function isLatin(language: string): boolean {
  const code = languageCode(language);
  return !SCRIPTS.some(([, known]) => known.includes(code));
}

/** Which of `languages` a text is in, or `undefined` when it cannot be any of them, or could be several. */
export function languageOf(text: string, languages: readonly string[], { hint, current }: { hint?: string; current?: string } = {}): string | undefined {
  const count = (pattern: RegExp) =>
    text.split(/\s+/).reduce((n, word) => {
      if (!pattern.test(word)) return n;
      return n + Math.max(1, (word.match(UNSPACED)?.length ?? 0) / 2);
    }, 0);
  const latin = count(LATIN);
  const scripts = SCRIPTS.map(([pattern, known]) => ({ words: count(pattern), known })).filter(({ words }) => words);
  const total = latin + scripts.reduce((n, { words }) => n + words, 0);
  if (!total) return undefined;

  const choose = (fits: (language: string) => boolean): string | undefined => {
    const able = languages.filter(fits);
    if (able.length < 2) return able[0];
    return pickLanguage(able, hint) ?? pickLanguage(able, current);
  };
  // Kana makes Chinese characters Japanese.
  if (scripts.some(({ known }) => known[0] === "ja") && pickLanguage(languages, "ja")) return pickLanguage(languages, "ja");
  for (const { words, known } of scripts.sort((a, b) => b.words - a.words)) {
    if (words < total * ENOUGH) break;
    const found = choose((language) => known.includes(languageCode(language)));
    if (found) return found;
  }
  return latin >= total * (1 - ENOUGH) ? choose(isLatin) : undefined;
}
