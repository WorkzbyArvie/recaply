import Link from "next/link";
import { redirect } from "next/navigation";
import type { CSSProperties } from "react";
import { getAuthUserId } from "@/lib/auth/session";
import { Icon, type IconName } from "@/components/icons";
import { HeroDemo } from "@/components/landing/HeroDemo";
import { LandingMotion } from "@/components/landing/LandingMotion";

export const metadata = { title: { absolute: "Recaply: turn your notes into reviewers" } };

const MODES: { icon: IconName; title: string; text: string }[] = [
  { icon: "check", title: "Quick Scan", text: "A cheat sheet of key points, bold terms, definitions and formulas." },
  { icon: "edit", title: "Guided Notes", text: "Deeper explanations and examples, with one click back to the exact slide or page." },
  { icon: "refresh", title: "Flashcards", text: "Flip, rate yourself Got it, Shaky or Missed, and weak cards come back first." },
  { icon: "alert", title: "Practice Quiz", text: "Multiple choice, true or false and recall questions, graded with explanations." },
  { icon: "leaf", title: "Low-Strain mode", text: "Bigger, calmer text and softer visuals for late-night study." },
  { icon: "camera", title: "Photo-friendly", text: "Snap whiteboards and notebooks. Unsure words are flagged so you can fix them fast." },
];

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "upload", title: "Upload", text: "Slides (.pptx), PDFs, Word docs, or photos of notes and whiteboards." },
  { icon: "layers", title: "Recaply organises", text: "Text becomes topics, terms and questions, each linked to its source." },
  { icon: "check", title: "You review", text: "Pick the mode that suits your energy, and track what you've mastered." },
];

const delay = (i: number) => ({ "--i": i }) as CSSProperties;

export default async function Landing() {
  if (await getAuthUserId()) redirect("/dashboard");

  return (
    <div className="landing-scene">
      <LandingMotion />
      {/* Decorative 3D blobs (CSS only; colors come from theme tokens). "front" ones float above the glass for depth. */}
      <div className="blobs" aria-hidden="true">
        <span className="blob b1" data-depth="2" />
        <span className="blob b3" data-depth="1" />
        <span className="blob b5" data-depth="3" />
        <span className="ring r1" data-depth="1" />
        <span className="ring r2" data-depth="2" />
      </div>
      <div className="blobs blobs-front" aria-hidden="true">
        <span className="blob b2" data-depth="4" />
        <span className="blob b4" data-depth="5" />
      </div>

      <div className="landing">
        <header className="landing-nav glass-pill enter" style={delay(0)}>
          <Link href="/" className="brand">
            <span className="brand-mark"><Icon name="logo" size={22} /></span> Recaply
          </Link>
          <nav className="row" aria-label="Account">
            <Link href="/login" className="btn btn-ghost">Log in</Link>
            <Link href="/register" className="btn btn-primary btn-shine">Get started</Link>
          </nav>
        </header>

        <main>
          <section className="hero">
            <div className="stack hero-copy">
              <span className="badge enter" style={{ ...delay(1), width: "fit-content" }}>
                <span className="pulse-dot" /> For coursework, board exams and certifications
              </span>
              <h1 className="display enter" style={delay(2)}>
                Turn your slides and notes into a <span className="mark">reviewer</span> you&rsquo;ll actually use.
              </h1>
              <p className="hero-sub muted enter" style={delay(3)}>
                Upload what your teacher gave you. Recaply builds cheat sheets, guided notes, flashcards and practice quizzes,
                each one linked back to the exact slide, page or photo it came from.
              </p>
              <div className="row enter" style={delay(4)}>
                <Link href="/register" className="btn btn-primary btn-lg btn-shine">
                  Start reviewing free <Icon name="up" size={18} style={{ rotate: "90deg" }} />
                </Link>
                <Link href="/login" className="btn btn-lg">I have an account</Link>
              </div>
              <ul className="row trust enter" style={delay(5)} aria-label="Highlights">
                <li><Icon name="check" size={16} /> Private by default</li>
                <li><Icon name="check" size={16} /> PPTX, PDF, DOCX &amp; photos</li>
                <li><Icon name="check" size={16} /> Light &amp; dark themes</li>
              </ul>
            </div>
            <div className="enter enter-right" style={delay(3)}>
              <HeroDemo />
            </div>
          </section>

          <section className="landing-section stack" aria-labelledby="modes-h">
            <div className="section-head" data-reveal>
              <span className="eyebrow">Study modes</span>
              <h2 id="modes-h" className="section-title">Five ways to review the same material</h2>
              <p className="muted">One upload, many moods. Switch any time; your progress follows you.</p>
            </div>
            <ul className="grid list">
              {MODES.map((m, i) => (
                <li key={m.title} className="card glass feature stack" data-reveal data-tilt style={delay(i)}>
                  <span className="brand-mark"><Icon name={m.icon} size={20} /></span>
                  <h3>{m.title}</h3>
                  <p className="muted" style={{ margin: 0 }}>{m.text}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="landing-section stack" aria-labelledby="how-h">
            <div className="section-head" data-reveal>
              <span className="eyebrow">How it works</span>
              <h2 id="how-h" className="section-title">From pile of slides to ready in minutes</h2>
            </div>
            <ol className="steps list">
              {STEPS.map((s, i) => (
                <li key={s.title} className="card glass step stack" data-reveal style={delay(i)}>
                  <span className="row" style={{ gap: 12 }}>
                    <span className="step-num">{i + 1}</span>
                    <span className="brand-mark"><Icon name={s.icon} size={20} /></span>
                  </span>
                  <h3>{s.title}</h3>
                  <p className="muted" style={{ margin: 0 }}>{s.text}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className="landing-section" data-reveal>
            <div className="glass cta stack">
              <span className="brand-mark cta-mark"><Icon name="logo" size={28} /></span>
              <h2 className="section-title" style={{ margin: 0 }}>Ready for your next exam?</h2>
              <p className="muted" style={{ margin: 0 }}>Make an account and upload your first file in under a minute.</p>
              <div className="row" style={{ justifyContent: "center" }}>
                <Link href="/register" className="btn btn-primary btn-lg btn-shine">Create your account</Link>
              </div>
            </div>
          </section>
        </main>

        <footer className="landing-footer muted">© {new Date().getFullYear()} Recaply</footer>
      </div>
    </div>
  );
}
