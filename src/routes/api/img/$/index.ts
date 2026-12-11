import { Readable } from 'node:stream'
import { createFileRoute } from '@tanstack/react-router'
import { getObjectStream } from '~/lib/s3'

function toWebStream(body: unknown): ReadableStream<Uint8Array> {
  if (
    body &&
    typeof body === 'object' &&
    'transformToWebStream' in body &&
    typeof (body as { transformToWebStream: unknown }).transformToWebStream ===
      'function'
  ) {
    return (
      body as { transformToWebStream: () => ReadableStream<Uint8Array> }
    ).transformToWebStream()
  }
  if (body instanceof Readable) {
    return Readable.toWeb(body) as ReadableStream<Uint8Array>
  }
  if (body instanceof ReadableStream) {
    return body
  }
  throw new Error('Unsupported S3 response body stream')
}

export const Route = createFileRoute('/api/img/$/')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const key = params._splat
        if (!key || key.includes('..')) {
          return new Response('Invalid image key', { status: 400 })
        }

        try {
          const object = await getObjectStream(key)
          if (!object.Body) {
            return new Response('Not found', { status: 404 })
          }

          const headers = new Headers({
            'Content-Type': 'image/webp',
            'Cache-Control': 'public, max-age=31536000, immutable',
          })
          if (typeof object.ContentLength === 'number') {
            headers.set('Content-Length', String(object.ContentLength))
          }

          return new Response(toWebStream(object.Body), {
            status: 200,
            headers,
          })
        } catch (err) {
          const name =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name: unknown }).name)
              : ''
          const statusCode =
            err &&
            typeof err === 'object' &&
            '$metadata' in err &&
            typeof (err as { $metadata?: { httpStatusCode?: number } })
              .$metadata?.httpStatusCode === 'number'
              ? (err as { $metadata: { httpStatusCode: number } }).$metadata
                  .httpStatusCode
              : 500

          if (name === 'NoSuchKey' || statusCode === 404) {
            return new Response('Not found', { status: 404 })
          }

          console.error('Error streaming S3 object:', key, err)
          return new Response('Failed to load image', { status: 500 })
        }
      },
    },
  },
})
