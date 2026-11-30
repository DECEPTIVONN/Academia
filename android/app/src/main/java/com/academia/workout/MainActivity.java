package com.academia.workout;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Última URL de deep link recebida (OAuth callback). */
    private static String pendingDeepLink = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        /* v4.75.0 — auto-update do APK: plugin local (não vem de npm). */
        registerPlugin(AppUpdaterPlugin.class);
        /* v4.83.0 — tela cheia + notificações nativas (WebView não tem nem
           Fullscreen API nem Notification API). */
        registerPlugin(NativeShellPlugin.class);
        super.onCreate(savedInstanceState);

        // Captura a URL de lançamento (deep link do OAuth).
        captureIntent(getIntent());

        // Expõe ponte para o JS ler o deep link.
        WebView wv = (WebView) (getBridge() != null ? getBridge().getWebView() : null);
        if (wv != null) {
            wv.addJavascriptInterface(new DeepLinkBridge(), "NativeDeepLink");
            /* v4.83.0-perf — casca do APK: sem overscroll/scrollbar do WebView
               (a rolagem acontece dentro das seções) e fundo escuro desde o
               primeiro frame, para não piscar branco no boot. */
            wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
            wv.setVerticalScrollBarEnabled(false);
            wv.setHorizontalScrollBarEnabled(false);
            wv.setBackgroundColor(Color.parseColor("#0B0B10"));
        }
    }

    /**
     * v4.83.0 — modo imersivo persistente: o teclado, os diálogos do sistema e
     * o próprio gesto de revelar as barras devolvem a status bar; ao recuperar
     * o foco reaplicamos o estado pedido pelo JS (NativeShell.setFullscreen).
     * v4.83.1 — também reaplica em onResume, porque o Capacitor/BridgeActivity
     * pode redefinir a visibilidade das barras do sistema ao voltar ao app.
     */
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && NativeShellPlugin.isFullscreenRequested()) {
            NativeShellPlugin.applyFullscreen(this, true);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (NativeShellPlugin.isFullscreenRequested()) {
            NativeShellPlugin.applyFullscreen(this, true);
        }
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIntent(intent);
        // Notifica o JS em tempo real, se a página já estiver carregada.
        try {
            WebView wv = (WebView) (getBridge() != null ? getBridge().getWebView() : null);
            if (wv != null && pendingDeepLink != null) {
                final String url = pendingDeepLink;
                wv.post(() -> wv.evaluateJavascript(
                    "window.__nativeDeepLink && window.__nativeDeepLink(" + jsonString(url) + ")",
                    null));
            }
        } catch (Exception ignored) {
        }
    }

    private void captureIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data != null) {
            pendingDeepLink = data.toString();
        }
    }

    private static String jsonString(String s) {
        if (s == null) return "null";
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    public static String getPendingDeepLink() {
        String v = pendingDeepLink;
        pendingDeepLink = null;
        return v;
    }

    public class DeepLinkBridge {
        @JavascriptInterface
        public String getLaunchUrl() {
            return getPendingDeepLink();
        }
    }
}