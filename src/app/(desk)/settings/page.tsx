import { Page } from "@/components/Page";
import { Behaviour } from "@/components/Behaviour";
import { Flash } from "@/components/Flash";
import { Icon } from "@/components/Icon";
import { DECISION_MODELS, MODEL_OPTIONS } from "@/agent/settings-options";
import type { SettingsView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const roleOptions = (role: string) => MODEL_OPTIONS.filter((m) => m.roles.includes(role));
// "Claude Sonnet 5.5, $2/$10 per M": input and output price per million tokens, short enough for a select.
const price = (m: (typeof MODEL_OPTIONS)[number]) => (m.inPerM ? `$${m.inPerM}/$${m.outPerM} per M` : "free");
const name = (m: (typeof MODEL_OPTIONS)[number]) => m.label.replace(/ \(OpenRouter\)/, "");
const KEY_USE: Record<string, string> = {
  ANTHROPIC_API_KEY: "Claude: fields, write-ups and Ask",
  OPENROUTER_API_KEY: "System 1 decision model, and Kimi",
  GEMINI_API_KEY: "Gemini models",
  TYPESAFE_API_KEY: "Jev directly from TypeSafe",
  BROWSERBASE_API_KEY: "Browserbase hosted browser",
};
const SECTIONS = [
  { id: "schedule", label: "Schedule", icon: "clock" },
  { id: "portals", label: "Portals", icon: "globe" },
  { id: "models", label: "Models", icon: "layers" },
  { id: "keys", label: "API keys", icon: "shield" },
  { id: "scoring", label: "Scoring", icon: "activity" },
] as const;
const PORTAL_SOURCE: Record<string, string> = { gem: "Listing API", cppp: "Public feed, 10 newest", tntenders: "Public feed, 10 newest" };

export default async function Route(props: PageProps) {
  const { settings: s, keys } = await load<SettingsView>("/settings");
  const sp = await query(props);
  const saved = sp.get("saved");
  const rescore = sp.get("rescore");
  const error = sp.get("error");
  const pctRow = (id: string, label: string, hint: string, value: number) => ({ id, label, hint, value: Math.round(value * 100), unit: "%" });
  const scoring = [
    { id: "shortlistScore", label: "Shortlist from score", hint: "Out of 100", value: s.thresholds.shortlistScore, unit: "" },
    { id: "reviewScore", label: "Review from score", hint: "Below this a tender is rejected", value: s.thresholds.reviewScore, unit: "" },
    pctRow("cMin", "Confidence to shortlist", "System 1's lowest confidence for a shortlist", s.thresholds.cMin),
    { id: "expiringHours", label: "Expiring within", hint: "Closes this soon: goes to the Expiring lane", value: s.thresholds.expiringHours, unit: "h" },
    pctRow("spotCheckRate", "Spot check of rejects", "Rejected tenders a person checks anyway", s.thresholds.spotCheckRate),
    pctRow("minVerifiedRatio", "Hide write-ups below", "Share of sentences verified against the PDF", s.thresholds.minVerifiedRatio),
    pctRow("maxEscalationShare", "Write-ups per run", "Of the tenders processed in a run", s.thresholds.maxEscalationShare),
    { id: "budgetUsdPerRun", label: "Model budget per run", hint: "The run stops calling models at this spend", value: s.budgetUsdPerRun, unit: "USD" },
    { id: "budgetUsdPerRead", label: "Budget to read one tender", hint: "For Read documents on a tender; scans are read twice", value: s.budgetUsdPerRead, unit: "USD" },
    { id: "maxTendersPerRun", label: "Tenders per run", hint: "The rest wait for the next run", value: s.maxTendersPerRun, unit: "" },
  ];
  return (
    <Page title="Settings">
      <div className="head"><h1>Settings</h1></div>
      {saved && <Flash title="Settings saved" text={rescore ? "The thresholds changed, so open tenders are scored again in the next run." : undefined} />}
      {error && <div className="notice bad" role="alert"><Icon name="alert" />{error === "time" ? "The run time must look like 08:00." : "Keep at least one search keyword."}</div>}

      <div className="setpage">
        <nav className="setnav" aria-label="Settings sections">
          {SECTIONS.map((x, ki) => <a key={ki} href={`#${x.id}`} data-setnav={x.id}><Icon name={x.icon} size={15} />{x.label}</a>)}
        </nav>

        <form className="setform" method="post" action="/api/settings" data-settings>
          <section className="sset" id="schedule" aria-labelledby="h-schedule">
            <h2 id="h-schedule">Schedule</h2>
            <p className="sset-sub">All times are IST. Checked every 10 minutes from 07:00 to 22:00, and about once an hour at night.</p>
            <div className="scard">
              <div className="srow">
                <div className="srow-l"><label htmlFor="runTime">Morning run</label></div>
                <div className="srow-r"><input id="runTime" name="runTime" type="time" defaultValue={s.runTime} required className="w-sm" /></div>
              </div>
              <div className="srow">
                <div className="srow-l"><span id="days-label" className="slabel">Run on</span></div>
                <div className="srow-r">
                  <div className="days" role="group" aria-labelledby="days-label">
                    {DAYS.map((d, i) => <label key={i}><input type="checkbox" name="runDays" value={i} defaultChecked={s.runDays.includes(i)} />{d}</label>)}
                  </div>
                </div>
              </div>
              <div className="srow">
                <div className="srow-l"><label htmlFor="reminders">Reminders</label><span className="shint">Times for undecided tenders, comma-separated. Sent only when something is waiting.</span></div>
                <div className="srow-r"><input id="reminders" name="reminders" type="text" defaultValue={s.reminders.join(", ")} placeholder="10:30, 16:00" /></div>
              </div>
              <div className="srow">
                <div className="srow-l"><label htmlFor="deadlineReminderDays">Bid deadline reminder</label><span className="shint">Before a tender marked Bid closes</span></div>
                <div className="srow-r"><span className="unit"><input id="deadlineReminderDays" name="deadlineReminderDays" type="number" min="0" max="30" defaultValue={s.deadlineReminderDays} className="w-xs" /><span>days</span></span></div>
              </div>
              <div className="srow">
                <div className="srow-l"><label htmlFor="notifyWebhook">Slack webhook</label><span className="shint">Alerts and reminders are also posted here. Optional.</span></div>
                <div className="srow-r"><input id="notifyWebhook" name="notifyWebhook" type="url" defaultValue={s.notifyWebhook} placeholder="https://hooks.slack.com/services/…" /></div>
              </div>
            </div>
          </section>

          <section className="sset" id="portals" aria-labelledby="h-portals">
            <h2 id="h-portals">Portals</h2>
            <p className="sset-sub">CPPP and Tamil Nadu show only their 10 newest tenders without a CAPTCHA, so more runs see more of them. GeM refuses this server and asks for a CAPTCHA, so add its bids by PDF. At most one request every 3 seconds.</p>
            <div className="scard">
              {s.portals.map((p, ki) => (
                <div key={ki} className="srow portal">
                  <div className="srow-l">
                    <label className="switch">
                      <input type="checkbox" name={`portal.${p.portal}.enabled`} defaultChecked={p.enabled} />
                      <span className="slabel">{p.label}</span>
                    </label>
                    <span className="shint">{PORTAL_SOURCE[p.portal] ?? (p.kind === "http" ? "Listing API" : "Browser")}</span>
                  </div>
                  <div className="srow-r portal-fields">
                    <div className="field"><label htmlFor={`kw-${p.portal}`}>Keywords</label><input id={`kw-${p.portal}`} name={`portal.${p.portal}.keywords`} type="text" defaultValue={p.keywords.join(", ")} placeholder="Same as search keywords" /></div>
                    <div className="field"><label htmlFor={`mr-${p.portal}`} title="Requests a run">Requests</label><input id={`mr-${p.portal}`} name={`portal.${p.portal}.maxRequests`} type="number" min="1" max="1000" defaultValue={p.maxRequests} inputMode="numeric" /></div>
                    <div className="field"><label htmlFor={`mp-${p.portal}`} title="Result pages a keyword">Pages</label><input id={`mp-${p.portal}`} name={`portal.${p.portal}.maxPagesPerQuery`} type="number" min="1" max="20" defaultValue={p.maxPagesPerQuery} inputMode="numeric" /></div>
                  </div>
                </div>
              ))}
              <div className="srow">
                <div className="srow-l"><label htmlFor="keywords">Search keywords</label><span className="shint">Every listing that matches one is kept. System 1 decides fit after reading the documents.</span></div>
                <div className="srow-r"><textarea id="keywords" name="keywords" rows={4} defaultValue={s.keywords.join(", ")} /></div>
              </div>
              <div className="srow">
                <div className="srow-l"><label htmlFor="browserBackend">Browser fallback</label><span className="shint">Used only when a portal's public feed is unavailable</span></div>
                <div className="srow-r">
                  <select defaultValue={s.browserBackend} id="browserBackend" name="browserBackend">
                    <option value="browserbase">Browserbase</option>
                    <option value="off">Off</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          <section className="sset" id="models" aria-labelledby="h-models">
            <h2 id="h-models">Models</h2>
            <p className="sset-sub">System 1 scores every tender. The writer runs only for tenders that need a write-up.</p>
            <div className="scard">
              <div className="srow">
                <div className="srow-l"><label htmlFor="scorerBackend">System 1</label><span className="shint">Answers the rubric for every tender</span></div>
                <div className="srow-r">
                  <select defaultValue={s.models.scorerBackend} id="scorerBackend" name="scorerBackend">
                    <option value="jev">Decision model, with fallback</option>
                    <option value="llm">Fallback model only</option>
                  </select>
                </div>
              </div>
              <div className="srow">
                <div className="srow-l"><label htmlFor="jevModel">Decision model</label></div>
                <div className="srow-r split">
                  <select defaultValue={s.models.jevModel} id="jevModel" name="jevModel">
                    {DECISION_MODELS.map((m, ki) => <option key={ki} value={m.id}>{m.label}</option>)}
                  </select>
                  <label htmlFor="jevVia" className="visually-hidden">Called through</label>
                  <select defaultValue={s.models.jevVia} id="jevVia" name="jevVia">
                    <option value="openrouter">OpenRouter</option>
                    <option value="typesafe">TypeSafe (Jev only)</option>
                  </select>
                </div>
              </div>
              <div className="srow">
                <div className="srow-l"><label htmlFor="m-scorer">System 1 fallback</label><span className="shint">When the decision model is down or rate-limited</span></div>
                <div className="srow-r">
                  <select defaultValue={s.models.scorerLlm} id="m-scorer" name="model.scorerLlm">
                    {roleOptions("scorer").map((m, ki) => <option key={ki} value={m.id}>{name(m)}, {price(m)}</option>)}
                  </select>
                </div>
              </div>
              {([
                ["ocr", "Scanned pages", "Reads scans and photos of pages", s.models.ocr],
                ["ocrCheck", "Second reader", "Reads each scan again on its own. Pick another company's model, so they do not share mistakes", s.models.ocrCheck],
                ["brief", "Items and terms", "Lists what the buyer wants built and the agreement's terms. The biggest cost, so a cheaper model saves most here", s.models.brief],
                ["extract", "Fields", "Pulls fields from the documents, with quotes", s.models.extract],
                ["system2", "Write-ups", "Writes the reasons (System 2)", s.models.system2],
                ["chat", "Ask", "Answers questions about tenders", s.models.chat],
                ["browser", "Browser", "Drives the browser fallback", s.models.browser],
              ] as const).map(([role, label, hint, value], ki) => (
                <div key={ki} className="srow">
                  <div className="srow-l"><label htmlFor={`m-${role}`}>{label}</label><span className="shint">{hint}</span></div>
                  <div className="srow-r">
                    <select defaultValue={value} id={`m-${role}`} name={`model.${role}`}>
                      {roleOptions(role === "ocrCheck" ? "ocr" : role).map((m, ki) => <option key={ki} value={m.id}>{name(m)}, {price(m)}</option>)}
                    </select>
                  </div>
                </div>
              ))}
              <div className="srow">
                <div className="srow-l"><label htmlFor="m-fallback">When a key is missing</label><span className="shint">The job goes to this model instead</span></div>
                <div className="srow-r">
                  <select defaultValue={s.models.fallback} id="m-fallback" name="model.fallback">
                    {roleOptions("fallback").map((m, ki) => <option key={ki} value={m.id}>{name(m)}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </section>

          <section className="sset" id="keys" aria-labelledby="h-keys">
            <h2 id="h-keys">API keys</h2>
            <p className="sset-sub">Keys live on the backend and are never shown here. Add one under Environment on the Render service.</p>
            <div className="scard">
              {Object.entries(keys).map(([k, ok], ki) => (
                <div key={ki} className="srow keyrow">
                  <div className="srow-l"><span className="slabel mono">{k}</span><span className="shint">{KEY_USE[k]}</span></div>
                  <div className="srow-r end"><span className={`pill ${ok ? "ok" : ""}`}>{ok ? "Set" : "Missing"}</span></div>
                </div>
              ))}
            </div>
          </section>

          <section className="sset" id="scoring" aria-labelledby="h-scoring">
            <h2 id="h-scoring">Scoring</h2>
            <p className="sset-sub">Changing a threshold re-scores open tenders in the next run.</p>
            <div className="scard">
              <div className="srow">
                <div className="srow-l"><label htmlFor="autoRead">Read documents automatically</label><span className="shint">After each run, and when you open a tender. Each one costs about $0.15 to $1</span></div>
                <div className="srow-r"><label className="switch"><input type="checkbox" id="autoRead" name="autoRead" defaultChecked={s.autoRead} /></label></div>
              </div>
              {scoring.map((r, ki) => (
                <div key={ki} className="srow">
                  <div className="srow-l"><label htmlFor={r.id}>{r.label}</label><span className="shint">{r.hint}</span></div>
                  <div className="srow-r end">
                    <span className="unit">
                      <input id={r.id} name={r.id} type="number" min="0" max={r.unit === "USD" ? 500 : r.unit === "h" ? 720 : r.id === "maxTendersPerRun" ? 500 : 100} step={r.unit === "USD" ? 0.5 : 1} defaultValue={r.value} className="w-xs" inputMode="decimal" />
                      <span aria-hidden={r.unit ? undefined : "true"}>{r.unit}</span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="setbar" data-setbar>
            <span className="setbar-msg" data-dirty-msg>All changes saved</span>
            <button className="btn ghost" type="button" data-cancel hidden>Cancel</button>
            <button className="btn primary" type="submit" data-save disabled><span className="spin" aria-hidden="true"></span>Save changes</button>
          </div>
        </form>
      </div>

        <Behaviour name="settings" />
    </Page>
  );
}
