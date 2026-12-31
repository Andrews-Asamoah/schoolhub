import { ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service.js";
import { PrivateStorageService } from "./private-storage.service.js";
import { R2Service } from "./r2.service.js";

@Injectable()
export class StorageQuotaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicStorage: R2Service,
    private readonly privateStorage: PrivateStorageService,
  ) {}

  /**
   * Serialize quota checks per school and hold the lock through the object
   * upload. Usage is measured from both buckets, so legacy files and objects
   * without a database size column are included.
   */
  async upload<T>(schoolId: string, incomingBytes: number, task: () => Promise<T>, replacingKey?: string | null): Promise<T> {
    return this.prisma.client.$transaction(async (tx) => {
      await tx.$executeRaw`
        SELECT pg_advisory_xact_lock(hashtext(${schoolId}), hashtext('schoolhub-storage-quota'))
      `;
      const subscription = await tx.subscription.findUnique({
        where: { schoolId },
        select: { plan: { select: { maxStorageMb: true } } },
      });
      const limitMb = subscription?.plan?.maxStorageMb;
      if (limitMb !== null && limitMb !== undefined) {
        const [publicBytes, privateBytes] = await Promise.all([
          this.publicStorage.storedBytesForSchool(schoolId, replacingKey),
          this.privateStorage.storedBytesForSchool(schoolId, replacingKey),
        ]);
        const usedBytes = publicBytes + privateBytes;
        const limitBytes = limitMb * 1024 * 1024;
        if (usedBytes + incomingBytes > limitBytes) {
          throw new ForbiddenException({
            error: "SUBSCRIPTION_STORAGE_LIMIT_REACHED",
            message: `This school's subscription allows up to ${limitMb} MB of storage.`,
            limitMb,
            usedBytes,
            requestedBytes: incomingBytes,
          });
        }
      }
      return task();
    }, { timeout: 60_000, maxWait: 10_000 });
  }
}
