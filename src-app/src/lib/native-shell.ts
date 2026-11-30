/**
 * native-shell.ts — ponte com o plugin local `NativeShell` (APK Android).
 *
 * O app roda num WebView, que NÃO implementa duas APIs que a web usa:
 *   • Fullscreen API (`requestFullscreen`) → o botão de tela cheia não fazia
 *     nada no APK;
 *   • Notification API (`Notification.permission`) → sempre "denied", nenhum
 *     aviso aparecia.
 *
 * O plugin Java (android/app/src/main/java/.../NativeShellPlugin.java) resolve
 * os dois pelo lado nativo e é registrado pelo MainActivity, como o
 * AppUpdaterPlugin. Na web estas funções são inertes: quem chama continua
 * usando o caminho do navegador.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';

export type NativePermissionStatus = 'granted' | 'denied' | 'prompt' | 'unsupported';

export interface NativeNotificationItem {
  /** Inteiro estável — vira o requestCode do AlarmManager (1..2_147_483_647). */
  id: number;
  title: string;
  body: string;
  /** Quando disparar (epoch em ms). Datas no passado são ignoradas. */
  at: number;
  /** Agrupamento na bandeja (substitui o aviso anterior do mesmo tipo). */
  tag?: string;
}

export interface NativeNotificationStatus {
  granted: boolean;
  status: NativePermissionStatus;
}

interface NativeShellPlugin {
  setFullscreen(options: { active: boolean }): Promise<{ active: boolean }>;
  getFullscreen(): Promise<{ active: boolean }>;
  getNotificationStatus(): Promise<NativeNotificationStatus>;
  requestNotificationPermission(): Promise<NativeNotificationStatus>;
  notify(options: {
    id?: number;
    title: string;
    body: string;
    tag?: string;
  }): Promise<{ shown: boolean }>;
  scheduleNotifications(options: {
    items: NativeNotificationItem[];
  }): Promise<{ scheduled: number }>;
  cancelNotifications(): Promise<void>;
  openNotificationSettings(): Promise<void>;
}

export const NativeShell = registerPlugin<NativeShellPlugin>('NativeShell');

/** Evento disparado quando o estado de tela cheia muda (nativo ou navegador). */
export const FULLSCREEN_CHANGED_EVENT = 'academia:fullscreen-changed';

/** Classe no <html> que ativa o CSS exclusivo do APK (native-app.css). */
export const NATIVE_APP_CLASS = 'is-native-app';

/** true apenas no APK Android (nunca na web/PWA nem no desktop). */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Marca o documento como APK já no boot (antes do primeiro render) para o CSS
 * esconder a barra de rolagem e desligar as animações decorativas caras.
 */
export function initNativeShell(): void {
  if (!isNativeAndroid()) return;
  try {
    document.documentElement.classList.add(NATIVE_APP_CLASS);
  } catch {
    /* documento indisponível */
  }
}

function dispatchFullscreen(active: boolean): void {
  try {
    /* A classe `app-fullscreen` no <html> é sincronizada pelo App a partir do
       estado do hook (useCrossBrowserFullscreen) — aqui só avisamos. */
    document.dispatchEvent(new CustomEvent(FULLSCREEN_CHANGED_EVENT, { detail: active }));
  } catch {
    /* ambiente sem DOM */
  }
}

/** Estado atual no lado nativo (false na web). */
export async function getNativeFullscreen(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const result = await NativeShell.getFullscreen();
    return Boolean(result?.active);
  } catch {
    return false;
  }
}

/** Liga/desliga o modo imersivo. Devolve o estado aplicado. */
export async function setNativeFullscreen(active: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const result = await NativeShell.setFullscreen({ active });
    const applied = Boolean(result?.active ?? active);
    dispatchFullscreen(applied);
    return applied;
  } catch (err) {
    console.warn('[native-shell] setFullscreen', err);
    return false;
  }
}

/** Notificação imediata pelo canal do Android. */
export async function showNativeNotification(input: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const result = await NativeShell.notify(input);
    return Boolean(result?.shown);
  } catch (err) {
    console.warn('[native-shell] notify', err);
    return false;
  }
}

/** Substitui o plano de avisos agendados no AlarmManager. */
export async function scheduleNativeNotifications(
  items: NativeNotificationItem[]
): Promise<number> {
  if (!isNativeAndroid()) return 0;
  try {
    const result = await NativeShell.scheduleNotifications({ items });
    return Number(result?.scheduled ?? 0);
  } catch (err) {
    console.warn('[native-shell] scheduleNotifications', err);
    return 0;
  }
}

/** Cancela todos os avisos agendados. */
export async function cancelNativeNotifications(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativeShell.cancelNotifications();
  } catch (err) {
    console.warn('[native-shell] cancelNotifications', err);
  }
}

/** Abre as configurações de notificação do app no Android. */
export async function openNativeNotificationSettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativeShell.openNotificationSettings();
  } catch (err) {
    console.warn('[native-shell] openNotificationSettings', err);
  }
}
