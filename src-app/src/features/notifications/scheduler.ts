/**
 * scheduler.ts — agendador de notificações (v4.65.0)
 *
 * Verifica a cada minuto (e ao voltar para a aba, reconectar ou mudar uma
 * preferência) se algum aviso está vencido:
 *
 *   1. MOTIVACIONAL — 1× por dia a partir das 12:00 (`PREF_KEYS.messages`),
 *      com a frase do dia (`messages.ts` / `FRASES_PRESET`);
 *   2. LEMBRETE DE TREINO — no horário escolhido (`workoutReminderTime`),
 *      apenas se ainda não houver treino concluído hoje;
 *   3. FIM DE LIGA — 45 min antes do fim da semanal e 60 min antes do fim da
 *      mensal (`notifyLeagues`), só para quem está participando (`joined`).
 *
 * O mestre é `PREF_KEYS.notifications` (o toggle de permissão nas
 * Configurações). Sem permissão do navegador, nada é enviado.
 *
 * LIMITAÇÃO (web): entrega com o app fechado exigiria push de servidor. Aqui os
 * avisos aparecem com o app aberto/em segundo plano; ao reabrir, o tick
 * recupera o que estava vencido (respeitando o dedupe por dia/janela).
 *
 * v4.83.0 — NO APK o tick NÃO posta notificações: quem entrega é o
 * AlarmManager nativo (NativeNotifications.java), inclusive com o app fechado.
 * Aqui o tick só mantém o PLANO nativo em dia (`syncNativeNotifications`) —
 * senão o mesmo aviso apareceria duas vezes (alarme + tick).
 */

import { getStreak, loadLocalData, today } from '@/core/db/queries';
import type { WorkoutHistory } from '@/core/db/schema';
import { PREF_KEYS, readLS } from '@/features/profile/profile-data';
import {
  monthlyLeagueWindow,
  weeklyLeagueWindow,
  type LeagueWindow,
} from '@/features/social/league-window';
import { buildLeagueEnd, buildMotivation, buildWorkoutReminder } from './messages';
import {
  isNativeNotificationPath,
  markNotificationSent,
  notificationsGranted,
  refreshNativeNotificationStatus,
  showAppNotification,
  wasNotificationSent,
} from './notification-center';
import {
  cancelNativeNotifications,
  scheduleNativeNotifications,
  type NativeNotificationItem,
} from '@/lib/native-shell';

const TICK_MS = 60 * 1000;
/** Antecedência do aviso de fim de liga. */
const WEEKLY_WARNING_MS = 45 * 60 * 1000;
const MONTHLY_WARNING_MS = 60 * 60 * 1000;
/** Hora do empurrão diário (frase do dia). */
const MOTIVATION_HOUR = 12;

/** O usuário participa da liga quando concluiu ao menos um treino na janela. */
function trainedInWindow(history: WorkoutHistory[], window: LeagueWindow): boolean {
  return history.some((entry) => {
    if (!entry.completed || !entry.date) return false;
    const [year, month, day] = entry.date.split('-').map(Number);
    if (!year || !month || !day) return false;
    const time = new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
    return time >= window.start.getTime() && time <= window.end.getTime();
  });
}

export interface UpcomingNotice {
  at: Date;
  label: string;
}

function parseTime(value: string | null): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec((value ?? '').trim());
  if (!match) return { hour: 18, minute: 0 };
  const hour = Math.min(23, Number(match[1]));
  const minute = Math.min(59, Number(match[2]));
  return { hour, minute };
}

function atHour(now: Date, hour: number, minute = 0): Date {
  const date = new Date(now);
  date.setHours(hour, minute, 0, 0);
  return date;
}

function readingPrefs() {
  return {
    master: readLS(PREF_KEYS.notifications) === 'true',
    messages: readLS(PREF_KEYS.messages) !== 'false',
    leagues: readLS(PREF_KEYS.notifyLeagues) === 'true',
    reminder: readLS(PREF_KEYS.workoutReminder) === 'true',
    reminderTime: readLS(PREF_KEYS.workoutReminderTime) || '18:00',
  };
}

/** Próximos avisos previstos (para a prévia nas Configurações). */
export function upcomingNotices(now: Date = new Date()): UpcomingNotice[] {
  const prefs = readingPrefs();
  const list: UpcomingNotice[] = [];
  const push = (date: Date, label: string) => {
    if (date.getTime() > now.getTime()) list.push({ at: date, label });
  };

  if (prefs.messages) {
    const todayAt = atHour(now, MOTIVATION_HOUR);
    push(todayAt, 'Mensagem motivacional');
    const tomorrow = new Date(todayAt);
    tomorrow.setDate(tomorrow.getDate() + 1);
    push(tomorrow, 'Mensagem motivacional');
  }

  if (prefs.reminder) {
    const { hour, minute } = parseTime(prefs.reminderTime);
    const todayAt = atHour(now, hour, minute);
    push(todayAt, `Lembrete de treino (${prefs.reminderTime})`);
    const tomorrow = new Date(todayAt);
    tomorrow.setDate(tomorrow.getDate() + 1);
    push(tomorrow, `Lembrete de treino (${prefs.reminderTime})`);
  }

  if (prefs.leagues) {
    const weekly = weeklyLeagueWindow(now);
    push(new Date(weekly.end.getTime() - WEEKLY_WARNING_MS), 'Fim da liga semanal');
    const monthly = monthlyLeagueWindow(now);
    push(new Date(monthly.end.getTime() - MONTHLY_WARNING_MS), 'Fim da liga mensal');
  }

  return list.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Texto curto do próximo aviso: "hoje às 18:00 · Lembrete de treino". */
export function describeNextNotice(now: Date = new Date()): string {
  const [next] = upcomingNotices(now);
  if (!next) return 'Nenhum aviso programado (ative um dos controles acima).';

  const sameDay = next.at.toDateString() === now.toDateString();
  const when = sameDay
    ? `hoje às ${next.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
    : `${next.at.toLocaleDateString('pt-BR', { weekday: 'short' })} às ${next.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

  return `Próximo aviso: ${when} · ${next.label}`;
}

/* ── APK: plano do AlarmManager ───────────────────────────────────────
   O WebView não entrega avisos com o app fechado; o Android entrega. Aqui
   montamos a lista dos próximos avisos (ids estáveis por tipo+dia) e o
   NativeShellPlugin agenda cada um como um alarme inexato no sistema.
   Os ids são fixos por posição no horizonte de dias para que reagendar
   SUBSTITUA o alarme anterior em vez de acumular. */

/** Horizonte do plano diário (motivacional + lembrete). */
const NATIVE_PLAN_DAYS = 7;
const NATIVE_MOTIVATION_ID = 1000;
const NATIVE_REMINDER_ID = 2000;
const NATIVE_WEEKLY_ID = 3001;
const NATIVE_MONTHLY_ID = 3002;

function dayKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Avisos que o Android deve entregar sozinho nos próximos dias. */
export function buildNativePlan(now: Date = new Date()): NativeNotificationItem[] {
  const prefs = readingPrefs();
  if (!prefs.master) return [];

  const items: NativeNotificationItem[] = [];
  const { hour, minute } = parseTime(prefs.reminderTime);

  for (let offset = 0; offset < NATIVE_PLAN_DAYS; offset += 1) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const dateKey = dayKey(day);

    if (prefs.messages) {
      const at = atHour(day, MOTIVATION_HOUR);
      if (at.getTime() > now.getTime() && !wasNotificationSent(`motivation:${dateKey}`)) {
        /* Dia futuro: sem treino/streak conhecidos — a frase é a genérica. */
        const copy = buildMotivation({ dateKey, streak: 0, trainedToday: false });
        items.push({
          id: NATIVE_MOTIVATION_ID + offset,
          at: at.getTime(),
          title: copy.title,
          body: copy.body,
          tag: copy.tag,
        });
      }
    }

    if (prefs.reminder) {
      const at = atHour(day, hour, minute);
      if (at.getTime() > now.getTime() && !wasNotificationSent(`reminder:${dateKey}`)) {
        const copy = buildWorkoutReminder({
          time: prefs.reminderTime,
          streak: 0,
          dateKey,
        });
        items.push({
          id: NATIVE_REMINDER_ID + offset,
          at: at.getTime(),
          title: copy.title,
          body: copy.body,
          tag: copy.tag,
        });
      }
    }
  }

  if (prefs.leagues) {
    const weekly = weeklyLeagueWindow(now);
    const weeklyAt = weekly.end.getTime() - WEEKLY_WARNING_MS;
    if (weeklyAt > now.getTime() && !wasNotificationSent(`league-weekly:${weekly.end.toISOString()}`)) {
      const copy = buildLeagueEnd({ cycle: 'weekly', msLeft: WEEKLY_WARNING_MS });
      items.push({
        id: NATIVE_WEEKLY_ID,
        at: weeklyAt,
        title: copy.title,
        body: copy.body,
        tag: copy.tag,
      });
    }

    const monthly = monthlyLeagueWindow(now);
    const monthlyAt = monthly.end.getTime() - MONTHLY_WARNING_MS;
    if (monthlyAt > now.getTime() && !wasNotificationSent(`league-monthly:${monthly.end.toISOString()}`)) {
      const copy = buildLeagueEnd({ cycle: 'monthly', msLeft: MONTHLY_WARNING_MS });
      items.push({
        id: NATIVE_MONTHLY_ID,
        at: monthlyAt,
        title: copy.title,
        body: copy.body,
        tag: copy.tag,
      });
    }
  }

  return items;
}

/** Assinatura do último plano enviado ao Android (evita reagendar à toa). */
let nativePlanKey = '';

/**
 * Sincroniza o plano nativo quando algo muda (boot, prefs, permissão, voltar
 * ao app). Sem permissão/mestre desligado, cancela tudo.
 */
export async function syncNativeNotifications(force = false): Promise<void> {
  if (!isNativeNotificationPath()) return;
  try {
    await refreshNativeNotificationStatus(force);
    const prefs = readingPrefs();
    if (!prefs.master || !notificationsGranted()) {
      if (nativePlanKey !== '') {
        nativePlanKey = '';
        await cancelNativeNotifications();
      }
      return;
    }

    const plan = buildNativePlan();
    const key = plan.map((item) => `${item.id}:${item.at}`).join('|');
    if (!force && key === nativePlanKey) return;
    nativePlanKey = key;
    await scheduleNativeNotifications(plan);
  } catch (err) {
    console.warn('[notifications] plano nativo indisponível', err);
  }
}

let running = false;

/**
 * Verifica os avisos vencidos e envia o que for devido.
 * Devolve as chaves enviadas (útil para depurar/testar).
 */
export async function runNotificationTick(now: Date = new Date()): Promise<string[]> {
  if (running || typeof window === 'undefined') return [];
  running = true;
  try {
    /* APK: quem entrega é o alarme nativo (também com o app fechado). Aqui
       só mantemos o plano em dia — postar aqui duplicaria o aviso. */
    if (isNativeNotificationPath()) {
      await syncNativeNotifications();
      return [];
    }

    const prefs = readingPrefs();
    if (!prefs.master || !notificationsGranted()) return [];

    const dateKey = today();
    const sent: string[] = [];

    const { hour, minute } = parseTime(prefs.reminderTime);
    const reminderDue =
      prefs.reminder &&
      now.getTime() >= atHour(now, hour, minute).getTime() &&
      !wasNotificationSent(`reminder:${dateKey}`);

    const motivationDue =
      prefs.messages &&
      now.getHours() >= MOTIVATION_HOUR &&
      !wasNotificationSent(`motivation:${dateKey}`);

    const weekly = weeklyLeagueWindow(now);
    const weeklyLeft = weekly.end.getTime() - now.getTime();
    const weeklyDue =
      prefs.leagues &&
      weeklyLeft > 0 &&
      weeklyLeft <= WEEKLY_WARNING_MS &&
      !wasNotificationSent(`league-weekly:${weekly.end.toISOString()}`);

    const monthly = monthlyLeagueWindow(now);
    const monthlyLeft = monthly.end.getTime() - now.getTime();
    const monthlyDue =
      prefs.leagues &&
      monthlyLeft > 0 &&
      monthlyLeft <= MONTHLY_WARNING_MS &&
      !wasNotificationSent(`league-monthly:${monthly.end.toISOString()}`);

    if (!reminderDue && !motivationDue && !weeklyDue && !monthlyDue) return [];

    /* Só agora tocamos no banco (histórico/streak). */
    let trainedToday = false;
    let streak = 0;
    let history: WorkoutHistory[] = [];
    try {
      const data = await loadLocalData();
      history = data.history ?? [];
      trainedToday = history.some(
        (entry) => entry.date === dateKey && (entry.completed || entry.checks.length > 0)
      );
      streak = getStreak(history);
    } catch {
      /* banco indisponível: segue com os padrões */
    }

    /* 1) Frase do dia (1× ao dia, a partir do meio-dia). */
    if (motivationDue) {
      const copy = buildMotivation({ dateKey, streak, trainedToday });
      await showAppNotification(copy);
      markNotificationSent(`motivation:${dateKey}`);
      sent.push(`motivation:${dateKey}`);
    }

    /* 2) Lembrete do treino no horário escolhido (1× ao dia e só sem treino
       concluído hoje — quem já treinou não recebe cobrança). */
    if (reminderDue && !trainedToday) {
      const copy = buildWorkoutReminder({ time: prefs.reminderTime, streak, dateKey });
      await showAppNotification(copy);
      markNotificationSent(`reminder:${dateKey}`);
      sent.push(`reminder:${dateKey}`);
    }

    /* 3) Fim das ligas. */
    if (weeklyDue && trainedInWindow(history, weekly)) {
      const copy = buildLeagueEnd({ cycle: 'weekly', msLeft: weeklyLeft });
      await showAppNotification(copy);
      markNotificationSent(`league-weekly:${weekly.end.toISOString()}`);
      sent.push('league-weekly');
    }

    if (monthlyDue && trainedInWindow(history, monthly)) {
      const copy = buildLeagueEnd({ cycle: 'monthly', msLeft: monthlyLeft });
      await showAppNotification(copy);
      markNotificationSent(`league-monthly:${monthly.end.toISOString()}`);
      sent.push('league-monthly');
    }

    return sent;
  } finally {
    running = false;
  }
}

let stopScheduler: (() => void) | null = null;

/**
 * Liga o agendador (idempotente). Devolve a função que desliga — usada no
 * unmount do App.
 */
export function startNotificationScheduler(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (stopScheduler) return stopScheduler;

  const timer = window.setInterval(() => {
    void runNotificationTick();
  }, TICK_MS);

  const onVisible = () => {
    if (document.visibilityState === 'visible') void runNotificationTick();
  };
  const onPrefs = () => void runNotificationTick();
  /* O horário do lembrete e a pref de liga vivem no lock-store/prefs; os dois
     disparam este evento. */
  const onLockPrefs = () => void runNotificationTick();

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onVisible);
  window.addEventListener('focus', onVisible);
  window.addEventListener('academia:prefs-changed', onPrefs);
  window.addEventListener('academia:lock-prefs-changed', onLockPrefs);
  /* APK: arma os alarmes já no boot (app aberto = plano em dia). */
  void syncNativeNotifications(true);
  /* Primeira checagem depois do boot (deixa o banco carregar). */
  const bootTimer = window.setTimeout(() => void runNotificationTick(), 5000);

  stopScheduler = () => {
    window.clearInterval(timer);
    window.clearTimeout(bootTimer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onVisible);
    window.removeEventListener('focus', onVisible);
    window.removeEventListener('academia:prefs-changed', onPrefs);
    window.removeEventListener('academia:lock-prefs-changed', onLockPrefs);
    stopScheduler = null;
  };

  return stopScheduler;
}
