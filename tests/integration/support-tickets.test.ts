import 'dotenv/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { registerCustomer, registerDriver } from '@/modules/identity';
import {
  closeMySupportTicket,
  createSupportTicket,
  getAdminSupportTicket,
  getMySupportTicket,
  listAdminSupportTickets,
  listMySupportTickets,
  postAdminSupportMessage,
  replyToMySupportTicket,
  updateAdminSupportTicket,
  TICKET_REF_PATTERN,
} from '@/modules/support';
import type { AuthSession } from '@/shared/auth';
import { prisma } from '@/shared/database/prisma';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@/shared/errors';

describe('support tickets (PostgreSQL)', () => {
  const mobiles = [
    '+919901010001', // customer A
    '+919901010002', // customer B
    '+919901010003', // driver
    '+919901010004', // admin
    '+919901010005', // second admin
    '+919901010006', // rate-limit customer
    '+919901010007', // cap customer
  ];

  async function cleanup() {
    const users = await prisma.user.findMany({
      where: { normalizedMobile: { in: mobiles } },
      select: { id: true },
    });
    const ids = users.map((u) => u.id);
    await prisma.adminAuditLog.deleteMany({ where: { adminUserId: { in: ids } } });
    await prisma.booking.deleteMany({ where: { customerUserId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  beforeEach(cleanup);
  afterAll(cleanup);

  const session = (userId: string, role: 'CUSTOMER' | 'DRIVER' | 'ADMIN'): AuthSession => ({
    userId,
    roles: [role],
    role,
  });

  async function setup() {
    const a = await registerCustomer({
      fullName: 'SupZ Customer A',
      mobileNumber: mobiles[0]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const b = await registerCustomer({
      fullName: 'SupZ Customer B',
      mobileNumber: mobiles[1]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const d = await registerDriver({
      fullName: 'SupZ Driver',
      mobileNumber: mobiles[2]!,
      password: 'Password123',
      preferredLocale: 'en',
      primaryCity: 'Jabalpur',
    });
    const admin = await prisma.user.create({
      data: {
        fullName: 'SupZ Admin',
        normalizedMobile: mobiles[3]!,
        passwordHash: 'hash',
        status: 'ACTIVE',
        roleAssignments: { create: { role: 'ADMIN' } },
        adminProfile: { create: { department: 'Support', isSuperAdmin: false } },
      },
    });
    return {
      a: session(a.user.id, 'CUSTOMER'),
      b: session(b.user.id, 'CUSTOMER'),
      d: session(d.user.id, 'DRIVER'),
      admin: session(admin.id, 'ADMIN'),
    };
  }

  const base = {
    category: 'BOOKING',
    subject: 'Driver was late',
    message: 'He arrived late.',
  } as const;

  async function makeBooking(customerUserId: string, driverUserId: string) {
    const driverProfile = await prisma.driverProfile.findUniqueOrThrow({
      where: { userId: driverUserId },
    });
    const now = new Date();
    return prisma.booking.create({
      data: {
        bookingRef: `BK-SUP-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        customerUserId,
        driverProfileId: driverProfile.id,
        bookingType: 'HOURLY',
        status: 'ACCEPTED',
        pickupAddressText: 'Napier Town',
        pickupCity: 'Jabalpur',
        scheduledStartAt: now,
        scheduledEndAt: new Date(now.getTime() + 7_200_000),
        durationHours: 2,
      },
    });
  }

  it('creates a ticket with ref, derived priority and first message; lists and reads it', async () => {
    const { a } = await setup();
    const t = await createSupportTicket(a, { ...base, category: 'SAFETY' });
    expect(t.ticketRef).toMatch(TICKET_REF_PATTERN);
    expect(t.priority).toBe('URGENT');
    expect(t.status).toBe('OPEN');

    const pay = await createSupportTicket(a, { ...base, category: 'PAYMENT' });
    expect(pay.priority).toBe('HIGH');
    const other = await createSupportTicket(a, { ...base, category: 'OTHER' });
    expect(other.priority).toBe('NORMAL');

    const list = await listMySupportTickets(a, { group: 'all', page: 1, pageSize: 10 });
    expect(list.total).toBe(3);
    expect(list.items[0]!.id).toBe(other.id); // newest activity first

    const detail = await getMySupportTicket(a, t.id);
    expect(detail.messages).toHaveLength(1);
    expect(detail.messages[0]).toMatchObject({ authorKind: 'you', body: 'He arrived late.' });

    const paged = await listMySupportTickets(a, { group: 'all', page: 2, pageSize: 2 });
    expect(paged.items).toHaveLength(1);
    expect(paged.totalPages).toBe(2);
    const open = await listMySupportTickets(a, { group: 'open', page: 1, pageSize: 10 });
    expect(open.total).toBe(3);
    const closed = await listMySupportTickets(a, { group: 'closed', page: 1, pageSize: 10 });
    expect(closed.total).toBe(0);
  });

  it('stores markup as plain text (no sanitising changes, rendered as text by the UI)', async () => {
    const { a } = await setup();
    const t = await createSupportTicket(a, {
      ...base,
      message: '<script>alert(1)</script> <b>hi</b>',
    });
    const detail = await getMySupportTicket(a, t.id);
    expect(detail.messages[0]!.body).toBe('<script>alert(1)</script> <b>hi</b>');
  });

  it('validates the booking link: own booking ok, someone else’s booking rejected', async () => {
    const { a, b, d } = await setup();
    const booking = await makeBooking(a.userId, d.userId);

    const own = await createSupportTicket(a, { ...base, bookingId: booking.id });
    const detail = await getMySupportTicket(a, own.id);
    expect(detail.bookingRef).toBe(booking.bookingRef);

    await expect(createSupportTicket(b, { ...base, bookingId: booking.id })).rejects.toBeInstanceOf(
      NotFoundError
    );
    await expect(
      createSupportTicket(a, { ...base, bookingId: 'does-not-exist' })
    ).rejects.toBeInstanceOf(NotFoundError);

    // The driver on the booking may link it from the driver portal; the customer cannot claim the driver role.
    const driverTicket = await createSupportTicket(d, { ...base, bookingId: booking.id });
    expect(driverTicket.id).toBeTruthy();
    await expect(
      createSupportTicket(a, { ...base, bookingId: booking.id, portal: 'DRIVER' })
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Deleting the booking keeps the ticket (bookingId SET NULL).
    await prisma.booking.delete({ where: { id: booking.id } });
    const after = await getMySupportTicket(a, own.id);
    expect(after.bookingRef).toBeNull();
  });

  it('isolates tickets per user (404 for another user)', async () => {
    const { a, b } = await setup();
    const t = await createSupportTicket(a, base);
    await expect(getMySupportTicket(b, t.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(replyToMySupportTicket(b, t.id, { message: 'hijack' })).rejects.toBeInstanceOf(
      NotFoundError
    );
    await expect(closeMySupportTicket(b, t.id)).rejects.toBeInstanceOf(NotFoundError);
    const list = await listMySupportTickets(b, { group: 'all', page: 1, pageSize: 10 });
    expect(list.total).toBe(0);
    // Untouched
    const still = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(still.status).toBe('OPEN');
  });

  it('reopens RESOLVED, moves WAITING_FOR_USER to OPEN, closes, and rejects replies on CLOSED', async () => {
    const { a } = await setup();
    const t = await createSupportTicket(a, base);

    await prisma.supportTicket.update({
      where: { id: t.id },
      data: { status: 'RESOLVED', resolvedAt: new Date() },
    });
    const r1 = await replyToMySupportTicket(a, t.id, { message: 'Still not fixed' });
    expect(r1.status).toBe('OPEN');
    const reopened = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(reopened.status).toBe('OPEN');
    expect(reopened.resolvedAt).toBeNull();

    await prisma.supportTicket.update({
      where: { id: t.id },
      data: { status: 'WAITING_FOR_USER' },
    });
    const r2 = await replyToMySupportTicket(a, t.id, { message: 'Here is more info' });
    expect(r2.status).toBe('OPEN');

    await prisma.supportTicket.update({ where: { id: t.id }, data: { status: 'IN_PROGRESS' } });
    const r3 = await replyToMySupportTicket(a, t.id, { message: 'Adding a detail' });
    expect(r3.status).toBe('IN_PROGRESS');

    const closed = await closeMySupportTicket(a, t.id);
    expect(closed.status).toBe('CLOSED');
    const row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.closedAt).not.toBeNull();

    await expect(replyToMySupportTicket(a, t.id, { message: 'hello?' })).rejects.toBeInstanceOf(
      ConflictError
    );
    await expect(closeMySupportTicket(a, t.id)).rejects.toBeInstanceOf(ConflictError);

    const detail = await getMySupportTicket(a, t.id);
    expect(detail.messages.map((m) => m.body)).toEqual([
      'He arrived late.',
      'Still not fixed',
      'Here is more info',
      'Adding a detail',
    ]);
  });

  it('keeps every message when replies arrive concurrently', async () => {
    const { a } = await setup();
    const t = await createSupportTicket(a, base);
    await Promise.all(
      ['one', 'two', 'three'].map((m) => replyToMySupportTicket(a, t.id, { message: m }))
    );
    const detail = await getMySupportTicket(a, t.id);
    expect(detail.messages).toHaveLength(4);
  });

  it('admin reply sets WAITING_FOR_USER, hides internal notes from the requester, notifies and audits', async () => {
    const { a, admin } = await setup();
    const t = await createSupportTicket(a, base);

    const note = await postAdminSupportMessage(admin, t.id, {
      kind: 'NOTE',
      message: 'Customer seems upset, escalate',
    });
    expect(note.messageId).toBeTruthy();
    const reply = await postAdminSupportMessage(admin, t.id, {
      kind: 'REPLY',
      message: 'We are looking into it.',
    });
    expect(reply).toMatchObject({ status: 'WAITING_FOR_USER' });

    const userView = await getMySupportTicket(a, t.id);
    expect(userView.status).toBe('WAITING_FOR_USER');
    expect(userView.messages.map((m) => m.body)).toEqual([
      'He arrived late.',
      'We are looking into it.',
    ]);
    expect(userView.messages[1]!.authorKind).toBe('support');
    expect(JSON.stringify(userView)).not.toContain('escalate');

    const adminView = await getAdminSupportTicket(admin, t.id);
    expect(adminView.messages).toHaveLength(3);
    expect(adminView.messages.some((m) => m.isInternalNote && m.body.includes('escalate'))).toBe(
      true
    );
    expect(adminView.requesterName).toBe('SupZ Customer A');
    expect(adminView.requesterMobile).toBe(mobiles[0]);

    const row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.assignedAdminId).toBe(admin.userId);

    const notif = await prisma.notification.findMany({
      where: { recipientUserId: a.userId, eventKey: 'support.reply' },
    });
    expect(notif).toHaveLength(1);
    expect(notif[0]!.idempotencyKey).toBe(`support.reply:${reply.messageId}`);
    expect(notif[0]!.actionUrl).toBe(`/customer/support/${t.id}`);

    // A second reply makes a second, distinct notification.
    const reply2 = await postAdminSupportMessage(admin, t.id, {
      kind: 'REPLY',
      message: 'Update: refund issued.',
      nextStatus: 'RESOLVED',
    });
    expect(reply2.status).toBe('RESOLVED');
    const notif2 = await prisma.notification.count({
      where: { recipientUserId: a.userId, eventKey: 'support.reply' },
    });
    expect(notif2).toBe(2);
    const resolved = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(resolved.resolvedAt).not.toBeNull();

    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: admin.userId, targetId: t.id },
    });
    expect(audits.map((x) => x.action).sort()).toEqual([
      'SUPPORT_TICKET_NOTE_ADDED',
      'SUPPORT_TICKET_REPLIED',
      'SUPPORT_TICKET_REPLIED',
    ]);
  });

  it('admin status change sets timestamps, writes an audit log and notifies; invalid transitions fail', async () => {
    const { d, admin } = await setup();
    const t = await createSupportTicket(d, base);
    expect(
      (await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } })).requesterRole
    ).toBe('DRIVER');

    await updateAdminSupportTicket(admin, t.id, { action: 'SET_STATUS', status: 'RESOLVED' });
    let row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('RESOLVED');
    expect(row.resolvedAt).not.toBeNull();

    await updateAdminSupportTicket(admin, t.id, { action: 'SET_STATUS', status: 'CLOSED' });
    row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('CLOSED');
    expect(row.closedAt).not.toBeNull();

    await expect(
      updateAdminSupportTicket(admin, t.id, { action: 'SET_STATUS', status: 'CLOSED' })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      updateAdminSupportTicket(admin, t.id, { action: 'SET_STATUS', status: 'RESOLVED' })
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      postAdminSupportMessage(admin, t.id, { kind: 'REPLY', message: 'late reply' })
    ).rejects.toBeInstanceOf(ConflictError);

    await updateAdminSupportTicket(admin, t.id, { action: 'SET_STATUS', status: 'OPEN' });
    row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('OPEN');
    expect(row.closedAt).toBeNull();

    const audits = await prisma.adminAuditLog.findMany({
      where: { adminUserId: admin.userId, targetType: 'SupportTicket', targetId: t.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.map((x) => x.action)).toEqual([
      'SUPPORT_TICKET_RESOLVED',
      'SUPPORT_TICKET_CLOSED',
      'SUPPORT_TICKET_OPEN',
    ]);

    const notifs = await prisma.notification.findMany({
      where: { recipientUserId: d.userId, eventKey: 'support.status' },
    });
    expect(notifs).toHaveLength(3);
    expect(new Set(notifs.map((n) => n.idempotencyKey)).size).toBe(3);
    expect(notifs.every((n) => n.actionUrl === `/driver/support/${t.id}`)).toBe(true);
    expect(notifs.every((n) => n.category === 'DISPUTE')).toBe(true);
  });

  it('admin can change priority and assign to self, with audit entries', async () => {
    const { a, admin } = await setup();
    const t = await createSupportTicket(a, base);
    await updateAdminSupportTicket(admin, t.id, { action: 'SET_PRIORITY', priority: 'URGENT' });
    await updateAdminSupportTicket(admin, t.id, { action: 'ASSIGN_TO_ME' });
    const row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.priority).toBe('URGENT');
    expect(row.assignedAdminId).toBe(admin.userId);
    const actions = (
      await prisma.adminAuditLog.findMany({ where: { targetId: t.id, adminUserId: admin.userId } })
    ).map((x) => x.action);
    expect(actions.sort()).toEqual(['SUPPORT_TICKET_ASSIGNED', 'SUPPORT_TICKET_PRIORITY_CHANGED']);
    await expect(
      updateAdminSupportTicket(admin, 'missing-id', { action: 'ASSIGN_TO_ME' })
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('admin queue filters, searches, counts and sorts by priority then oldest waiting', async () => {
    const { a, d, admin } = await setup();
    const normal = await createSupportTicket(a, {
      ...base,
      category: 'OTHER',
      subject: 'Normal one',
    });
    const urgent = await createSupportTicket(d, {
      ...base,
      category: 'SAFETY',
      subject: 'Urgent one',
    });
    const high = await createSupportTicket(a, {
      ...base,
      category: 'PAYMENT',
      subject: 'High one',
    });

    const all = await listAdminSupportTickets(admin, {
      q: 'SupZ',
      page: 1,
      pageSize: 20,
    });
    expect(all.items.map((i) => i.id)).toEqual([urgent.id, high.id, normal.id]);
    expect(all.counts.OPEN).toBeGreaterThanOrEqual(3);

    const drivers = await listAdminSupportTickets(admin, {
      q: 'SupZ',
      requesterRole: 'DRIVER',
      page: 1,
      pageSize: 20,
    });
    expect(drivers.items.map((i) => i.id)).toEqual([urgent.id]);

    const byRef = await listAdminSupportTickets(admin, {
      q: high.ticketRef.toLowerCase(),
      page: 1,
      pageSize: 20,
    });
    expect(byRef.items.map((i) => i.id)).toEqual([high.id]);

    const byMobile = await listAdminSupportTickets(admin, {
      q: mobiles[2]!,
      page: 1,
      pageSize: 20,
    });
    expect(byMobile.items.map((i) => i.id)).toEqual([urgent.id]);

    const cat = await listAdminSupportTickets(admin, {
      q: 'SupZ',
      category: 'PAYMENT',
      priority: 'HIGH',
      status: 'ACTIVE',
      page: 1,
      pageSize: 20,
    });
    expect(cat.items.map((i) => i.id)).toEqual([high.id]);

    // Same priority: longest-waiting first
    const normal2 = await createSupportTicket(a, {
      ...base,
      category: 'OTHER',
      subject: 'Normal two',
    });
    const q = await listAdminSupportTickets(admin, {
      q: 'SupZ',
      priority: 'NORMAL',
      page: 1,
      pageSize: 20,
    });
    expect(q.items.map((i) => i.id)).toEqual([normal.id, normal2.id]);

    const page2 = await listAdminSupportTickets(admin, { q: 'SupZ', page: 2, pageSize: 3 });
    expect(page2.items).toHaveLength(1);
  });

  it('denies role mismatches: customers cannot use admin services, admins cannot create tickets', async () => {
    const { a, d, admin } = await setup();
    const t = await createSupportTicket(a, base);
    await expect(listAdminSupportTickets(a, { page: 1, pageSize: 20 })).rejects.toBeInstanceOf(
      ForbiddenError
    );
    await expect(getAdminSupportTicket(d, t.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      postAdminSupportMessage(a, t.id, { kind: 'REPLY', message: 'I am staff' })
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateAdminSupportTicket(a, t.id, { action: 'SET_STATUS', status: 'CLOSED' })
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createSupportTicket(admin, base)).rejects.toBeInstanceOf(ForbiddenError);
    const row = await prisma.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.status).toBe('OPEN');
  });

  it('rate limits ticket creation (5 per 10 minutes)', async () => {
    await setup();
    const u = await registerCustomer({
      fullName: 'SupZ Rate',
      mobileNumber: mobiles[5]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const s = session(u.user.id, 'CUSTOMER');
    for (let i = 0; i < 5; i += 1) await createSupportTicket(s, base);
    const err = await createSupportTicket(s, base).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).statusCode).toBe(429);
    expect(await prisma.supportTicket.count({ where: { userId: u.user.id } })).toBe(5);
  });

  it('caps active tickets per user at 10', async () => {
    await setup();
    const u = await registerCustomer({
      fullName: 'SupZ Cap',
      mobileNumber: mobiles[6]!,
      password: 'Password123',
      preferredLocale: 'en',
    });
    const s = session(u.user.id, 'CUSTOMER');
    await prisma.supportTicket.createMany({
      data: Array.from({ length: 10 }, (_, i) => ({
        ticketRef: `ST-2026-CAP${String(i).padStart(2, '0')}`,
        userId: u.user.id,
        requesterRole: 'CUSTOMER' as const,
        category: 'OTHER' as const,
        subject: `Cap ${i}`,
      })),
    });
    await expect(createSupportTicket(s, base)).rejects.toBeInstanceOf(ConflictError);

    // Closing one frees a slot.
    const one = await prisma.supportTicket.findFirstOrThrow({ where: { userId: u.user.id } });
    await closeMySupportTicket(s, one.id);
    const created = await createSupportTicket(s, base);
    expect(created.ticketRef).toMatch(TICKET_REF_PATTERN);
  });
});
