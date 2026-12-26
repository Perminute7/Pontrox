import Link from "next/link";

export const metadata = { title: "Privacy policy · Pontrox" };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-ink">
      <Link href="/" className="text-sm underline">
        ← Back to Pontrox
      </Link>
      <h1 className="mt-4 text-3xl font-bold">Privacy policy</h1>
      <p className="mt-3 rounded border border-amber-500 bg-amber-50 p-3 text-sm">
        Draft. Replace the [placeholders] and have a legal professional review this before launch, including what South
        Africa&apos;s POPIA requires.
      </p>
      <div className="mt-6 space-y-5 text-sm leading-6">
        <section>
          <h2 className="text-lg font-semibold">Who is responsible</h2>
          <p>[Your name or company], [country]. Contact: [your email].</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">What we collect</h2>
          <ul className="list-disc pl-5">
            <li>Your email address and basic profile details from Google, or your email if you use a sign-in link.</li>
            <li>Your saved designs (their descriptions, settings and design code) and, if you import one, the STEP file inside the project.</li>
            <li>How many AI credits you use each day.</li>
            <li>Technical logs such as errors and request timing. We do not log the content of uploaded papers.</li>
          </ul>
        </section>
        <section>
          <h2 className="text-lg font-semibold">How AI processing works</h2>
          <p>
            Your descriptions, chat messages and any photo or PDF you upload to Paper-to-Project are sent to Google&apos;s Gemini AI
            service to produce a result. Pontrox does not keep uploaded papers. Google&apos;s own terms describe how it handles
            this data, and on some plans Google may use content to improve its products. Do not upload anything private or
            confidential.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Where data is stored</h2>
          <p>
            Accounts and saved projects are stored with our database provider (Supabase). Some settings and your latest design are
            also kept in your browser&apos;s local storage on your device.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Your rights</h2>
          <p>
            You can ask to see, correct or delete your data, or delete your account, by emailing [your email]. We keep data only as
            long as your account exists or the law requires.
          </p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Children</h2>
          <p>Pontrox is not intended for children under [13 / 18]. Do not use it if you are under that age.</p>
        </section>
        <section>
          <h2 className="text-lg font-semibold">Changes</h2>
          <p>We will post any changes here.</p>
        </section>
        <p className="text-xs text-ink-soft">Last updated: [date]</p>
      </div>
    </main>
  );
}