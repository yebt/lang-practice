import { createMiddleware } from 'hono/factory';
import { LOCAL_USER_ID } from './ports';

export interface AppEnv {
    Variables: { userId: string };
}

/** The only place that decides who is asking; a login replaces this. */
export const resolveUser = createMiddleware<AppEnv>(async (c, next) => {
    c.set('userId', LOCAL_USER_ID);
    await next();
});
