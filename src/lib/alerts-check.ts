/** Whether problems reach anyone outside the app. The dashboard asks again without email while Gmail is not set up there. */
export const alertsCheck = (ways: string[]) => ({
  ok: ways.length > 0, href: "/settings/phone",
  text: ways.length ? `Sent by ${ways.join(", ")}` : "Nobody is told outside the app. Turn on phone alerts, or set up email or Slack under Alerts",
});
