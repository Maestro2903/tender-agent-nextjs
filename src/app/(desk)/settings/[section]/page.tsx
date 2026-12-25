import { notFound } from "next/navigation";
import { isSection, SettingsPage } from "@/components/SettingsPage";
import { query, type PageProps } from "@/web/page";

export default async function Route(props: PageProps & { params: Promise<{ section: string }> }) {
  const { section } = await props.params;
  if (!isSection(section)) notFound();
  return <SettingsPage section={section} query={await query(props)} />;
}
