import Router from '@koa/router';
import { authMiddleware } from '../middleware/auth';
import { success, badRequest } from '../utils/response';
import { getCurrentUserId, respondServiceError } from '../utils/http';
import { login, getAuthProfile } from '../services/userService';

const router = new Router({ prefix: '/api/auth' });

router.post('/login', async (ctx) => {
  const { username, password } = ctx.request.body as { username?: string; password?: string };

  if (!username || !password) {
    badRequest(ctx, '用户名和密码不能为空');
    return;
  }

  try {
    const data = await login(username, password);
    success(ctx, data);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

router.get('/profile', authMiddleware, async (ctx) => {
  try {
    const user = await getAuthProfile(getCurrentUserId(ctx));
    success(ctx, user);
  } catch (err: any) {
    respondServiceError(ctx, err);
  }
});

export default router;
