import "./style.css";
import "./theme.css";
import ThemeProvider from "../src/components/ThemeProvider";
export const metadata = { title: "ProjectPilot AI · Delivery workspace" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `try{var c=localStorage.getItem('projectpilot.color');document.documentElement.dataset.color=['Blue','Teal','Violet','Forest','Rose'].includes(c)?c:'Blue';var t=localStorage.getItem('projectpilot.theme');document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch(e){}` }} /></head>
      <body><ThemeProvider>{children}</ThemeProvider></body>
    </html>
  );
}
