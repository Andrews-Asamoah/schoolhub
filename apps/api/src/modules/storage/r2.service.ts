import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { env } from "../../env.js";

/**
 * Cloudflare R2 (S3-compatible) object storage.
 *
 * Every object lives under `schools/<schoolId>/…`. The immutable school id is
 * used rather than the subdomain, so renaming a school's address never orphans
 * its files and one school's keys can never collide with another's.
 */
@Injectable()
export class R2Service {
  private readonly logger = new Logger(R2Service.name);
  private client: S3Client | null = null;

  private readonly publicBase = env.R2_PUBLIC_URL?.replace(/\/+$/, "");

  get isConfigured(): boolean {
    return Boolean(
      env.R2_ACCOUNT_ID &&
        env.R2_ACCESS_KEY_ID &&
        env.R2_SECRET_ACCESS_KEY &&
        env.R2_BUCKET_NAME &&
        this.publicBase,
    );
  }

  private getClient(): S3Client {
    if (!this.isConfigured) {
      throw new ServiceUnavailableException(
        "File storage is not configured on this server.",
      );
    }
    this.client ??= new S3Client({
      region: "auto",
      endpoint:
        env.R2_ENDPOINT ?? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID!,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY!,
      },
    });
    return this.client;
  }

  /**
   * Checks the configured bucket without reading or changing user objects.
   * Bound the request so a slow provider cannot hold the health endpoint open.
   */
  async checkHealth(): Promise<
    | { status: "healthy"; latencyMs: number }
    | { status: "not_configured" | "unavailable"; latencyMs: null }
  > {
    if (!this.isConfigured) {
      return { status: "not_configured", latencyMs: null };
    }

    const startedAt = Date.now();
    try {
      await this.getClient().send(
        new HeadBucketCommand({ Bucket: env.R2_BUCKET_NAME }),
        { abortSignal: AbortSignal.timeout(3_000) },
      );
      return { status: "healthy", latencyMs: Date.now() - startedAt };
    } catch {
      // Do not expose provider credentials, endpoint details, or raw SDK errors.
      return { status: "unavailable", latencyMs: null };
    }
  }

  /** Key prefixes. A random id per upload means a URL never changes content. */
  readonly keys = {
    schoolPrefix: (schoolId: string) => `schools/${schoolId}/`,
    logo: (schoolId: string, ext: string) =>
      `schools/${schoolId}/images/logo/${randomUUID()}.${ext}`,
    avatar: (schoolId: string, userId: string, ext: string) =>
      `schools/${schoolId}/images/avatars/${userId}-${randomUUID()}.${ext}`,
    signature: (schoolId: string, kind: string, personId: string, ext: string) =>
      `schools/${schoolId}/images/signatures/${kind}/${personId}-${randomUUID()}.${ext}`,
    document: (schoolId: string, kind: string, ext: string) =>
      `schools/${schoolId}/files/${kind}/${randomUUID()}.${ext}`,
  };

  publicUrl(key: string): string {
    return `${this.publicBase}/${key}`;
  }

  /** Reverse of publicUrl(); null for URLs that aren't ours. */
  keyFromUrl(url: string | null | undefined): string | null {
    if (!url || !this.publicBase || !url.startsWith(`${this.publicBase}/`)) {
      return null;
    }
    return url.slice(this.publicBase.length + 1);
  }

  async upload(key: string, body: Buffer, contentType: string): Promise<string> {
    await this.getClient().send(
      new PutObjectCommand({
        Bucket: env.R2_BUCKET_NAME,
        Key: key,
        Body: body,
        ContentType: contentType,
        // Keys are unique per upload, so the object never changes: cache hard.
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    return this.publicUrl(key);
  }

  /** Exact current usage for one school's prefix, including old objects that
   * were uploaded before quota enforcement existed. */
  async storedBytesForSchool(schoolId: string, exceptKey?: string | null): Promise<number> {
    if (!this.isConfigured) return 0;
    let total = 0;
    let continuationToken: string | undefined;
    do {
      const page = await this.getClient().send(new ListObjectsV2Command({
        Bucket: env.R2_BUCKET_NAME,
        Prefix: this.keys.schoolPrefix(schoolId),
        ContinuationToken: continuationToken,
      }), { abortSignal: AbortSignal.timeout(30_000) });
      for (const object of page.Contents ?? []) {
        if (object.Key !== exceptKey) total += object.Size ?? 0;
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (continuationToken);
    return total;
  }

  /**
   * Reads one object from the public bucket, for the few server-side jobs that must embed an
   * image (report PDFs). Refuses anything over `maxBytes` rather than buffering it.
   */
  async read(key: string, maxBytes: number): Promise<Buffer> {
    const result = await this.getClient().send(
      new GetObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: key }),
      { abortSignal: AbortSignal.timeout(20_000) },
    );
    const stream = result.Body;
    if (!(stream instanceof Readable)) throw new ServiceUnavailableException("The stored file cannot be read.");
    if ((result.ContentLength ?? 0) > maxBytes) {
      stream.destroy();
      throw new ServiceUnavailableException("The stored file is too large to embed.");
    }
    const parts: Buffer[] = [];
    let total = 0;
    try {
      for await (const chunk of stream) {
        const part = Buffer.from(chunk);
        total += part.length;
        if (total > maxBytes) throw new ServiceUnavailableException("The stored file is too large to embed.");
        parts.push(part);
      }
      return Buffer.concat(parts);
    } finally {
      stream.destroy();
    }
  }

  /** Best-effort: a failed cleanup must never fail the user's request. */
  async delete(key: string): Promise<void> {
    try {
      await this.getClient().send(
        new DeleteObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: key }),
      );
    } catch (error) {
      this.logger.warn(`Could not delete R2 object "${key}": ${String(error)}`);
    }
  }
}
