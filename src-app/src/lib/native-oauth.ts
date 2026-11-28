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
    if (!url) return;
    void applyOAuthUrl(url).then((ok) => {
      if (ok) import('@capacitor/browser').then(({ Browser }) => {
        void Browser.close();
      }).catch(() => {});
    });
  };
  (window as unknown as { __nativeDeepLink?: (u: string) => void }).__nativeDeepLink = handler;

  // Listener nativo (Capacitor App) para o retorno do OAuth.
  void import('@capacitor/app')
    .then(({ App }) => App.addListener('appUrlOpen', (event) => handler(event.url)))
    .catch(() => {});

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