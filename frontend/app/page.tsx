import ChatWorkspace from "@/components/ChatWorkspace";
import CompanyPage from "./company/page";

export default function HomePage() {
  return process.env.NEXT_PUBLIC_COMPANY_ONLY === "true" ? <CompanyPage /> : <ChatWorkspace />;
}
