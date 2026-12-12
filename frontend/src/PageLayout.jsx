import { Outlet } from "react-router";

// The normal frame for every page except the landing page, which fills the width of the screen.
// `wide` is for pages with a table, which need more room than a form.
export default function PageLayout({ wide = false }) {
  return (
    <main className={wide ? "page wide" : "page"}>
      <Outlet />
    </main>
  );
}