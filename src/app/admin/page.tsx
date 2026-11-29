import Link from "next/link";
import { config } from "@/lib/config";
import { Dashboard } from "./dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <main className="wrap">
      <header className="topbar">
        <Link href="/" className="brand">{config.siteName}</Link>
        <span className="quiet"><Link href="/">Status page</Link></span>
      </header>
      <Dashboard />
    </main>
  );
}
