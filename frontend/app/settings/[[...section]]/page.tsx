import ChatWorkspace from "../../../components/ChatWorkspace";
import type { SettingsTab } from "../../../components/SettingsModal";
import { notFound } from "next/navigation";

const sections = new Set(["appearance", "haptics", "notifications", "widget", "action", "language", "customize", "tools", "behavior", "privacy", "memory", "premium", "profile", "connectors", "keys", "model", "security", "data", "storage", "advanced", "skills", "usage", "shared", "backend", "diagnostics", "device"]);

export function generateStaticParams() {
  return [{ section: [] }, ...Array.from(sections, (section) => ({ section: [section] }))];
}

export const metadata = { title: "Workspace settings · Reso Agent" };

export default async function SettingsPage({ params }: { params: Promise<{ section?: string[] }> }) {
  const path = (await params).section ?? [];
  if (path.length > 1 || (path[0] && !sections.has(path[0]))) notFound();
  return <ChatWorkspace initialSettings initialSettingsSection={path[0] as SettingsTab | undefined} />;
}
