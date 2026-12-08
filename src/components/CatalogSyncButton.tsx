import { IconAlertCircle, IconCheck, IconRefresh } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { Button } from '~/components/ui/button'
import type { CatalogSyncResult } from '~/server/catalog'

export function CatalogSyncButton() {
  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/catalog/sync', { method: 'POST' })
      const data = (await res.json()) as
        | CatalogSyncResult
        | { error?: string }
      if (!res.ok) {
        const message =
          'error' in data && data.error ? data.error : 'Catalog sync failed'
        throw new Error(message)
      }
      return data as CatalogSyncResult
    },
  })

  return (
    <div className="flex items-center gap-2">
      {mutation.isSuccess && (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
          <IconCheck className="size-3.5" />
          Synced {mutation.data.blueprintsUpserted.toLocaleString()} blueprints (
          {mutation.data.expansionsProcessed} expansions)
        </span>
      )}
      {mutation.isError && (
        <span className="inline-flex items-center gap-1 text-xs text-destructive">
          <IconAlertCircle className="size-3.5" />
          {mutation.error.message}
        </span>
      )}
      <Button
        variant="outline"
        size="sm"
        disabled={mutation.isPending}
        onClick={() => mutation.mutate()}
      >
        <IconRefresh className={mutation.isPending ? 'animate-spin' : ''} />
        {mutation.isPending
          ? 'Syncing Catalog...'
          : 'Update CardTrader Catalog'}
      </Button>
    </div>
  )
}
