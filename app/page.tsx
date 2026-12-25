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
            VoiceAI SDK developer preview
            <ArrowIcon />
          </Link>
          <h1 id="hero-title" className={h.display}>
            Give your agent a voice.
          </h1>
          <p className={h.heroLede}>
            Add real-time voice to your app with one session. Run each stage on the device, on your server, or in
            the cloud, and fall back when one fails.
          </p>
          <HeroActions />
        </section>

        <div className={h.steps}>
          <div className={h.step}>
            <p className={h.eyebrow}>Install</p>
            <code className={h.chip}>
              <span className={h.kw}>npm</span>
              <span className={h.plain}> </span>
              <span className={h.kw}>pack</span>
              <span className={h.plain}> -w </span>
              <span className={h.str}>voiceai-sdk</span>
            </code>
            <p className={h.note}>Built from source, not on npm yet</p>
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
              <span className={h.fn}>deepgram</span>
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
              Test with scripted audio, run Whisper, Moonshine and Kokoro on your own machine, or pick from
              seven cloud services, including ElevenLabs, Cartesia and Deepgram. The API stays the same.{" "}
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
                Follow live audio with partial and final transcripts, or hand over a recording. Silence comes back
                as ok: false, not a throw.
              </p>
            </div>
            <TranscribeDiagram />
          </div>
          <div className={h.feature}>
            <div className={h.featureHead}>
              <h3>Speak as you write</h3>
              <p>
                Pass a string or a model&apos;s live output. Speech starts with the first sentence, before the
                reply is finished.
              </p>
            </div>
            <SpeakDiagram />
          </div>
          <div className={h.feature}>
            <div className={h.featureHead}>
              <h3>Control the conversation</h3>
              <p>
                Callers can interrupt. The reply stops, and the history keeps only what they heard, so your agent
                knows where it was cut off.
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
                Scripted conversations, interruptions and failures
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
