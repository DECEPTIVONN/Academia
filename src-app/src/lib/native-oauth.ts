import { supabase, isSupabaseConfigured } from '@/core/supabase';

export async function applyOAuthUrl(url: string): Promise<boolean> {
  if (!isSupabaseConfigured || !url) return false;
  try {
    const hash = url.includes('#') ? url.split('#')[1] : '';
    const query = url.includes('?') ? url.split('?')[1].split('#')[0] : '';
    const params = new URLSearchParams(hash || query);
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');
    if (accessToken && refreshToken) {
      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      return !error;
    }
    const code = params.get('code');
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      return !error;
    }
  } catch {
    /* ignore */
  }
  return false;
}

export function initNativeOAuth(): void {
  if (typeof window === 'undefined') return;
  const isNative = Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
      .Capacitor?.isNativePlatform?.()
  );
  if (!isNative) return;

  const handler = (url: string) => {
    void applyOAuthUrl(url);
  };
  (window as unknown as { __nativeDeepLink?: (u: string) => void }).__nativeDeepLink = handler;

  try {
    const native = (window as unknown as {
      NativeDeepLink?: { getLaunchUrl?: () => string | null };
    }).NativeDeepLink;
    const launch = native?.getLaunchUrl?.();
    if (launch) void applyOAuthUrl(launch);
  } catch {
    /* ignore */
  }
}