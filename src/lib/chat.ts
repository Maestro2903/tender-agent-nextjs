/**
 * The Ask page in the browser: send on Enter (Shift + Enter for a new line, never while an IME is
 * composing), a stop button while the agent reads, an input that grows with the text, auto-scroll only
 * when the reader is already at the bottom, copy and retry. Runs on every page load (the page router keeps
 * this module alive), and binds only to elements on the current page.
 */
type Turn = { role: "user" | "assistant"; content: string };
type Source = { tenderId: string; fileId: string; page: number; href: string };
type Reply = { html: string; answer: string; sources: Source[]; meta: string; error?: string };

const ICON = {
  spark: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.94 14.06 4 12l5.94-2.06L12 4l2.06 5.94L20 12l-5.94 2.06L12 20z"/></svg>',
  copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  file: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>',
  chev: '<svg class="chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  retry: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M8 16H3v5"/></svg>',
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

let copyBound = false;

export function initChat() {
  for (const el of Array.from(document.querySelectorAll("select[data-autosubmit]"))) {
    const s = el as unknown as HTMLSelectElement;
    s.addEventListener("change", () => s.form?.requestSubmit());
  }

  // Copy any answer (delegated once; answers arrive after load too).
  if (!copyBound) {
    copyBound = true;
    document.addEventListener("click", async (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-copy-answer]");
      if (!btn) return;
      const answer = btn.closest(".msg-body")?.querySelector<HTMLElement>(".answer");
      if (!answer) return;
      const clone = answer.cloneNode(true) as HTMLElement;
      clone.querySelectorAll(".cite").forEach((c) => c.replaceWith(` [${c.textContent}]`));
      try {
        await navigator.clipboard.writeText(clone.innerText.replace(/\n{3,}/g, "\n\n").trim());
        btn.innerHTML = ICON.check;
        btn.classList.add("done");
        setTimeout(() => {
          btn.innerHTML = ICON.copy;
          btn.classList.remove("done");
        }, 1600);
      } catch {}
    });
  }

  const form = document.querySelector<HTMLFormElement>("form[data-ask]");
  if (!form) return;
  const ids = JSON.parse(form.dataset.ids!) as string[];
  const history = JSON.parse(form.dataset.history || "[]") as Turn[];
  const ta = form.querySelector<HTMLTextAreaElement>("textarea")!;
  const send = form.querySelector<HTMLButtonElement>("[data-send]")!;
  const err = form.querySelector<HTMLElement>("[data-error]")!;
  const status = form.querySelector<HTMLElement>("[data-status]")!;
  const thread = document.querySelector<HTMLElement>("[data-thread]")!;
  const scroller = document.querySelector<HTMLElement>("[data-scroll]")!;
  const greeting = document.querySelector<HTMLElement>("[data-greeting]");
  const suggest = document.querySelector<HTMLElement>("[data-suggest]");
  const page = document.querySelector<HTMLElement>("[data-chatpage]");
  // Empty chat: greeting, composer and suggestions sit centred; the first message moves the composer down.
  const setEmpty = (on: boolean) => {
    page?.classList.toggle("is-empty", on);
    if (greeting) greeting.hidden = !on;
    if (suggest) suggest.hidden = !on;
  };
  const toBottom = document.querySelector<HTMLButtonElement>("[data-tobottom]")!;
  let pending: AbortController | null = null;

  // ---- scrolling: follow new content only while the reader is at the bottom
  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const scrollDown = (smooth = false) => scroller.scrollTo({ top: scroller.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  const syncButton = () => (toBottom.hidden = nearBottom());
  scroller.addEventListener("scroll", syncButton, { passive: true });
  toBottom.addEventListener("click", () => scrollDown(true));
  scrollDown();
  syncButton();

  // ---- composer: grow with the text (field-sizing does it natively where supported)
  const grow = () => {
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  };
  const sync = () => {
    send.disabled = !pending && !ta.value.trim();
    grow();
  };
  ta.addEventListener("input", sync);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      if (!pending && ta.value.trim()) form.requestSubmit();
    }
  });
  sync();
  if (ta.value) ta.focus();

  document.querySelectorAll<HTMLButtonElement>("[data-prompt]").forEach((b) =>
    b.addEventListener("click", () => {
      ta.value = b.dataset.prompt!;
      sync();
      form.requestSubmit();
    }),
  );

  const setBusy = (busy: boolean) => {
    form.toggleAttribute("data-busy", busy);
    send.setAttribute("aria-label", busy ? "Stop" : "Send");
    sync();
  };

  const userMsg = (text: string) => {
    const el = document.createElement("div");
    el.className = "msg user enter";
    el.innerHTML = `<div class="bubble">${esc(text)}</div><div class="msg-meta">You, just now</div>`;
    return el;
  };

  const agentMsg = () => {
    const el = document.createElement("div");
    el.className = "msg agent enter";
    el.innerHTML = `<span class="avatar-ai" aria-hidden="true">${ICON.spark}</span><div class="msg-body"><div class="thinking" role="status"><span class="shimmer">Reading the documents</span><span class="elapsed">0s</span></div></div>`;
    return el;
  };

  const ask = async (question: string, retryOf?: HTMLElement) => {
    err.hidden = true;
    setEmpty(false);
    const q = retryOf ?? userMsg(question);
    if (!retryOf) thread.appendChild(q);
    const a = agentMsg();
    thread.appendChild(a);
    scrollDown(true);
    const started = Date.now();
    const elapsed = a.querySelector<HTMLElement>(".elapsed")!;
    const tick = setInterval(() => (elapsed.textContent = `${Math.round((Date.now() - started) / 1000)}s`), 1000);
    pending = new AbortController();
    setBusy(true);
    status.textContent = "The agent is reading the documents";
    try {
      const r = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenderIds: ids, question, history: history.slice(-8) }),
        signal: pending.signal,
      });
      const data = (await r.json()) as Reply;
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      const follow = nearBottom();
      const body = a.querySelector<HTMLElement>(".msg-body")!;
      const sources = data.sources.length
        ? `<details class="sources"><summary>${ICON.file}${data.sources.length} source${data.sources.length === 1 ? "" : "s"}${ICON.chev}</summary><ul>${data.sources
            .map((s, i) => `<li><a href="${esc(s.href)}" target="_blank" rel="noopener" data-astro-prefetch="false"><span class="src-n">${i + 1}</span>${ids.length > 1 ? `${esc(s.tenderId)} · ` : ""}${esc(s.fileId)}, page ${s.page}</a></li>`)
            .join("")}</ul></details>`
        : "";
      body.innerHTML = `<div class="answer">${data.html}</div>${sources}<div class="msg-actions"><button type="button" class="act" data-copy-answer aria-label="Copy answer" title="Copy">${ICON.copy}</button><span class="act-meta">${esc(data.meta)} · ${Math.round((Date.now() - started) / 1000)}s</span></div>`;
      history.push({ role: "user", content: question }, { role: "assistant", content: data.answer });
      status.textContent = "Answer ready";
      if (follow) scrollDown(true);
      else syncButton();
    } catch (x) {
      a.remove();
      if ((x as Error).name === "AbortError") {
        ta.value = question; // stopped: put the question back to edit or resend
        q.remove();
        status.textContent = "Stopped";
      } else {
        err.innerHTML = `<span>The agent could not answer: ${esc((x as Error).message)}. Check the model keys in Settings.</span><button type="button" class="btn sm" data-retry>${ICON.retry}Try again</button>`;
        err.hidden = false;
        err.querySelector<HTMLButtonElement>("[data-retry]")!.addEventListener("click", () => ask(question, q), { once: true });
        status.textContent = "The agent could not answer";
      }
      if (!thread.children.length) setEmpty(true);
    } finally {
      clearInterval(tick);
      pending = null;
      setBusy(false);
      ta.focus();
    }
  };

  form.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      e.stopImmediatePropagation(); // handled here, not by the page router
      if (pending) {
        pending.abort();
        return;
      }
      const question = ta.value.trim();
      if (!question) return;
      ta.value = "";
      sync();
      ask(question);
    },
    true,
  );
}
