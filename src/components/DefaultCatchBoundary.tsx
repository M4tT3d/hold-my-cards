import {
  ErrorComponent,
  Link,
  useLocation,
  useRouter,
} from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  const isRoot = useLocation({
    select: (location) => location.pathname === "/",
  });

  console.error(error);

  return (
    <div className="min-w-0 flex-1 p-4 flex flex-col items-center justify-center gap-6">
      <ErrorComponent error={error} />
      <div className="flex gap-2 items-center flex-wrap">
        <Button onClick={() => router.invalidate()}>Try Again</Button>
        {isRoot ? (
          <Button variant="secondary" render={<Link to="/" />}>
            Home
          </Button>
        ) : (
          <Button
            variant="secondary"
            onClick={() => window.history.back()}
          >
            Go Back
          </Button>
        )}
      </div>
    </div>
  );
}
