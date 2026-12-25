import crypto from "node:crypto";
import { Readable } from "node:stream";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import sharp from "sharp";

const DEFAULT_BUCKET = "yugioh-cards";
const WEBP_CONTENT_TYPE = "image/webp";
const IMAGE_PROXY_PREFIX = "/api/img/";

export type CardScanSide = "front" | "back";

export interface StoredMediaStream {
  stream: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength?: number;
}

export interface ObjectStorageAdapter {
  put(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void>;
  copy(
    sourceKey: string,
    destinationKey: string,
    contentType: string,
  ): Promise<void>;
  delete(key: string): Promise<void>;
  getStream(key: string): Promise<StoredMediaStream | null>;
  getBuffer(key: string): Promise<Buffer | null>;
}

export interface ScanPairKeys {
  frontKey: string | null;
  backKey: string | null;
}

export interface MediaTransaction {
  uploadCardScanPair(
    cardId: number | string,
    frontBuffer: Buffer | null | undefined,
    backBuffer: Buffer | null | undefined,
  ): Promise<ScanPairKeys>;
  promoteStagedScanPair(
    cardId: number | string,
    frontStagingKey: string | null | undefined,
    backStagingKey: string | null | undefined,
  ): Promise<ScanPairKeys>;
  uploadStagingScan(
    batchId: string,
    stagedCardId: string,
    side: CardScanSide,
    rawBuffer: Buffer,
  ): Promise<string>;
  markSuperseded(...keys: Array<string | null | undefined>): void;
  commit(): Promise<void>;
  rollback(): Promise<void>;
}

export interface CardMediaStore {
  begin(): MediaTransaction;
  deleteKeys(keys: Array<string | null | undefined>): Promise<void>;
  getStream(key: string): Promise<StoredMediaStream | null>;
  getBuffer(key: string): Promise<Buffer | null>;
}

export function imageProxyUrl(key: string | null | undefined): string | null {
  return key ? `${IMAGE_PROXY_PREFIX}${key}` : null;
}

export function isLocalMediaUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.startsWith(IMAGE_PROXY_PREFIX));
}

function stagingKey(
  batchId: string,
  stagedCardId: string,
  side: CardScanSide,
): string {
  return `staging/${batchId}/${stagedCardId}-${side}.webp`;
}

function cardKey(
  cardId: number | string,
  uuid: string,
  side: CardScanSide,
): string {
  return `cards/${cardId}/${uuid}-${side}.webp`;
}

async function encodeCardWebp(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer)
    .rotate()
    .resize({
      width: 1000,
      height: 1000,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: 82 })
    .toBuffer();
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = "name" in err ? String((err as { name: unknown }).name) : "";
  const statusCode =
    "$metadata" in err &&
    typeof (err as { $metadata?: { httpStatusCode?: number } }).$metadata
      ?.httpStatusCode === "number"
      ? (err as { $metadata: { httpStatusCode: number } }).$metadata
          .httpStatusCode
      : 0;
  return name === "NoSuchKey" || statusCode === 404;
}

function toWebStream(body: unknown): ReadableStream<Uint8Array> {
  if (
    body &&
    typeof body === "object" &&
    "transformToWebStream" in body &&
    typeof (body as { transformToWebStream: unknown }).transformToWebStream ===
      "function"
  ) {
    return (
      body as { transformToWebStream: () => ReadableStream<Uint8Array> }
    ).transformToWebStream();
  }
  if (body instanceof Readable) {
    return Readable.toWeb(body) as ReadableStream<Uint8Array>;
  }
  if (body instanceof ReadableStream) {
    return body;
  }
  throw new Error("Unsupported S3 response body stream");
}

function getS3Config() {
  const endpoint = process.env.S3_ENDPOINT;
  const region = process.env.S3_REGION ?? "garage";
  const accessKeyId = process.env.S3_ACCESS_KEY;
  const secretAccessKey = process.env.S3_SECRET_KEY;

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Missing S3 configuration (S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY)",
    );
  }

  return { endpoint, region, accessKeyId, secretAccessKey };
}

export function createS3ObjectStorageAdapter(): ObjectStorageAdapter {
  let cachedClient: S3Client | null = null;

  const getClient = () => {
    if (!cachedClient) {
      const { endpoint, region, accessKeyId, secretAccessKey } = getS3Config();
      cachedClient = new S3Client({
        endpoint,
        region,
        forcePathStyle: true,
        credentials: { accessKeyId, secretAccessKey },
      });
    }
    return cachedClient;
  };

  const getBucket = () => process.env.S3_BUCKET ?? DEFAULT_BUCKET;

  return {
    async put(key, body, contentType) {
      await getClient().send(
        new PutObjectCommand({
          Bucket: getBucket(),
          Key: key,
          Body: body,
          ContentType: contentType,
        }),
      );
    },

    async copy(sourceKey, destinationKey, contentType) {
      if (sourceKey === destinationKey) return;
      const bucket = getBucket();
      const encodedSource = sourceKey
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");

      await getClient().send(
        new CopyObjectCommand({
          Bucket: bucket,
          CopySource: `${bucket}/${encodedSource}`,
          Key: destinationKey,
          ContentType: contentType,
          MetadataDirective: "REPLACE",
        }),
      );
    },

    async delete(key) {
      await getClient().send(
        new DeleteObjectCommand({
          Bucket: getBucket(),
          Key: key,
        }),
      );
    },

    async getStream(key) {
      try {
        const res = await getClient().send(
          new GetObjectCommand({
            Bucket: getBucket(),
            Key: key,
          }),
        );
        if (!res.Body) return null;
        return {
          stream: toWebStream(res.Body),
          contentType: res.ContentType ?? WEBP_CONTENT_TYPE,
          contentLength:
            typeof res.ContentLength === "number"
              ? res.ContentLength
              : undefined,
        };
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    },

    async getBuffer(key) {
      try {
        const res = await getClient().send(
          new GetObjectCommand({
            Bucket: getBucket(),
            Key: key,
          }),
        );
        if (!res.Body) return null;
        const bytes = await res.Body.transformToByteArray();
        return Buffer.from(bytes);
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    },
  };
}

export function createInMemoryObjectStorageAdapter(): ObjectStorageAdapter & {
  objects: Map<string, { body: Buffer; contentType: string }>;
} {
  const objects = new Map<string, { body: Buffer; contentType: string }>();

  return {
    objects,

    async put(key, body, contentType) {
      objects.set(key, { body: Buffer.from(body), contentType });
    },

    async copy(sourceKey, destinationKey, contentType) {
      if (sourceKey === destinationKey) return;
      const existing = objects.get(sourceKey);
      if (!existing) {
        throw new Error(`Object not found: ${sourceKey}`);
      }
      objects.set(destinationKey, {
        body: Buffer.from(existing.body),
        contentType,
      });
    },

    async delete(key) {
      objects.delete(key);
    },

    async getStream(key) {
      const existing = objects.get(key);
      if (!existing) return null;
      const bytes = new Uint8Array(existing.body);
      return {
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        contentType: existing.contentType,
        contentLength: bytes.byteLength,
      };
    },

    async getBuffer(key) {
      const existing = objects.get(key);
      return existing ? Buffer.from(existing.body) : null;
    },
  };
}

export interface CreateCardMediaStoreOptions {
  encodeWebp?: (buffer: Buffer) => Promise<Buffer>;
}

export function createCardMediaStore(
  adapter: ObjectStorageAdapter,
  options: CreateCardMediaStoreOptions = {},
): CardMediaStore {
  const encode = options.encodeWebp ?? encodeCardWebp;

  const deleteKeys = async (keys: Array<string | null | undefined>) => {
    const unique = Array.from(
      new Set(keys.filter((k): k is string => Boolean(k))),
    );
    if (unique.length > 0) {
      await Promise.allSettled(unique.map((k) => adapter.delete(k)));
    }
  };

  return {
    begin() {
      const createdKeys: string[] = [];
      const postCommitDeleteKeys: string[] = [];

      return {
        async uploadCardScanPair(cardId, frontBuffer, backBuffer) {
          const [frontWebp, backWebp] = await Promise.all([
            frontBuffer ? encode(frontBuffer) : null,
            backBuffer ? encode(backBuffer) : null,
          ]);

          const scanUuid = crypto.randomUUID();
          let frontKey: string | null = null;
          if (frontWebp) {
            frontKey = cardKey(cardId, scanUuid, "front");
            await adapter.put(frontKey, frontWebp, WEBP_CONTENT_TYPE);
            createdKeys.push(frontKey);
          }

          let backKey: string | null = null;
          if (backWebp) {
            backKey = cardKey(cardId, scanUuid, "back");
            await adapter.put(backKey, backWebp, WEBP_CONTENT_TYPE);
            createdKeys.push(backKey);
          }

          return { frontKey, backKey };
        },

        async promoteStagedScanPair(cardId, frontStagingKey, backStagingKey) {
          const scanUuid = crypto.randomUUID();

          let frontKey: string | null = null;
          if (frontStagingKey) {
            frontKey = cardKey(cardId, scanUuid, "front");
            await adapter.copy(frontStagingKey, frontKey, WEBP_CONTENT_TYPE);
            createdKeys.push(frontKey);
            postCommitDeleteKeys.push(frontStagingKey);
          }

          let backKey: string | null = null;
          if (backStagingKey) {
            backKey = cardKey(cardId, scanUuid, "back");
            await adapter.copy(backStagingKey, backKey, WEBP_CONTENT_TYPE);
            createdKeys.push(backKey);
            postCommitDeleteKeys.push(backStagingKey);
          }

          return { frontKey, backKey };
        },

        async uploadStagingScan(batchId, stagedCardId, side, rawBuffer) {
          const webp = await encode(rawBuffer);
          const key = stagingKey(batchId, stagedCardId, side);
          await adapter.put(key, webp, WEBP_CONTENT_TYPE);
          createdKeys.push(key);
          return key;
        },

        markSuperseded(...keys) {
          for (const key of keys) {
            if (key) postCommitDeleteKeys.push(key);
          }
        },

        async commit() {
          await deleteKeys(postCommitDeleteKeys);
        },

        async rollback() {
          await deleteKeys(createdKeys);
        },
      };
    },

    deleteKeys,

    getStream(key) {
      return adapter.getStream(key);
    },

    getBuffer(key) {
      return adapter.getBuffer(key);
    },
  };
}

export const defaultCardMediaStore: CardMediaStore = createCardMediaStore(
  createS3ObjectStorageAdapter(),
);
