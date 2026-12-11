import { Link } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";

export function NotFound({ children }: { children?: React.ReactNode }) {
  return (
    <div className="p-6">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Page Not Found</EmptyTitle>
          <EmptyDescription>
            {children || "The page you are looking for does not exist."}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button variant="outline" onClick={() => window.history.back()}>
            Go back
          </Button>
          <Button render={<Link to="/" />}>Start Over</Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
