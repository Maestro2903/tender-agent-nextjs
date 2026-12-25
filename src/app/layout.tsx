import "@/styles/global.css";
import "@/styles/frame.css";
import "@/styles/surface.css";
import "@/styles/records.css";
import "@/styles/products.css";
import "@/styles/calendar.css";
import "@/styles/office.css";
import "@/styles/settings.css";
import "@/styles/touch.css";
import "@/styles/motion.css";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Mukta, Noto_Sans_Tamil } from "next/font/google";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Translate } from "@/components/Translate";
import { langOf } from "@/lib/i18n";

// One family for everything, served from our own address; Mukta draws the Hindi in GeM's documents.
const sans = Geist({ subsets: ["latin"], variable: "--f-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--f-mono" });
const tamil = Noto_Sans_Tamil({ subsets: ["tamil"], weight: ["400", "500", "600"], variable: "--f-tamil", preload: false });
const hindi = Mukta({ subsets: ["devanagari"], weight: ["400", "500", "600"], variable: "--f-hindi", preload: false });

export const metadata: Metadata = {
  // no title here: each page writes its own <title> (Page.tsx), and the first one on the page wins
  description: "Government tenders, read and scored against your products",
  icons: { icon: "/favicon.svg", apple: "/apple-icon.png" },
  appleWebApp: { capable: true, title: "Tender desk", statusBarStyle: "default" },
  robots: { index: false },
};
export const viewport: Viewport = {
  viewportFit: "cover", // reach under the notch and the home bar; touch.css keeps the controls clear of them
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

// Before the first paint, so a remembered theme never flashes.
const THEME = `try{const t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch{}`;
// Focus rings only for people who move with the keyboard (see :focus-visible in global.css).
const KEYS = `addEventListener("keydown",e=>{if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&/^(Tab|Arrow|Home$|End$|[jk]$)/.test(e.key))document.documentElement.dataset.keys=""},true);addEventListener("pointerdown",()=>{delete document.documentElement.dataset.keys},true)`;

// A tablet starts with the sidebar as icons, whatever was chosen on a wider screen.
const TABLET = `{const m=matchMedia("(min-width:768px) and (max-width:1100px)"),d=document.documentElement,o=d.dataset.side;const f=()=>{if(m.matches)d.dataset.side="collapsed";else if(o)d.dataset.side=o;else delete d.dataset.side};f();m.addEventListener("change",f)}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The sidebar can fold to icons; the choice is a cookie so the server draws it right on the first paint.
  const jar = await cookies(), folded = jar.get("td_side")?.value === "collapsed", lang = langOf(jar.get("td_lang")?.value);
  return (
    <html lang={lang === "en" ? "en-IN" : lang} className={`${sans.variable} ${mono.variable} ${hindi.variable} ${tamil.variable}`} data-side={folded ? "collapsed" : undefined} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `${THEME};${KEYS};${TABLET}` }} />
      </head>
      <body>{children}<Translate lang={lang} /></body>
    </html>
  );
}
