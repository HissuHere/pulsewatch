import Link from "next/link";
import { config } from "@/lib/config";
import { Logo } from "../icons";
import { Dashboard } from "./dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <main className="wrap wide">
      <header className="topbar">
        <Link href="/" className="brand">
          <Logo />
          {config.siteName}
        </Link>
        <Link href="/" className="toplink">View status page</Link>
      </header>
      <Dashboard />
    </main>
  );
}
