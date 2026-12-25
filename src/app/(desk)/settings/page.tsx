import { SettingsPage } from "@/components/SettingsPage";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps) {
  return <SettingsPage section="schedule" index query={await query(props)} />;
}
