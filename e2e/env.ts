export const ROOT_URL = process.env.E2E_DB_ROOT_URL ?? 'mysql://root:ztl2@127.0.0.1:3307';
export const MOCK_PORT = 4180;
export const SMTP_PORT = 4125;
export const MOCK = `http://127.0.0.1:${MOCK_PORT}`;
export const MASTER_KEY = 'e2e-master-key';
export const DEV_CID = 1000002;

export const PROJECTS = {
	off: { port: 4173, db: 'scheddy_e2e_off', swapped: false },
	on: { port: 4174, db: 'scheddy_e2e_on', swapped: true }
} as const;
export type ProjectName = keyof typeof PROJECTS;
export const NAMES = Object.keys(PROJECTS) as ProjectName[];

export const dbUrl = (name: ProjectName) => `${ROOT_URL}/${PROJECTS[name].db}`;
export const baseUrl = (name: ProjectName) => `http://localhost:${PROJECTS[name].port}`;

export function assertLocal() {
	const host = new URL(ROOT_URL).hostname;
	if (host !== '127.0.0.1' && host !== 'localhost')
		throw new Error(`E2E_DB_ROOT_URL must point at a local database, got ${host}`);
}

// never inherit process.env: keeps .env and real services out
export function serverEnv(name: ProjectName, coverageDir: string): Record<string, string> {
	const p = PROJECTS[name];
	return {
		PATH: process.env.PATH ?? '',
		HOME: process.env.HOME ?? '',
		NODE_V8_COVERAGE: coverageDir,
		HOST: '127.0.0.1',
		PORT: String(p.port),
		ORIGIN: baseUrl(name),
		SCHEDDY_DATABASE_URL: dbUrl(name),
		PUBLIC_SCHEDDY_FACILITY_NAME: 'Test ARTCC',
		SCHEDDY_FACILITY_ID: 'ZTL',
		SCHEDDY_FACILITY_MAIL_DOMAIN: 'ztlartcc.org',
		PUBLIC_SCHEDDY_SITE_BASE: baseUrl(name) + '/',
		SCHEDDY_SITE_MODE: p.swapped ? 'dev' : 'prod',
		SCHEDDY_SITE_DEV_CID: String(DEV_CID),
		SCHEDDY_BOOKINGS_MAX_DAYS_AHEAD: '14',
		SCHEDDY_BOOKINGS_MAX_PENDING_SESSIONS: '2',
		SCHEDDY_BOOKINGS_CANCEL_WINDOW_HOURS: '24',
		SCHEDDY_BOOKINGS_STUDENTS_SET_AVAILABILITY: String(p.swapped),
		PUBLIC_SCHEDDY_AUTH_VATSIM_BASE: `${MOCK}/vatsim`,
		PUBLIC_SCHEDDY_AUTH_VATSIM_CLIENT_ID: 'e2e-client',
		SCHEDDY_AUTH_VATSIM_CLIENT_SECRET: 'e2e-secret',
		SCHEDDY_AUTH_VATUSA_BASE: `${MOCK}/vatusa`,
		SCHEDDY_AUTH_VATUSA_KEY: 'e2e-key',
		SCHEDDY_SMTP_HOST: '127.0.0.1',
		SCHEDDY_SMTP_PORT: String(SMTP_PORT),
		SCHEDDY_SMTP_SECURE: 'false',
		SCHEDDY_SMTP_AUTH_USER: 'e2e',
		SCHEDDY_SMTP_AUTH_PASS: 'e2e',
		SCHEDDY_SMTP_FROM: 'Scheddy E2E <e2e@localhost>',
		SCHEDDY_API_MASTER_KEY: MASTER_KEY,
		PUBLIC_SCHEDDY_METRICS_DSN: '',
		SCHEDDY_METRICS_ENABLE_FAILURE_UPLOADS: String(!p.swapped),
		SCHEDDY_METRICS_FAILURE_UPLOAD_URL: `${MOCK}/paste`
	};
}
