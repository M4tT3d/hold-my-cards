import { IconBooks } from "@tabler/icons-react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";

export const Route = createFileRoute("/binders/")({
  component: BindersPlaceholderPage,
});

function BindersPlaceholderPage() {
  return (
    <main className="container py-10 flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1>My binders</h1>
        <p className="text-sm text-muted-foreground">
          Organize your collectible cards and track CardTrader estimates.
        </p>
      </div>
      <Empty className="border border-border bg-card rounded-lg py-16">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconBooks />
          </EmptyMedia>
          <EmptyTitle>No binders yet</EmptyTitle>
          <EmptyDescription>
            Binder storage and creation wizard are coming in the next step.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </main>
  );
}
