/// <reference types="vite/client" />
import {
  IconBooks,
  IconCards,
  IconPlus,
  IconSearch,
  IconUpload,
} from "@tabler/icons-react";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { TanStackRouterDevtools } from "@tanstack/react-router-devtools";
import * as React from "react";
import type { QueryClient } from "@tanstack/react-query";
import { DefaultCatchBoundary } from "~/components/DefaultCatchBoundary";
import { NotFound } from "~/components/NotFound";
import { CatalogSyncButton } from "~/components/CatalogSyncButton";
import { ThemeToggle } from "~/components/ThemeToggle";
import appCss from "~/styles/app.css?url";

const THEME_INIT_SCRIPT = `(function(){try{var m=localStorage.getItem('hmc-theme');if(m==='dark'||m==='light'){document.documentElement.dataset.mode=m;document.documentElement.classList.toggle('dark',m==='dark');document.documentElement.classList.toggle('light',m==='light');}}catch(e){}})();`;

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
}>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "32x32",
        href: "/favicon-32x32.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "16x16",
        href: "/favicon-16x16.png",
      },
      { rel: "manifest", href: "/site.webmanifest", color: "#18181b" },
      { rel: "icon", href: "/favicon.ico" },
    ],
  }),
  errorComponent: (props) => (
    <RootDocument>
      <DefaultCatchBoundary {...props} />
    </RootDocument>
  ),
  notFoundComponent: () => <NotFound />,
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <Outlet />
    </RootDocument>
  );
}

function GlobalSearch() {
  const navigate = useNavigate();
  const [query, setQuery] = React.useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    navigate({
      to: "/cards",
      search: trimmed ? { q: trimmed } : {},
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="hidden lg:flex items-center relative w-64 xl:w-72"
      role="search"
    >
      <IconSearch
        className="size-4 text-muted-foreground absolute left-3 pointer-events-none"
        aria-hidden="true"
      />
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search your cards…"
        aria-label="Search your cards"
        className="h-9 w-full rounded-full border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </form>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isBinderEditor =
    pathname.startsWith("/binders/") && pathname !== "/binders/";
  const onBinders = pathname === "/binders" || pathname === "/binders/";

  const navLinkBase =
    "py-1.5 text-sm text-muted-foreground no-underline border-b-2 border-transparent hover:text-foreground transition-[color,border-color] duration-[var(--dur-micro)] motion-reduce:transition-none whitespace-nowrap";
  const navLinkActive =
    "py-1.5 text-sm font-medium text-foreground no-underline border-b-2 border-[var(--color-accent)] whitespace-nowrap";

  return (
    <html lang="en" className="overflow-x-clip" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="min-h-dvh flex flex-col overflow-x-clip">
        <header className="hidden sm:block sticky top-0 z-[var(--z-sticky-nav)] border-b border-border bg-background/95 backdrop-blur-sm">
          <div className="container flex h-14 items-center justify-between gap-3">
            <div className="flex items-center gap-4 lg:gap-6 min-w-0">
              <Link
                to="/binders"
                className="font-heading text-base font-bold tracking-tight text-foreground no-underline whitespace-nowrap shrink-0 hover:text-[var(--color-accent)] transition-[color] duration-[var(--dur-micro)]"
              >
                Hold My Cards
              </Link>
              <GlobalSearch />
              <nav
                aria-label="Primary"
                className="flex items-center gap-4 lg:gap-5"
              >
                <Link
                  to="/cards"
                  className={navLinkBase}
                  activeProps={{ className: navLinkActive }}
                >
                  Cards
                </Link>
                <Link
                  to="/binders"
                  className={navLinkBase}
                  activeProps={{ className: navLinkActive }}
                >
                  Binders
                </Link>
                <Link
                  to="/import"
                  className={navLinkBase}
                  activeProps={{ className: navLinkActive }}
                >
                  Import
                </Link>
              </nav>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Link
                to="/cards"
                className="inline-flex lg:hidden size-8 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
                aria-label="Search cards"
                title="Search cards"
              >
                <IconSearch className="size-4" />
              </Link>
              <CatalogSyncButton />
              <ThemeToggle />
            </div>
          </div>
        </header>

        <div className={isBinderEditor ? "flex-1" : "flex-1 pb-24 sm:pb-0"}>
          {children}
        </div>

        {!isBinderEditor && (
          <div className="sm:hidden fixed inset-x-0 bottom-4 z-[var(--z-sticky-nav)] flex items-center justify-center gap-3 px-4 pointer-events-none">
            <nav
              aria-label="Mobile navigation"
              className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-background/95 backdrop-blur-md px-2 py-1.5 shadow-[var(--shadow-float)]"
            >
              <Link
                to="/cards"
                className="flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-muted-foreground no-underline"
                activeProps={{
                  className:
                    "flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--color-accent-ink)] bg-[var(--color-accent)] no-underline",
                }}
              >
                <IconCards className="size-4" />
                <span>Cards</span>
              </Link>
              <Link
                to="/binders"
                className="flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-muted-foreground no-underline"
                activeProps={{
                  className:
                    "flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--color-accent-ink)] bg-[var(--color-accent)] no-underline",
                }}
              >
                <IconBooks className="size-4" />
                <span>Binders</span>
              </Link>
              <Link
                to="/cards"
                search={{ focus: "search" }}
                className="flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-muted-foreground no-underline"
              >
                <IconSearch className="size-4" />
                <span>Search</span>
              </Link>
              <Link
                to="/import"
                className="flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-muted-foreground no-underline"
                activeProps={{
                  className:
                    "flex flex-col items-center gap-0.5 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--color-accent-ink)] bg-[var(--color-accent)] no-underline",
                }}
              >
                <IconUpload className="size-4" />
                <span>Import</span>
              </Link>
            </nav>

            <Link
              to={onBinders ? "/binders" : "/import"}
              aria-label={onBinders ? "Create new binder" : "Import cards"}
              className="pointer-events-auto inline-flex size-12 items-center justify-center rounded-full bg-[var(--color-accent)] text-[var(--color-accent-ink)] shadow-[var(--shadow-float)] no-underline"
            >
              <IconPlus className="size-5" />
            </Link>
          </div>
        )}

        <TanStackRouterDevtools position="bottom-right" />
        <ReactQueryDevtools buttonPosition="bottom-left" />
        <Scripts />
      </body>
    </html>
  );
}
