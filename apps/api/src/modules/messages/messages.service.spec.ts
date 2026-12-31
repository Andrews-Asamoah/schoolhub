import { describe, expect, it, vi } from 'vitest';
import { MessagesService } from './messages.service.js';

describe('MessagesService teacher recipient scope', () => {
  it('limits student and guardian targets to current-term enrollments in taught classes', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        profile: { userId: 'student-user' },
        guardians: [{ guardian: { profile: { userId: 'guardian-user' } } }],
      },
    ]);
    const memberFindMany = vi.fn().mockResolvedValue([]);
    const service = new MessagesService(
      {
        client: {
          academicYear: {
            findFirst: vi.fn().mockResolvedValue({
              id: 'year-current',
              terms: [{ id: 'term-current' }],
            }),
          },
          student: { findMany },
          member: { findMany: memberFindMany },
        },
      } as never,
      { getTaughtClassIds: vi.fn().mockResolvedValue(['class-taught']) } as never,
    );

    await service.listRecipients('school-1', 'org-1', 'teacher-user', 'teacher', '');

    expect(findMany).toHaveBeenCalledWith({
      where: {
        schoolId: 'school-1',
        deletedAt: null,
        status: 'ACTIVE',
        enrollments: {
          some: {
            classId: { in: ['class-taught'] },
            academicYearId: 'year-current',
            termId: 'term-current',
            status: 'ACTIVE',
            class: { schoolId: 'school-1' },
          },
        },
      },
      select: {
        profile: { select: { userId: true } },
        guardians: {
          where: {
            guardian: {
              schoolId: 'school-1',
              isActive: true,
              deletedAt: null,
              canLogin: true,
            },
          },
          select: { guardian: { select: { profile: { select: { userId: true } } } } },
        },
      },
    });
    expect(memberFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: expect.arrayContaining([
          { userId: { in: ['student-user', 'guardian-user'] } },
        ]),
      }),
    }));
  });
});
