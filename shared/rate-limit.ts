export type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

export const RETRY_AFTER_SECONDS = 60;

export async function overBudget(request: Request, limiter: () => Limiter): Promise<boolean> {
  const key = request.headers.get("cf-connecting-ip");
  if (!key) return false;
  try {
    const { success } = await limiter().limit({ key });
    return !success;
  } catch (error) {
    console.error("[throttle] limiter failed, allowing", error);
    return false;
  }
}
