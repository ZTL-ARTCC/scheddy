import { z } from 'zod';

export const createSchema = z.object({
	date: z.string().date(),
	hour: z.coerce.number().int().min(0).max(23),
	minute: z.coerce.number().int().min(0).max(59),
	type: z.string(),
	mentor: z.coerce.number(),
	student: z.coerce.number(),
	timezone: z.string()
});
