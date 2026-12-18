import { createApiApp } from '../src/server/app.ts';

// Vercel Serverless Function entrypoint for all /api/* routes
const app = createApiApp();

export default app;
