/** Own ports, database and Redis index, so `pnpm dev` can keep running next to these tests. */
export const API_PORT = 4100;
export const APP_PORT = 5174;
export const APP_URL = `http://localhost:${APP_PORT}`;
export const REDIS_URL = 'redis://127.0.0.1:6379/2';
export const MONGODB_URI = 'mongodb://127.0.0.1:27017/deskora_e2e?replicaSet=rs0';
export const MAILPIT_URL = 'http://localhost:8025/api/v1';
