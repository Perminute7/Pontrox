import Link from "next/link";

export const metadata = { title: "Terms of use · Pontrox" };

export default function Terms() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-ink">
      <Link href="/" className="text-sm underline">
        ← Back to Pontrox
      </Link>
      <h1 className="mt-4 text-3xl font-bold">Terms of use</h1>
      <p className="mt-3 rounded border border-amber-500 bg-amber-50 p-3 text-sm">
        Draft. Replace the [placeholders] and have a legal professional review this before launch.
      </p>
      <div className="mt-6 space-y-5 text-sm leading-6">
        <section>
          <h2 className="text-lg font-semibold">1. Who we are</h2>
          <p>Pontrox is operated by [your name or company], [country]. Contact: [your email].</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">2. What Pontrox does</h2>
          <p>
            Pontrox uses AI to turn descriptions, photos and files into 3D designs, drawings and explanations. Output is generated
            automatically and can contain mistakes.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">3. No engineering or professional advice</h2>
          <p>
            Designs, drawings, calculations and plans are starting points. They are not engineering, safety, medical or legal advice.
            Always have anything that carries load, moves, heats, or could cause injury or damage reviewed by a qualified person
            before you make or use it. You use the output at your own risk.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">4. Your account and credits</h2>
          <p>
            You sign in with Google or an email link. AI features use daily credits that reset at midnight UTC. We may change limits,
            prices or features at any time.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">5. Your content</h2>
          <p>
            You keep ownership of what you upload and create. You give us permission to process it only to run the service for you.
            Do not upload anything you do not have the right to use, or anything unlawful, private or harmful. If you use Pontrox
            for school or work, follow your institution&apos;s or employer&apos;s rules on AI assistance.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">6. Acceptable use</h2>
          <p>
            Do not use Pontrox to design weapons or anything intended to cause harm, to break the law, to attack or overload the
            service, or to resell access without permission.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">7. Availability and liability</h2>
          <p>
            The service is provided as is, without promises that it will be uninterrupted or error-free. To the extent the law allows,
            we are not liable for indirect or consequential loss, or for loss arising from use of generated designs.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">8. Changes and ending</h2>
          <p>
            We may update these terms and will post the new version here. You can stop using Pontrox at any time and ask us to delete
            your account and data. We may suspend accounts that break these terms.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">9. Governing law</h2>
          <p>These terms are governed by the laws of [South Africa / your jurisdiction].</p>
        </section>
        <p className="text-xs text-ink-soft">Last updated: [date]</p>
      </div>
    </main>
  );
}