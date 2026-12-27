// The talk page. It lives in strings so that the command needs no files besides the compiled ones.

export const page = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Talk to the SDK</title>
    <link rel="stylesheet" href="/style.css" />
    <script type="module" src="/sdk/cli/client.js"></script>
  </head>
  <body>
    <main>
      <header>
        <h1>Talk to the SDK</h1>
        <p id="state" role="status">Pick a setup, then start.</p>
      </header>

      <form id="setup">
        <fieldset class="wide three">
          <legend>Language</legend>
          <label><input type="radio" name="language" value="both" checked /><span><b><span lang="hi">हिन्दी</span> + English</b><small id="both-note"></small></span></label>
          <label><input type="radio" name="language" value="en" /><span><b>English</b><small id="en-note"></small></span></label>
          <label><input type="radio" name="language" value="hi" /><span><b lang="hi">हिन्दी</b><small id="hi-note"></small></span></label>
        </fieldset>
        <fieldset>
          <legend><label class="plain" for="listen">Who listens</label></legend>
          <select id="listen" name="listen"></select>
        </fieldset>
        <fieldset>
          <legend><label class="plain" for="speak">Who speaks</label></legend>
          <select id="speak" name="speak"></select>
        </fieldset>
        <fieldset class="full" id="microphones">
          <legend><label class="plain" for="microphone">Microphone</label></legend>
          <select id="microphone"></select>
        </fieldset>
        <fieldset class="wide" id="hearing">
          <legend>Who it hears</legend>
          <label><input type="radio" name="hears" value="everyone" checked /><span><b>Everyone</b><small>Whoever talks gets an answer</small></span></label>
          <label><input type="radio" name="hears" value="me" /><span><b>Only me</b><small id="me-note">Learns your voice from your first sentence, and ignores other people</small></span></label>
        </fieldset>
        <fieldset class="wide three" id="strictness" hidden>
          <legend>How strictly it ignores others</legend>
          <label><input type="radio" name="strictness" value="relaxed" /><span><b>Relaxed</b><small>Misses the least of what you say</small></span></label>
          <label><input type="radio" name="strictness" value="balanced" checked /><span><b>Balanced</b><small>Ignores voices further away</small></span></label>
          <label><input type="radio" name="strictness" value="strict" /><span><b>Strict</b><small>May also miss a short "yes" from you</small></span></label>
        </fieldset>
        <fieldset class="wide">
          <legend>Who answers</legend>
          <label><input type="radio" name="answers" value="model" /><span><b>A language model</b><small id="model-note"></small></span></label>
          <label><input type="radio" name="answers" value="repeat" /><span><b>An echo</b><small>Repeats what you say</small></span></label>
        </fieldset>
      </form>

      <div id="controls">
        <button id="call" type="button">Start talking</button>
        <button id="mute" type="button" hidden aria-pressed="false">Mute</button>
        <div id="level" aria-hidden="true"><i></i></div>
        <p id="silent" role="alert" hidden></p>
        <p id="hint">Use headphones if you can. Talk over the reply to interrupt it.</p>
      </div>

      <section id="talk" aria-label="Conversation" aria-live="polite"></section>

      <footer id="stages" hidden></footer>
    </main>
  </body>
</html>
`;

export const style = `:root {
  color-scheme: dark;
  --bg: #0b0b0c;
  --panel: #131315;
  --line: #ffffff1c;
  --text: #ececee;
  --dim: #9a9ba1;
  --amber: #f0a43c;
  --red: #ff7a6b;
}
* {
  box-sizing: border-box;
  margin: 0;
}
body {
  background: var(--bg);
  color: var(--text);
  font: 16px/1.5 ui-sans-serif, system-ui, sans-serif;
}
main {
  max-width: 720px;
  margin: 0 auto;
  padding: 40px 20px 64px;
}
h1 {
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.02em;
}
#state {
  color: var(--dim);
  margin-top: 4px;
}
#state.problem {
  color: var(--red);
}

#setup {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-top: 28px;
}
fieldset {
  border: 0;
  padding: 0;
  min-width: 0;
}
legend {
  color: var(--dim);
  font-size: 13px;
  margin-bottom: 8px;
  padding: 0;
}
label {
  display: flex;
  gap: 12px;
  align-items: baseline;
  border: 1px solid var(--line);
  padding: 12px 14px;
  cursor: pointer;
}
.plain {
  display: inline;
  border: 0;
  padding: 0;
}
label + label {
  border-top: 0;
}
fieldset.full {
  grid-column: 1 / -1;
}
fieldset.wide {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 1fr 1fr;
}
fieldset.three {
  grid-template-columns: 1fr 1fr 1fr;
}
fieldset.wide label + label {
  border-top: 1px solid var(--line);
  border-left: 0;
}
label:has(:checked) {
  background: var(--panel);
}
label:has(:disabled) {
  cursor: default;
  color: var(--dim);
}
label:has(:focus-visible) {
  outline: 2px solid var(--amber);
  outline-offset: -2px;
}
select {
  width: 100%;
  font: inherit;
  color: var(--text);
  background: var(--panel);
  border: 1px solid var(--line);
  padding: 12px 14px;
}
select:focus-visible {
  outline: 2px solid var(--amber);
  outline-offset: -2px;
}
input {
  accent-color: var(--amber);
}
b {
  font-weight: 500;
}
small {
  display: block;
  color: var(--dim);
  font-size: 13px;
  overflow-wrap: anywhere;
}

#controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  margin-top: 24px;
}
button {
  font: inherit;
  font-weight: 500;
  border: 1px solid var(--line);
  background: none;
  color: var(--text);
  padding: 10px 20px;
  cursor: pointer;
}
#call {
  background: var(--amber);
  border-color: var(--amber);
  color: #17110a;
}
#call.live {
  background: none;
  border-color: var(--red);
  color: var(--red);
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
button:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
#mute[aria-pressed="true"] {
  color: var(--amber);
  border-color: var(--amber);
}
#level {
  flex: 1 1 120px;
  height: 4px;
  background: var(--line);
}
#level i {
  display: block;
  height: 100%;
  width: 100%;
  background: var(--amber);
  transform: scaleX(0);
  transform-origin: left;
}
#silent {
  flex-basis: 100%;
  color: var(--red);
}
#hint {
  flex-basis: 100%;
  color: var(--dim);
  font-size: 14px;
}

#talk {
  margin-top: 32px;
}
.turn {
  border-top: 1px solid var(--line);
  padding: 14px 0;
  display: grid;
  grid-template-columns: 64px 1fr;
  gap: 4px 16px;
}
.who {
  color: var(--dim);
  font-size: 13px;
  line-height: 24px;
}
.agent .who {
  color: var(--amber);
}
.words {
  overflow-wrap: anywhere;
}
.partial .words {
  color: var(--dim);
}
.unheard {
  color: var(--dim);
  text-decoration: line-through;
  text-decoration-color: #ffffff40;
}
.note {
  grid-column: 2;
  color: var(--dim);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

#stages {
  border-top: 1px solid var(--line);
  padding-top: 14px;
  color: var(--dim);
  font-size: 13px;
}

@media (max-width: 560px) {
  #setup,
  fieldset.wide {
    grid-template-columns: 1fr;
  }
  .turn {
    grid-template-columns: 1fr;
  }
  .note {
    grid-column: 1;
  }
}

/* Who took over, between turns. */
#talk > .note:not(:has(+ .note)) {
  padding-bottom: 12px;
}
`;
