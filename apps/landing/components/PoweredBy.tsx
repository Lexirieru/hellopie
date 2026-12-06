// "Built on" then "Powered by" (#99): the services HelloPie really runs on, as logo rows. "Built on" is the
// Base stack plus NEAR AI Cloud for the model (files in public/partners, each from the brand's own site or kit,
// sources in public/partners/SOURCES.md, not recoloured or edited). "Powered by" is the rest, sliding sideways in
// a loop (files in public/brands/powered, from design/brands); it is drawn twice so the loop is seamless, pauses
// on hover and stands still for reduced motion. Logos link nowhere.
// Under it, "Works with": the apps a Mind can use today (the app's Connections list, apps/fe
// data/apps.tsx, plus Telegram), each logo with its name (plain, like the row above), sliding the other way.

import type { ComponentType } from "react";
import {
  GmailLogo,
  GoogleCalendarLogo,
  GoogleDocsLogo,
  GoogleDriveLogo,
  GoogleMeetLogo,
  GoogleSheetsLogo,
  NotionLogo,
  OutlookLogo,
  SlackLogo,
  TelegramLogo,
  ZoomLogo,
} from "./AppLogos";

// Built on (the move to Base). h = height in px at desktop size, tuned so they look the same size.
// `native`: for a file with no viewBox, drawn at its own size and zoomed. Bloxchain and ENS are their marks with
// the name beside them (like Base); Uniswap's file is its horizontal logo, mark and wordmark. x402 asks to be
// contacted before its logo is used on a website, so it is its name, as text.
type Partner = { name: string; file?: string; h: number; label?: string; native?: [number, number] };
export const PARTNERS: Partner[] = [
  { file: "base.svg", name: "Base", h: 30, label: "Base" },
  { file: "bloxchain.svg", name: "Bloxchain", h: 30, label: "Bloxchain" },
  { file: "ens.svg", name: "ENS", h: 34, label: "ENS" },
  { file: "uniswap.svg", name: "Uniswap", h: 36 },
  { file: "near-ai.svg", name: "NEAR AI Cloud", h: 26 },
  { file: "lifi.svg", name: "LI.FI", h: 40 },
  { name: "x402", h: 36, label: "x402" },
];

/** One partner logo at height `h` (px, times --logo-k / --stack-k from the caller's `k`). */
export function PartnerLogo({ p, k, labelClass }: { p: Partner; k: string; labelClass: string }) {
  const img = p.file ? (
    p.native ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/partners/${p.file}`} alt={p.label ? "" : p.name} width={p.native[0]} height={p.native[1]} className="max-w-none" style={{ zoom: `calc(${p.h / p.native[1]} * ${k})` }} />
    ) : (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/partners/${p.file}`} alt={p.label ? "" : p.name} className="w-auto max-w-none" style={{ height: `calc(${p.h}px * ${k})` }} />
    )
  ) : null;
  return (
    <>
      {img}
      {p.label && (
        <span className={labelClass}>
          {p.label}
          {p.file && p.label !== p.name && <span className="sr-only"> ({p.name})</span>}
        </span>
      )}
    </>
  );
}

// The rest of what HelloPie runs on, sliding in a loop. h tuned so the logos look the same size (wide
// wordmarks lower, square marks taller). Z.ai has only its Z tile, so GLM's name sits beside it. Google is not
// here: its brand rules forbid the logo in marketing.
const LOGOS = [
  { file: "mastra.svg", name: "Mastra", h: 34 },
  { file: "composio.svg", name: "Composio", h: 34 },
  { file: "zai.svg", name: "GLM by Z.ai", h: 40, label: "GLM" },
  { file: "qwen.svg", name: "Qwen", h: 36 },
  { file: "agentmail.svg", name: "AgentMail", h: 34 },
];

function Partners() {
  return (
    <ul className="grid w-full max-w-[1200px] grid-cols-2 items-center justify-items-center gap-x-6 gap-y-10 px-5 lg:flex lg:justify-between lg:gap-8">
      {PARTNERS.map((p) => (
        // Seven on phones: the last one takes the whole row, centred, instead of sitting alone on the left.
        <li key={p.name} className="flex h-14 items-center gap-3 max-lg:last:col-span-2">
          <PartnerLogo p={p} k="var(--logo-k, 1)" labelClass="whitespace-nowrap text-[calc(26px*var(--logo-k,1))] font-semibold tracking-[-0.6px] text-[var(--color-text)]" />
        </li>
      ))}
    </ul>
  );
}

function Row({ hidden }: { hidden?: boolean }) {
  // the list twice per row, so even a 2560 px screen never sees the end of it
  return (
    <ul className="marquee-row flex shrink-0 items-center gap-24 pr-24" aria-hidden={hidden || undefined}>
      {[...LOGOS, ...LOGOS].map((l, i) => (
        <li key={i} className={`flex h-14 items-center ${i >= LOGOS.length ? "marquee-dup" : ""}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/brands/powered/${l.file}`}
            alt={hidden || i >= LOGOS.length || l.label ? "" : l.name}
            className="marquee-logo w-auto max-w-none"
            style={{ height: `calc(${l.h}px * var(--logo-k, 1))` }}
          />
          {l.label && (
            <span className="ml-3 whitespace-nowrap text-[calc(26px*var(--logo-k,1))] font-semibold tracking-[-0.6px] text-[var(--color-text)]" aria-hidden={hidden || i >= LOGOS.length || undefined}>
              {l.label}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

const APPS: [ComponentType<{ className?: string }>, string][] = [
  [TelegramLogo, "Telegram"],
  [GmailLogo, "Gmail"],
  [GoogleCalendarLogo, "Google Calendar"],
  [GoogleSheetsLogo, "Google Sheets"],
  [NotionLogo, "Notion"],
  [GoogleMeetLogo, "Google Meet"],
  [SlackLogo, "Slack"],
  [GoogleDocsLogo, "Google Docs"],
  [ZoomLogo, "Zoom"],
  [GoogleDriveLogo, "Google Drive"],
  [OutlookLogo, "Outlook"],
];

function AppRow({ hidden }: { hidden?: boolean }) {
  return (
    <ul className="marquee-row flex shrink-0 items-center gap-14 pr-14 md:gap-20 md:pr-20" aria-hidden={hidden || undefined}>
      {APPS.map(([L, name]) => (
        <li key={name} className="flex h-14 items-center gap-3 whitespace-nowrap text-[17px] font-medium text-[var(--color-text)] md:text-[20px]">
          <L className="size-7 md:size-8" />
          {name}
        </li>
      ))}
    </ul>
  );
}

export function PoweredBy() {
  return (
    <section aria-label="Built on" className="flex flex-col items-center gap-8 pb-4 pt-16 [--logo-k:0.75] md:[--logo-k:1]">
      <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-3)]">Built on</p>
      <Partners />
      <p className="max-w-[560px] px-5 text-center text-[15px] leading-[1.5] text-[var(--color-text-2)]">
        Base carries the money, Bloxchain governs the Mind&apos;s account, ENS names each Mind and Uniswap converts USDC to EURC; NEAR AI Cloud runs the Mind&apos;s model in a private TEE.
      </p>
      <p className="mt-6 text-[13px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-3)]">Powered by</p>
      <div className="marquee relative w-full overflow-hidden">
        <div className="marquee-track flex w-max">
          <Row />
          <Row hidden />
        </div>
      </div>
      <p className="mt-6 text-[13px] font-medium uppercase tracking-[0.14em] text-[var(--color-text-3)]">Works with</p>
      <div className="marquee relative w-full overflow-hidden">
        <div className="marquee-track marquee-reverse flex w-max">
          <AppRow />
          <AppRow hidden />
        </div>
      </div>
    </section>
  );
}
