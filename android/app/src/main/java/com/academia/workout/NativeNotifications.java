package com.academia.workout;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * NativeNotifications — notificações REAIS do Android para o APK (v4.83.0).
 *
 * Por que existe: o WebView do Android não implementa a Notification API
 * (`Notification.permission` fica "denied" e nada é exibido), então o caminho
 * web de `notification-center.ts` nunca funcionava dentro do APK. Aqui o
 * WebView delega ao lado nativo:
 *
 *   • canal único (`evofit_avisos`) criado no boot — obrigatório no Android 8+;
 *   • POST_NOTIFICATIONS (Android 13+) pedido pelo NativeShellPlugin;
 *   • envio imediato pelo NotificationManagerCompat (usado pelo app aberto e
 *     pelo botão "Testar");
 *   • AGENDAMENTO pelo AlarmManager (`setAndAllowWhileIdle`, sem exigir a
 *     permissão de alarmes exatos) → o aviso chega com o app FECHADO;
 *   • o plano agendado fica em SharedPreferences e é REARMADO no boot e depois
 *     de cada atualização do APK (NotificationBootReceiver).
 *
 * Os AlarmManager são intencionais/inexatos: o Android pode atrasar alguns
 * minutos em Doze, mas não é preciso pedir SCHEDULE_EXACT_ALARM ao usuário.
 */
final class NativeNotifications {

    static final String CHANNEL_ID = "evofit_avisos";
    static final String ACTION_FIRE = "com.academia.workout.NOTIFICATION_FIRE";
    static final String EXTRA_ID = "notice_id";
    static final String EXTRA_TITLE = "notice_title";
    static final String EXTRA_BODY = "notice_body";
    static final String EXTRA_TAG = "notice_tag";

    private static final String PREFS_NAME = "evofit_notifications";
    private static final String KEY_PLAN = "pending_plan";
    /** Teto de avisos agendados (o JS manda no máximo isto). */
    private static final int MAX_ITEMS = 64;

    private NativeNotifications() {}

    /* ── Canal ────────────────────────────────────────────────────────── */

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager manager =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "Avisos do Evo Fit", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Lembretes de treino, mensagens do dia e avisos de liga.");
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        } catch (Exception ignored) {
            /* canal indisponível: o envio apenas falha silenciosamente */
        }
    }

    /* ── Permissão ────────────────────────────────────────────────────── */

    /** Permissão do Android + canal/notificações habilitados nas configurações. */
    static boolean canPost(Context context) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                boolean granted = ContextCompat.checkSelfPermission(
                        context, android.Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED;
                if (!granted) return false;
            }
            return NotificationManagerCompat.from(context).areNotificationsEnabled();
        } catch (Exception e) {
            return false;
        }
    }

    /* ── Envio imediato ───────────────────────────────────────────────── */

    static void post(Context context, int id, String title, String body, String tag) {
        if (title == null || title.isEmpty()) return;
        if (!canPost(context)) return;
        ensureChannel(context);
        try {
            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent content = PendingIntent.getActivity(
                    context, id, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            String text = body == null ? "" : body;
            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_notify)
                    .setColor(0xFF8B5CF6)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                    .setCategory(NotificationCompat.CATEGORY_REMINDER)
                    .setContentIntent(content);

            NotificationManagerCompat manager = NotificationManagerCompat.from(context);
            if (tag != null && !tag.isEmpty()) {
                manager.notify(tag, id, builder.build());
            } else {
                manager.notify(id, builder.build());
            }
        } catch (SecurityException ignored) {
            /* permissão revogada entre a checagem e o envio */
        } catch (Exception ignored) {
            /* nunca derruba o app por um aviso */
        }
    }

    /* ── Agendamento ──────────────────────────────────────────────────── */

    /** Item do plano (o mesmo formato que o JS envia em `scheduleNotifications`). */
    static final class PlanItem {
        final int id;
        final String title;
        final String body;
        final String tag;
        final long at;

        PlanItem(int id, String title, String body, String tag, long at) {
            this.id = id;
            this.title = title;
            this.body = body;
            this.tag = tag;
            this.at = at;
        }

        static PlanItem fromJson(JSONObject raw) {
            if (raw == null) return null;
            int id = raw.optInt("id", 0);
            long at = raw.optLong("at", 0L);
            String title = raw.optString("title", "");
            if (id <= 0 || at <= 0L || title.isEmpty()) return null;
            return new PlanItem(id, title, raw.optString("body", ""), raw.optString("tag", ""), at);
        }

        JSONObject toJson() {
            JSONObject out = new JSONObject();
            try {
                out.put("id", id);
                out.put("title", title);
                out.put("body", body);
                out.put("tag", tag);
                out.put("at", at);
            } catch (Exception ignored) {
                /* campos ausentes não invalidam o plano */
            }
            return out;
        }
    }

    /** Substitui o plano inteiro: cancela o anterior, arma o novo e persiste. */
    static synchronized int schedule(Context context, JSONArray items) {
        cancelAll(context);
        List<PlanItem> plan = new ArrayList<>();
        long now = System.currentTimeMillis();
        if (items != null) {
            for (int i = 0; i < items.length() && plan.size() < MAX_ITEMS; i++) {
                PlanItem item = PlanItem.fromJson(items.optJSONObject(i));
                if (item == null || item.at <= now) continue;
                arm(context, item);
                plan.add(item);
            }
        }
        save(context, plan);
        return plan.size();
    }

    /** Cancela todos os avisos agendados por este app. */
    static synchronized void cancelAll(Context context) {
        List<PlanItem> plan = load(context);
        for (PlanItem item : plan) {
            cancel(context, item.id);
        }
        save(context, new ArrayList<>());
    }

    /** Rearma o plano salvo (boot do aparelho ou APK atualizado). */
    static synchronized void restorePlan(Context context) {
        List<PlanItem> plan = load(context);
        List<PlanItem> future = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (PlanItem item : plan) {
            if (item.at <= now) continue;
            arm(context, item);
            future.add(item);
        }
        save(context, future);
    }

    /** Remove um item já disparado do plano persistido. */
    static synchronized void markFired(Context context, int id) {
        List<PlanItem> plan = load(context);
        List<PlanItem> rest = new ArrayList<>();
        for (PlanItem item : plan) {
            if (item.id != id) rest.add(item);
        }
        if (rest.size() != plan.size()) save(context, rest);
    }

    private static void arm(Context context, PlanItem item) {
        try {
            AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (manager == null) return;
            PendingIntent pending = alarmIntent(context, item);
            if (pending == null) return;
            long at = Math.max(item.at, System.currentTimeMillis() + 1000L);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                /* Inexato e permitido em Doze — não exige SCHEDULE_EXACT_ALARM. */
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
            } else {
                manager.set(AlarmManager.RTC_WAKEUP, at, pending);
            }
        } catch (Exception ignored) {
            /* alarme recusado pelo sistema: o plano continua salvo para o próximo boot */
        }
    }

    private static void cancel(Context context, int id) {
        try {
            AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            PlanItem placeholder = new PlanItem(id, "", "", "", 0L);
            Intent intent = baseIntent(context, placeholder);
            PendingIntent pending = PendingIntent.getBroadcast(
                    context, id, intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            if (manager != null && pending != null) manager.cancel(pending);
            if (pending != null) pending.cancel();
        } catch (Exception ignored) {
            /* nada pendente com esse id */
        }
    }

    private static Intent baseIntent(Context context, PlanItem item) {
        Intent intent = new Intent(context, NotificationAlarmReceiver.class);
        intent.setAction(ACTION_FIRE);
        intent.putExtra(EXTRA_ID, item.id);
        intent.putExtra(EXTRA_TITLE, item.title);
        intent.putExtra(EXTRA_BODY, item.body);
        intent.putExtra(EXTRA_TAG, item.tag);
        return intent;
    }

    private static PendingIntent alarmIntent(Context context, PlanItem item) {
        return PendingIntent.getBroadcast(
                context, item.id, baseIntent(context, item),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /* ── Persistência do plano ────────────────────────────────────────── */

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static void save(Context context, List<PlanItem> plan) {
        JSONArray array = new JSONArray();
        for (PlanItem item : plan) array.put(item.toJson());
        try {
            prefs(context).edit().putString(KEY_PLAN, array.toString()).apply();
        } catch (Exception ignored) {
            /* storage indisponível */
        }
    }

    private static List<PlanItem> load(Context context) {
        List<PlanItem> plan = new ArrayList<>();
        try {
            String raw = prefs(context).getString(KEY_PLAN, null);
            if (raw == null || raw.isEmpty()) return plan;
            JSONArray array = new JSONArray(raw);
            for (int i = 0; i < array.length(); i++) {
                PlanItem item = PlanItem.fromJson(array.optJSONObject(i));
                if (item != null) plan.add(item);
            }
        } catch (Exception ignored) {
            /* plano corrompido: começa vazio */
        }
        return plan;
    }
}
