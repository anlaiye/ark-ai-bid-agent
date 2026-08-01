import { getChatGPTUser } from "../chatgpt-auth";
import DashboardClient from "./DashboardClient";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await getChatGPTUser();
  return <DashboardClient displayName={user?.displayName ?? "林标书"} />;
}
