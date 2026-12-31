#!/usr/bin/env node

// Idempotent Garage v2 bootstrap script run inside Docker Compose (garage-init).
// Uses Garage's Admin API v2 over HTTP so it works without mounting docker.sock.

const ADMIN_URL = (process.env.GARAGE_ADMIN_URL ?? "http://garage:3903").replace(
  /\/+$/,
  "",
);
const ADMIN_TOKEN = process.env.GARAGE_ADMIN_TOKEN;
const ACCESS_KEY = process.env.S3_ACCESS_KEY;
const SECRET_KEY = process.env.S3_SECRET_KEY;
const BUCKET = process.env.S3_BUCKET ?? "card-scans";
const KEY_NAME = process.env.GARAGE_KEY_NAME ?? "hold-my-cards-app";
const ZONE = process.env.GARAGE_ZONE ?? "dc1";
const CAPACITY_BYTES = Number(
  process.env.GARAGE_CAPACITY_BYTES ?? 5 * 1024 * 1024 * 1024,
);

if (!ADMIN_TOKEN) throw new Error("GARAGE_ADMIN_TOKEN must be set");
if (!ACCESS_KEY) throw new Error("S3_ACCESS_KEY must be set");
if (!SECRET_KEY) throw new Error("S3_SECRET_KEY must be set");

if (!/^GK[0-9a-fA-F]{24}$/.test(ACCESS_KEY)) {
  throw new Error(
    `Invalid S3_ACCESS_KEY format: expected 'GK' followed by 24 hex chars (e.g. GK$(openssl rand -hex 12)).`,
  );
}
if (!/^[0-9a-fA-F]{64}$/.test(SECRET_KEY)) {
  throw new Error(
    `Invalid S3_SECRET_KEY format: expected 64 hex chars (e.g. openssl rand -hex 32).`,
  );
}

async function api(path, options = {}) {
  const res = await fetch(`${ADMIN_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${ADMIN_TOKEN}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {}),
    },
  });
  return res;
}

async function waitForGarage() {
  for (let attempt = 1; attempt <= 60; attempt++) {
    try {
      const res = await api("/v2/GetClusterStatus");
      if (res.ok) return res.json();
    } catch {
      // Garage not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for Garage Admin API at ${ADMIN_URL}`);
}

async function main() {
  console.log(`Waiting for Garage Admin API at ${ADMIN_URL}...`);
  const status = await waitForGarage();
  const node = status.nodes?.[0];

  if (!node?.id) {
    throw new Error(
      `Could not determine Garage node ID from status: ${JSON.stringify(status)}`,
    );
  }

  console.log(`Connected to Garage node ${node.id}`);

  if (!node.role) {
    console.log(
      `Assigning single-node layout (zone=${ZONE}, capacity=${CAPACITY_BYTES} bytes)...`,
    );
    const updateRes = await api("/v2/UpdateClusterLayout", {
      method: "POST",
      body: JSON.stringify({
        roles: [
          {
            id: node.id,
            zone: ZONE,
            capacity: CAPACITY_BYTES,
            tags: ["node1"],
          },
        ],
      }),
    });
    if (!updateRes.ok) {
      throw new Error(
        `UpdateClusterLayout failed (${updateRes.status}): ${await updateRes.text()}`,
      );
    }

    const nextVersion = (status.layoutVersion ?? 0) + 1;
    const applyRes = await api("/v2/ApplyClusterLayout", {
      method: "POST",
      body: JSON.stringify({ version: nextVersion }),
    });
    if (!applyRes.ok) {
      throw new Error(
        `ApplyClusterLayout failed (${applyRes.status}): ${await applyRes.text()}`,
      );
    }
    console.log(`Applied Garage layout version ${nextVersion}.`);
  } else {
    console.log("Garage layout already assigned.");
  }

  const keyInfoRes = await api(
    `/v2/GetKeyInfo?id=${encodeURIComponent(ACCESS_KEY)}`,
  );
  if (keyInfoRes.status === 404) {
    console.log(`Importing access key ${ACCESS_KEY}...`);
    const importRes = await api("/v2/ImportKey", {
      method: "POST",
      body: JSON.stringify({
        accessKeyId: ACCESS_KEY,
        secretAccessKey: SECRET_KEY,
        name: KEY_NAME,
      }),
    });
    if (!importRes.ok) {
      throw new Error(
        `ImportKey failed (${importRes.status}): ${await importRes.text()}`,
      );
    }
  } else if (keyInfoRes.ok) {
    console.log(`Access key ${ACCESS_KEY} already exists.`);
  } else {
    throw new Error(
      `GetKeyInfo failed (${keyInfoRes.status}): ${await keyInfoRes.text()}`,
    );
  }

  let bucketId;
  const bucketInfoRes = await api(
    `/v2/GetBucketInfo?globalAlias=${encodeURIComponent(BUCKET)}`,
  );
  if (bucketInfoRes.status === 404) {
    console.log(`Creating bucket '${BUCKET}'...`);
    const createRes = await api("/v2/CreateBucket", {
      method: "POST",
      body: JSON.stringify({ globalAlias: BUCKET }),
    });
    if (!createRes.ok) {
      throw new Error(
        `CreateBucket failed (${createRes.status}): ${await createRes.text()}`,
      );
    }
    const created = await createRes.json();
    bucketId = created.id;
  } else if (bucketInfoRes.ok) {
    console.log(`Bucket '${BUCKET}' already exists.`);
    const existing = await bucketInfoRes.json();
    bucketId = existing.id;
  } else {
    throw new Error(
      `GetBucketInfo failed (${bucketInfoRes.status}): ${await bucketInfoRes.text()}`,
    );
  }

  console.log(
    `Granting read/write/owner permissions on '${BUCKET}' (${bucketId}) to ${ACCESS_KEY}...`,
  );
  const allowRes = await api("/v2/AllowBucketKey", {
    method: "POST",
    body: JSON.stringify({
      bucketId,
      accessKeyId: ACCESS_KEY,
      permissions: { read: true, write: true, owner: true },
    }),
  });
  if (!allowRes.ok) {
    throw new Error(
      `AllowBucketKey failed (${allowRes.status}): ${await allowRes.text()}`,
    );
  }

  console.log("Garage initialization complete.");
}

main().catch((err) => {
  console.error("Garage initialization failed:", err);
  process.exit(1);
});
