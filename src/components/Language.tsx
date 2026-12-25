"use client";
/** Settings, Language. A cookie on this browser, so a shared login can still be read in two languages. */
import { type Lang, LANGS } from "@/lib/i18n";
import { Icon } from "./Icon";

const NOTE: Record<Lang, string> = { en: "The language the app is written in", hi: "मेन्यू, बटन और सूचनाएँ", ta: "மெனு, பொத்தான்கள் மற்றும் செய்திகள்" };
export function Language({ now }: { now: Lang }) {
  const pick = (l: Lang) => {
    document.cookie = `td_lang=${l}; path=/; max-age=31536000; samesite=lax`;
    location.reload();
  };
  return (
    <section className="sp-card langs" role="radiogroup" aria-label="Language">
      {(Object.keys(LANGS) as Lang[]).map((l) => <button key={l} type="button" role="radio" aria-checked={l === now} lang={l} translate="no" onClick={() => l !== now && pick(l)}><span><b>{LANGS[l]}</b><small>{NOTE[l]}</small></span>{l === now && <Icon name="check" size={16} />}</button>)}
    </section>
  );
}
