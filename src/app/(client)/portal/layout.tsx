import type { ReactNode } from "react";
import "./portal.css";

export const metadata = {
  title: "Client Portal | Sangkara Karya",
  robots: { index: false, follow: false },
};

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <div className="portal">{children}</div>;
}
