import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/binders/$binderId/")({
  component: BinderEditorPlaceholder,
});

function BinderEditorPlaceholder() {
  const { binderId } = Route.useParams();
  return (
    <main className="container py-8">
      <p className="text-sm text-muted-foreground">
        Binder editor ({binderId}) coming in Task 6.
      </p>
    </main>
  );
}
