package com.academia.workout;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * NotificationBootReceiver — rearma os avisos depois que o aparelho reinicia
 * ou depois de uma atualização do APK.
 *
 * O AlarmManager do Android perde todos os alarmes no reboot e na substituição
 * do pacote; o plano salvo em SharedPreferences (NativeNotifications) é a fonte
 * para reagendar os avisos que ainda estão no futuro.
 */
public class NotificationBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || "android.intent.action.QUICKBOOT_POWERON".equals(action)
                || "android.intent.action.LOCKED_BOOT_COMPLETED".equals(action)) {
            NativeNotifications.ensureChannel(context);
            NativeNotifications.restorePlan(context);
        }
    }
}
