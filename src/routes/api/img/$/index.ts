import { createFileRoute } from '@tanstack/react-router'
import { defaultCardMediaStore } from '~/server/card-media'

export const Route = createFileRoute('/api/img/$/')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const key = params._splat
        if (!key || key.includes('..')) {
          return new Response('Invalid image key', { status: 400 })
        }

        try {
          const media = await defaultCardMediaStore.getStream(key)
          if (!media) {
            return new Response('Not found', { status: 404 })
          }

          const headers = new Headers({
            'Content-Type': media.contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
          })
          if (typeof media.contentLength === 'number') {
            headers.set('Content-Length', String(media.contentLength))
          }

          return new Response(media.stream, {
            status: 200,
            headers,
          })
        } catch (err) {
          console.error('Error streaming media object:', key, err)
          return new Response('Failed to load image', { status: 500 })
        }
      },
    },
  },
})
