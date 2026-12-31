import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AcademicsService } from './academics.service.js';

describe('AcademicsService.listClassTeacherAssignments', () => {
  it('hides assignments for classes outside a teacher’s current scope', async () => {
    const findFirst = vi.fn();
    const findMany = vi.fn();
    const service = new AcademicsService({
      client: {
        class: { findFirst },
        classTeacherAssignment: { findMany },
      },
    } as never);

    await expect(
      service.listClassTeacherAssignments('school-1', 'class-2', ['class-1']),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).not.toHaveBeenCalled();
    expect(findMany).not.toHaveBeenCalled();
  });
});
