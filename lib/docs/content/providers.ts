import {
  type Block,
  type DocPage,
  cards,
  h2,
  h3,
  install,
  note,
  ol,
  p,
  table,
  tip,
  ts,
  ul,
  warn,
} from "../blocks";

/* ---------- Provider data ---------- */

type Caps = {
  stt: boolean;
  tts: boolean;
  s2s: boolean;
  streamingStt: boolean;
  streamingTts: boolean;
  wordTimings: boolean;
  diarization: boolean;
  voices: boolean;
  pause: boolean;
};

type Provider = {
  id: string;
  name: string;
  factory: string;
  lead: string;
  intro: string;
  packages: string[];
  credentials: string;
  keyNote: string;
  bestFor: string;
  card: string;
  caps: Caps;
  notes: Partial<Record<keyof Caps | "interruptions", string>>;
  config: string[][];
  configNote?: string;
  native: { text: string; code: string };
  limitations: string[];
  how: string[];
  voice?: string;
};

export const PROVIDERS: Provider[] = [
  {
    id: "local",
    name: "Local (Whisper)",
    factory: "local",
    lead: "Run speech-to-text with whisper.cpp and text-to-speech with Piper on your own machine with local(). No account, and audio never leaves the process host.",
    intro: "`local()` runs whisper.cpp for speech-to-text and Piper for text-to-speech as child processes. Audio goes over pipes to the binaries, so nothing is sent over the network after the models are downloaded.",
    packages: [],
    credentials: "None",
    keyNote: "There is no key. Install `whisper-cli` and `piper` and make sure both are on `PATH`, or pass their paths as options. `npx voiceai-sdk doctor` checks both.",
    bestFor: "Development, CI, and offline work",
    card: "whisper.cpp and Piper on your machine or CI runner. No account and no network.",
    caps: { stt: true, tts: true, s2s: false, streamingStt: true, streamingTts: true, wordTimings: true, diarization: false, voices: true, pause: true },
    notes: {
      streamingStt: "Partials come from re-running the model on a sliding window, so they arrive less often than from cloud providers",
      voices: "The Piper voices installed in `modelDir`",
      diarization: "whisper.cpp doesn't label speakers",
      pause: "Pausing stops feeding audio to the model",
    },
    config: [
      ["`model`", "`string`", '`"base.en"`', ""],
      ["`voice`", "`string`", '`"en_US-amy-medium"`', ""],
      ["`modelDir`", "`string`", "`~/.cache/voiceai-sdk`", "`VOICEAI_MODEL_DIR`"],
      ["`whisperPath`", "`string`", '`"whisper-cli"`', ""],
      ["`piperPath`", "`string`", '`"piper"`', ""],
      ["`threads`", "`number`", "Half the CPU cores", ""],
    ],
    configNote: "Models are downloaded to `modelDir` on first use. Larger Whisper models are more accurate and slower; which one fits depends on your machine.",
    native: {
      text: "`session.native` holds the two child processes, so you can read their stderr when a model fails to load.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { local } from "voiceai-sdk/local";

        await using session = await createSession(local());
        session.native.whisper.stderr.on("data", (line) => console.error(String(line)));
      `,
    },
    limitations: [
      "`diarization` fails with `unsupported`.",
      "Speech-to-speech isn't available. A session always runs Whisper, then your handler, then Piper.",
      "Speed depends entirely on your hardware. Small models are the practical choice on CPU-only CI runners.",
    ],
    how: [
      "The SDK starts one whisper.cpp process and one Piper process per session and stops both on `close()`.",
      "Incoming audio is resampled to 16 kHz mono PCM before it reaches Whisper.",
      "Piper's raw PCM output is wrapped in the format you ask for with `format`.",
    ],
  },
  {
    id: "openai",
    name: "OpenAI Realtime",
    factory: "openai",
    lead: "Run speech-to-speech sessions on the OpenAI Realtime API with openai(): one connection hears the caller and answers in a voice, with barge-in. No OpenAI package needed.",
    intro: "`openai()` opens a Realtime API connection per session. The model hears audio and answers with audio directly, so there is no separate speech-to-text and text-to-speech step unless you ask for one.",
    packages: [],
    credentials: "`OPENAI_API_KEY`",
    keyNote: "Set `OPENAI_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Voice agents that answer in real time",
    card: "Speech in, speech out, in one model, with barge-in.",
    voice: "alloy",
    caps: { stt: true, tts: true, s2s: true, streamingStt: true, streamingTts: true, wordTimings: false, diarization: false, voices: true, pause: false },
    notes: {
      stt: "Transcripts of what the caller said come from the input transcription model",
      s2s: "The model answers in audio without a text step",
      wordTimings: "Transcripts have no per-word times",
      voices: "The Realtime API's built-in voices",
    },
    config: [
      ["`apiKey`", "`string`", "", "`OPENAI_API_KEY`"],
      ["`model`", "`string`", '`"gpt-realtime"`', ""],
      ["`instructions`", "`string`", "", ""],
      ["`transcriptionModel`", "`string`", '`"gpt-4o-transcribe"`', ""],
      ["`baseUrl`", "`string`", "`wss://api.openai.com/v1/realtime`", "`OPENAI_BASE_URL`"],
    ],
    configNote: "`instructions` is the system prompt the model answers with. When you pass a handler to `converse`, your handler's text is spoken instead and `instructions` is ignored.",
    native: {
      text: "`session.native` is the Realtime WebSocket. Send any client event the API accepts.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { openai } from "voiceai-sdk/openai";

        await using session = await createSession(openai());
        session.native.send(JSON.stringify({ type: "session.update", session: { instructions: "Answer in French." } }));
      `,
    },
    limitations: [
      "`diarization` fails with `unsupported`.",
      "`pause()` and `resume()` fail with `unsupported`. Close the session and open a new one with the same key.",
      "`sampleRate` must be 24000 for `pcm16`. Telephony audio (`mulaw`, 8000) is converted by the SDK.",
    ],
    how: [
      "One WebSocket per session. The SDK sends `input_audio_buffer.append` events and reads `response.output_audio.delta` events back as speech chunks.",
      "Barge-in uses the API's server-side voice activity detection. On speech start the SDK truncates the current response and emits `interrupt`.",
      "With a `converse` handler, the SDK disables automatic responses and creates each response from your handler's text.",
    ],
  },
  {
    id: "deepgram",
    name: "Deepgram",
    factory: "deepgram",
    lead: "Stream transcripts with word timings and speaker labels, and speak with Aura voices, using deepgram(). No Deepgram package needed.",
    intro: "`deepgram()` uses Deepgram's live transcription WebSocket for `listen`, its pre-recorded endpoint for `transcribe`, and its text-to-speech API for `speak`. It calls the API directly, so you install no Deepgram package.",
    packages: [],
    credentials: "`DEEPGRAM_API_KEY`",
    keyNote: "Set `DEEPGRAM_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Streaming transcripts with your own LLM",
    card: "Streaming transcripts with word timings and speakers, and Aura voices.",
    voice: "aura-2-thalia-en",
    caps: { stt: true, tts: true, s2s: false, streamingStt: true, streamingTts: true, wordTimings: true, diarization: true, voices: true, pause: true },
    notes: {
      streamingStt: "Partials and finals from the live WebSocket",
      diarization: "Set `diarize: true`; `speaker` is a number as a string",
      pause: "Sends KeepAlive messages while paused so the socket stays open",
    },
    config: [
      ["`apiKey`", "`string`", "", "`DEEPGRAM_API_KEY`"],
      ["`model`", "`string`", '`"nova-3"`', ""],
      ["`voice`", "`string`", '`"aura-2-thalia-en"`', ""],
      ["`diarize`", "`boolean`", "`false`", ""],
      ["`smartFormat`", "`boolean`", "`true`", ""],
      ["`baseUrl`", "`string`", "`https://api.deepgram.com`", ""],
    ],
    native: {
      text: "`session.native` is the live transcription socket while `listen` runs.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { deepgram } from "voiceai-sdk/deepgram";

        await using session = await createSession(deepgram());
        session.native.send(JSON.stringify({ type: "Finalize" }));
      `,
    },
    limitations: [
      "Speech-to-speech isn't available. Use Deepgram in a pipeline, or with a `converse` handler that calls your model.",
      "Diarization and some models depend on the language. An unsupported pair fails with `unsupported` when the session opens.",
    ],
    how: [
      "Session options map to query parameters on the live URL, such as `encoding`, `sample_rate`, `language` and `diarize`.",
      "Turn ends come from Deepgram's `UtteranceEnd` messages, and barge-in from `SpeechStarted`.",
      "`speak` streams the text-to-speech response body as chunks, so playback can start before the audio is complete.",
    ],
  },
  {
    id: "elevenlabs",
    name: "ElevenLabs",
    factory: "elevenlabs",
    lead: "Speak in ElevenLabs voices and transcribe recordings with elevenlabs(): streaming text-to-speech with word timings, and batch speech-to-text. No ElevenLabs package needed.",
    intro: "`elevenlabs()` streams text-to-speech over ElevenLabs' WebSocket input API, so you can send text as your model writes it. `transcribe` uses ElevenLabs' speech-to-text endpoint.",
    packages: [],
    credentials: "`ELEVENLABS_API_KEY`",
    keyNote: "Set `ELEVENLABS_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Choosing from many voices",
    card: "Streaming text-to-speech in a large library of voices.",
    voice: "your-voice-id",
    caps: { stt: true, tts: true, s2s: false, streamingStt: false, streamingTts: true, wordTimings: true, diarization: true, voices: true, pause: false },
    notes: {
      stt: "Batch only, with `transcribe`",
      streamingStt: "Pair with a streaming provider in a pipeline",
      wordTimings: "From the alignment data sent with each audio chunk",
      voices: "Your voice library, including cloned voices",
    },
    config: [
      ["`apiKey`", "`string`", "", "`ELEVENLABS_API_KEY`"],
      ["`voice`", "`string`", "Required for `speak`", ""],
      ["`model`", "`string`", '`"eleven_flash_v2_5"`', ""],
      ["`sttModel`", "`string`", '`"scribe_v1"`', ""],
      ["`stability`", "`number`", "Voice default", ""],
    ],
    native: {
      text: "`session.native` is the ElevenLabs text-to-speech socket while speech is streaming.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { elevenlabs } from "voiceai-sdk/elevenlabs";

        await using session = await createSession(elevenlabs({ voice: process.env.VOICE_ID }));
        const speech = session.speak("Hello there.");
        session.native.send(JSON.stringify({ text: " ", flush: true }));
        await speech;
      `,
    },
    limitations: [
      "`listen` fails with `unsupported`. Use `{ stt: deepgram(), tts: elevenlabs() }` for live conversations.",
      "`pause()` and `resume()` fail with `unsupported`.",
      "`speak` needs a voice id, from `listVoices` or your ElevenLabs dashboard.",
    ],
    how: [
      "Streamed text is buffered until a sentence boundary before it is sent, which keeps the voice's intonation natural.",
      "`interrupt()` closes the text-to-speech socket. The next `speak` opens a new one.",
      "`listVoices` calls the voices endpoint and maps each voice to `{ id, name, language }`.",
    ],
  },
  {
    id: "cartesia",
    name: "Cartesia",
    factory: "cartesia",
    lead: "Stream text-to-speech with Cartesia's Sonic models using cartesia(): word timings, many voices, and continuation across chunks. No Cartesia package needed.",
    intro: "`cartesia()` is a text-to-speech provider. It streams speech over Cartesia's WebSocket API and keeps one context per utterance, so text sent in pieces is spoken as one sentence.",
    packages: [],
    credentials: "`CARTESIA_API_KEY`",
    keyNote: "Set `CARTESIA_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Streaming speech in a pipeline",
    card: "Streaming speech with Sonic voices and word timings.",
    voice: "your-voice-id",
    caps: { stt: false, tts: true, s2s: false, streamingStt: false, streamingTts: true, wordTimings: true, diarization: false, voices: true, pause: false },
    notes: {
      stt: "Use a pipeline with a speech-to-text provider",
      wordTimings: "Timestamps are requested for every utterance",
    },
    config: [
      ["`apiKey`", "`string`", "", "`CARTESIA_API_KEY`"],
      ["`voice`", "`string`", "Required", ""],
      ["`model`", "`string`", '`"sonic-2"`', ""],
      ["`language`", "`string`", '`"en"`', ""],
    ],
    native: {
      text: "`session.native` is the Cartesia WebSocket.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { cartesia } from "voiceai-sdk/cartesia";

        await using session = await createSession(cartesia({ voice: process.env.VOICE_ID }));
        console.log(session.native.readyState);
      `,
    },
    limitations: [
      "`transcribe` and `listen` fail with `unsupported`. Pair Cartesia with a speech-to-text provider.",
      "`pause()` and `resume()` fail with `unsupported`.",
    ],
    how: [
      "Each `speak` call gets its own context id, and streamed text is sent with `continue: true` until the iterable ends.",
      "`interrupt()` cancels the current context. Audio already sent to the transport still plays.",
    ],
  },
  {
    id: "assemblyai",
    name: "AssemblyAI",
    factory: "assemblyai",
    lead: "Transcribe recordings and live audio with assemblyai(): streaming partials, word timings and speaker labels. No AssemblyAI package needed.",
    intro: "`assemblyai()` is a speech-to-text provider. `listen` uses AssemblyAI's streaming WebSocket and `transcribe` uploads the audio and waits for the transcript.",
    packages: [],
    credentials: "`ASSEMBLYAI_API_KEY`",
    keyNote: "Set `ASSEMBLYAI_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Transcripts with speaker labels",
    card: "Streaming and batch transcripts with speaker labels.",
    caps: { stt: true, tts: false, s2s: false, streamingStt: true, streamingTts: false, wordTimings: true, diarization: true, voices: false, pause: false },
    notes: {
      tts: "Use a pipeline with a text-to-speech provider",
      diarization: "Batch transcripts only",
    },
    config: [
      ["`apiKey`", "`string`", "", "`ASSEMBLYAI_API_KEY`"],
      ["`speechModel`", "`string`", "Provider default", ""],
      ["`speakerLabels`", "`boolean`", "`false`", ""],
      ["`pollIntervalMs`", "`number`", "`1000`", ""],
    ],
    native: {
      text: "`session.native` is the streaming socket while `listen` runs.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { assemblyai } from "voiceai-sdk/assemblyai";

        await using session = await createSession(assemblyai());
        session.native.send(JSON.stringify({ type: "ForceEndpoint" }));
      `,
    },
    limitations: [
      "`speak` fails with `unsupported`. Pair AssemblyAI with a text-to-speech provider.",
      "Speaker labels are available for `transcribe`, not for `listen`.",
    ],
    how: [
      "`transcribe` uploads the audio, creates a transcript, and polls until it completes or the session closes.",
      "Streaming turns map to `final` events. Unfinished turns are sent as `partial` events.",
    ],
  },
  {
    id: "google",
    name: "Google Cloud",
    factory: "google",
    lead: "Use Google Cloud Speech-to-Text and Text-to-Speech with google(): streaming recognition, many languages, and Google's voices.",
    intro: "`google()` wraps the official `@google-cloud/speech` and `@google-cloud/text-to-speech` clients, so it authenticates the way the rest of your Google Cloud code does.",
    packages: ["@google-cloud/speech", "@google-cloud/text-to-speech"],
    credentials: "`GOOGLE_APPLICATION_CREDENTIALS`",
    keyNote: "Set `GOOGLE_APPLICATION_CREDENTIALS` to a service account key file, or run where Application Default Credentials are available.",
    bestFor: "Apps already on Google Cloud",
    card: "Speech-to-Text and Text-to-Speech with your Google Cloud credentials.",
    voice: "en-US-Neural2-F",
    caps: { stt: true, tts: true, s2s: false, streamingStt: true, streamingTts: false, wordTimings: true, diarization: true, voices: true, pause: false },
    notes: {
      streamingTts: "Speech arrives as one chunk per `speak` call",
      diarization: "Depends on the model and language",
    },
    config: [
      ["`projectId`", "`string`", "From credentials", "`GOOGLE_CLOUD_PROJECT`"],
      ["`location`", "`string`", '`"global"`', ""],
      ["`model`", "`string`", "Provider default", ""],
      ["`voice`", "`string`", '`"en-US-Neural2-F"`', ""],
    ],
    native: {
      text: "`session.native` holds the two Google clients.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { google } from "voiceai-sdk/google";

        await using session = await createSession(google());
        const [voices] = await session.native.tts.listVoices({ languageCode: "de-DE" });
      `,
    },
    limitations: [
      "`speak` returns its audio in one chunk, so playback starts after the whole sentence is synthesized.",
      "`pause()` and `resume()` fail with `unsupported`.",
      "Streaming recognition streams are limited in length by Google. The SDK reopens the stream before the limit, which can split a sentence.",
    ],
    how: [
      "Each session opens one streaming recognize call per `listen` and maps results to `partial` and `final` events.",
      "Text-to-speech requests ask for `LINEAR16` or `MULAW` to match the session's `encoding`.",
    ],
  },
  {
    id: "azure",
    name: "Azure Speech",
    factory: "azure",
    lead: "Use Azure AI Speech with azure(): continuous recognition, neural voices with word boundaries, and regional endpoints.",
    intro: "`azure()` wraps `microsoft-cognitiveservices-speech-sdk`. Each session holds one recognizer and one synthesizer, created in the region you configure.",
    packages: ["microsoft-cognitiveservices-speech-sdk"],
    credentials: "`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`",
    keyNote: "Set `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` on your server, and keep them out of browser bundles.",
    bestFor: "Apps on Azure, and regional data residency",
    card: "Continuous recognition and neural voices in your Azure region.",
    voice: "en-US-AvaMultilingualNeural",
    caps: { stt: true, tts: true, s2s: false, streamingStt: true, streamingTts: true, wordTimings: true, diarization: true, voices: true, pause: true },
    notes: {
      wordTimings: "From word boundary events",
      diarization: "Uses conversation transcription; depends on the region",
    },
    config: [
      ["`key`", "`string`", "", "`AZURE_SPEECH_KEY`"],
      ["`region`", "`string`", "", "`AZURE_SPEECH_REGION`"],
      ["`voice`", "`string`", '`"en-US-AvaMultilingualNeural"`', ""],
      ["`endpoint`", "`string`", "Regional default", ""],
    ],
    native: {
      text: "`session.native` holds the recognizer and synthesizer.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { azure } from "voiceai-sdk/azure";

        await using session = await createSession(azure());
        session.native.recognizer.properties.setProperty("SpeechServiceResponse_PostProcessingOption", "TrueText");
      `,
    },
    limitations: [
      "Diarization is not available in every region. An unsupported region fails with `unsupported`.",
      "The factory option is `key`, not `apiKey`, to match Azure's naming. The session option `key` is unrelated.",
    ],
    how: [
      "`listen` runs continuous recognition. `recognizing` events become `partial`, `recognized` events become `final`.",
      "`interrupt()` stops the synthesizer and drops audio it has not sent yet.",
    ],
  },
  {
    id: "aws",
    name: "AWS",
    factory: "aws",
    lead: "Use Amazon Transcribe and Amazon Polly with aws(): streaming transcripts, speaker labels, and Polly voices, with your AWS credentials.",
    intro: "`aws()` wraps `@aws-sdk/client-transcribe-streaming` for speech-to-text and `@aws-sdk/client-polly` for text-to-speech. Credentials come from the default AWS provider chain.",
    packages: ["@aws-sdk/client-transcribe-streaming", "@aws-sdk/client-polly"],
    credentials: "AWS credentials, `AWS_REGION`",
    keyNote: "Use any credentials the AWS SDK finds: environment variables, a shared profile, or an IAM role. Set `AWS_REGION`.",
    bestFor: "Apps already on AWS",
    card: "Amazon Transcribe and Polly with your AWS credentials.",
    voice: "Joanna",
    caps: { stt: true, tts: true, s2s: false, streamingStt: true, streamingTts: true, wordTimings: true, diarization: true, voices: true, pause: false },
    notes: {
      stt: "`transcribe` streams the file through Transcribe streaming",
      wordTimings: "Polly speech marks for speech; item times for transcripts",
      diarization: "Set `showSpeakerLabel: true`",
    },
    config: [
      ["`region`", "`string`", "", "`AWS_REGION`"],
      ["`voice`", "`string`", '`"Joanna"`', ""],
      ["`engine`", "`string`", '`"neural"`', ""],
      ["`showSpeakerLabel`", "`boolean`", "`false`", ""],
      ["`credentials`", "AWS credentials", "Default provider chain", ""],
    ],
    native: {
      text: "`session.native` holds the two AWS clients.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { aws } from "voiceai-sdk/aws";
        import { DescribeVoicesCommand } from "@aws-sdk/client-polly";

        await using session = await createSession(aws());
        const { Voices } = await session.native.polly.send(new DescribeVoicesCommand({ Engine: "neural" }));
      `,
    },
    limitations: [
      "`pause()` and `resume()` fail with `unsupported`.",
      "Batch transcription jobs (S3 input) are not used. `transcribe` streams the audio, so very long files take as long as they play.",
    ],
    how: [
      "`listen` opens one `StartStreamTranscription` call and maps partial results to `partial` events.",
      "`speak` calls `SynthesizeSpeech` and streams the response body as chunks.",
    ],
  },
  {
    id: "gladia",
    name: "Gladia",
    factory: "gladia",
    lead: "Transcribe live and recorded audio with gladia(): streaming partials, word timings, speaker labels, and language detection. No Gladia package needed.",
    intro: "`gladia()` is a speech-to-text provider. `listen` starts a live session over Gladia's WebSocket API and `transcribe` uses its pre-recorded endpoint.",
    packages: [],
    credentials: "`GLADIA_API_KEY`",
    keyNote: "Set `GLADIA_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Multilingual transcripts",
    card: "Live and batch transcripts with language detection.",
    caps: { stt: true, tts: false, s2s: false, streamingStt: true, streamingTts: false, wordTimings: true, diarization: true, voices: false, pause: false },
    notes: {
      tts: "Use a pipeline with a text-to-speech provider",
      diarization: "Batch transcripts only",
    },
    config: [
      ["`apiKey`", "`string`", "", "`GLADIA_API_KEY`"],
      ["`detectLanguage`", "`boolean`", "`false`", ""],
      ["`diarization`", "`boolean`", "`false`", ""],
    ],
    native: {
      text: "`session.native` is the live session socket while `listen` runs.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { gladia } from "voiceai-sdk/gladia";

        await using session = await createSession(gladia());
        session.native.send(JSON.stringify({ type: "stop_recording" }));
      `,
    },
    limitations: [
      "`speak` fails with `unsupported`. Pair Gladia with a text-to-speech provider.",
      "With `detectLanguage`, the `language` session option is ignored only if you leave it unset. Setting both fails with `unsupported`.",
    ],
    how: [
      "`listen` first creates a live session over HTTP, then connects to the WebSocket URL it returns.",
      "Detected languages are reported on each final result's `language` field.",
    ],
  },
  {
    id: "speechmatics",
    name: "Speechmatics",
    factory: "speechmatics",
    lead: "Transcribe live and recorded audio with speechmatics(): real-time partials, speaker labels, and custom vocabulary. No Speechmatics package needed.",
    intro: "`speechmatics()` is a speech-to-text provider. `listen` uses the real-time WebSocket API and `transcribe` submits a batch job and waits for it.",
    packages: [],
    credentials: "`SPEECHMATICS_API_KEY`",
    keyNote: "Set `SPEECHMATICS_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Transcripts with speaker labels",
    card: "Real-time and batch transcripts with speaker labels.",
    caps: { stt: true, tts: false, s2s: false, streamingStt: true, streamingTts: false, wordTimings: true, diarization: true, voices: false, pause: false },
    notes: {
      tts: "Use a pipeline with a text-to-speech provider",
      diarization: "Set `diarization: \"speaker\"`",
    },
    config: [
      ["`apiKey`", "`string`", "", "`SPEECHMATICS_API_KEY`"],
      ["`operatingPoint`", '`"standard" | "enhanced"`', '`"enhanced"`', ""],
      ["`diarization`", '`"none" | "speaker"`', '`"none"`', ""],
      ["`vocabulary`", "`string[]`", "`[]`", ""],
    ],
    native: {
      text: "`session.native` is the real-time socket while `listen` runs.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { speechmatics } from "voiceai-sdk/speechmatics";

        await using session = await createSession(speechmatics());
        session.native.send(JSON.stringify({ message: "EndOfStream", last_seq_no: 0 }));
      `,
    },
    limitations: ["`speak` fails with `unsupported`. Pair Speechmatics with a text-to-speech provider."],
    how: [
      "`AddPartialTranscript` messages become `partial` events and `AddTranscript` messages become `final` events.",
      "`vocabulary` is sent as additional vocabulary in the transcription config.",
    ],
  },
  {
    id: "rime",
    name: "Rime",
    factory: "rime",
    lead: "Stream text-to-speech with Rime voices using rime(): conversational voices built for phone calls. No Rime package needed.",
    intro: "`rime()` is a text-to-speech provider. It streams speech over Rime's WebSocket API and can return telephony audio directly.",
    packages: [],
    credentials: "`RIME_API_KEY`",
    keyNote: "Set `RIME_API_KEY` on your server, and keep it out of browser bundles.",
    bestFor: "Phone agents in a pipeline",
    card: "Streaming speech with voices built for phone calls.",
    voice: "your-voice-id",
    caps: { stt: false, tts: true, s2s: false, streamingStt: false, streamingTts: true, wordTimings: false, diarization: false, voices: true, pause: false },
    notes: {
      stt: "Use a pipeline with a speech-to-text provider",
      wordTimings: "Not returned",
    },
    config: [
      ["`apiKey`", "`string`", "", "`RIME_API_KEY`"],
      ["`voice`", "`string`", "Required", ""],
      ["`model`", "`string`", "Provider default", ""],
    ],
    native: {
      text: "`session.native` is the Rime WebSocket while speech is streaming.",
      code: `
        import { createSession } from "voiceai-sdk";
        import { rime } from "voiceai-sdk/rime";

        await using session = await createSession(rime({ voice: process.env.VOICE_ID }));
        console.log(session.native.url);
      `,
    },
    limitations: [
      "`transcribe` and `listen` fail with `unsupported`. Pair Rime with a speech-to-text provider.",
      "`wordTimings` is `false`, so transcripts of what was spoken come from the text you sent, not from the audio.",
    ],
    how: [
      "When the session `encoding` is `mulaw`, Rime returns 8 kHz mu-law directly and the SDK doesn't resample.",
      "`interrupt()` sends a clear message and drops queued audio.",
    ],
  },
];

/* ---------- Pages ---------- */

const yes = (b: boolean) => (b ? "Yes" : "No");
const tableCell = (b: boolean, noteText?: string) => [yes(b), noteText ?? ""];

function supportsTable(pr: Provider): Block {
  const c = pr.caps;
  const n = pr.notes;
  const row = (feature: string, key: keyof Caps | "interruptions", value: boolean) => [feature, ...tableCell(value, n[key])];
  return table(
    ["Feature", "Support", "Notes"],
    [
      row("Speech-to-text (`transcribe`)", "stt", c.stt),
      row("Streaming transcripts (`listen`)", "streamingStt", c.streamingStt),
      row("Text-to-speech (`speak`)", "tts", c.tts),
      row("Streaming speech", "streamingTts", c.streamingTts),
      row("Speech-to-speech", "s2s", c.s2s),
      row("Word timings", "wordTimings", c.wordTimings),
      row("Speaker labels", "diarization", c.diarization),
      row("Interruptions", "interruptions", c.streamingTts),
      row("Voice list (`listVoices`)", "voices", c.voices),
      row("`pause()` and `resume()`", "pause", c.pause),
    ],
  );
}

const H = "__HEAD__";

// A code block whose first line is the provider's imports, added after dedenting.
function pts(pr: Provider, src: string): Block {
  const b = ts(src);
  return b.type === "code" ? { ...b, code: b.code.replace(H, head(pr)) } : b;
}

function head(pr: Provider) {
  return `import { createSession } from "voiceai-sdk";\nimport { ${pr.factory} } from "voiceai-sdk/${pr.factory}";`;
}

function factoryCall(pr: Provider) {
  return pr.voice?.startsWith("your-") ? `${pr.factory}({ voice: process.env.VOICE_ID })` : `${pr.factory}()`;
}

function quickstart(pr: Provider): Block[] {
  const c = pr.caps;
  if (c.s2s) {
    return [
      pts(pr, `
        ${H}

        await using session = await createSession(${factoryCall(pr)});
        const result = await session.transcribe(await Bun.file("question.wav").bytes());
        console.log(result.text);

        const reply = await session.speak("Thanks for calling. How can I help?");
        console.log(reply.durationMs);
      `),
      p(`This prints what was said in \`question.wav\` and the length of the spoken reply. \`await using\` closes the Realtime connection when the block ends.`),
    ];
  }
  if (c.stt) {
    return [
      pts(pr, `
        ${H}

        await using session = await createSession(${factoryCall(pr)});
        const result = await session.transcribe(await Bun.file("meeting.wav").bytes());
        console.log(result.ok, result.text);
      `),
      p("This prints `true` and the transcript. If the file has no speech, `ok` is `false` and `reason` is `\"no_speech\"`. `await using` closes the session when the block ends."),
    ];
  }
  return [
    pts(pr, `
      ${H}

      await using session = await createSession(${factoryCall(pr)});
      const speech = await session.speak("Your order has shipped.", { format: "wav" });
      await Bun.write("shipped.wav", speech.audio);
    `),
    p("This writes the spoken sentence to `shipped.wav`. `await using` closes the session when the block ends."),
  ];
}

function featureSections(pr: Provider): Block[] {
  const c = pr.caps;
  const out: Block[] = [];
  if (c.streamingStt) {
    out.push(
      h2("Stream transcripts"),
      p("Iterate `session.listen` to get partial transcripts while someone speaks and a final one when they stop."),
      pts(pr, `
        ${H}

        await using session = await createSession(${factoryCall(pr)}, { language: "en", sampleRate: 16000 });

        for await (const t of session.listen(microphone())) {
          if (t.type === "final") console.log(\`[\${t.startMs}ms] \${t.text}\`);
        }
      `),
      p("`microphone()` stands for any `AsyncIterable<Uint8Array>` of 16-bit PCM, such as a transport or a file stream."),
    );
  } else if (c.stt) {
    out.push(
      h2("Transcribe recordings"),
      p("`transcribe` accepts bytes, a `Blob`, or a stream, and resolves when the whole file is processed."),
      pts(pr, `
        ${H}

        await using session = await createSession(${factoryCall(pr)});
        const result = await session.transcribe(await Bun.file("voicemail.mp3").bytes());

        for (const word of result.words) console.log(word.startMs, word.text);
      `),
    );
  }
  if (c.tts) {
    out.push(
      h2("Speak"),
      p(
        c.streamingTts
          ? "Iterate `session.speak` to send audio as it is produced. Pass an async iterable of text, such as a model's output, and speech starts before the text is finished."
          : "Await `session.speak` for the whole clip, or iterate it for chunks.",
      ),
      pts(pr, `
        ${H}

        await using session = await createSession(${factoryCall(pr)});

        for await (const chunk of session.speak("Let me check that for you.")) {
          player.write(chunk.data);
        }
      `),
    );
    if (c.voices) {
      out.push(
        h3("Voices"),
        p(`\`listVoices\` returns the voices you can pass as \`voice\`.${pr.voice && !pr.voice.startsWith("your-") ? ` The default is \`${pr.voice}\`.` : ""}`),
        ts(`
          import { listVoices } from "voiceai-sdk";
          import { ${pr.factory} } from "voiceai-sdk/${pr.factory}";

          const voices = await listVoices(${pr.factory}());
          console.log(voices.filter((v) => v.language.startsWith("en")).map((v) => v.id));
        `),
      );
    }
  }
  if (c.s2s) {
    out.push(
      h2("Hold a conversation"),
      p("Without a handler, `converse` lets the model answer on its own using `instructions`. With a handler, your text is spoken instead."),
      pts(pr, `
        ${H}
        import { twilioMediaStream } from "voiceai-sdk/twilio";

        await using session = await createSession(${pr.factory}({ instructions: "You book table reservations." }), {
          encoding: "mulaw",
          sampleRate: 8000,
        });
        session.connect(twilioMediaStream(ws));
        await session.converse();
      `),
    );
  } else if (c.streamingStt && c.tts) {
    out.push(
      h2("Hold a conversation"),
      p("`converse` calls your handler for each final transcript and speaks what it returns. Return an async iterable to start speaking before the reply is complete."),
      pts(pr, `
        ${H}

        await using session = await createSession(${factoryCall(pr)});
        session.connect(transport);
        await session.converse(async (text, { signal }) => model.stream(text, { signal }));
      `),
    );
  } else {
    const needStt = !c.streamingStt;
    const pair = needStt
      ? `{ stt: deepgram(), tts: ${factoryCall(pr)} }`
      : `{ stt: ${factoryCall(pr)}, tts: elevenlabs({ voice: process.env.VOICE_ID }) }`;
    const otherImport = needStt
      ? 'import { deepgram } from "voiceai-sdk/deepgram";'
      : 'import { elevenlabs } from "voiceai-sdk/elevenlabs";';
    out.push(
      h2("Use it in a pipeline"),
      p(
        needStt
          ? `${pr.name} ${c.stt ? "doesn't stream transcripts" : "only speaks"}. For a conversation, combine it with a provider that streams transcripts.`
          : `${pr.name} only transcribes. For a conversation, combine it with a provider that speaks.`,
      ),
      pts(pr, `
        ${H}
        ${otherImport}

        await using session = await createSession(${pair});
        await session.converse(async (text) => answer(text));
      `),
    );
  }
  return out;
}

// Browser tab titles, in the reference site's "<Name> in TypeScript: <what it does>" form.
const META_TITLE: Record<string, string> = {
  local: "Whisper and Piper on your machine",
  openai: "speech-to-speech voice agents",
  deepgram: "streaming transcripts and Aura voices",
  elevenlabs: "streaming voices and transcripts",
  cartesia: "streaming text-to-speech",
  assemblyai: "streaming transcripts and speaker labels",
  google: "Speech-to-Text and Text-to-Speech",
  azure: "recognition and neural voices",
  aws: "Transcribe and Polly",
  gladia: "live transcripts and language detection",
  speechmatics: "real-time transcripts and speaker labels",
  rime: "voices for phone calls",
};

function providerPage(pr: Provider): DocPage {
  const pkgs = ["voiceai-sdk", ...pr.packages];
  return {
    slug: `providers/${pr.id}`,
    title: pr.name,
    description: pr.lead,
    metaTitle: `${pr.name.replace(/ \(.*\)$/, "")} in TypeScript: ${META_TITLE[pr.id]}`,
    section: "Providers",
    blocks: [
      p(pr.intro),
      h2("Install"),
      install(...pkgs),
      p(pr.keyNote),
      h2("Quickstart"),
      ...quickstart(pr),
      h2("What it supports"),
      supportsTable(pr),
      p("The [capability matrix](/docs/providers#what-each-provider-supports) compares these with every other provider."),
      ...featureSections(pr),
      h2("Configuration"),
      p(`Pass options to \`${pr.factory}()\`. Options that have an environment variable fall back to it.`),
      table(["Option", "Type", "Default", "Env var"], pr.config),
      ...(pr.configNote ? [p(pr.configNote)] : []),
      h2("Call the API directly"),
      p(pr.native.text),
      ts(pr.native.code),
      warn(undefined, "Native calls skip the SDK's checks and are not portable to other providers. See [Native API](/docs/reference/native)."),
      h2("Limitations"),
      ul(...pr.limitations),
      h2("How it works"),
      ul(...pr.how),
      h2("Next steps"),
      ul(
        "[Lifecycle and cleanup](/docs/concepts/lifecycle-and-cleanup)",
        "[Give your agent a voice](/docs/guides/give-your-agent-a-voice)",
        "[Compare providers](/docs/providers): the same features on every other provider",
      ),
    ],
  };
}

const check = (b: boolean) => (b ? "Yes" : "—");

const compare: DocPage = {
  slug: "providers",
  title: "Compare providers",
  description:
    "Compare Local (Whisper), OpenAI Realtime, Deepgram, ElevenLabs, Cartesia, AssemblyAI, Google Cloud, Azure Speech, AWS, Gladia, Speechmatics, Rime, and Mock.",
  section: "Providers",
  blocks: [
    note(
      "Developer preview",
      "The adapters and capabilities on this page describe the planned 1.0 release. They are placeholders while the SDK is in preview and may change before release.",
    ),
    p(
      "A provider is where speech is processed. You pick one by importing its factory from a subpath and passing it to `createSession`. The rest of your code stays the same when you switch.",
    ),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { deepgram } from "voiceai-sdk/deepgram";

      await using session = await createSession(deepgram());
    `),
    p(
      'The provider is the first argument to `createSession`, not an option. To move this code to AssemblyAI, `import { assemblyai } from "voiceai-sdk/assemblyai"` and pass `assemblyai()` instead.',
    ),
    p(
      "Google Cloud, Azure Speech, and AWS wrap the vendor's SDK, which you install next to VoiceAI SDK. The other providers call the provider's HTTP or WebSocket API directly, so they need no package besides VoiceAI SDK.",
    ),
    p(
      "Not sure where to start? [Choose a provider](/docs/getting-started/choose-a-provider) maps common needs to a provider. Adapters that other people publish and maintain are on [Community providers](/docs/providers/community).",
    ),
    h2("At a glance"),
    table(
      ["Provider", "Factory", "Credentials", "Best for"],
      [
        ...PROVIDERS.map((pr) => [
          `@[${pr.id}] [${pr.name}](/docs/providers/${pr.id})`,
          `\`${pr.factory}()\` from \`/${pr.factory}\``,
          pr.credentials,
          pr.bestFor,
        ]),
        ["[Mock](/docs/providers/mock)", "`mock()` from `/mock`", "None", "Unit tests"],
      ],
    ),
    h2("What each provider supports"),
    p(
      "Providers differ in direction, streaming, word timings, speaker labels and voices. A pipeline such as `{ stt: deepgram(), tts: cartesia() }` takes its speech-to-text flags from the first provider and its text-to-speech flags from the second. [Capabilities](/docs/reference/capabilities) explains each flag.",
    ),
    table(
      ["Provider", "STT", "Streaming STT", "TTS", "Streaming TTS", "Speech-to-speech", "Word timings", "Speakers"],
      [
        ...PROVIDERS.map((pr) => [
          `[${pr.name}](/docs/providers/${pr.id})`,
          check(pr.caps.stt),
          check(pr.caps.streamingStt),
          check(pr.caps.tts),
          check(pr.caps.streamingTts),
          check(pr.caps.s2s),
          check(pr.caps.wordTimings),
          check(pr.caps.diarization),
        ]),
        ["[Mock](/docs/providers/mock)", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes", "Yes"],
      ],
    ),
    h2("Speech-to-speech in one sentence"),
    p(
      "A speech-to-speech provider hears and answers in one model, so there is no text step to wait for. A pipeline puts your own model between a speech-to-text and a text-to-speech provider, so you choose the model and the voice separately. See [How it works](/docs/concepts/how-it-works).",
    ),
    h2("Provider pages"),
    cards(2, [
      ...PROVIDERS.map((pr) => ({ title: pr.name, text: pr.card, href: `/docs/providers/${pr.id}`, mark: pr.id })),
      { title: "Mock", text: "An in-process fake with scripted transcripts and silent audio.", href: "/docs/providers/mock", icon: "memory-stick" as const },
      { title: "Community providers", text: "Adapters that other people publish and maintain.", href: "/docs/providers/community", icon: "users" as const },
      { title: "Write a provider", text: "Adapt any other speech service to the same API.", href: "/docs/providers/custom", icon: "plug" as const },
    ]),
  ],
};

const mock: DocPage = {
  slug: "providers/mock",
  title: "Mock",
  description: "Run voice sessions inside your test process with mock(): scripted transcripts, fake audio, and silent speech. No network and no key.",
  section: "Providers",
  blocks: [
    p(
      "`mock()` is an in-process provider. It implements every session method and reports every capability as supported, so code written against it runs unchanged on a real provider.",
    ),
    h2("Install"),
    install("voiceai-sdk"),
    p("There is nothing else to install and no key to set."),
    h2("Quickstart"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock());
      const result = await session.transcribe(mock.audio("cancel my order"));
      console.log(result.text);
    `),
    p("This prints `cancel my order`. `mock.audio(text)` returns bytes that mock transcribes back to that text."),
    h2("Script transcripts"),
    p("Pass `transcripts` to control what `listen` yields. Each string becomes one final transcript, in order, regardless of the audio sent."),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { mock } from "voiceai-sdk/mock";

      await using session = await createSession(mock({ transcripts: ["hi", "what are your hours?"] }));
      const replies: string[] = [];

      await session.converse(async (text) => {
        replies.push(text);
        return "We open at nine.";
      });

      console.log(replies);
    `),
    p("`converse` resolves when the script runs out, so the test ends on its own."),
    h2("What it supports"),
    table(
      ["Feature", "Behavior"],
      [
        ["`transcribe`", "Returns the text encoded by `mock.audio`, or `ok: false` with `no_speech` for any other bytes"],
        ["`listen`", "Yields scripted transcripts, each as one `partial` then one `final`"],
        ["`speak`", "Returns silent PCM about as long as the text would take to say"],
        ["`listVoices`", "Returns two fake voices, `mock-a` and `mock-b`"],
        ["Events", "Emits `speech.start`, `speech.end`, and `transcript` in the same order as real providers"],
        ["Errors", "`mock({ fail: \"rate_limited\" })` makes the next call throw that `VoiceError` code"],
      ],
    ),
    h2("Limitations"),
    ul(
      "Mock doesn't recognize real speech. Audio not made with `mock.audio` comes back as `no_speech`.",
      "Timings are simulated. Don't use mock to measure latency.",
    ),
    h2("Next steps"),
    ul("[Test with mock()](/docs/guides/testing-with-mock)", "[Errors](/docs/reference/errors)"),
  ],
};

const community: DocPage = {
  slug: "providers/community",
  title: "Community providers",
  description: "Provider adapters that other people publish and maintain, and how to list yours here.",
  section: "Providers",
  blocks: [
    p(
      "A community provider is an npm package that exports a factory built with the provider interface from [Write a provider](/docs/providers/custom). It works with `createSession` like any built-in provider.",
    ),
    note(
      undefined,
      "Community adapters are not reviewed or tested by the VoiceAI SDK maintainers. Read the code and check which capabilities it declares before you send it audio.",
    ),
    h2("Listed adapters"),
    p("No community adapters are listed yet. This page lists adapters once they pass the conformance suite."),
    h2("Use a community provider"),
    ts(`
      import { createSession } from "voiceai-sdk";
      import { acme } from "voiceai-acme";

      await using session = await createSession(acme({ apiKey: process.env.ACME_API_KEY }));
      console.log(session.capabilities);
    `),
    h2("List your adapter"),
    ol("Run the conformance suite against your adapter and fix every failure.", "Publish it to npm with `voiceai-sdk` as a peer dependency.", "Open a pull request that adds a row to this page, with a link to the passing test run."),
  ],
};

const custom: DocPage = {
  slug: "providers/custom",
  title: "Write a provider",
  description: "Adapt any speech service to the VoiceAI SDK session API with defineProvider, and test it with the conformance suite.",
  section: "Providers",
  blocks: [
    p(
      "A provider is a factory that returns an object describing what it can do and how to do it. The SDK handles sessions, keys, events, `await using`, and errors; your adapter only talks to the service.",
    ),
    h2("The shape of a provider"),
    ts(`
      import { defineProvider } from "voiceai-sdk/provider";

      export const acme = defineProvider((options: { apiKey?: string } = {}) => ({
        name: "acme",
        capabilities: { streamingStt: true, streamingTts: false, speechToSpeech: false, wordTimings: true, diarization: false, interruptions: false, voices: false },
        async transcribe(audio, ctx) {
          const res = await fetch("https://api.acme.example/v1/transcribe", {
            method: "POST",
            headers: { authorization: \`Bearer \${options.apiKey ?? process.env.ACME_API_KEY}\` },
            body: audio,
            signal: ctx.signal,
          });
          const body = await res.json();
          return { ok: body.text.length > 0, text: body.text, words: body.words, language: body.language, durationMs: body.duration_ms };
        },
      }));
    `),
    tip(undefined, "Declare a capability only when the service really supports it. The SDK turns every undeclared option into an `unsupported` error for you."),
    h2("Methods you can implement"),
    table(
      ["Method", "Needed for"],
      [
        ["`transcribe(audio, ctx)`", "`session.transcribe`"],
        ["`listen(stream, ctx)`", "`session.listen` and `converse`"],
        ["`speak(text, ctx)`", "`session.speak` and `say`"],
        ["`listVoices()`", "`listVoices`"],
        ["`close()`", "Releasing sockets when the session closes"],
      ],
    ),
    p("Leave out the methods the service can't do. Calling them on a session fails with `unsupported`."),
    h2("Map errors"),
    p("Throw `VoiceError` with the closest code, so callers can handle every provider the same way."),
    ts(`
      import { VoiceError } from "voiceai-sdk";

      if (res.status === 401) throw new VoiceError("auth", { provider: "acme" });
      if (res.status === 429) throw new VoiceError("rate_limited", { provider: "acme" });
    `),
    h2("Run the conformance suite"),
    p("The suite runs the same checks the built-in adapters pass, against your factory."),
    ts(`
      import { conformance } from "voiceai-sdk/provider/testing";
      import { acme } from "./acme";

      conformance(acme(), { audio: "./fixtures" });
    `),
    h2("Next steps"),
    ul("[Community providers](/docs/providers/community): list your adapter", "[Capabilities](/docs/reference/capabilities)", "[Errors](/docs/reference/errors)"),
  ],
};

export const providerPages: DocPage[] = [compare, ...PROVIDERS.map(providerPage), mock, community, custom];
