// Private object storage (Supabase Storage, service-role key: server/worker only).
// No "server-only" import because the standalone worker also uses this module.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { MAX_FILE_BYTES } from "./uploads.ts";

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
];

const bucket = () => process.env.STORAGE_BUCKET ?? "recaply-private";
let client: SupabaseClient | undefined;

function storage() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.");
  client ??= createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client.storage;
}

export const assetKey = (userId: string, assetId: string, fileName: string) =>
  `users/${userId}/assets/${assetId}/${fileName}`;

/** Creates the private bucket if missing; refuses to run against a public one. */
export async function ensureBucket() {
  const s = storage();
  const { data } = await s.getBucket(bucket());
  if (data) {
    if (data.public) throw new Error(`Bucket ${bucket()} is public; it must be private.`);
    return;
  }
  const { error } = await s.createBucket(bucket(), {
    public: false,
    fileSizeLimit: MAX_FILE_BYTES,
    allowedMimeTypes: ALLOWED_MIME_TYPES,
  });
  if (error) throw error;
}

/** One-time upload URL bound to this exact key (Supabase signed upload URLs last 2 hours). */
export async function createSignedUpload(key: string) {
  const { data, error } = await storage().from(bucket()).createSignedUploadUrl(key);
  if (error) throw error;
  return { signedUrl: data.signedUrl, token: data.token };
}

export async function signedDownloadUrl(key: string, expiresInSec = 60) {
  const { data, error } = await storage().from(bucket()).createSignedUrl(key, expiresInSec);
  if (error) throw error;
  return data.signedUrl;
}

/** Size in bytes of the stored object, or null if it doesn't exist. */
export async function objectSize(key: string): Promise<number | null> {
  const slash = key.lastIndexOf("/");
  const { data, error } = await storage()
    .from(bucket())
    .list(key.slice(0, slash), { search: key.slice(slash + 1), limit: 10 });
  if (error) throw error;
  const hit = data.find((f) => f.name === key.slice(slash + 1));
  return hit ? Number((hit.metadata as { size?: number } | null)?.size ?? 0) : null;
}

export async function download(key: string): Promise<Uint8Array> {
  const { data, error } = await storage().from(bucket()).download(key);
  if (error) throw error;
  return new Uint8Array(await data.arrayBuffer());
}

export async function removeObjects(keys: string[]) {
  if (keys.length === 0) return;
  const { error } = await storage().from(bucket()).remove(keys);
  if (error) throw error;
}
