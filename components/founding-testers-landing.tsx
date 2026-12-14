import Link from "next/link";
import type { ReactNode } from "react";
import { MealCaddieLogo } from "./mealcaddie-logo";
import { WaitlistForm } from "./waitlist-form";
import { ProductScreenshot } from "./product-screenshot";

const actionClass = "inline-flex min-h-12 items-center justify-center rounded-xl bg-pine px-6 py-3 text-center font-bold text-white transition-colors hover:bg-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pine";
const questions = [
  ["Who is this for?", "Anyone who plans dinner and shops for their household. Tell us what a typical week looks like."],
  ["How are testers selected?", "We review applications and invite small groups with different needs. You’ll need an invitation to get access."],
  ["What does beta access include?", "Selected testers get Free or temporary Plus access. No card or subscription is required. Access lasts for your testing period."],
  ["How long will I participate?", "Participation normally lasts 30 days from acceptance, capped at December 31, 2026 at 11:59 PM Central Time. Your invitation and participation notice explain your dates. Applying does not start that period."],
  ["What happens to my application?", "The beta team uses your answers to review your application and contact you about this beta. General marketing updates are a separate, optional choice that does not affect selection. Please leave medical details and other sensitive information out of your answers."],
  ["Can I use MealCaddie for food allergies?", "Allergy-dependent, free-from and unverified dietary AI generation is temporarily restricted. Recipes and shopping lists are not certified allergy-safe. Check ingredient labels and the full Dietary Safety Notice before use."],
];

/** Presentation only: intake, authentication, invitation and product gates remain authoritative. */
export function FoundingTestersLanding({ accepting, children }: { accepting: boolean; children?: ReactNode }) {
  const applicationHref = children ? "#apply" : "/beta#apply";
  return <main className="min-h-screen bg-cream text-ink">
    <a href="#founding-introduction" className="sr-only focus:not-sr-only focus:block focus:bg-white focus:p-4">Skip to main content</a>
    <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-8">
      <Link href="/" aria-label="MealCaddie home"><MealCaddieLogo /></Link>
      <nav aria-label="Main" className="flex flex-wrap gap-x-5 text-sm font-semibold text-pine"><a href="#how-it-works" className="min-h-11 py-3 underline underline-offset-4">How it works</a><Link href="/auth/sign-in" className="min-h-11 py-3 underline underline-offset-4">Participant sign-in</Link></nav>
    </header>
    <section id="founding-introduction" aria-labelledby="founding-heading" className="mx-auto grid max-w-6xl items-center gap-9 px-4 pb-14 pt-6 sm:px-8 sm:pt-10 lg:grid-cols-[1.25fr_1fr] lg:gap-14 lg:pb-20">
      <div><p className="text-sm font-bold uppercase tracking-[.16em] text-pine">MealCaddie Founding Testers</p>
        <h1 id="founding-heading" className="mt-5 max-w-2xl font-display text-4xl font-bold leading-[1.12] tracking-tight sm:text-5xl lg:text-6xl">Make dinner easier.</h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink/85">Plan dinners, use what you have, and shop for what’s missing.</p>
        <p className="mt-5 max-w-xl leading-relaxed">Try MealCaddie and tell us what works in your kitchen.</p>
        <a href={applicationHref} className={`${actionClass} mt-7 w-full sm:w-auto`}>Apply to Be a Founding Tester</a>
        <Link href="/explore" className="mt-3 inline-flex min-h-11 items-center py-3 font-semibold text-pine underline sm:ml-4">Explore a sample dinner</Link>
        <p className="mt-4 text-sm leading-relaxed">Invitation-only beta · Free early access · No payment information</p>
        <p role="status" className="mt-2 max-w-xl text-sm text-pine">{accepting ? "Applications are open. Access is by invitation." : "Applications are currently closed."}</p>
      </div>
      <figure className="relative mx-auto w-full max-w-md rounded-[2rem] border border-pine/15 bg-parchment p-6 shadow-sm sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-4"><p className="font-display text-xl font-bold text-pine">From plan to grocery aisle.</p><span aria-hidden="true" className="text-3xl text-pine">↗</span></div>
        <div className="mx-auto max-w-[245px] overflow-hidden rounded-3xl border border-pine/20 bg-white shadow-halo"><ProductScreenshot title="Shop" src="/founding-testers/shop.jpg" alt="MealCaddie Shop preview showing the grocery list and ingredient needs for selected meals." width={375} height={865} sizes="245px" priority className="h-auto w-full" /></div>
        <figcaption className="mt-5 text-center text-xs leading-relaxed text-ink/75">Preview with sample data.</figcaption>
      </figure>
    </section>
    <section id="how-it-works" aria-labelledby="how-heading" className="bg-pine px-4 py-12 text-white sm:px-8 sm:py-16"><div className="mx-auto max-w-6xl"><p className="text-sm font-bold uppercase tracking-widest text-parchment">One everyday routine</p><h2 id="how-heading" className="mt-3 font-display text-3xl font-bold sm:text-4xl">Plan. Shop. Cook.</h2><div className="mt-8 grid gap-7 sm:grid-cols-3">{[
      ["01", "Plan", "Start with your week.", "Choose dinners that fit your time, budget, and pantry."],
      ["02", "Shop", "Know what you need.", "See what you have and what you still need."],
      ["03", "Cook", "Keep dinner within reach.", "Open your recipe when it’s time to cook."],
    ].map(([number, title, heading, description]) => <article key={title} className="border-t border-white/30 pt-5"><p className="text-sm font-semibold text-parchment">{number} / {title}</p><h3 className="mt-3 text-xl font-bold">{heading}</h3><p className="mt-3 leading-relaxed text-white/90">{description}</p></article>)}</div></div></section>
    <section aria-labelledby="preview-heading" className="mx-auto max-w-6xl px-4 py-14 sm:px-8 sm:py-20"><p className="text-sm font-bold uppercase tracking-widest text-pine">A look inside</p><h2 id="preview-heading" className="mt-3 font-display text-3xl font-bold sm:text-4xl">Built around the details of dinner.</h2><div className="mt-8 grid items-start gap-7 lg:grid-cols-[1.6fr_1fr]">
      <figure className="rounded-3xl border border-pine/15 bg-white p-4 sm:p-6"><ProductScreenshot title="Pantry" src="/founding-testers/pantry.png" alt="Actual pantry preview with ingredient search, existing rice inventory, optional quantity and unit editing, and an amount-unknown explanation." width={1265} height={949} sizes="(max-width: 1023px) 100vw, 640px" className="h-auto w-full rounded-xl" /><figcaption className="mt-4 text-sm leading-relaxed">Search and add ingredients. Check any amounts you’re unsure of.</figcaption></figure>
      <figure className="rounded-3xl border border-pine/15 bg-parchment p-6"><div className="mx-auto max-w-[220px] overflow-hidden rounded-2xl border border-pine/20"><ProductScreenshot title="Cook" src="/founding-testers/cook.jpg" alt="MealCaddie Cook preview showing a synthetic Carrot Rice Soup recipe assigned to Monday, with a View Recipe action." width={305} height={858} sizes="220px" className="h-auto w-full" /></div><figcaption className="mt-4 text-sm leading-relaxed">See what’s planned and open the recipe.</figcaption></figure>
    </div><p className="mt-4 text-sm text-ink/75">Screenshots show demo accounts only. Testers may have Free or temporary Plus access. Plus syncs Pantry across devices.</p></section>
    <section aria-labelledby="participate-heading" className="border-y border-pine/15 bg-white px-4 py-12 sm:px-8"><div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-2"><div><p className="text-sm font-bold uppercase tracking-widest text-pine">Early access, honest feedback</p><h2 id="participate-heading" className="mt-3 font-display text-3xl font-bold">Try MealCaddie in your kitchen.</h2><p className="mt-4 leading-relaxed">Plan, shop, and cook as you normally would.</p><p className="mt-4 leading-relaxed">Tell us what helps or gets in your way. You can send feedback without turning on analytics.</p></div><div className="rounded-2xl bg-cream p-6"><h3 className="text-xl font-bold text-pine">What you receive</h3><ul className="mt-4 list-disc space-y-3 pl-5 leading-relaxed"><li>Free early access during your approved participation period.</li><li>An assigned Free or temporary Plus beta experience, without creating a subscription.</li><li>A direct way to help shape what MealCaddie improves next.</li></ul><p className="mt-5 text-sm leading-relaxed">Features may change. Testing offers no ownership, pay, or promise of future benefits.</p></div></div></section>
    <section aria-labelledby="next-heading" className="mx-auto max-w-6xl px-4 py-14 sm:px-8"><h2 id="next-heading" className="font-display text-3xl font-bold">How invitations work</h2><ol className="mt-7 grid gap-5 md:grid-cols-3">{[
      ["Apply", "Tell us about your routine. We review each application."],
      ["Review your invitation", "If selected, read the notice and sign in or set up an account with your invited email. Use that verified email, then return to accept."],
      ["Get started and share", "After accepting, set up your kitchen and plan your first week."],
    ].map(([title, text], index) => <li key={title} className="rounded-2xl border border-pine/20 p-5"><p className="text-sm font-bold text-pine">0{index + 1}</p><h3 className="mt-2 text-xl font-bold">{title}</h3><p className="mt-3 leading-relaxed">{text}</p></li>)}</ol></section>
    <section aria-labelledby="faq-heading" className="mx-auto max-w-3xl px-4 pb-14 sm:px-8"><h2 id="faq-heading" className="font-display text-3xl font-bold">A few things to know</h2><div className="mt-6 divide-y divide-pine/20 border-y border-pine/20">{questions.map(([question, answer]) => <details key={question} className="py-2"><summary className="min-h-12 cursor-pointer py-3 pr-2 font-bold text-pine focus-visible:outline focus-visible:outline-2 focus-visible:outline-pine">{question}</summary><p className="pb-4 leading-relaxed">{answer}</p></details>)}</div><p className="mt-5 text-sm leading-relaxed">Read the <Link className="font-semibold text-pine underline" href="/beta/privacy">beta privacy notice</Link>, <Link className="font-semibold text-pine underline" href="/legal/beta">participation agreement</Link> and <Link className="font-semibold text-pine underline" href="/legal/safety">complete Dietary Safety Notice</Link>.</p></section>
    <section aria-label="Apply after reading the FAQ" className="bg-parchment px-4 py-12 text-center sm:px-8"><h2 className="font-display text-3xl font-bold">Ready to apply?</h2><a className={`${actionClass} mt-6`} href={applicationHref}>Apply to Be a Founding Tester</a><p className="mt-4 text-sm">Access is by invitation after review.</p>{!accepting ? <p className="mt-2 text-sm font-semibold text-pine">Applications are currently closed.</p> : null}</section>
    {children}
    <footer className="mx-auto max-w-6xl px-4 py-10 sm:px-8"><details className="mb-6 rounded-xl border border-pine/20 p-4"><summary className="min-h-11 cursor-pointer py-2 font-semibold text-pine">Just looking for general product updates?</summary><p className="my-3 text-sm">This existing interest list is separate from beta applications. Joining does not apply for beta access or grant participation.</p><WaitlistForm /></details><nav aria-label="Legal and privacy" className="flex flex-wrap gap-x-5">{[["terms", "Terms"], ["privacy", "Privacy"], ["safety", "Dietary safety"], ["beta", "Beta participation"]].map(([key, label]) => <Link key={key} href={`/legal/${key}`} className="min-h-11 py-3 text-sm font-semibold text-pine underline">{label}</Link>)}</nav><p className="mt-3 text-sm leading-relaxed">MealCaddie · Questions? <a href="mailto:support@mealcaddie.app" className="text-pine underline">support@mealcaddie.app</a></p></footer>
  </main>;
}
