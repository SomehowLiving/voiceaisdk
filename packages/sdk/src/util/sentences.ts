/** Titles, a few common abbreviations, and initials such as "J.". "I." is left out because it can end a sentence. */
const ABBREVIATION = /(?:^|[\s("'])(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|vs|e\.g|i\.e|[A-HJ-Z])\.$/;

/**
 * Splits streaming text (for example LLM tokens) into pieces that are worth sending to TTS on their own.
 * A piece ends at a sentence boundary, or at a comma or space once it grows long, so speech can start
 * before the whole reply exists.
 */
export class SentenceChunker {
  #buffer = "";
  #emitted = 0;
  readonly #firstMin: number;
  readonly #softMax: number;

  constructor(options: { firstMinChars?: number; softMaxChars?: number } = {}) {
    this.#firstMin = options.firstMinChars ?? 24;
    this.#softMax = options.softMaxChars ?? 220;
  }

  push(text: string): string[] {
    this.#buffer += text;
    const out: string[] = [];
    for (;;) {
      const cut = this.#findCut();
      if (cut <= 0) break;
      const piece = this.#buffer.slice(0, cut).trim();
      this.#buffer = this.#buffer.slice(cut);
      if (piece) {
        out.push(piece);
        this.#emitted++;
      }
    }
    return out;
  }

  flush(): string | undefined {
    const piece = this.#buffer.trim();
    this.#buffer = "";
    if (!piece) return undefined;
    this.#emitted++;
    return piece;
  }

  #findCut(): number {
    const text = this.#buffer;
    // A sentence end followed by whitespace, except after a title or an initial: "Mr. " spoken on its own
    // leaves an audible gap before the name. The danda of Hindi and its neighbours, and Chinese and Japanese
    // stops, need no whitespace. They wait for the next character instead, which could be a closing quote.
    const sentence = /[.!?…؟۔]["')\]]*\s+|[।॥。！？]["'”’」』）)\]]*(?:\s+|(?=[^\s।॥。！？"'”’」』）)\]]))|\n+/g;
    let match: RegExpExecArray | null;
    while ((match = sentence.exec(text))) {
      const end = match.index + match[0].length;
      // Very short first pieces ("Hi.") are fine to send on their own; they get audio out sooner.
      if (end > 1 && !ABBREVIATION.test(text.slice(0, match.index + 1))) return end;
    }
    // The first piece of a reply may end at a comma, to get audio started.
    if (this.#emitted === 0 && text.length >= this.#firstMin) {
      const from = this.#firstMin - 1;
      const comma = text.slice(from).search(/[,;:—–،]\s|[、，；：]/);
      if (comma >= 0) return from + comma + (/[、，；：]/.test(text[from + comma]) ? 1 : 2);
    }
    if (text.length >= this.#softMax) {
      const window = text.slice(0, this.#softMax);
      const comma = window.lastIndexOf(", ");
      if (comma > this.#softMax / 2) return comma + 2;
      const space = window.lastIndexOf(" ");
      if (space > 0) return space + 1;
      return this.#softMax;
    }
    return -1;
  }
}

/** Chinese and Japanese are written without spaces between words. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff]/;

/** Returns the words of `text` a listener heard when only `fraction` of its audio played. */
export function heardPrefix(text: string, fraction: number): string {
  if (fraction >= 1) return text;
  if (fraction <= 0) return "";
  if (UNSPACED.test(text)) {
    const characters = [...text];
    return characters.slice(0, Math.floor(characters.length * fraction)).join("").trim();
  }
  const words = text.split(/\s+/).filter(Boolean);
  const count = Math.floor(words.length * fraction);
  return words.slice(0, count).join(" ");
}
