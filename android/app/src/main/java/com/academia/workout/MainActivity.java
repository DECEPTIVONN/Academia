package com.academia.workout;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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
        super.onCreate(savedInstanceState);

        // Captura a URL de lançamento (deep link do OAuth).
        captureIntent(getIntent());

        // Expõe ponte para o JS ler o deep link.
        WebView wv = (WebView) (getBridge() != null ? getBridge().getWebView() : null);
        if (wv != null) {
            wv.addJavascriptInterface(new DeepLinkBridge(), "NativeDeepLink");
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