import { createFileRoute } from "@tanstack/react-router";
import { ManualCardForm } from "~/components/ManualCardForm";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";

export const Route = createFileRoute("/import/")({
  component: ImportPage,
});

function ImportPage() {
  return (
    <main className="container max-w-4xl py-8 flex flex-col gap-6">
      <Tabs defaultValue="manual" className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <h1>Import Cards</h1>
              <p className="text-sm text-muted-foreground">
                Upload 9-pocket binder page scans or add individual cards
                manually.
              </p>
            </div>

            <TabsList>
              <TabsTrigger value="batch">Batch 3×3</TabsTrigger>
              <TabsTrigger value="manual">Manual Entry</TabsTrigger>
            </TabsList>
          </div>
          <hr className="rule--double" />
        </div>

        <TabsContent value="manual">
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Manual Card Entry</CardTitle>
            </CardHeader>
            <CardContent>
              <ManualCardForm />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="batch">
          <Empty className="border border-border bg-card">
            <EmptyHeader>
              <EmptyTitle>Batch 3×3 Binder Import</EmptyTitle>
              <EmptyDescription>
                3×3 binder page slicing and VLM extraction will be wired here in
                the batch import tickets. Use Manual Entry in the meantime.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </TabsContent>
      </Tabs>
    </main>
  );
}
