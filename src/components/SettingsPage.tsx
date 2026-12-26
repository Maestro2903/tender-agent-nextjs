/**
 * Settings: one page for each section, with a grouped menu beside it (as Supabase, Dub and Cal.com do). Only the
 * fields of the open section are sent, so saving one page never touches another. On a phone, /settings is the
 * menu and each section has a way back to it.
 */
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DECISION_MODELS, MODEL_OPTIONS, type PortalConfig } from "@/agent/settings-options";
import { fileSize, fmtIst, int } from "@/lib/format";
import type { HealthView, HistoryView, MeView, PeopleView, SettingsView, Shell } from "@/lib/views";
import { alertsCheck } from "@/lib/alerts-check";
import { load } from "@/web/backend";
import { gmailReady } from "@/web/gmail";
import { Behaviour } from "./Behaviour";
import { Health } from "./Health";
import { Flash } from "./Flash";
import { History } from "./History";
import { Phone, SignIn } from "./Mine";
import { TimeInput } from "./DateInput";
import { CountInput } from "./NumberInput";
import { Icon, type IconName } from "./Icon";
import { Page } from "./Page";
import { People } from "./People";
import { Roles } from "./Roles";
import { ScoreBands } from "./ScoreBands";
import { CalendarFeed, TestMail } from "./SettingsActions";

type Id = "signin" | "phone" | "history" | "schedule" | "portals" | "scoring" | "models" | "people" | "roles" | "alerts" | "health" | "keys" | "data";
const GROUPS: { label: string; items: { id: Id; label: string; icon: IconName; about: string }[] }[] = [
  { label: "You", items: [
    { id: "signin", label: "Sign-in", icon: "lock", about: "How you prove it is you." },
    { id: "phone", label: "Phone alerts", icon: "phone", about: "Be told on your phone or computer. Each person sets this up for themselves." },
  ] },
  { label: "Agent", items: [
    { id: "schedule", label: "Schedule", icon: "clock", about: "When the agent runs and reminds you. All times are IST." },
    { id: "portals", label: "Portals", icon: "globe", about: "Where the agent looks for tenders, and for what." },
    { id: "scoring", label: "Scoring", icon: "activity", about: "What counts as a good tender, and how much a run may spend." },
    { id: "models", label: "Models", icon: "layers", about: "Which AI model does each job. Prices are per million tokens, in and out." },
  ] },
  { label: "Team", items: [
    { id: "people", label: "People", icon: "user", about: "Who can sign in, and the role each one has." },
    { id: "roles", label: "Roles", icon: "shield", about: "What each role can see and do." },
    { id: "history", label: "History", icon: "history", about: "Who changed prices, roles, settings and everything else, and when." },
    { id: "alerts", label: "Alerts", icon: "bell", about: "Bid deadlines and anything that needs a person go out at once. The rest waits for the morning summary." },
  ] },
  { label: "System", items: [
    { id: "health", label: "Health", icon: "heart", about: "What is working, and what went wrong." },
    { id: "keys", label: "API keys", icon: "key", about: "Keys are kept on the server and never shown here." },
    { id: "data", label: "Data", icon: "database", about: "Tenders, documents, decisions, products and the company profile, in one file." },
  ] },
];
const ALL = GROUPS.flatMap((g) => g.items);
export const isSection = (s: string): s is Id => ALL.some((x) => x.id === s);
export const sectionLabel = (s: string) => ALL.find((x) => x.id === s)?.label ?? "Settings";

const isMine = (x: Id) => x === "signin" || x === "phone";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const KEYS: Record<string, { name: string; use: string }> = {
  ANTHROPIC_API_KEY: { name: "Anthropic", use: "Reading documents, write-ups and Ask" },
  OPENROUTER_API_KEY: { name: "OpenRouter", use: "The decision model, and Kimi" },
  GEMINI_API_KEY: { name: "Google Gemini", use: "Gemini models" },
  TYPESAFE_API_KEY: { name: "TypeSafe", use: "The Jev decision model, called directly" },
  BROWSERBASE_API_KEY: { name: "Browserbase", use: "A hosted browser, when a portal's feed is down" },
  GMAIL_APP_PASSWORD: { name: "Gmail", use: "Email alerts. Set on Vercel, the others on Render" },
};
type Model = (typeof MODEL_OPTIONS)[number];
const nameOf = (m: Model) => m.label.replace(/ \(OpenRouter\)/, "");
const price = (m: Model) => (m.inPerM ? `$${m.inPerM} / $${m.outPerM}` : "free");

const SOURCES: { title: string; about: string; kinds: PortalConfig["kind"][] }[] = [
  { title: "Government portals", about: "They show their 10 newest tenders without a CAPTCHA, so they are also looked at through the day.", kinds: ["browser"] },
  { title: "Buyers' own sites", about: "Read once a day, in the full run, with their documents where the site gives them.", kinds: ["site"] },
  { title: "Other sources", about: "GeM asks for a CAPTCHA, so add its bids by PDF. India Tenders is a free list kept by someone else, asked once a day.", kinds: ["http", "directory"] },
];
function Card({ title, about, children, wide, side }: { title: string; about?: ReactNode; children: ReactNode; wide?: boolean; side?: string }) {
  return <section className={`sp-card${wide ? " wide" : ""}`}><header><h3>{title}{side && <span>{side}</span>}</h3>{about && <p>{about}</p>}</header>{children}</section>;
}
function Row({ id, label, hint, children, tall }: { id?: string; label: string; hint?: ReactNode; children: ReactNode; tall?: boolean }) {
  return <div className={`sp-row${tall ? " tall" : ""}`}><div>{id ? <label htmlFor={id}>{label}</label> : <b>{label}</b>}{hint && <p>{hint}</p>}</div><div className="sp-control">{children}</div></div>;
}
const Num = ({ id, value, unit, min = 0, max = 100, step = 1 }: { id: string; value: number; unit?: string; min?: number; max?: number; step?: number }) => (
  <span className="sp-num"><CountInput id={id} name={id} whole={Number.isInteger(step)} min={min} max={max} step={step} defaultValue={value} />{unit && <span>{unit}</span>}</span>
);
const Pick = ({ id, name, value, role, prices = true }: { id: string; name: string; value: string; role: string; prices?: boolean }) => (
  <select id={id} name={name} defaultValue={value}>{MODEL_OPTIONS.filter((m) => m.roles.includes(role)).map((m) => <option key={m.id} value={m.id}>{nameOf(m)}{prices ? `, ${price(m)}` : ""}</option>)}</select>
);

export async function SettingsPage({ section, index, query: sp }: { section: Id; index?: boolean; query: URLSearchParams }) {
  const team = section === "people" || section === "roles";
  const { can: perms = [] } = await load<Shell>("/shell");
  const may = (x: Id) => isMine(x) || perms.includes(["people", "roles", "history"].includes(x) ? "people" : "settings.see");
  // the first page this person may open, when Settings is opened without naming one
  if (index && !may(section) && may("people")) redirect("/settings/people");
  if (index && !may(section)) redirect("/settings/signin");
  if (!may(section)) redirect("/no-access");
  const staff = team ? await load<PeopleView>("/people") : null;
  const well = section === "health" ? await load<HealthView>("/health") : null;
  const past = section === "history" ? await load<HistoryView>(`/history?${sp}`) : null;
  const self = section === "signin" || section === "phone" ? await load<MeView>("/me") : null;
  const all = team || well || past || self ? null : await load<SettingsView>("/settings");
  const mail = gmailReady();
  if (well && !mail && well.ways.includes("email")) {
    const left = alertsCheck(well.ways.filter((w) => w !== "email"));
    well.checks = well.checks.map((c) => (c.id === "alerts" ? { ...c, ...left, text: `${left.text}. Email waits for the Gmail settings on Vercel` } : c));
  }
  const now = ALL.find((x) => x.id === section)!;
  const error = sp.get("error");
  const whole = (n: number) => Math.round(n * 100);

  const pagesOf = ({ admin = false, settings: s, keys, data, calendar }: SettingsView): Partial<Record<Id, ReactNode>> => {
    const th = s.thresholds, daysLeft = data.expires ? Math.round((Date.parse(data.expires) - Date.now()) / 86_400_000) : null;
    return {
    schedule: <>
      <Card title="Runs" about="Checked every 15 minutes from 07:00 to 22:00, and about once an hour at night.">
        <Row id="runTime" label="Morning run"><TimeInput id="runTime" name="runTime" start={s.runTime} required /></Row>
        <Row label="Days"><div className="days" role="group" aria-label="Days">{DAYS.map((d, i) => <label key={d}><input type="checkbox" name="runDays" value={i} defaultChecked={s.runDays.includes(i)} />{d}</label>)}</div></Row>
        <Row id="checkEveryHours" label="Daytime checks" hint="Looks at the newest tenders on CPPP and the state portals until 21:00. Starts a run only when it finds something"><select id="checkEveryHours" name="checkEveryHours" defaultValue={s.checkEveryHours}><option value={0}>Off</option>{[2, 3, 4, 6].map((n) => <option key={n} value={n}>Every {n} hours</option>)}</select></Row>
      </Card>
      <Card title="Reminders" about="Sent only when something is waiting.">
        <Row id="reminders" label="Undecided tenders" hint="Times of day with commas between, like 10:30, 16:00"><input id="reminders" name="reminders" type="text" defaultValue={s.reminders.join(", ")} /></Row>
        <Row id="deadlineReminderDays" label="Bids about to close" hint="How long before a tender marked Bid closes"><Num id="deadlineReminderDays" value={s.deadlineReminderDays} max={30} unit="days" /></Row>
      </Card>
    </>,
    portals: <>
      {SOURCES.map(({ title, about, kinds }) => {
        const list = s.portals.filter((p) => kinds.includes(p.kind));
        return list.length > 0 && <Card wide key={title} title={title} about={about} side={`${list.filter((p) => p.enabled).length} of ${list.length} on`}>
          <div className="sp-table" role="table" aria-label={title}>
            <div role="row" className="sp-th"><span role="columnheader">Source</span><span role="columnheader">Keywords</span><span role="columnheader">Requests a run</span><span role="columnheader">Pages</span><span role="columnheader">On</span></div>
            {list.map((p) => (
              <div role="row" key={p.portal}>
                <span role="cell"><b>{p.label}</b><small>{new URL(p.baseUrl).hostname.replace(/^www\./, "")}</small></span>
                <span role="cell" data-label="Keywords"><input aria-label={`Keywords for ${p.label}`} name={`portal.${p.portal}.keywords`} type="text" defaultValue={p.keywords.join(", ")} placeholder="Same as below" /></span>
                <span role="cell" data-label="Requests a run"><CountInput aria-label={`Requests a run for ${p.label}`} name={`portal.${p.portal}.maxRequests`} type="number" min="1" max="1000" defaultValue={p.maxRequests} /></span>
                <span role="cell" data-label="Pages"><CountInput aria-label={`Result pages for ${p.label}`} name={`portal.${p.portal}.maxPagesPerQuery`} type="number" min="1" max="40" defaultValue={p.maxPagesPerQuery} /></span>
                <span role="cell"><label className="switch"><input type="checkbox" aria-label={`Search ${p.label}`} name={`portal.${p.portal}.enabled`} defaultChecked={p.enabled} /></label></span>
              </div>
            ))}
          </div>
        </Card>;
      })}
      <Card title="Search">
        <Row tall id="keywords" label="Keywords" hint="A tender that matches one is kept, then scored. Put commas between them."><textarea id="keywords" name="keywords" rows={7} defaultValue={s.keywords.join(", ")} /></Row>
        <Row id="browserBackend" label="If a feed is down" hint="Open the portal in a hosted browser instead"><select id="browserBackend" name="browserBackend" defaultValue={s.browserBackend}><option value="browserbase">Use Browserbase</option><option value="off">Skip the portal</option></select></Row>
      </Card>
    </>,
    scoring: <>
      <Card title="Where a tender goes" about="By its score out of 100. A change scores the open tenders again in the next run."><ScoreBands review={th.reviewScore} shortlist={th.shortlistScore} /></Card>
      <Card title="Checks">
        <Row id="cMin" label="Confidence to shortlist" hint="Less sure than this, and it goes to Review"><Num id="cMin" value={whole(th.cMin)} unit="%" /></Row>
        <Row id="expiringHours" label="Expiring" hint="Closing within this time"><Num id="expiringHours" value={th.expiringHours} max={720} unit="hours" /></Row>
        <Row id="spotCheckRate" label="Spot check" hint="Share of rejected tenders a person looks at anyway"><Num id="spotCheckRate" value={whole(th.spotCheckRate)} unit="%" /></Row>
        <Row id="minVerifiedRatio" label="Hide a write-up" hint="When fewer of its sentences than this are found in the PDF"><Num id="minVerifiedRatio" value={whole(th.minVerifiedRatio)} unit="%" /></Row>
      </Card>
      <Card title="Spending">
        <Row id="autoRead" label="Read documents automatically" hint="After each run, and when you open a tender. About $0.15 to $1 each"><label className="switch"><input type="checkbox" id="autoRead" name="autoRead" defaultChecked={s.autoRead} /></label></Row>
        <Row id="budgetUsdPerRead" label="Limit for reading one tender"><Num id="budgetUsdPerRead" value={s.budgetUsdPerRead} max={100} step={0.5} unit="USD" /></Row>
        <Row id="budgetUsdPerRun" label="Limit for one run" hint="The run stops calling models at this amount"><Num id="budgetUsdPerRun" value={s.budgetUsdPerRun} max={500} step={0.5} unit="USD" /></Row>
        <Row id="maxTendersPerRun" label="Tenders in one run" hint="The rest wait for the next"><Num id="maxTendersPerRun" value={s.maxTendersPerRun} min={1} max={500} /></Row>
        <Row id="maxEscalationShare" label="Tenders that get a write-up" hint="At most this share of a run"><Num id="maxEscalationShare" value={whole(th.maxEscalationShare)} unit="%" /></Row>
      </Card>
    </>,
    models: <>
      <Card title="Scoring tenders">
        <Row id="scorerBackend" label="Scored by"><select id="scorerBackend" name="scorerBackend" defaultValue={s.models.scorerBackend}><option value="jev">Decision model, with a fallback</option><option value="llm">Fallback model only</option></select></Row>
        <Row id="jevModel" label="Decision model"><select id="jevModel" name="jevModel" defaultValue={s.models.jevModel}>{DECISION_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Row>
        <Row id="jevVia" label="Called through"><select id="jevVia" name="jevVia" defaultValue={s.models.jevVia}><option value="openrouter">OpenRouter</option><option value="typesafe">TypeSafe (Jev only)</option></select></Row>
        <Row id="m-scorer" label="Fallback" hint="When the decision model is down"><Pick id="m-scorer" name="model.scorerLlm" value={s.models.scorerLlm} role="scorer" /></Row>
      </Card>
      <Card title="Reading documents">
        <Row id="m-extract" label="Dates, amounts and conditions" hint="With the sentence each came from"><Pick id="m-extract" name="model.extract" value={s.models.extract} role="extract" /></Row>
        <Row id="m-brief" label="Items and terms" hint="The biggest cost, so a cheaper model saves most here"><Pick id="m-brief" name="model.brief" value={s.models.brief} role="brief" /></Row>
        <Row id="m-ocr" label="Scanned pages"><Pick id="m-ocr" name="model.ocr" value={s.models.ocr} role="ocr" /></Row>
        <Row id="m-ocrCheck" label="Second reader of scans" hint="Pick another company's model, so they do not share mistakes"><Pick id="m-ocrCheck" name="model.ocrCheck" value={s.models.ocrCheck} role="ocr" /></Row>
      </Card>
      <Card title="Writing and answering">
        <Row id="m-system2" label="Write-ups"><Pick id="m-system2" name="model.system2" value={s.models.system2} role="system2" /></Row>
        <Row id="m-chat" label="Ask"><Pick id="m-chat" name="model.chat" value={s.models.chat} role="chat" /></Row>
        <Row id="m-browser" label="Browser" hint="When a portal's feed is down"><Pick id="m-browser" name="model.browser" value={s.models.browser} role="browser" /></Row>
        <Row id="m-fallback" label="When a key is missing" hint="The job goes to this model instead"><Pick id="m-fallback" name="model.fallback" value={s.models.fallback} role="fallback" prices={false} /></Row>
      </Card>
    </>,
    alerts: <>
      <Card title="Email" about={mail ? undefined : "Starts once GMAIL_USER and GMAIL_APP_PASSWORD are set on Vercel."}>
        <Row id="alertEmails" label="Send to" hint="Up to 10 addresses, with commas between"><input id="alertEmails" name="alertEmails" type="text" inputMode="email" autoComplete="off" defaultValue={(s.alertEmails ?? []).join(", ")} placeholder="name@company.com" /></Row>
        <Row id="digestTime" label="Morning summary" hint="Clear the time to stop it"><TimeInput id="digestTime" name="digestTime" start={s.digestTime} /></Row>
        <Row label="Test" hint="Sends one now to the saved addresses"><TestMail ready={mail && admin} saved={s.alertEmails?.length ?? 0} /></Row>
      </Card>
      <Card title="Slack"><Row id="notifyWebhook" label="Webhook address" hint="Alerts and reminders are posted here too"><input id="notifyWebhook" name="notifyWebhook" type="url" defaultValue={s.notifyWebhook} placeholder="https://hooks.slack.com/services/…" /></Row></Card>
      {admin && <Card title="Calendar" about="Closing times of tenders you marked Bid, and licences that run out. Anyone with the address can read them."><div className="sp-feed"><CalendarFeed url={calendar} /></div></Card>}
    </>,
    keys: <Card title="Services" about="Add or change one under Environment on the Render service.">
      {Object.entries({ ...keys, GMAIL_APP_PASSWORD: mail }).map(([k, ok]) => <Row key={k} label={KEYS[k]?.name ?? k} hint={<>{KEYS[k]?.use}<code>{k}</code></>}><span className={`pill ${ok ? "ok" : ""}`}>{ok ? "Connected" : "Not set"}</span></Row>)}
    </Card>,
    data: <>
      {daysLeft !== null && daysLeft <= 45 && <div className="notice warn"><Icon name="alert" />{daysLeft < 0 ? "The free database has passed its last day." : `The free database is deleted on ${fmtIst(data.expires!, { time: false })}, in ${daysLeft} days. Download a backup, then move to another database.`}</div>}
      <Card title="Backup">
        <Row label="Download everything" hint={`${data.lastBackup ? `Last one ${fmtIst(data.lastBackup.at)}, ${fileSize(data.lastBackup.bytes)}` : "None taken yet"}. Holds no API keys`}>{perms.includes("backup") ? <a className="btn" href="/api/backup" download><Icon name="download" size={14} />Download backup</a> : <span className="muted">Not in your role</span>}</Row>
      </Card>
      <Card title="Stored"><Row label="Tenders"><span className="sp-value">{int(data.tenders)}</span></Row><Row label="Files"><span className="sp-value">{int(data.files)}, {fileSize(data.bytes)}</span></Row></Card>
    </>,
    };
  };
  const body: ReactNode = past ? <History {...past} /> : self ? (section === "signin" ? <SignIn {...self} /> : <Phone {...self} />) : well ? <Health {...well} /> : staff ? (section === "roles" ? <Roles {...staff} /> : <People {...staff} />) : all && pagesOf(all)[section];
  const admin = perms.includes("settings.edit");
  const form = ["schedule", "portals", "scoring", "models", "alerts"].includes(section);

  return (
    <Page title={index ? "Settings" : now.label}>
      <div className={`sp${index ? " index" : ""}`}>
        <nav className="sp-nav" aria-label="Settings">
          <h1>Settings</h1>
          {GROUPS.map((g) => ({ ...g, items: g.items.filter((x) => may(x.id)) })).filter((g) => g.items.length).map((g) => (
            <div key={g.label}><h2>{g.label}</h2>{g.items.map((x) => <Link key={x.id} href={`/settings/${x.id}`} aria-current={x.id === section ? "page" : undefined}><Icon name={x.icon} size={16} />{x.label}<Icon name="chevronRight" size={14} className="sp-go" /></Link>)}</div>
          ))}
        </nav>
        <div className="sp-main" key={section}>
          <Link className="sp-back" href="/settings"><Icon name="chevronLeft" size={15} />Settings</Link>
          <header className="sp-head"><h2>{now.label}</h2><p>{now.about}</p></header>
          {sp.get("saved") && <Flash title="Settings saved" text={sp.get("rescore") ? "Open tenders are scored again in the next run." : undefined} />}
          {error && <div className="notice bad" role="alert"><Icon name="alert" />{error === "time" ? "Write the run time like 08:00." : "Keep at least one keyword."}</div>}
          {!admin && form && <div className="notice"><Icon name="shield" />Your role can look here, but not change anything.</div>}
          {form ? (
            <form method="post" action={`/api/settings/${section}`} data-settings>
              <fieldset disabled={!admin}>{body}</fieldset>
              <div className="setbar" data-setbar>
                <span className="setbar-msg" data-dirty-msg>All changes saved</span>
                <button className="btn ghost" type="button" data-cancel hidden>Cancel</button>
                <button className="btn primary" type="submit" data-save disabled><span className="spin" aria-hidden="true" />Save changes</button>
              </div>
            </form>
          ) : body}
          {form && <Behaviour key={section} name="settings" />}
        </div>
      </div>
    </Page>
  );
}
