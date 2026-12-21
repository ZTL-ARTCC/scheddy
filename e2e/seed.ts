import type { Connection } from 'mysql2/promise';
import { DateTime } from 'luxon';

const day = (start: number, end: number, extra: [number, number][] | null = null) => ({
	available: true,
	start: { hour: start, minute: 0 },
	end: { hour: end, minute: 0 },
	extraRecords:
		extra?.map(([s, e]) => ({ start: { hour: s, minute: 0 }, end: { hour: e, minute: 0 } })) ?? []
});
export const availability = (exceptions: Record<string, unknown> = {}) =>
	JSON.stringify({
		sunday: day(12, 16),
		monday: day(12, 16, [[18, 20]]),
		tuesday: day(12, 16),
		wednesday: day(12, 16),
		thursday: day(12, 16),
		friday: day(12, 16),
		saturday: day(12, 16),
		exceptions
	});

export const U = {
	obs: { id: 1000001, firstName: 'Olive', lastName: 'Observer', rating: 1, role: 10 },
	student: { id: 1000002, firstName: 'Sam', lastName: 'Student', rating: 2, role: 10 },
	visitor: {
		id: 1000003,
		firstName: 'Vic',
		lastName: 'Visitor',
		rating: 3,
		role: 10,
		isVisitor: 1
	},
	blocked: {
		id: 1000004,
		firstName: 'Bea',
		lastName: 'Blocked',
		rating: 2,
		role: 10,
		allowBookings: 0
	},
	override: {
		id: 1000005,
		firstName: 'Otto',
		lastName: 'Override',
		rating: 2,
		role: 10,
		roleOverride: 30
	},
	mentor: { id: 2000001, firstName: 'Mike', lastName: 'Mentor', rating: 5, role: 20 },
	mentor2: { id: 2000002, firstName: 'Mary', lastName: 'Mentor', rating: 5, role: 20 },
	staff: { id: 3000001, firstName: 'Stan', lastName: 'Staff', rating: 8, role: 30 },
	dev: { id: 4000001, firstName: 'Dee', lastName: 'Developer', rating: 8, role: 40 }
} as const;
export type Who = keyof typeof U;
export const token = (who: Who) => `tok-${U[who].id}`;

export const T = {
	gnd: {
		id: 'type-gnd',
		name: 'Ground',
		category: 'Minor Fields',
		length: 60,
		order: 1,
		rating: 1,
		bookable: 1
	},
	twr: {
		id: 'type-twr',
		name: 'Tower',
		category: 'Minor Fields',
		length: 60,
		order: 2,
		rating: 2,
		bookable: 1
	},
	app: {
		id: 'type-app',
		name: 'Approach',
		category: 'Radar',
		length: 90,
		order: 3,
		rating: 3,
		bookable: 1
	},
	ots: {
		id: 'type-ots',
		name: 'Center OTS',
		category: 'Radar',
		length: 120,
		order: 4,
		rating: 4,
		bookable: 0
	}
} as const;

// Whole hours, so sessions never collide with half-open slot math.
const at = (hours: number) => DateTime.utc().startOf('hour').plus({ hours }).toISO()!;

export const S = {
	upcoming: {
		id: 'sess-upcoming',
		mentor: U.mentor.id,
		student: U.student.id,
		type: T.twr.id,
		start: at(24 * 3 + 2)
	},
	soon: { id: 'sess-soon', mentor: U.mentor.id, student: U.obs.id, type: T.gnd.id, start: at(3) },
	past: {
		id: 'sess-past',
		mentor: U.mentor.id,
		student: U.student.id,
		type: T.twr.id,
		start: at(-24 * 3)
	},
	cancelled: {
		id: 'sess-cancelled',
		mentor: U.mentor.id,
		student: U.student.id,
		type: T.twr.id,
		start: at(24 * 4),
		cancelled: 1,
		cancellationUserLevel: 10,
		cancellationReason: 'Busy'
	},
	transfer: {
		id: 'sess-transfer',
		mentor: U.mentor2.id,
		student: U.visitor.id,
		type: T.app.id,
		start: at(24 * 5)
	}
} as const;

export async function seed(db: Connection) {
	await db.query('SET FOREIGN_KEY_CHECKS=0');
	for (const t of ['transfers', 'session', 'userToken', 'sessionType', 'user'])
		await db.query(`TRUNCATE TABLE \`${t}\``);
	await db.query('SET FOREIGN_KEY_CHECKS=1');

	for (const [who, u] of Object.entries(U)) {
		const isMentor = who === 'mentor';
		await db.query('INSERT INTO user SET ?', {
			roleOverride: 0,
			isVisitor: 0,
			allowBookings: 1,
			email: `${who}@example.com`,
			timezone: 'UTC',
			mentorAvailability: isMentor ? availability() : null,
			allowedSessionTypes: u.role >= 20 ? JSON.stringify([T.gnd.id, T.twr.id, T.app.id]) : null,
			bookableSessionTypes: isMentor ? JSON.stringify([T.gnd.id, T.twr.id, T.app.id]) : null,
			...u
		});
		await db.query('INSERT INTO userToken SET ?', { id: token(who as Who), user: u.id });
	}
	for (const t of Object.values(T)) await db.query('INSERT INTO sessionType SET ?', t);
	for (const s of Object.values(S))
		await db.query('INSERT INTO session SET ?', {
			timezone: 'UTC',
			createdBy: s.mentor,
			createdAt: at(-24),
			...s
		});
	await db.query('INSERT INTO transfers SET ?', {
		oldMentor: U.mentor2.id,
		newMentor: U.mentor.id,
		sessionId: S.transfer.id
	});
}
