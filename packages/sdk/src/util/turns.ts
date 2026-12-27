/**
 * Decides what words mean for turn-taking: whether a caller who talks over the agent wants the floor, and
 * whether a caller who stopped talking was finished.
 *
 * Everything here works on words, because sound alone cannot tell "okay" from "stop". Punctuation is mostly
 * ignored: some providers end every transcript with a full stop, even "My order number is."
 */

interface Token {
  /** Lower case, with spelling variants folded together. */
  word: string;
  /** Where it starts in the original text. */
  at: number;
}

/** Chinese and Japanese are written without spaces, so each character counts as a word. */
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff]/;
/** Speech-to-text writes the nasal in "haan" as either of two marks, in every Indian script. */
const CANDRABINDU = /[\u0901\u0981\u0a01\u0a81\u0b01\u0c01\u0c81]/g;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu)) {
    const add = (raw: string, at: number) => {
      const word = raw
        .normalize("NFC")
        .toLowerCase()
        .replace(/’/g, "'")
        .replace(CANDRABINDU, (mark) => String.fromCharCode(mark.charCodeAt(0) + 1));
      tokens.push({ word, at });
    };
    if (UNSPACED.test(match[0])) {
      let at = match.index;
      for (const character of match[0]) {
        add(character, at);
        at += character.length;
      }
    } else add(match[0], match.index);
  }
  return tokens;
}

const list = (text: string) => text.trim().split(/\s*\n\s*|\s*,\s*/).filter(Boolean);
const wordSet = (text: string) => new Set(list(text).flatMap((entry) => tokenize(entry).map(({ word }) => word)));

/**
 * What people say to show they are listening. All languages share one list, because callers mix them.
 * Words that also mean something else on their own, such as Spanish "ya" (enough), are left out.
 */
const ACKNOWLEDGEMENTS = new Map<string, string[][]>();
for (const phrase of list(`
  ok, okay, kay, yeah, yea, yes, yep, yup, uh huh, uhhuh, mhm, mm, mmm, mmhmm, mm hmm, hm, hmm, uh, um, oh, ah, aha, right, all right, alright, sure, got it, gotcha, i see, cool, great, nice, exactly, of course, makes sense, go on, go ahead, that's right, i understand
  हां, हाँ, हा, हां जी, जी, जी हां, ठीक, ठीक है, अच्छा, ओके, हम्म, हूं, हूँ, सही, सही है, बिल्कुल, बिलकुल, समझ गया, समझ गयी, समझ गई, हो, ठीक आहे, बरं, बरोबर
  haan, han, haan ji, ji, ji haan, theek, theek hai, thik hai, accha, acha, achha, sahi, sahi hai, bilkul, samajh gaya, samajh gayi
  হ্যাঁ, হুম, আচ্ছা, ঠিক আছে, জি, હા, હા જી, ઠીક છે, બરાબર, સારું, ਹਾਂ, ਹਾਂ ਜੀ, ਜੀ, ਠੀਕ ਹੈ, ਅੱਛਾ, ହଁ, ଠିକ ଅଛି, ଆଚ୍ଛା
  ஆமா, ஆமாம், சரி, ம்ம், ம், అవును, సరే, ఓకే, ಹೌದು, ಸರಿ, അതെ, ശരി
  sí, si, vale, claro, ajá, de acuerdo, entiendo, exacto, perfecto, por supuesto
  oui, ouais, d'accord, bien sûr, très bien, entendu, exactement, je vois
  ja, genau, gut, klar, alles klar, stimmt, richtig, verstehe, in ordnung, natürlich
  sì, certo, va bene, esatto, capito, sim, tá, tá bom, certo, entendi, está bem, oké, goed, precies, prima, natuurlijk, klopt
  はい, うん, ええ, そうですね, そうですか, なるほど, 好的, 好, 嗯, 对, 是的, 明白
`)) {
  const words = tokenize(phrase).map(({ word }) => word);
  const same = ACKNOWLEDGEMENTS.get(words[0]) ?? [];
  same.push(words);
  same.sort((a, b) => b.length - a.length);
  ACKNOWLEDGEMENTS.set(words[0], same);
}

const ACKNOWLEDGING_WORDS = [...new Set([...ACKNOWLEDGEMENTS.values()].flat(2))];

/** One of these is enough to stop the agent, without waiting for a second word. */
const COMMANDS = wordSet(`
  stop, wait, no, cancel, pause, sorry, excuse
  रुको, रुकिए, रुकिये, नहीं, बस, रुक, ruko, rukiye, nahi, nahin, bas
  না, থামুন, দাঁড়ান, ના, રોકો, ઊભા, ਨਹੀਂ, ਰੁਕੋ, ନା, ରୁହନ୍ତୁ, नको, थांबा
  நிறுத்து, நிறுத்துங்கள், இல்லை, வேண்டாம், ఆపు, ఆపండి, వద్దు, కాదు, ನಿಲ್ಲಿಸಿ, ಬೇಡ, ಇಲ್ಲ, നിർത്തൂ, വേണ്ട, അല്ല
  espera, espere, para, alto, attendez, attends, arrêtez, arrête, non, warte, warten, stopp, halt, nein
  aspetta, aspetti, basta, pare, não, wacht, nee
`);

function onlyAcknowledges(tokens: Token[]): boolean {
  let i = 0;
  while (i < tokens.length) {
    const phrase = ACKNOWLEDGEMENTS.get(tokens[i].word)?.find((words) => words.every((word, k) => tokens[i + k]?.word === word));
    if (!phrase) return false;
    i += phrase.length;
  }
  return tokens.length > 0;
}

const GREETINGS = wordSet("hello, hi, hey, please, thanks, bye, goodbye, sorry, namaste, नमस्ते, नमस्कार, हेलो, हैलो, हाय, प्लीज, प्लीज़, थैंक्स, यस, धन्यवाद, शुक्रिया, बाय, सॉरी");
const THANK = wordSet("thank, थैंक");

/** How many words say something about the language: people say "okay", "hello" and "thank you" in any of theirs. */
export function tellingWords(text: string): number {
  const all = tokenize(text);
  const tokens = all.filter(({ word }, i) => !GREETINGS.has(word) && !isNumber(word) && !THANK.has(word) && !(i > 0 && THANK.has(all[i - 1].word)));
  return onlyAcknowledges(tokens) ? 0 : tokens.length;
}

/** Marks the words that were said in the same order as the agent said them, two or more at a time. */
function markEcho(tokens: Token[], agent: Token[]): boolean[] {
  // Numbers are skipped, because "nine" may come back as "9:00".
  const words = agent.filter(({ word }) => !isNumber(word));
  const pairs = new Set<string>();
  for (let i = 1; i < words.length; i++) pairs.add(`${words[i - 1].word} ${words[i].word}`);
  const marks = tokens.map(() => false);
  let before = -1;
  tokens.forEach(({ word }, i) => {
    if (isNumber(word)) {
      // At the edge of an echo: the same word, or digits where the agent said some number.
      if (marks[i - 1]) marks[i] = agent.some((a) => a.word === word || (/^\p{N}/u.test(word) && isNumber(a.word)));
      return;
    }
    if (before >= 0 && pairs.has(`${tokens[before].word} ${word}`)) marks.fill(true, before, i + 1);
    before = i;
  });
  return marks;
}

export type Overheard =
  /** The caller wants the floor. `text` leaves out any of the agent's own words that came before theirs. */
  | { kind: "speech"; text: string }
  /** The caller is only showing that they listen. */
  | { kind: "acknowledgement" }
  /** The microphone picked up the agent. */
  | { kind: "echo" }
  /** Too little to tell yet. Never the result for a finished turn. */
  | { kind: "unsure" };

export interface OverhearContext {
  /** What the agent was saying around that time. */
  agent: string;
  /** The agent had just asked something, so "yes" is an answer. */
  asked: boolean;
  /** The agent had already stopped when the caller did, so nothing is lost by answering. */
  agentDone: boolean;
  /** The turn is over. Without it, `text` is a transcript that may still grow. */
  final: boolean;
}

/** Judges what was said while the agent was talking. */
export function overheard(text: string, { agent, asked, agentDone, final }: OverhearContext): Overheard {
  const tokens = tokenize(text);
  const spoken = tokenize(agent);
  const said = new Set(spoken.map(({ word }) => word));
  if (!final && tokens.length) {
    // Live transcripts can stop inside a word: "our sh" is on its way to the agent's "our shop".
    const { word } = tokens.at(-1)!;
    const grows = (whole: string) => whole.length > word.length && whole.startsWith(word);
    if (!COMMANDS.has(word) && !said.has(word) && ([...said].some(grows) || (onlyAcknowledges(tokens.slice(0, -1)) && ACKNOWLEDGING_WORDS.some(grows)))) tokens.pop();
  }
  if (!tokens.length) return { kind: final ? "echo" : "unsure" };
  const speech = { kind: "speech", text: text.trim() } as const;
  const unspaced = UNSPACED.test(text);
  const several = unspaced ? 6 : 3;

  if (onlyAcknowledges(tokens)) {
    if (asked || (final && agentDone)) return speech;
    return { kind: final ? "acknowledgement" : "unsure" };
  }

  const marks = markEcho(tokens, spoken);
  // The agent may be saying "wait" itself. As a whole turn it is still more likely the caller.
  const commands = (part: Token[]) => part.some(({ word }) => COMMANDS.has(word) && (!said.has(word) || (final && tokens.length < several)));
  const last = marks.lastIndexOf(true);
  const echoed = marks.filter(Boolean).length;
  if (last + 1 >= several && echoed / (last + 1) >= 0.7) {
    // Mostly the agent's words. The caller's may come after or in between, but a stray word or two is
    // probably a misheard echo.
    const own: string[] = [];
    for (let start = 0; start < tokens.length; start++) {
      if (marks[start]) continue;
      let end = start;
      while (end < tokens.length && !marks[end]) end++;
      const run = tokens.slice(start, end);
      const answers = final && agentDone && end === tokens.length && onlyAcknowledges(run);
      if (run.length >= several || commands(run) || answers) own.push(text.slice(run[0].at, tokens[end]?.at).trim());
      start = end;
    }
    return own.length ? { kind: "speech", text: own.join(" ") } : { kind: "echo" };
  }

  if (commands(tokens)) return speech;
  if (tokens.length < several && tokens.every(({ word }) => said.has(word))) {
    // "The large" may be a scrap of echo or a real answer. While the agent talks, it is more likely echo.
    if (!final) return { kind: "unsure" };
    return agentDone || asked ? speech : { kind: "echo" };
  }
  // One new word may still be a misheard echo, or grow into one.
  if (!final && tokens.length < (unspaced ? 4 : 2)) return { kind: "unsure" };
  return speech;
}

/** Words that promise more, by language. Words that often end a finished sentence too are left out. */
const DANGLING: Record<string, Set<string>> = {
  en: wordSet("and, but, or, because, if, the, a, an, my, your, our, their, to, with, of, um, uh, for, from, at, than, about, i'm, it's, called"),
  hi: wordSet("और, लेकिन, मगर, या, क्योंकि, अगर, कि, मेरा, मेरी, मेरे, मुझे, का, की, के, को, से, aur, lekin, ya, kyunki, agar, ki, mera, meri, mere, mujhe, ka, ke, ko, se, and, but, or, my, um, uh"),
  mr: wordSet("आणि, पण, किंवा, कारण, जर, की, माझा, माझी, माझे, मला"),
  bn: wordSet("এবং, আর, কিন্তু, অথবা, কারণ, যদি, আমার, যে"),
  gu: wordSet("અને, પણ, અથવા, કારણ, જો, કે, મારો, મારી, મારું, મને"),
  pa: wordSet("ਅਤੇ, ਪਰ, ਜਾਂ, ਕਿਉਂਕਿ, ਜੇ, ਕਿ, ਮੇਰਾ, ਮੇਰੀ, ਮੇਰੇ, ਮੈਨੂੰ"),
  od: wordSet("ଏବଂ, କିନ୍ତୁ, କିମ୍ବା, କାରଣ, ଯଦି, ମୋର, ମୋ"),
  ta: wordSet("மற்றும், ஆனால், அல்லது, ஏனெனில், என், என்னுடைய, எனக்கு"),
  te: wordSet("మరియు, కానీ, లేదా, ఎందుకంటే, నా, నాకు"),
  kn: wordSet("ಮತ್ತು, ಆದರೆ, ಅಥವಾ, ಏಕೆಂದರೆ, ನನ್ನ, ನನಗೆ"),
  ml: wordSet("പക്ഷേ, അല്ലെങ്കിൽ, കാരണം, എന്റെ, എനിക്ക്"),
  es: wordSet("y, o, pero, porque, si, que, mi, tu, su, el, la, los, las, un, una, de, para, con, a, eh"),
  fr: wordSet("et, ou, mais, parce, si, que, mon, ma, mes, le, la, les, un, une, des, de, du, pour, avec, à, euh"),
  de: wordSet("und, oder, aber, weil, wenn, dass, mein, meine, meinen, der, die, ein, eine, einen, für, mit, zu, von, äh, ähm"),
  it: wordSet("e, o, ma, perché, se, che, mio, mia, il, lo, la, i, gli, un, una, di, per, con, a"),
  pt: wordSet("e, ou, mas, porque, se, que, meu, minha, o, os, as, um, uma, de, para, com"),
  nl: wordSet("en, of, maar, omdat, als, dat, mijn, de, het, een, voor, met, van, uh"),
};

/** "My order number" and "my order number is", in the languages that put the value last. */
const VALUE_NEXT: Record<string, RegExp> = {
  en: /^(?:.* )?(?:my|our|the) (?:\p{L}+ ){0,3}(?:number|name|address|email|id|code|date|birthday|pin|password)(?: is|'s)$|^(?:my|our) (?:\p{L}+ ){0,2}(?:number|name|address|email|id|code)$/u,
  hi: /^(?:मेरा|मेरी|हमारा|हमारी|mera|meri|hamara|hamari|my) (?:[\p{L}\p{M}]+ ){0,3}(?:नंबर|नाम|पता|ईमेल|आईडी|कोड|तारीख|पिन|number|naam|name|pata|address|email|id|code|pin)(?: है| hai| is)?$/u,
  es: /^(?:.* )?mi (?:\p{L}+ ){0,4}(?:es|número|nombre|dirección|correo)$/u,
  fr: /^(?:.* )?(?:mon|ma) (?:[\p{L}']+ ){0,4}(?:est|numéro|nom|adresse)$/u,
  de: /^(?:.* )?meine? (?:\p{L}+ ){0,2}(?:ist|\p{L}*nummer|name|adresse)$/u,
  it: /^(?:.* )?mi[oa] (?:\p{L}+ ){0,4}(?:è|numero|nome|indirizzo)$/u,
  pt: /^(?:.* )?(?:meu|minha) (?:\p{L}+ ){0,4}(?:é|número|nome|endereço)$/u,
  nl: /^(?:.* )?mijn (?:\p{L}+ ){0,2}(?:is|\p{L}*nummer|naam|adres)$/u,
};

const DIGITS = wordSet(`
  zero, oh, one, two, three, four, five, six, seven, eight, nine, double, triple
  शून्य, जीरो, एक, दो, तीन, चार, पांच, पाँच, छह, छे, सात, आठ, नौ, डबल
  cero, uno, dos, tres, cuatro, cinco, seis, siete, ocho, nueve
`);

const NUMBERS = new Set([...DIGITS, ...wordSet("ten, eleven, twelve, दस, ग्यारह, बारह")]);
const isNumber = (word: string) => /^\p{N}+$/u.test(word) || NUMBERS.has(word);

/**
 * Whether a caller who went quiet after `text` probably has more to say: "My order number is", "I want to",
 * or part of a number read out in groups. A wrong yes costs a short wait, a wrong no cuts the caller off.
 */
export function unfinished(text: string, language = "en"): boolean {
  const trimmed = text.trim();
  if (/[?？؟]["'”’)]*$/.test(trimmed)) return false;
  if (/(?:[,，、،:]|-|–|—|…|\.\.\.)$/.test(trimmed)) return true;
  const words = tokenize(trimmed).map(({ word }) => word);
  if (!words.length) return false;
  // One number is an answer ("seven"). Several are someone reading out a longer one.
  const digits = words.every((word) => /^\p{N}+$/u.test(word) || DIGITS.has(word));
  if (digits) return words.length > 1 || /^\p{N}{2,}$/u.test(words[0]);
  const base = language.toLowerCase().split("-")[0];
  const key = base === "or" ? "od" : base;
  if (words.length > 1 && DANGLING[key]?.has(words.at(-1)!)) return true;
  return VALUE_NEXT[key]?.test(words.join(" ")) ?? false;
}
