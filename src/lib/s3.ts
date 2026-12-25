import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'

const DEFAULT_BUCKET = 'yugioh-cards'
const WEBP_CONTENT_TYPE = 'image/webp'

function getS3Config() {
  const endpoint = process.env.S3_ENDPOINT
  const region = process.env.S3_REGION ?? 'garage'
  const accessKeyId = process.env.S3_ACCESS_KEY
  const secretAccessKey = process.env.S3_SECRET_KEY

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      'Missing S3 configuration (S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY)',
    )
  }

  return { endpoint, region, accessKeyId, secretAccessKey }
}

let cachedClient: S3Client | null = null

export function getS3Client(): S3Client {
  if (!cachedClient) {
    const { endpoint, region, accessKeyId, secretAccessKey } = getS3Config()
    cachedClient = new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    })
  }
  return cachedClient
}

export function getS3Bucket(): string {
  return process.env.S3_BUCKET ?? DEFAULT_BUCKET
}

export function stagingKey(
  batchId: string,
  stagedCardId: string,
  side: 'front' | 'back',
): string {
  return `staging/${batchId}/${stagedCardId}-${side}.webp`
}

export function cardKey(
  cardId: number | string,
  uuid: string,
  side: 'front' | 'back',
): string {
  return `cards/${cardId}/${uuid}-${side}.webp`
}

export function imageProxyUrl(key: string | null | undefined): string | null {
  return key ? `/api/img/${key}` : null
}

export async function uploadObject(
  key: string,
  body: Buffer | Uint8Array,
  contentType = WEBP_CONTENT_TYPE,
): Promise<string> {
  const client = getS3Client()
  const bucket = getS3Bucket()
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  )
  return key
}

export async function deleteObject(key: string): Promise<void> {
  const client = getS3Client()
  const bucket = getS3Bucket()
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  )
}

export async function copyObject(
  sourceKey: string,
  destinationKey: string,
): Promise<string> {
  if (sourceKey === destinationKey) return destinationKey
  const client = getS3Client()
  const bucket = getS3Bucket()
  const encodedSource = sourceKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')

  await client.send(
    new CopyObjectCommand({
      Bucket: bucket,
      CopySource: `${bucket}/${encodedSource}`,
      Key: destinationKey,
      ContentType: WEBP_CONTENT_TYPE,
      MetadataDirective: 'REPLACE',
    }),
  )
  return destinationKey
}

export async function moveObject(
  sourceKey: string,
  destinationKey: string,
): Promise<string> {
  if (sourceKey === destinationKey) return destinationKey
  await copyObject(sourceKey, destinationKey)
  await deleteObject(sourceKey)
  return destinationKey
}

export async function getObjectStream(key: string) {
  const client = getS3Client()
  const bucket = getS3Bucket()
  return client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    }),
  )
}
