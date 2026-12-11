/// <reference types="vite/client" />
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  createRootRouteWithContext,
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
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Zilla+Slab:wght@700&family=Spectral:ital,wght@0,400;0,500;1,400&family=Libre+Franklin:wght@500;600&display=swap",
      },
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
      { rel: "manifest", href: "/site.webmanifest", color: "#f4f1ea" },
      { rel: "icon", href: "/favicon.ico" },
    ],
  }),
  errorComponent: (props) => {
    return (
      <RootDocument>
        <DefaultCatchBoundary {...props} />
      </RootDocument>
    );
  },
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

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="overflow-x-clip" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="min-h-dvh flex flex-col overflow-x-clip">
        <header className="border-b border-border bg-background">
          <div className="container flex flex-wrap items-center justify-between gap-4 py-3">
            <nav
              aria-label="Primary"
              className="flex items-center gap-6 text-sm"
            >
              <Link
                to="/"
                className="font-heading text-lg font-bold tracking-tight text-foreground no-underline hover:text-[var(--color-accent)] transition-[color] duration-[var(--dur-micro)] motion-reduce:transition-none"
                activeProps={{
                  className:
                    "font-heading text-lg font-bold tracking-tight text-foreground no-underline",
                }}
                activeOptions={{ exact: true }}
              >
                Hold My Cards
              </Link>
              <span className="h-4 w-px bg-border" aria-hidden="true" />
              <Link
                to="/cards"
                className="py-1 text-muted-foreground no-underline border-b-2 border-transparent hover:text-foreground transition-[color,border-color] duration-[var(--dur-micro)] motion-reduce:transition-none"
                activeProps={{
                  className:
                    "py-1 font-medium text-foreground no-underline border-b-2 border-[var(--color-accent)]",
                }}
              >
                Collection
              </Link>
              <Link
                to="/import"
                className="py-1 text-muted-foreground no-underline border-b-2 border-transparent hover:text-foreground transition-[color,border-color] duration-[var(--dur-micro)] motion-reduce:transition-none"
                activeProps={{
                  className:
                    "py-1 font-medium text-foreground no-underline border-b-2 border-[var(--color-accent)]",
                }}
              >
                Import
              </Link>
            </nav>
            <div className="flex items-center gap-2">
              <CatalogSyncButton />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <div className="flex-1">{children}</div>
        <TanStackRouterDevtools position="bottom-right" />
        <ReactQueryDevtools buttonPosition="bottom-left" />
        <Scripts />
      </body>
    </html>
  );
}
