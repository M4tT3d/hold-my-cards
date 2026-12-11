import crypto from "node:crypto";
import sharp from "sharp";
import { cardKey, deleteObject, uploadObject } from "~/lib/s3";

export async function encodeCardWebp(buffer: Buffer): Promise<Buffer> {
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

export async function deleteS3Keys(keys: (string | null | undefined)[]) {
  const valid = keys.filter((k): k is string => Boolean(k));
  if (valid.length > 0) {
    await Promise.allSettled(valid.map((k) => deleteObject(k)));
  }
}

export async function uploadCardScanPair(
  cardId: number,
  frontWebp: Buffer | null,
  backWebp: Buffer | null,
) {
  const scanUuid = crypto.randomUUID();
  const uploadedKeys: string[] = [];

  let frontKey: string | null = null;
  if (frontWebp) {
    frontKey = cardKey(cardId, scanUuid, "front");
    await uploadObject(frontKey, frontWebp);
    uploadedKeys.push(frontKey);
  }

  let backKey: string | null = null;
  if (backWebp) {
    backKey = cardKey(cardId, scanUuid, "back");
    await uploadObject(backKey, backWebp);
    uploadedKeys.push(backKey);
  }

  return { frontKey, backKey, uploadedKeys };
}
