import "./style.css";
export const metadata = { title: "ProjectPilot AI · Delivery workspace" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
