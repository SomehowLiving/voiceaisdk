import Link from "next/link";
import s from "@/components/site/site.module.css";
import h from "@/components/home/home.module.css";
import { SiteNav } from "@/components/site/SiteNav";
import { SiteFooter } from "@/components/site/SiteFooter";
import { ArrowIcon } from "@/components/site/icons";
import { HeroActions } from "@/components/site/CopyButtons";
import { ProvidersCarousel } from "@/components/home/ProvidersCarousel";
import { Closing } from "@/components/home/Closing";
import {
  ConversationDiagram,
  SpeakDiagram,
  SwapDiagram,
  TestsDiagram,
  TranscribeDiagram,
} from "@/components/home/Diagrams";
import { INSTALL_COMMAND, ROUTES } from "@/lib/site";

function Check() {
  return (
    <span className={h.check} aria-hidden="true">
      <svg viewBox="0 0 16 16">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </span>
  );
}

export default function Home() {
  return (
    <main className={`${s.page} ${h.page}`}>
      <SiteNav />
      <div className={s.frame} id="content">
        <section className={h.hero} aria-labelledby="hero-title">
          <Link className={h.intro} href={ROUTES.docs}>
            <span className={h.introDot} aria-hidden="true" />
            Introducing VoiceAI SDK 1.0
            <ArrowIcon />
          </Link>
          <h1 id="hero-title" className={h.display}>
            Give your agent a voice.
          </h1>
          <p className={h.heroLede}>
            Add real-time voice to your app with one import. Transcripts, voices, and audio across 12 cloud
            providers, Whisper, Piper, and Mock.
          </p>
          <HeroActions />
        </section>

        <div className={h.steps}>
          <div className={h.step}>
            <p className={h.eyebrow}>Install</p>
            <code className={h.chip}>
              <span className={h.kw}>bun</span>
              <span className={h.plain}> </span>
              <span className={h.kw}>add</span>
              <span className={h.plain}> </span>
              <span className={h.str}>voiceai-sdk</span>
            </code>
            <p className={h.note}>One package, every adapter included</p>
          </div>
          <div className={h.step}>
            <p className={h.eyebrow}>Create</p>
            <code className={h.chip}>
              <span className={h.kw}>await</span>
              <span className={h.plain}> </span>
              <span className={h.kw}>using</span>
              <span className={h.plain}> call </span>
              <span className={h.punct}>=</span>
              <span className={h.plain}> </span>
              <span className={h.kw}>await</span>
              <span className={h.plain}> </span>
              <span className={h.fn}>createSession</span>
              <span className={h.punct}>(</span>
              <span className={h.fn}>openai</span>
              <span className={h.punct}>(</span>
              <span className={h.punct}>)</span>
              <span className={h.punct}>)</span>
            </code>
            <p className={h.note}>Closed when the scope exits</p>
          </div>
          <div className={h.step}>
            <p className={h.eyebrow}>Speak</p>
            <code className={h.chip}>
              <span className={h.kw}>await</span>
              <span className={h.plain}> call</span>
              <span className={h.punct}>.</span>
              <span className={h.punct}>say</span>
              <span className={h.str}>`How can I help?`</span>
            </code>
            <p className={h.note}>Speech and transcripts on one session</p>
          </div>
        </div>

        <div className={s.hatch} aria-hidden="true" />

        <section className={h.cell} aria-labelledby="providers-title">
          <div className={h.head}>
            <h2 id="providers-title" className={h.title}>
              Local, cloud, or in-memory.
            </h2>
            <p className={h.lede}>
              Develop on your machine with Whisper and Piper, test with scripted audio, ship to OpenAI,
              Deepgram, ElevenLabs, Cartesia, AssemblyAI and more. The API stays the same.{" "}
              <Link href="/docs/reference/benchmarks">See how they benchmark</Link>.
            </p>
          </div>
          <ProvidersCarousel />
        </section>

        <section className={h.cell} aria-labelledby="swap-title">
          <div className={h.head}>
            <h2 id="swap-title" className={h.title}>
              Swap the adapter, keep the code.
            </h2>
            <p className={h.lede}>
              Every adapter passes the same conformance suite. Moving providers is an import change, not a
              rewrite.
            </p>
          </div>
          <SwapDiagram />
        </section>

        <section className={h.trio} aria-label="What a voice session can do">
          <div className={h.feature}>
            <div className={h.featureHead}>
              <h3>Transcribe speech</h3>
              <p>
                Streaming speech-to-text with partial and final transcripts, word timings and timeouts. Silence
                comes back as ok: false, not a throw.
              </p>
            </div>
            <TranscribeDiagram />
          </div>
          <div className={h.feature}>
            <div className={h.featureHead}>
              <h3>Speak in any voice</h3>
              <p>
                Stream text-to-speech in the voices your provider offers. Audio starts playing before the reply
                is finished.
              </p>
            </div>
            <SpeakDiagram />
          </div>
          <div className={h.feature}>
            <div className={h.featureHead}>
              <h3>Control the conversation</h3>
              <p>
                Connect, reconnect by id, let callers interrupt, pause or end a session. Each adapter declares
                what it supports.
              </p>
            </div>
            <ConversationDiagram />
          </div>
        </section>

        <section className={h.split} aria-labelledby="tests-title">
          <div className={h.splitText}>
            <h2 id="tests-title" className={h.title}>
              Tests run in-process.
            </h2>
            <p className={h.lede}>
              mock() keeps the voice session inside your test process. No microphone, no network, nothing to
              pay for.
            </p>
            <ul className={h.checks}>
              <li>
                <Check />
                The same API as the cloud adapters
              </li>
              <li>
                <Check />
                No API key and no network in CI
              </li>
              <li>
                <Check />
                Scripted audio, transcripts and voices, all in memory
              </li>
            </ul>
          </div>
          <TestsDiagram />
        </section>

        <div className={s.hatch} aria-hidden="true" />

        <Closing command={INSTALL_COMMAND} />
        <SiteFooter />
      </div>
    </main>
  );
}
