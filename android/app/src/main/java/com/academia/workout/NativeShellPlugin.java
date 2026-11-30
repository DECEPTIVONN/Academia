package com.academia.workout;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * NativeShellPlugin — casca nativa do APK (v4.83.0): TELA CHEIA e NOTIFICAÇÕES.
 *
 * O app roda num WebView, onde duas APIs simplesmente NÃO existem:
 *
 *   • `document.documentElement.requestFullscreen()` — a Fullscreen API não é
 *     implementada no WebView Android, então o botão de tela cheia (e a pref de
 *     tela cheia automática) não fazia nada no APK;
 *   • `Notification` / `Notification.requestPermission()` — o WebView responde
 *     "denied" e nunca exibe nada (por isso as notificações "não funcionavam").
 *
 * Este plugin local resolve os dois pelo lado nativo:
 *
 *   • setFullscreen/getFullscreen → modo imersivo via WindowInsetsControllerCompat
 *     (esconde barra de status e de navegação; o usuário pode revelá-las com um
 *     swipe de borda). O MainActivity reaplica ao recuperar o foco porque o
 *     teclado e os diálogos do sistema devolvem as barras.
 *   • getNotificationStatus/requestNotificationPermission → permissão
 *     POST_NOTIFICATIONS (Android 13+); abaixo disso o estado vem de
 *     "notificações habilitadas" nas configurações do app.
 *   • notify → aviso imediato pelo canal do app.
 *   • scheduleNotifications/cancelNotifications → AlarmManager (ver
 *     NativeNotifications): os avisos chegam MESMO com o app fechado.
 */
@CapacitorPlugin(
        name = "NativeShell",
        permissions = {
                @Permission(
                        alias = "notifications",
                        strings = { Manifest.permission.POST_NOTIFICATIONS })
        })
public class NativeShellPlugin extends Plugin {

    /** Tela cheia pedida pelo JS — usada para reaplicar ao voltar o foco. */
    private static boolean fullscreenRequested = false;

    @Override
    public void load() {
        NativeNotifications.ensureChannel(getContext());
    }

    public static boolean isFullscreenRequested() {
        return fullscreenRequested;
    }

    /** Aplica (ou desfaz) o modo imersivo na janela da Activity.
     *
     * v4.83.1 — o relato era "botões inferiores ocultos, mas a barra de
     * status do Android continua ativa". A causa: `WindowInsetsControllerCompat.hide(systemBars())`
     * sozinho, em alguns aparelhos/versões, não esconde a status bar (ela é
     * re-exibida pelo tema/janela). Agora combinamos, em camadas:
     *   1. `setDecorFitsSystemWindows(false)` + cores transparentes — permite
     *      que o conteúdo se estenda e evita a "faixa" da status bar;
     *   2. `WindowInsetsControllerCompat.hide(statusBars | navigationBars)`
     *      com comportamento sticky por swipe;
     *   3. flags legadas `SYSTEM_UI_FLAG_*` (belt & suspenders) para aparelhos
     *      antigos em que o controller não basta;
     *   4. `FLAG_FULLSCREEN` na janela (fallback confiável para a status bar).
     * No desligamento, tudo é restaurado. */
    public static void applyFullscreen(Activity activity, boolean enabled) {
        if (activity == null) return;
        try {
            Window window = activity.getWindow();
            if (window == null) return;
            View decorView = window.getDecorView();
            if (enabled) {
                WindowCompat.setDecorFitsSystemWindows(window, false);
                window.setStatusBarColor(Color.TRANSPARENT);
                window.setNavigationBarColor(Color.TRANSPARENT);
                try {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_FORCE_NOT_FULLSCREEN);
                    window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                } catch (Exception ignored) { /* janela */ }

                WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, decorView);
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    controller.hide(WindowInsetsCompat.Type.statusBars()
                            | WindowInsetsCompat.Type.navigationBars());
                }

                int uiFlags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
                decorView.setSystemUiVisibility(uiFlags);
            } else {
                WindowCompat.setDecorFitsSystemWindows(window, true);
                try {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                    window.addFlags(WindowManager.LayoutParams.FLAG_FORCE_NOT_FULLSCREEN);
                } catch (Exception ignored) { /* janela */ }

                WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, decorView);
                if (controller != null) {
                    controller.show(WindowInsetsCompat.Type.statusBars()
                            | WindowInsetsCompat.Type.navigationBars());
                }
                decorView.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
            }
        } catch (Exception ignored) {
            /* janela indisponível: nada a fazer */
        }
    }

    /* ── Tela cheia ───────────────────────────────────────────────────── */

    @PluginMethod
    public void setFullscreen(PluginCall call) {
        final Activity activity = getActivity();
        if (activity == null) {
            call.reject("Atividade indisponivel.");
            return;
        }
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("active", Boolean.TRUE));
        activity.runOnUiThread(() -> {
            fullscreenRequested = enabled;
            applyFullscreen(activity, enabled);
            JSObject ret = new JSObject();
            ret.put("active", enabled);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getFullscreen(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("active", fullscreenRequested);
        call.resolve(ret);
    }

    /* ── Notificações: permissão ──────────────────────────────────────── */

    @PluginMethod
    public void getNotificationStatus(PluginCall call) {
        call.resolve(notificationStatus());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            /* Antes do Android 13 não existe permissão de runtime: vale o
               estado das configurações do app. */
            call.resolve(notificationStatus());
            return;
        }
        if (NativeNotifications.canPost(getContext())) {
            call.resolve(notificationStatus());
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        call.resolve(notificationStatus());
    }

    private JSObject notificationStatus() {
        boolean granted = NativeNotifications.canPost(getContext());
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        ret.put("status", granted ? "granted" : "denied");
        return ret;
    }

    /* ── Notificações: envio e agendamento ────────────────────────────── */

    @PluginMethod
    public void notify(PluginCall call) {
        String title = call.getString("title", "");
        String body = call.getString("body", "");
        String tag = call.getString("tag");
        Integer given = call.getInt("id");
        int id = given != null ? given : (int) (System.currentTimeMillis() % 100000) + 10;
        boolean shown = NativeNotifications.canPost(getContext());
        if (shown && title != null && !title.isEmpty()) {
            NativeNotifications.post(getContext(), id, title, body, tag);
        }
        JSObject ret = new JSObject();
        ret.put("shown", shown);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleNotifications(PluginCall call) {
        JSArray items = call.getArray("items");
        int scheduled = NativeNotifications.schedule(getContext(), items);
        JSObject ret = new JSObject();
        ret.put("scheduled", scheduled);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelNotifications(PluginCall call) {
        NativeNotifications.cancelAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Nao foi possivel abrir as configuracoes de notificacao.", e);
        }
    }
}
