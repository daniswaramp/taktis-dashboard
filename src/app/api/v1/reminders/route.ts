import { jsonError, requireAuth } from '@/lib/auth';
import { HttpError } from '@/lib/types';
import { listReminders } from '@/lib/workspace';

export async function GET(req: Request): Promise<Response> {
  try {
    await requireAuth(req);
    const { searchParams } = new URL(req.url);

    const completedParam = searchParams.get('completed');
    let completed: boolean | undefined;
    if (completedParam !== null && completedParam !== '') {
      if (completedParam === 'true') {
        completed = true;
      } else if (completedParam === 'false') {
        completed = false;
      } else {
        throw new HttpError(
          400,
          'Query parameter "completed" must be "true" or "false"',
          'VALIDATION_ERROR'
        );
      }
    }

    const beforeParam = searchParams.get('before');
    const afterParam = searchParams.get('after');
    const before = beforeParam && beforeParam.trim() !== '' ? beforeParam.trim() : undefined;
    const after = afterParam && afterParam.trim() !== '' ? afterParam.trim() : undefined;

    const reminders = await listReminders({ completed, before, after });
    return Response.json({ reminders });
  } catch (err) {
    return jsonError(err);
  }
}
