export const MOCK_STORE_PORT = 4317;
export const BACKEND_PORT = 4318;
export const WEB_PORT = 4319;

export const MOCK_STORE_URL = `http://127.0.0.1:${MOCK_STORE_PORT}`;
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

export const APP_WITH_BACKEND = `/?backend=${encodeURIComponent(BACKEND_URL)}&nosw=1#/app`;
