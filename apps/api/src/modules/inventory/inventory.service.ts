import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type {
  CreateInventoryCategoryInput,
  CreateInventoryItemInput,
  InventoryStockMovementInput,
  UpdateInventoryItemInput,
} from "@schoolhub/shared";
import { PrismaService } from "../../prisma/prisma.service.js";

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  listCategories(schoolId: string) {
    return this.prisma.client.inventoryCategory.findMany({
      where: { schoolId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, description: true },
    });
  }

  async createCategory(schoolId: string, input: CreateInventoryCategoryInput) {
    const name = input.name.trim();
    const existing = await this.prisma.client.inventoryCategory.findFirst({
      where: { schoolId, name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) throw new ConflictException("An inventory category with this name already exists.");

    try {
      return await this.prisma.client.inventoryCategory.create({
        data: { schoolId, name, description: input.description?.trim() || null },
        select: { id: true, name: true, description: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("An inventory category with this name already exists.");
      }
      throw error;
    }
  }

  listItems(schoolId: string) {
    return this.prisma.client.inventoryItem.findMany({
      where: { schoolId },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        category: true,
        quantity: true,
        unit: true,
        minQuantity: true,
        updatedAt: true,
      },
    });
  }

  async listTransactions(
    schoolId: string,
    fromDate?: string,
    toDate?: string,
    itemId?: string,
    transactionType?: string,
    cursor?: string,
  ) {
    const parseDate = (value: string | undefined, field: string) => {
      if (!value) return undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new BadRequestException(`Enter ${field} as YYYY-MM-DD.`);
      }
      const date = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException(`Enter a valid ${field.toLowerCase()}.`);
      }
      return date;
    };
    const startDate = parseDate(fromDate, "start date");
    const endDate = parseDate(toDate, "end date");
    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException("Start date must be on or before the end date.");
    }
    if (transactionType && !["IN", "OUT", "ADJUSTMENT"].includes(transactionType)) {
      throw new BadRequestException("Choose a valid stock movement type.");
    }
    if (itemId) {
      const item = await this.prisma.client.inventoryItem.findFirst({
        where: { id: itemId, schoolId },
        select: { id: true },
      });
      if (!item) throw new NotFoundException("Inventory item not found.");
    }
    if (cursor) {
      const cursorRow = await this.prisma.client.inventoryTransaction.findFirst({
        where: { id: cursor, schoolId },
        select: { id: true },
      });
      if (!cursorRow) throw new BadRequestException("The stock movement page cursor is invalid for this school.");
    }
    const endExclusive = endDate ? new Date(endDate.getTime() + 24 * 60 * 60 * 1000) : undefined;
    const where: Prisma.InventoryTransactionWhereInput = {
        schoolId,
        ...(itemId ? { itemId } : {}),
        ...(transactionType ? { type: transactionType as "IN" | "OUT" | "ADJUSTMENT" } : {}),
        ...(startDate || endExclusive ? {
          date: {
            ...(startDate ? { gte: startDate } : {}),
            ...(endExclusive ? { lt: endExclusive } : {}),
          },
        } : {}),
      };
    const rows = await this.prisma.client.inventoryTransaction.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        item: { select: { id: true, name: true, category: true, unit: true } },
        performedBy: { select: { name: true } },
      },
    });
    const items = rows.slice(0, 50);
    return {
      items,
      nextCursor: rows.length > 50 ? items[items.length - 1]?.id ?? null : null,
    };
  }

  async createItem(schoolId: string, performedById: string, input: CreateInventoryItemInput) {
    const category = input.category?.trim()
      ? await this.assertCategoryExists(schoolId, input.category.trim())
      : null;

    return this.prisma.client.$transaction(async (tx) => {
      const item = await tx.inventoryItem.create({
        data: {
          schoolId,
          name: input.name,
          description: input.description || null,
          category,
          unit: input.unit || "pcs",
          minQuantity: input.minQuantity,
          quantity: input.initialQuantity,
        },
      });

      if (input.initialQuantity > 0) {
        await tx.inventoryTransaction.create({
          data: {
            schoolId,
            itemId: item.id,
            type: "IN",
            quantity: input.initialQuantity,
            date: new Date(),
            description: "Opening stock",
            performedById,
          },
        });
      }
      return item;
    });
  }

  async updateItem(schoolId: string, itemId: string, input: UpdateInventoryItemInput) {
    const category = input.category?.trim()
      ? await this.assertCategoryExists(schoolId, input.category.trim())
      : null;

    const updated = await this.prisma.client.inventoryItem.updateMany({
      where: { id: itemId, schoolId },
      data: {
        name: input.name.trim(),
        description: input.description?.trim() || null,
        category,
        unit: input.unit.trim(),
        minQuantity: input.minQuantity,
      },
    });
    if (updated.count !== 1) throw new NotFoundException("Inventory item not found.");
    return this.prisma.client.inventoryItem.findFirst({
      where: { id: itemId, schoolId },
      select: {
        id: true,
        name: true,
        description: true,
        category: true,
        quantity: true,
        unit: true,
        minQuantity: true,
        updatedAt: true,
      },
    });
  }

  private async assertCategoryExists(schoolId: string, name: string) {
    const category = await this.prisma.client.inventoryCategory.findFirst({
      where: { schoolId, name: { equals: name, mode: "insensitive" } },
      select: { name: true },
    });
    if (!category) {
      throw new BadRequestException("Choose a category from this school's inventory category list.");
    }
    return category.name;
  }

  async recordMovement(
    schoolId: string,
    itemId: string,
    performedById: string,
    input: InventoryStockMovementInput,
  ) {
    const date = new Date(`${input.date}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException("Enter a valid stock movement date.");
    }

    return this.prisma.client.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findFirst({
        where: { id: itemId, schoolId },
        select: { id: true, quantity: true, name: true },
      });
      if (!item) throw new NotFoundException("Inventory item not found.");

      if (input.type === "OUT") {
        const updated = await tx.inventoryItem.updateMany({
          where: { id: itemId, schoolId, quantity: { gte: input.quantity } },
          data: { quantity: { decrement: input.quantity } },
        });
        if (updated.count !== 1) {
          throw new BadRequestException(
            `Insufficient stock for ${item.name}. Available quantity: ${item.quantity}.`,
          );
        }
      } else {
        await tx.inventoryItem.update({
          where: { id: itemId },
          data: { quantity: { increment: input.quantity } },
        });
      }

      return tx.inventoryTransaction.create({
        data: {
          schoolId,
          itemId,
          type: input.type,
          quantity: input.quantity,
          date,
          description: input.description || null,
          recipientName: input.recipientName || null,
          performedById,
        },
      });
    });
  }
}
