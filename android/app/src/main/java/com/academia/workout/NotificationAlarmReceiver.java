package com.academia.workout;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * NotificationAlarmReceiver — dispara o aviso agendado pelo AlarmManager.
 *
 * O agendamento é feito em NativeNotifications (plano do JS) e este receiver
 * apenas publica a notificação no canal do app. Depois de exibir, remove o
 * item do plano persistido para não ser rearmado no próximo boot.
 */
public class NotificationAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !NativeNotifications.ACTION_FIRE.equals(intent.getAction())) return;

        int id = intent.getIntExtra(NativeNotifications.EXTRA_ID, 0);
        String title = intent.getStringExtra(NativeNotifications.EXTRA_TITLE);
        String body = intent.getStringExtra(NativeNotifications.EXTRA_BODY);
        String tag = intent.getStringExtra(NativeNotifications.EXTRA_TAG);

        if (id <= 0 || title == null || title.isEmpty()) return;

        NativeNotifications.post(context, id, title, body, tag);
        NativeNotifications.markFired(context, id);
    }
}
