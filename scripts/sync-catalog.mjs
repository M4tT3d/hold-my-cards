import { createServer } from 'vite'

async function main() {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
  })

  try {
    const { syncCardTraderCatalog } = await vite.ssrLoadModule(
      '/src/server/catalog.ts',
    )
    const { pool } = await vite.ssrLoadModule('/src/db/index.ts')

    console.log('Starting CardTrader catalog sync...')
    const result = await syncCardTraderCatalog({
      onProgress: ({
        expansionIndex,
        totalExpansions,
        expansionCode,
        blueprintsUpserted,
      }) => {
        if (
          expansionIndex === 1 ||
          expansionIndex === totalExpansions ||
          expansionIndex % 25 === 0
        ) {
          console.log(
            `[${expansionIndex}/${totalExpansions}] ${expansionCode} (${blueprintsUpserted} blueprints upserted)`,
          )
        }
      },
    })

    console.log(
      `Catalog sync complete: ${result.gameName} (game_id=${result.gameId}, category_id=${result.categoryId}), ` +
        `${result.expansionsProcessed} expansions, ${result.blueprintsUpserted} blueprints in ${(result.durationMs / 1000).toFixed(1)}s.`,
    )

    await pool.end()
  } finally {
    await vite.close()
  }
}

main().catch((err) => {
  console.error('Catalog sync failed:', err)
  process.exit(1)
})
