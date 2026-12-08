import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold">Hold My Cards</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Yu-Gi-Oh! digital binder &amp; CardTrader price tracker.
      </p>
    </main>
  )
}
