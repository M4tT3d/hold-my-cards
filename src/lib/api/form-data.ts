export function expectFormData(data: FormData): FormData {
  if (!(data instanceof FormData)) {
    throw new Error("Expected FormData");
  }
  return data;
}

export async function readOptionalFileBuffer(
  entry: FormDataEntryValue | null,
): Promise<Buffer | null> {
  if (!entry || typeof entry === "string" || entry.size === 0) return null;
  return Buffer.from(await entry.arrayBuffer());
}
