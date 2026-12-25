import { istDate } from "@/agent/time";
import { Calendar } from "@/components/Calendar";
import { Page } from "@/components/Page";
import { days, monthOf } from "@/lib/month";
import type { CalendarView } from "@/lib/views";
import { load } from "@/web/backend";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps) {
  const sp = await query(props);
  const today = istDate();
  const asked = sp.get("day") ?? "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.get("month") ?? "") ? sp.get("month")! : monthOf(asked || today);
  const grid = days(month);
  const v = await load<CalendarView>(`/calendar?from=${grid[0]}&to=${grid.at(-1)}`);
  return (
    <Page title="Calendar" fill>
      <Calendar key={month} month={month} grid={grid} view={v} first={grid.includes(asked) ? asked : today.startsWith(month) ? today : `${month}-01`} show={sp.get("show") ?? ""} />
    </Page>
  );
}
