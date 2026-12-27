import { connectAudioSocket, type AudioSocket } from "../transports/browser.ts";
import type { Strictness } from "../speaker.ts";
import type { Choice, Language, ServerMessage, Setup } from "./messages.ts";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const state = $("#state");
const callButton = $<HTMLButtonElement>("#call");
const muteButton = $<HTMLButtonElement>("#mute");
const talk = $("#talk");
const stages = $("#stages");
const choices = $<HTMLFormElement>("#setup");
const option = (name: string, value: string) => $<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);

function show(text: string, problem = false) {
  if (state.textContent === text) return;
  state.textContent = text;
  state.classList.toggle("problem", problem);
}

/* ---------- Setup ---------- */

const setup: Setup = await (await fetch("/setup")).json();
const LANGUAGES = ["both", "en", "hi"] as const;
const usable = (choices: Choice[]) => choices.filter(({ ready }) => ready === true);
const works = (language: Language) => usable(setup.listen[language]).length > 0 && usable(setup.speak[language]).length > 0;

function fill(select: HTMLSelectElement, choices: Choice[]) {
  const before = select.value;
  const entry = (value: string, label: string, ready: true | string = true) => {
    const item = new Option(ready === true ? label : `${label}: ${ready}`, value);
    item.disabled = ready !== true;
    return item;
  };
  const first = usable(choices)[0];
  const group = (label: string, local: boolean) => {
    const part = document.createElement("optgroup");
    part.label = label;
    part.append(...choices.filter((choice) => choice.local === local).map(({ id, title, ready }) => entry(id, title, ready)));
    return part;
  };
  select.replaceChildren(
    entry("auto", first ? `Automatic (${first.title})` : "Nothing is ready"),
    ...[group("Cloud", false), group("This computer", true)].filter((part) => part.children.length),
  );
  // Keep the choice when it also works in the other language.
  select.value = choices.some(({ id, ready }) => id === before && ready === true) ? before : "auto";
}
function showChoices() {
  const language = LANGUAGES.find((one) => option("language", one).checked) ?? "en";
  fill($<HTMLSelectElement>("#listen"), setup.listen[language]);
  fill($<HTMLSelectElement>("#speak"), setup.speak[language]);
}
for (const language of LANGUAGES) {
  const [listen, speak] = [usable(setup.listen[language]).length, usable(setup.speak[language]).length];
  option("language", language).disabled = !works(language);
  const able = works(language) ? `${listen} can listen, ${speak} can speak` : `Nothing here can ${listen ? "speak" : "listen to"} it yet`;
  $(`#${language}-note`).textContent = language === "both" && works(language) ? "Follows you when you switch" : able;
}
const usual = LANGUAGES.find(works);
if (usual) option("language", usual).checked = true;
$("#model-note").textContent = setup.model ?? "Set GROQ_API_KEY or TALK_MODEL to use one";
option("answers", "model").disabled = !setup.model;
option("answers", setup.model ? "model" : "repeat").checked = true;
if (setup.onlyMe !== true) {
  option("hears", "me").disabled = true;
  $("#me-note").textContent = `Not available: ${setup.onlyMe}`;
} else if (localStorage.getItem("hears") === "me") option("hears", "me").checked = true;
const strictness = $("#strictness");
const remembered = strictness.querySelector<HTMLInputElement>(`input[value="${CSS.escape(localStorage.getItem("strictness") ?? "")}"]`);
if (remembered) remembered.checked = true;
const showStrictness = () => (strictness.hidden = !option("hears", "me").checked);
showStrictness();
showChoices();
for (const language of LANGUAGES) option("language", language).addEventListener("change", showChoices);
if (!usual) {
  callButton.disabled = true;
  show("Nothing is ready yet. The terminal says what is missing.", true);
}

/* ---------- Microphones ---------- */

const microphones = $<HTMLSelectElement>("#microphone");
const silent = $("#silent");
const REMEMBERED = "microphone";

/** Browsers only tell the names once the microphone has been allowed. */
async function listMicrophones(current = microphones.value || localStorage.getItem(REMEMBERED) || "") {
  const found = (await navigator.mediaDevices.enumerateDevices()).filter(({ kind, deviceId }) => kind === "audioinput" && deviceId);
  const named = found.filter(({ label }) => label);
  microphones.replaceChildren(...(named.length ? [] : [new Option("The browser's default", "")]), ...named.map(({ label, deviceId }) => new Option(label, deviceId)));
  if (named.some(({ deviceId }) => deviceId === current)) microphones.value = current;
}
await listMicrophones();
navigator.mediaDevices.addEventListener("devicechange", () => void listMicrophones());

async function openMicrophone(): Promise<MediaStream> {
  const wanted = microphones.value || localStorage.getItem(REMEMBERED);
  // Automatic volume makes somebody across the room as loud as the caller, and then only the voice tells them apart.
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: !option("hears", "me").checked, channelCount: 1 };
  // Not `exact`: a microphone that was unplugged should not stop the call.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, ...(wanted ? { deviceId: wanted } : {}) } });
  await listMicrophones(stream.getAudioTracks()[0]?.getSettings().deviceId);
  return stream;
}

/* ---------- The conversation on screen ---------- */

let asking: HTMLElement | undefined;
let answering: HTMLElement | undefined;

function addTurn(who: "You" | "Agent") {
  const turn = document.createElement("div");
  turn.className = `turn ${who === "You" ? "person partial" : "agent"}`;
  turn.innerHTML = `<span class="who"></span><p class="words"></p>`;
  turn.querySelector(".who")!.textContent = who;
  talk.append(turn);
  turn.scrollIntoView({ block: "end", behavior: "smooth" });
  return turn;
}
const words = (turn: HTMLElement) => turn.querySelector<HTMLElement>(".words")!;

function note(turn: HTMLElement, text: string) {
  const line = document.createElement("p");
  line.className = "note";
  line.textContent = text;
  turn.append(line);
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
let silenceMs = 0;
let onlyMe: Strictness | undefined;
let lastAnswer: HTMLElement | undefined;

function showStages(placement: Extract<ServerMessage, { type: "ready" }>["stages"]) {
  const names = { vad: "Speech detection", stt: "Speech to text", tts: "Text to speech" };
  stages.hidden = false;
  stages.textContent = (["vad", "stt", "tts"] as const)
    .map((stage) => `${names[stage]}: ${placement[stage] ? `${placement[stage].provider} (${placement[stage].placement})` : "built in"}`)
    .concat(`Hears: ${onlyMe ? `only you (${onlyMe})` : "everyone"}`)
    .join(" · ");
}

function receive(message: ServerMessage) {
  switch (message.type) {
    case "status":
      return show(message.text);
    case "ready": {
      silenceMs = message.silenceMs;
      onlyMe = message.onlyMe;
      show("Listening");
      return showStages(message.stages);
    }
    case "switched": {
      showStages(message.stages);
      const line = document.createElement("p");
      line.className = "note";
      line.textContent = message.text;
      talk.append(line);
      return;
    }
    case "said":
      asking ??= addTurn("You");
      words(asking).textContent = message.text;
      if (message.final) {
        asking.classList.remove("partial");
        asking = undefined;
        show("Thinking");
      }
      return;
    case "language":
      return note(talk, `Now in ${message.name}`);
    case "ignored": {
      // A partial transcript may be on screen already.
      asking?.remove();
      asking = undefined;
      const turn = answering ?? lastAnswer;
      if (message.reason === "speaker") return note(turn ?? talk, "It heard somebody else and ignored them.");
      if (turn) note(turn, message.reason === "echo" ? "It heard its own voice and ignored it." : `You said "${message.text}", so it kept going.`);
      return;
    }
    case "reply":
      if (message.first) {
        // You kept talking before the last reply could start, so this one answers everything.
        answering?.remove();
        answering = undefined;
      }
      answering ??= addTurn("Agent");
      words(answering).textContent += message.text;
      if (state.textContent !== "Speaking") show("Preparing the voice");
      return;
    case "speaking":
      return show("Speaking");
    case "spoken": {
      const turn = answering ?? lastAnswer;
      answering = undefined;
      lastAnswer = turn;
      show("Listening");
      if (!turn || !message.interrupted) return;
      // Keep what was heard, and cross out the rest of what was written.
      const written = words(turn).textContent ?? "";
      const cut = message.heard ? written.replace(/\s+/g, " ").indexOf(message.heard) + message.heard.length : 0;
      const rest = document.createElement("span");
      rest.className = "unheard";
      rest.textContent = written.replace(/\s+/g, " ").slice(cut);
      words(turn).replaceChildren(written.replace(/\s+/g, " ").slice(0, cut), rest);
      note(turn, "You interrupted. The agent remembers only the part you heard.");
      return;
    }
    case "timing": {
      const { totalMs, transcribeMs, replyMs } = message.metrics;
      if (totalMs === undefined || replyMs === undefined || !lastAnswer) return;
      note(lastAnswer, `Started ${seconds(totalMs + silenceMs)} after you stopped: ${seconds(silenceMs)} making sure you were done, ${seconds(transcribeMs)} transcribing, ${seconds(replyMs)} answering`);
      return;
    }
    case "problem":
      answering = undefined;
      return show(message.text, true);
  }
}

/* ---------- The call ---------- */

let call: AudioSocket | undefined;
let restarting = false;
let stopMeter = () => {};

function meter(stream: MediaStream, context: AudioContext) {
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  const source = context.createMediaStreamSource(stream);
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const bar = $("#level i");
  const started = performance.now();
  let heard = false;
  let frame = 0;
  const draw = () => {
    analyser.getFloatTimeDomainData(samples);
    const rms = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
    // Even a quiet room is louder than this. Virtual microphones without their app give pure silence.
    heard ||= rms > 0.0005;
    const muted = muteButton.getAttribute("aria-pressed") === "true";
    if (heard) silent.hidden = true;
    else if (!muted && silent.hidden && performance.now() - started > 4000) {
      silent.textContent = `No sound from "${stream.getAudioTracks()[0]?.label || "the microphone"}" yet. If you are talking, choose another microphone above.`;
      silent.hidden = false;
    }
    const level = Math.max(0, Math.min(1, (20 * Math.log10(rms + 1e-6) + 60) / 50));
    bar.style.transform = `scaleX(${muted ? 0 : level})`;
    frame = requestAnimationFrame(draw);
  };
  draw();
  return () => {
    cancelAnimationFrame(frame);
    source.disconnect();
    bar.style.transform = "scaleX(0)";
    silent.hidden = true;
  };
}

async function start() {
  talk.replaceChildren();
  stages.hidden = true;
  asking = answering = lastAnswer = undefined;
  callButton.disabled = true;
  show("Waiting for the microphone");
  let stream: MediaStream | undefined;
  try {
    stream = await openMicrophone();
    show("Connecting");
    // Read only now: the choices can still change while the browser asks for the microphone.
    const query = new URLSearchParams(new FormData(choices) as unknown as Record<string, string>);
    call = await connectAudioSocket(`ws://${location.host}/voice?${query}`, { stream });
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    callButton.disabled = false;
    const refused = error instanceof DOMException && error.name === "NotAllowedError";
    return show(refused ? "The browser blocked the microphone. Allow it for this page and try again." : String((error as Error).message ?? error), true);
  }

  call.socket.addEventListener("message", (event: MessageEvent) => {
    if (typeof event.data !== "string") return;
    const message = JSON.parse(event.data);
    // "mark" and "clear" belong to the audio connection.
    if (message.type !== "mark" && message.type !== "clear") receive(message);
  });
  // The microphone and who it hears can still be changed, which starts the call again.
  for (const input of choices.querySelectorAll<HTMLFieldSetElement>("fieldset:not(#microphones, #hearing, #strictness)")) input.disabled = true;
  stopMeter = meter(stream, call.context);
  callButton.disabled = false;
  callButton.textContent = "Hang up";
  callButton.classList.add("live");
  muteButton.hidden = false;

  await call.closed;
  stopMeter();
  stream.getTracks().forEach((track) => track.stop());
  call = undefined;
  for (const input of choices.querySelectorAll("fieldset")) input.disabled = false;
  if (restarting) {
    restarting = false;
    return start();
  }
  callButton.textContent = "Start talking";
  callButton.classList.remove("live");
  muteButton.hidden = true;
  muteButton.setAttribute("aria-pressed", "false");
  if (!state.classList.contains("problem")) show("Call ended");
}

function restart() {
  if (!call) return;
  restarting = true;
  call.close();
}
microphones.addEventListener("change", () => {
  localStorage.setItem(REMEMBERED, microphones.value);
  restart();
});
$("#hearing").addEventListener("change", () => {
  localStorage.setItem("hears", option("hears", "me").checked ? "me" : "everyone");
  showStrictness();
  restart();
});
strictness.addEventListener("change", (event) => {
  localStorage.setItem("strictness", (event.target as HTMLInputElement).value);
  restart();
});

callButton.addEventListener("click", () => (call ? call.close() : start()));
muteButton.addEventListener("click", () => {
  const muted = muteButton.getAttribute("aria-pressed") !== "true";
  muteButton.setAttribute("aria-pressed", String(muted));
  call?.setMuted(muted);
});
