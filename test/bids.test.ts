import { readFileSync } from "node:fs";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { Driver, numbersIn } from "../helper/driver";
import { priceOptions } from "../src/agent/bids/pricing";
import { getKb } from "../src/agent/kb";
import { emptyFields, type Tender } from "../src/agent/types";

const tender = (fields: object) => ({ listing: { title: "Classroom desk and bench set", quantity: null }, fields: { ...emptyFields(), ...fields } }) as unknown as Tender;

describe("price options", () => {
  it("multiplies our price range by the quantity", () => {
    const p = priceOptions(tender({ totalQuantity: 80, itemsSummary: "Classroom desk and bench set" }), getKb());
    expect(p.options.map((o) => o.amount)).toEqual([384_000, 444_000, 504_000, 624_000]);
  });
  it("offers nothing when a line has no price or quantity, and names the line", () => {
    const boq = [{ item: "Classroom desk and bench set", quantity: 10 }, { item: "Classroom desk", quantity: null }];
    const p = priceOptions(tender({ boq }), getKb());
    expect(p.options).toEqual([]);
    expect(p.unpriced).toEqual(["Classroom desk"]);
  });
});

it("reads Indian amounts", () => expect(numbersIn("₹4,82,500.00 for 80")).toEqual([482_500, 80]));

const chrome = await puppeteer.launch({ channel: "chrome", args: process.env.CI ? ["--no-sandbox"] : [] }).catch(() => null);
describe.skipIf(!chrome)("the bidding driver's limits", () => {
  const browser = chrome as Browser;
  let page: Page;
  let approved = true;
  const html = readFileSync("fixtures/portals/mock-bid.html", "utf8");
  const open = async (amount = 482_500) => {
    page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (r) => void r.respond({ contentType: "text/html; charset=utf-8", body: html }));
    await page.goto("http://portal.test/");
    return new Driver(page, { number: "GEM/2026/B/222", title: "Desks", amount }, /^portal\.test$/, async () => undefined, async () => approved);
  };
  const ref = async (d: Driver, name: RegExp) => (await d.look()).items.find((i) => name.test(i.name))!.ref;
  const sent = () => page.evaluate(() => (window as unknown as { events: string[] }).events);
  beforeEach(() => void (approved = true));
  afterAll(() => browser.close());

  it("submits the approved amount for the right bid", async () => {
    const d = await open();
    await d.click(await ref(d, /Open GEM\/2026\/B\/222/));
    await d.fillPrice(await ref(d, /Total offer/));
    await page.click("#dec");
    await d.click(await ref(d, /^Next/));
    expect((await d.submit(await ref(d, /Submit bid/))).status).toBe("submitted");
    expect(await sent()).toEqual(["SENT GEM/2026/B/222 4,82,500"]);
  });
  it("refuses the wrong bid, and a changed amount", async () => {
    let d = await open();
    await d.click(await ref(d, /Open GEM\/2026\/B\/111/));
    await d.fillPrice(await ref(d, /Total offer/));
    await page.click("#dec");
    await d.click(await ref(d, /^Next/));
    await expect(d.submit(await ref(d, /Submit bid/))).rejects.toThrow("does not show GEM/2026/B/222");
    d = await open();
    await d.click(await ref(d, /Open GEM\/2026\/B\/222/));
    await d.fillPrice(await ref(d, /Total offer/));
    await page.click("#dec");
    await page.$eval("#price", (e) => ((e as HTMLInputElement).value = "1"));
    await d.click(await ref(d, /^Next/));
    await expect(d.submit(await ref(d, /Submit bid/))).rejects.toThrow("does not show the approved amount");
    expect(await sent()).toEqual([]);
  });
  it("does not submit when the approval changed meanwhile", async () => {
    const d = await open();
    await d.click(await ref(d, /Open GEM\/2026\/B\/222/));
    await d.fillPrice(await ref(d, /Total offer/));
    await page.click("#dec");
    await d.click(await ref(d, /^Next/));
    approved = false;
    expect((await d.submit(await ref(d, /Submit bid/))).message).toContain("nothing was submitted");
    expect(await sent()).toEqual([]);
  });
  it("leaves payments, declarations and final buttons alone", async () => {
    const d = await open();
    await d.click(await ref(d, /Open GEM\/2026\/B\/222/));
    await expect(d.click(await ref(d, /Pay EMD/))).rejects.toThrow("for the person");
    await expect(d.click(await ref(d, /declaration/))).rejects.toThrow("for the person");
    await expect(d.fillPrice(await ref(d, /declaration/))).rejects.toThrow("does not look like a price box");
    expect(await sent()).toEqual([]);
  });
  it("tells the model nothing that a person typed, except the price", async () => {
    const d = await open();
    await d.click(await ref(d, /Open GEM\/2026\/B\/222/));
    await d.fillPrice(await ref(d, /Total offer/));
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<label>Enter code <input autocomplete="one-time-code" value="483920"></label><label>Account <input value="ACCT-77421"></label>'));
    const s = await d.show();
    expect(JSON.parse(s).person).toContain("OTP");
    expect(s).not.toContain("483920");
    expect(s).not.toContain("ACCT-77421");
    expect(JSON.parse(s).items.find((i: { name: string }) => /Total offer/.test(i.name)).value).toContain("482500");
  });
  it("stops off the portal, and hands over a CAPTCHA", async () => {
    const d = await open();
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<label>Enter captcha <input name="c"></label>'));
    expect((await d.look()).person).toContain("CAPTCHA");
    await page.goto("http://elsewhere.test/");
    await expect(d.look()).rejects.toThrow("not the portal");
  });
});
