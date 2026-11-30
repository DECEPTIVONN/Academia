/**
 * App.tsx — Aplicação React Academia v4.0 com os componentes e visual 100% fiéis ao Vanilla CSS
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AuthProvider } from '@/core/auth/auth-context';
import { useAuth } from '@/core/auth/use-auth';
import { useProfileState } from '@/features/profile/useProfileState';
import { OnboardingScreen } from '@/features/auth/OnboardingScreen';
import { DashboardFeature } from '@/features/dashboard/DashboardFeature';
import { TreinosFeature } from '@/features/workout/treinos/TreinosFeature';
import { FichaFeature } from '@/features/workout/FichaFeature';
import { ProgressoFeature } from '@/features/training/ProgressoFeature';
import { SocialFeature } from '@/features/social/SocialFeature';
import { SelfPlayerProfileModal } from '@/features/social/PlayerProfileModal';
import { ConclusaoModal } from '@/features/workout/ConclusaoModal';
import { useModalPresence } from '@/hooks/useModalPresence';
import { ProfileFeature } from '@/features/profile/ProfileFeature';
import { applySavedTheme } from '@/features/settings/theme-colors';
import { BottomNav, type SectionType } from '@/components/BottomNav';
import { MobileDrawer } from '@/components/MobileDrawer';
import { DesktopSidebar } from '@/components/DesktopSidebar';
import { GlobalSearchOverlay } from '@/features/search/GlobalSearchOverlay';
import type { SearchItem } from '@/features/search/search-index';
import { LockScreen } from '@/features/lock/LockScreen';
import { useAppLock } from '@/features/lock/useAppLock';
import { useLockStore } from '@/features/lock/lock-store';
import { useTreinosStore } from '@/features/workout/treinos/treinos-store';
import { PREF_KEYS, readLS, writeLS } from '@/features/profile/profile-data';
import { useCrossBrowserFullscreen } from '@/lib/fullscreen';
import { useWorkoutStore } from '@/store/workout-store';
import { useTodayEntryStore } from '@/store/today-entry-store';
import { compactIds, loadLocalData, getTodayTreino, selectSheetEntry } from '@/core/db/queries';
import { bootstrap } from '@/core/db/bootstrap';
import { ShareModal } from '@/features/gamification/ShareModal';
/* v4.19.0-music — interface de Músicas e Playlists (overlay estilo YT Music) */
import { MusicOverlay } from '@/features/music/MusicOverlay';
import { HelpOverlay } from '@/features/help/HelpOverlay';
import { StreakInviteWatcher } from '@/features/social/StreakInviteWatcher';
import { FloatingMiniPlayer } from '@/features/music/FloatingMiniPlayer';
import { RestTimerWidget } from '@/features/workout/RestTimerWidget';
import { ExitConfirmDialog } from '@/components/ExitConfirmDialog';
/* v4.21.0-music — barra de música no rodapé da Ficha (treino) */
import { WorkoutNowPlayingBar } from '@/features/music/WorkoutNowPlayingBar';
import { useShareStore } from '@/features/gamification/share-store';
import { ColecaoModals } from '@/features/gamification/ColecaoModals';
import { useMaestriaUi } from '@/features/gamification/maestria-ui';
import { fadeIn, slideSwap, snapSlideHome, holdSlide, verticalSwap } from '@/lib/animations';
import { motion, useMotionValue } from 'motion/react';
import { flushSync } from 'react-dom';
import { showToast } from '@/lib/toast';
import type { SheetKey } from '@/core/db/schema';
import { AuthModal } from '@/features/auth/AuthModal';
import { RemoteSyncToast } from '@/features/sync/RemoteSyncToast';
import { OfflineSyncBanner } from '@/features/sync/OfflineSyncBanner';
import { isEngineRunning, startSyncEngine, stopSyncEngine, restartSyncEngine } from '@/core/sync/sync-manager';
import {
  getSyncKey,
  setSyncKey,
  deriveSyncKeyForUser,
  isSyncKeyLinked,
} from '@/core/sync/supabase-client';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { initNativeOAuth } from '@/lib/native-oauth';
import { usePersonalSession } from '@/features/personal/personal-auth';
import { PersonalApp } from '@/features/personal/PersonalApp';
import { PairingAuthorizeDialog } from '@/features/auth/PairingAuthorizeDialog';
import { RealEventsFeed } from '@/features/notifications/RealEventsFeed';
import { startPushSync } from '@/features/notifications/push';
import { clearPairingCodeFromUrl, readPairingCodeFromUrl } from '@/features/auth/qr-pairing';
import { startNotificationScheduler } from '@/features/notifications/scheduler';
import { BootErrorBoundary } from '@/main';
/* Ordem canônica das seções (ordem dos slides na fita + swipe) */
/* v4.83.0 — a ordem precisa ser EXATAMENTE a da BottomNav (Treinos, Início,
   Social, Progresso) + Loja no fim: o swipe avança `idx ± 1` na fita e com
   `progresso` em 0 deslizar a partir de Social abria a LOJA. */
const SECTIONS_ORDER: SectionType[] = ['treinos', 'dashboard', 'social', 'progresso', 'loja'];

/* Desktop ≥1024px: fita estática (x=0) + transição vertical do conteúdo */
const isDesktopNav = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

/* x base da fita para um índice de seção: mobile = -idx × innerWidth
   (paridade com o transform do nav.js legado); desktop = 0. */
const slideBaseX = (idx: number): number => (isDesktopNav() ? 0 : -idx * window.innerWidth);

/* app.js L48-66 (port): há treino em andamento HOJE? O cronômetro é preservado
   entre recarregamentos por `workout_start_time` (ver store/workout-store.ts) —
   a Ficha reabre sozinha para o usuário continuar de onde parou. A guarda de
   data espelha o legado (`timerAtivo`): um treino esquecido de ontem não reabre. */
const isWorkoutInProgressToday = (): boolean => {
  const start = useWorkoutStore.getState().startTime;
  if (!start) return false;
  return new Date(start).toDateString() === new Date().toDateString();
};

export function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

function AppContent() {
  const { user, loading: authLoading } = useAuth();
  const personalSession = usePersonalSession();
  React.useEffect(() => {
    initNativeOAuth();
  }, []);
  /* v4.72.1 — durante a checagem da sessão NÃO mostramos a tela de login: ela
     exige rede e, no modo offline, o usuário ficava preso ali (o refresh do
     token pode levar até ~30 s sem sinal). Uma tela de carregamento ocupa esse
     intervalo; o login só aparece quando a sessão é realmente inexistente. */
  if (authLoading) return <BootLoading label="Verificando sua conta" />;
  if (personalSession) return <PersonalApp />;
  if (!user) return <AuthScreen />;
  return <AppShell />;
}

/* Casca de carregamento compartilhada (sessão + bootstrap do banco local). */
function BootLoading({ label = 'Carregando Evo Fit...' }: { label?: string }) {
  return (
    <div className="h-screen bg-[#0a0514] text-white relative overflow-x-hidden">
      <div className="cr-bg-container fixed inset-0 pointer-events-none z-0">
        <div className="cr-bg-layer" />
        <div className="cr-bg-particles">
          <div className="cr-particle cr-p1" />
          <div className="cr-particle cr-p2" />
          <div className="cr-particle cr-p3" />
          <div className="cr-particle cr-p4" />
          <div className="cr-particle cr-p5" />
        </div>
        <div className="cr-bg-overlay" />
      </div>
      <div className="relative z-10 flex flex-col h-full items-center justify-center gap-2">
        <p className="text-center text-xl">{label}</p>
        <p className="text-center text-zinc-400">Por favor, aguarde enquanto seus dados são carregados.</p>
      </div>
    </div>
  );
}

function AppShell() {
  const { user, isTestMode } = useAuth();

  /* ── Estado de carregamento do bootstrap ── */
  const [bootstrapLoading, setBootstrapLoading] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  /* ── Vincula a chave de sync à conta autenticada (mesma conta = mesma key) ── */
  useEffect(() => {
    if (!user || isTestMode) return;
    try {
      /* Chave vinculada manualmente (login → Vincular Chave) tem prioridade:
         sem isso o login sobrescrevia a chave colada pela chave da conta e a
         sincronização daquela chave simplesmente não acontecia. */
      if (isSyncKeyLinked()) return;
      const derived = deriveSyncKeyForUser(user.id, user.email);
      const current = getSyncKey();
      if (current !== derived) {
        setSyncKey(derived);
        // Reinicia o motor para usar a nova chave (se já estiver rodando).
        if (isEngineRunning()) restartSyncEngine();
      }
    } catch {
      /* storage indisponível */
    }
  }, [user?.id, user?.email, isTestMode]);

  /* ── Iniciar bootstrap com ID do usuário (migração local → Supabase) ── */
  useEffect(() => {
    void bootstrap(isTestMode ? undefined : user?.id)
      .then(() => {
        setBootstrapLoading(false);
      })
      .catch((err) => {
        console.error('[App] falha no bootstrap:', err);
        setBootstrapError(err.message);
        setBootstrapLoading(false);
      });
  }, [user?.id, isTestMode]);

  /* ── Conta Google → perfil do app ──
     Preenche e-mail, nome, @handle e foto a partir da sessão/metadata (Google),
     apenas quando o campo correspondente ainda está vazio ou no padrão
     'DECEPTIVON'/'@deceptivon'. Uma foto escolhida manualmente pelo usuário
     (upload/preset) é preservada; avatares do Google são atualizados. */
  useEffect(() => {
    if (bootstrapLoading || !user || isTestMode) return;
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const avatarSrc = str(meta.avatar_url) || str(meta.picture);
    const accountEmail = str(user.email);
    const accountName = str(meta.full_name) || str(meta.name);
    const rawHandle =
      str(meta.user_name) ||
      str(meta.preferred_username) ||
      (accountEmail.includes('@') ? accountEmail.split('@')[0] : '');
    const cleanHandle = rawHandle
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 20);
    const accountHandle = cleanHandle ? `@${cleanHandle}` : '';

    if (!avatarSrc && !accountEmail && !accountName && !accountHandle) return;

    const apply = async () => {
      try {
        const { getProfileState, saveProfileState } = await import('@/core/db/idb');
        const state = await getProfileState('local');
        if (!state) return;

        const c = { ...state.customization };
        let changed = false;

        const isDefaultName = !c.nome || c.nome === 'DECEPTIVON';
        const isDefaultHandle = !c.handle || c.handle === '@deceptivon';
        const isGooglePhoto = Boolean(
          c.photo && /googleusercontent\.com|ggpht\.com/i.test(c.photo)
        );

        if (accountEmail && !c.email) {
          c.email = accountEmail;
          changed = true;
        }
        if (accountName && isDefaultName) {
          c.nome = accountName;
          changed = true;
        }
        if (accountHandle && isDefaultHandle) {
          c.handle = accountHandle;
          changed = true;
        }
        if (avatarSrc && (!c.photo || isGooglePhoto) && c.photo !== avatarSrc) {
          c.photo = avatarSrc;
          changed = true;
        }
        if (!changed) return;

        await saveProfileState({ ...state, customization: c }, 'local');
        document.dispatchEvent(new CustomEvent('academia:profile-updated'));
      } catch {
        /* best-effort */
      }
    };

    void apply();
    /* O pull inicial do sync roda ~1,2 s após o db-ready e pode aplicar um
       snapshot remoto sem e-mail/foto — reaplica uma vez depois desse pull. */
    const retry = window.setTimeout(() => void apply(), 3500);
    return () => window.clearTimeout(retry);
  }, [bootstrapLoading, user?.id, isTestMode]);

  /* ── Usuário autenticado: renderizar aplicação ── */
  const [activeSection, setActiveSection] = useState<SectionType>('dashboard');
  /* v4.8.3-navbars: overlay do Dashboard (Missões/Notícias) liftado para o
     App — a drawer mobile consegue abri-los de qualquer seção. Limpo em
     navigateSection ao sair do Início (não reabre ao voltar). */
  const [dashOverlay, setDashOverlay] = useState<'missions' | 'news' | null>(null);
  /* v4.38.13 — a Ficha já nasce aberta quando o cronômetro do dia está ativo
     (app.js L48-66): recarregar/fechar o navegador durante o treino devolve o
     usuário à interface de treino, não ao Início. */
  const [isFichaOverlayOpen, setIsFichaOverlayOpen] = useState(isWorkoutInProgressToday);
  const [fichaClosing, setFichaClosing] = useState(false);

  const closeFichaAnimated = useCallback(() => {
    setFichaClosing(true);
    window.setTimeout(() => {
      setIsFichaOverlayOpen(false);
      setFichaClosing(false);
    }, 240);
  }, []);
  const [isPerfilOverlayOpen, setIsPerfilOverlayOpen] = useState(false);
  const [isPerfilClosing, setIsPerfilClosing] = useState(false);
  /* v4.56.14 — o banner do Início abre o PERFIL DO JOGADOR (modal estilo
     Clash Royale), não o hub de configurações do Perfil. */
  const [isSelfProfileOpen, setIsSelfProfileOpen] = useState(false);
  const [isConclusaoOpen, setIsConclusaoOpen] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const allowExit = useRef(false);
  const [isEncerrarOpen, setIsEncerrarOpen] = useState(false);
  /* v4.57.0 — o modal Encerrar Treino entra com o fadeIn/slideUp legado e
     agora também SAI animado (`.is-closing` + modal-motion.css). */
  const encerrarPresence = useModalPresence(isEncerrarOpen);
  const isShareOpen = useShareStore((s) => s.show);
  const isMaestriaUiOpen = useMaestriaUi((s) => s.colecaoOpen || s.maestriaExId !== null);
  const perfilScrollRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  /* v4.8.0-premium-motion → v4.8.3.2: MotionValue x da fita (.section-strip).
     As 5 seções ficam pré-montadas (paridade legado) e o x move entre
     índices de viewport no mobile; no desktop fica 0 (transição vertical). */
  const stripX = useMotionValue(
    isDesktopNav() ? 0 : -SECTIONS_ORDER.indexOf('dashboard') * window.innerWidth
  );

  /* v4.0.13-typography: reparo do raster stale do primeiro paint da seção.
     O primeiro paint de uma seção montada depois do boot (ex.: Progresso ao
     clicar na navbar) é rasterizado ~1–2 device px fora em alguns .p-card
     (backdrop-filter): borda inferior do .streak-card em y890–891 vs y888–889
     do legado, borda do .weekly-summary-card e o ink do h3 "Sua Semana" ~2 px
     acima — ~3,5 mil px de diff por tela. Rects/computed/styles são idênticos
     ao legado; só a rasterização diverge, e QUALQUER mudança real de estilo
     num ancestral do conteúdo (body/#root/main) reparo o raster — medido no
     CDP: setar -webkit-font-smoothing em qualquer UM desses elementos e
     restaurar em task seguinte zera as três regiões (0/780 e 0/4480). Toggle
     em duas tasks (set → 200ms → remove) mantém o valor final idêntico ao
     original (sem divergência de render em macOS). O legado nunca monta seção
     depois do boot (todas existem desde o início) e não sofre do problema. */
  const repairSectionRaster = useCallback(() => {
    window.setTimeout(() => {
      document.body.style.setProperty('-webkit-font-smoothing', 'auto');
      window.setTimeout(() => {
        document.body.style.removeProperty('-webkit-font-smoothing');
      }, 200);
    }, 450);
  }, []);

  /* nav.js L135-152 → v4.8.3.2-parity-slide: as 5 seções estão pré-montadas
     na fita (500vw legado) — no mobile a troca é um slide lateral puro até
     o índice de viewport da seção destino (sem remount no meio do caminho);
     no desktop a fita fica em x=0 e o conteúdo entra de baixo para cima
     (verticalSwap, transitionguide.md). SEM guarda de re-entrada: um clique
     no meio da animação retargeta a mesma mola (interrupção natural). */
  const navigateSection = useCallback(
    /* v4.63.0 — `flingVelocity` (px/s) vem do swipe: a mola do slide herda o
       impulso do dedo em vez de partir do repouso. Toques na nav/teclado
       passam 0. */
    (sec: SectionType, flingVelocity = 0) => {
      /* v4.8.3: sair do Início descarta o overlay pendente */
      if (sec !== 'dashboard') setDashOverlay(null);
      if (sec === activeSection) {
        snapSlideHome(stripX, slideBaseX(SECTIONS_ORDER.indexOf(sec)));
        fadeIn(mainRef.current);
        return;
      }
      const to = SECTIONS_ORDER.indexOf(sec);
      const commit = () => {
        setActiveSection(sec);
        document.dispatchEvent(new CustomEvent('sectionchange', { detail: sec }));
        repairSectionRaster();
      };
      if (isDesktopNav()) {
        flushSync(commit);
        verticalSwap(
          document.querySelector<HTMLElement>(`.section-slide[data-section="${sec}"]`)
        );
      } else {
        slideSwap(stripX, slideBaseX(to), commit, flingVelocity);
      }
    },
    [activeSection, repairSectionRaster, stripX]
  );

  /* Histórico nativo (botão voltar / gesto do celular) — v4.56.21.

     O "voltar" agora significa SEMPRE sair do app: a navegação entre seções é
     feita pela barra inferior, pelas setas do desktop e pelo swipe, e não gera
     mais entradas no histórico. Antes cada troca de aba empilhava
     `pushState({ section })`, então as primeiras vezes o voltar apenas trocava
     de aba (ou caía numa entrada-guarda com estado igual) e o diálogo de saída
     nunca aparecia — o usuário saía do site sem confirmação.

     Mecânica: duas entradas próprias (base + guarda). O "voltar" consome a
     guarda e abre o diálogo; Cancelar recoloca a guarda com `forward()` (o
     histórico não cresce) e OK marca `allowExit` e sai de verdade — a partir
     da base, `back()` leva à página anterior (ou `window.close()` fecha a
     janela da PWA instalada). */
  /** Marca o `forward()` de cancelamento para o popstate não reabrir o modal. */
  const restoringGuard = useRef(false);

  useEffect(() => {
    window.history.replaceState({ __evofitBase: true }, '');
    window.history.pushState({ __evofitGuard: true }, '');

    const onPopState = () => {
      if (allowExit.current) return;
      /* Volta do `forward()` que recoloca a guarda: ignora o próprio evento. */
      if (restoringGuard.current) {
        restoringGuard.current = false;
        return;
      }
      setExitConfirmOpen(true);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  useEffect(() => {
    const onResize = () => {
      stripX.jump(slideBaseX(SECTIONS_ORDER.indexOf(activeSection)));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeSection, stripX]);

  /* ===== v4.6.0-shell: casca adaptativa + busca global + lock ===== */

  const { isFullscreen, toggleFullscreen } = useCrossBrowserFullscreen();
  const locked = useLockStore((s) => s.locked);
  useAppLock();

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  /* v4.19.0-music — overlay de Músicas e Playlists (aberto pela Busca/Config) */
  const [isMusicOpen, setIsMusicOpen] = useState(false);
  /* v4.74.0 — Ajuda agora é interface própria, fora de Configurações. */
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  /* Sidebar HUD fixada expandida (pref academia_pref_sidebar_pinned) */
  const [sidebarPinned, setSidebarPinned] = useState(
    () => readLS(PREF_KEYS.sidebarPinned) === 'true'
  );

  const toggleSidebarPin = useCallback(() => {
    setSidebarPinned((prev) => {
      const next = !prev;
      writeLS(PREF_KEYS.sidebarPinned, String(next));
      try { window.dispatchEvent(new CustomEvent('academia:prefs-changed')); } catch { /* noop */ }
      return next;
    });
  }, []);

  /* ====== v4.8.3-navbars: drawer mobile + overlays do Dashboard ======
     A drawer (item Menu da barra inferior) abre Busca/Progresso/Notícias/
     Missões/Configurações. O estado de dashOverlay vive no topo do App
     (acima) para que navigateSection possa limpá-lo ao sair do Início. */
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  /* Notícias/Missões a partir da drawer: fecha o Perfil (se aberto), navega
     ao Início e abre o overlay. Se já está no Início, só abre. */
  const openDashOverlay = useCallback(
    (which: 'missions' | 'news') => {
      setIsDrawerOpen(false);
      if (isPerfilOverlayOpen) {
        setIsPerfilClosing(false);
        setIsPerfilOverlayOpen(false);
      }
      navigateSection('dashboard');
      setDashOverlay(which);
    },
    [navigateSection, isPerfilOverlayOpen]
  );

  /* Configurações a partir da drawer → hub do Perfil na raiz
     (ProfileFeature escuta 'academia:profile-nav'; pilha vazia = raiz) */
  const openProfileSettings = useCallback(() => {
    setIsDrawerOpen(false);
    setIsPerfilClosing(false);
    setIsPerfilOverlayOpen(true);
    window.setTimeout(() => {
      document.dispatchEvent(new CustomEvent('academia:profile-nav', { detail: [] }));
    }, 0);
  }, []);

  /* v4.74.0 — Ajuda virou overlay próprio (não é mais um tile de Perfil). */
  const openProfileHelp = useCallback(() => {
    setIsDrawerOpen(false);
    setIsHelpOpen(true);
  }, []);

  /* Menu do Início / Supercell ID / busca disparam este evento. */
  useEffect(() => {
    const onOpen = () => setIsHelpOpen(true);
    window.addEventListener('academia:open-help', onOpen);
    return () => window.removeEventListener('academia:open-help', onOpen);
  }, []);

  /* Ctrl/Cmd+K abre/fecha a Busca Geral (não enquanto o app estiver travado) */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!locked) setIsSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked]);

  /* ESC fecha a busca quando ela está aberta (guarda do overlay do Perfil) */
  useEffect(() => {
    if (!isSearchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSearchOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isSearchOpen]);

  /* Resultado escolhido na busca → seção, hub profundo ou seção Treinos */
  const handleSearchPick = useCallback(
    (item: SearchItem) => {
      setIsSearchOpen(false);

      /* v4.74.0 — atalho da Busca → Central de Ajuda standalone */
      if (item.action === 'open-help') {
        if (isPerfilOverlayOpen) {
          setIsPerfilClosing(false);
          setIsPerfilOverlayOpen(false);
        }
        setIsHelpOpen(true);
        return;
      }

      /* v4.19.0-music — atalho da Busca → interface de Músicas e Playlists */
      if (item.action === 'open-music') {
        if (isPerfilOverlayOpen) {
          setIsPerfilClosing(false);
          setIsPerfilOverlayOpen(false);
        }
        setIsMusicOpen(true);
        return;
      }

      /* Configuração/grupo do hub → abre o Perfil já na tela pedida
         (ProfileFeature escuta 'academia:profile-nav') */
      if (item.kind === 'config') {
        setIsPerfilClosing(false);
        setIsPerfilOverlayOpen(true);
        window.setTimeout(() => {
          document.dispatchEvent(
            new CustomEvent('academia:profile-nav', { detail: item.stack })
          );
        }, 0);
        return;
      }

      /* Para navegar fora do hub, fecha o Perfil SEM o "volta ao Dashboard"
         do closePerfilOverlay legado (o destino é outro) */
      if (isPerfilOverlayOpen) {
        setIsPerfilClosing(false);
        setIsPerfilOverlayOpen(false);
      }

      if (item.kind === 'secao') {
        if (item.section) navigateSection(item.section);
        return;
      }

      /* Exercício/Ficha → dirige o store persistente da seção Treinos
         (sobrevive ao unmount, como os módulos do legado) */
      const st = useTreinosStore.getState();
      if (item.kind === 'exercicio') {
        st.setMainTab('exercicios');
        st.setSubTab('exercicios-lista');
        st.setFilter('all');
        st.setSearch(item.exerciseName ?? '');
        navigateSection('treinos');
        return;
      }
      if (item.kind === 'ficha') {
        st.setMainTab('montar');
        if (item.sheetKey) {
          st.setDeckLetter(item.sheetKey);
          st.setDeckPage(['F', 'G', 'H', 'I', 'J'].includes(item.sheetKey) ? 2 : 1);
        }
        st.setDeckSearch('');
        navigateSection('treinos');
      }
    },
    [navigateSection, isPerfilOverlayOpen]
  );

  /* nav.js L207–298 + v4.8.0-premium-motion: ARRESTO CONTÍNUO com as mesmas
     exclusões de alvo. O dedo move a fita em tempo real (MotionValue); no
     release a decisão combina posição (20% da largura ou 150px) E velocidade
     do gesto (fling ≥ 550 px/s). O snap de volta e a troca usam springs que
     absorvem a velocidade atual — interrupção natural (agarra no meio do
     movimento e o gesto novo herda a inércia). */
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastT = 0;
    let velocity = 0; // px/s (positivo = dedo p/ direita)
    let dragging = false;
    let dir: 'h' | 'v' | null = null;

    const onStart = (e: TouchEvent) => {
      const t = e.target as HTMLElement | null;
      // target não-Element (ex.: document/window em eventos sintéticos) não tem closest
      if (!t || typeof t.closest !== 'function') return;
      if (
        t.closest('.table-scroll-wrap') ||
        t.closest('.month-grid') ||
        t.closest('.theme-colors') ||
        t.closest('.treino-selector') ||
        t.closest('.modal-overlay') ||
        t.closest('.perfil-overlay') ||
        t.closest('.ficha-overlay') ||
        t.closest('.mu-overlay') ||
        t.closest('.news-overlay') ||
        t.closest('.missions-overlay') ||
        t.closest('.friend-qr-overlay') ||
        t.closest('.guild-overlay') ||
        t.closest('.msg-overlay') ||
        t.closest('.of-root') ||
        t.closest('.help-ov') ||
        t.closest('.bm-root') ||
        t.closest('.cal-ov') ||
        t.closest('.tr-overlay') ||
        t.closest('.qr-scanner') ||
        t.closest('.set-root') ||
        t.closest('.mdw') ||
        (t.closest('[draggable="true"]') && t.closest('#tab-montar')) ||
        t.tagName.toLowerCase() === 'input' ||
        t.tagName.toLowerCase() === 'textarea'
      )
        return;
      const touch = e.touches[0];
      startX = lastX = touch.clientX;
      startY = touch.clientY;
      lastT = performance.now();
      velocity = 0;
      dragging = true;
      dir = null;
    };

    const onMove = (e: TouchEvent) => {
      if (!dragging) return;
      const touch = e.touches[0];
      const diffX = touch.clientX - startX;
      const diffY = touch.clientY - startY;
      if (!dir && (Math.abs(diffX) > 10 || Math.abs(diffY) > 10)) {
        dir = Math.abs(diffX) > Math.abs(diffY) ? 'h' : 'v';
        // Eixo horizontal confirmado → o gesto ASSUME a fita (interrompe
        // qualquer spring em voo mantendo a posição atual)
        if (dir === 'h') holdSlide();
      }
      if (dir !== 'h') return;

      const now = performance.now();
      const dt = now - lastT;
      if (dt > 0) velocity = (touch.clientX - lastX) / (dt / 1000);
      lastX = touch.clientX;
      lastT = now;

      // Borracha nas bordas: sem seção vizinha → resistência (não segue 1:1)
      const idx = SECTIONS_ORDER.indexOf(activeSection);
      const base = slideBaseX(idx);
      const atEdge = (idx <= 0 && diffX > 0) || (idx >= SECTIONS_ORDER.length - 1 && diffX < 0);
      stripX.set(atEdge ? base + diffX * 0.22 : base + diffX);
    };

    const onEnd = (e: TouchEvent) => {
      if (!dragging) return;
      dragging = false;
      if (dir !== 'h') return;
      const diffX = e.changedTouches[0].clientX - startX;
      const threshold = window.innerWidth * 0.2;
      const flung = Math.abs(velocity) > 550;
      const passed = Math.abs(diffX) > threshold || Math.abs(diffX) > 150;
      // Fling decide pela velocidade; caso contrário, pela posição
      const goingNext = flung ? velocity < 0 : diffX < 0;
      const idx = SECTIONS_ORDER.indexOf(activeSection);
      const blocked = (goingNext && idx >= SECTIONS_ORDER.length - 1) || (!goingNext && idx <= 0);

      /* Velocidade do gesto acompanha a mola (avanço e retorno): sem isso o
         slide "reiniciava" ao soltar o dedo. */
      if ((passed || flung) && !blocked) {
        navigateSection(SECTIONS_ORDER[goingNext ? idx + 1 : idx - 1], velocity);
      } else {
        snapSlideHome(stripX, slideBaseX(idx), velocity); // volta pro lugar (spring)
      }
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
    };
  }, [activeSection, navigateSection, stripX]);

  const { isActive, startWorkout } = useWorkoutStore();

  /* startWorkoutFromDashboard (secao-dashboard.js L276-304): o TREINAR do
     Dashboard grava o treino escolhido em db.historico[today] (setTodayTreino),
     inicia o cronômetro (workout_start_time) e só então abre a Ficha — é daí
     que vêm o contador "Duração do Treino" e o botão ENCERRAR TREINO. */
  const handleOpenFicha = useCallback(
    async (sheetKey: SheetKey) => {
      const entryStore = useTodayEntryStore.getState();
      if (!entryStore.loaded) await useTodayEntryStore.getState().load();
      const loaded = useTodayEntryStore.getState();
      if (loaded.loaded && loaded.entry.sheetKey !== sheetKey) {
        /* db.js L440-451 `setTodayTreino`: troca a ficha e recalcula `concluido`
           (só segue true se a nova ficha já foi concluída hoje). */
        await loaded.update((e) => selectSheetEntry(e, sheetKey));
      }
      if (!useWorkoutStore.getState().isActive) startWorkout(sheetKey, `Treino ${sheetKey}`);
      // v4.19.0-music — contexto de treino (playlist do usuário ou faixa do site)
      window.dispatchEvent(new CustomEvent('academia:workout-started'));
      setIsFichaOverlayOpen(true);
    },
    [startWorkout]
  );

  /* initGlobalTimer (secao-ficha.js L1007-1028): iniciar = start + toast,
     sem fechar a Ficha e sem abrir outro modal */
  const handleStartWorkout = (sheetKey: SheetKey) => {
    startWorkout(sheetKey, `Treino ${sheetKey}`);
    // v4.19.0-music — contexto de treino (playlist do usuário ou faixa do site)
    window.dispatchEvent(new CustomEvent('academia:workout-started'));
    showToast('Treino iniciado! Foco total!', 'success');
  };

  /* btnStartWorkout com o timer rodando (secao-ficha.js L1022-1027):
     nunca encerra direto — pede confirmação via modalEncerrarTreino */
  const handleRequestEncerrar = () => setIsEncerrarOpen(true);

  /* btnFecharConclusao (app.js L272–292): fecha, volta ao Início e fecha a ficha */
  const handleConclusaoClose = () => {
    // v4.19.0-music — botão INCRÍVEL: para a faixa RESULT e volta o MAIN
    window.dispatchEvent(new CustomEvent('academia:workout-closed'));
    setIsConclusaoOpen(false);
    closeFichaAnimated();
    setActiveSection('dashboard');
  };

  /* closeFichaOverlay (ficha-overlay.js L99–102): com treino ativo → modalEncerrarTreino */
  const handleFecharFicha = () => {
    if (isActive) setIsEncerrarOpen(true);
    else closeFichaAnimated();
  };

  /* btnEncerrarConfirmar (app.js L295–335) + encerrarTreinoGlobal (L1093–1104) */
  const handleEncerrarConfirmar = async () => {
    const ws = useWorkoutStore.getState();
    const entryStore = useTodayEntryStore.getState();

    if (ws.startTime) {
      const sec = Math.floor((Date.now() - ws.startTime) / 1000);
      if (sec > 0) {
        await entryStore.update((e) => ({
          ...e,
          durationMin: Math.max(1, Math.round(sec / 60)),
        }));
      }
      ws.finishWorkout();
      showToast('Treino finalizado! Ótimo trabalho.', 'success');
    }

    const data = await loadLocalData();
    const entry = useTodayEntryStore.getState().entry;
    const treino = entry.sheetKey ?? getTodayTreino(data);
    /* v4.58.0 — slots vazios do deck ('' nas posições 1..8) não são exercícios. */
    const fichaIds = compactIds(data.sheets.find((s) => s.sheetKey === treino)?.exerciseIds);
    const vaiConcluir =
      fichaIds.length > 0 && fichaIds.every((id) => entry.checks.includes(id));

    setIsEncerrarOpen(false);
    closeFichaAnimated();
    if (vaiConcluir) setIsConclusaoOpen(true);
    else {
      // v4.19.0-music — encerrado sem conclusão → volta a música ambiente
      window.dispatchEvent(new CustomEvent('academia:workout-cancelled'));
      setActiveSection('dashboard');
    }
  };

  /* openModal/closeModal (secao-ficha.js L560–568): trava/destrava body */
  useEffect(() => {
    document.body.style.overflow =
      isEncerrarOpen || isConclusaoOpen || isShareOpen || isMaestriaUiOpen ? 'hidden' : '';
  }, [isEncerrarOpen, isConclusaoOpen, isShareOpen, isMaestriaUiOpen]);

  /* v4.19.0-music — áudio multi-contexto:
     • conclusão aberta → faixa RESULT.mp3;
     • overlay de Missões → faixa Revenger Phoenix (fechar → retoma anterior);
     • overlay de Músicas → estado para o MusicOverlay. */
  useEffect(() => {
    if (isConclusaoOpen) window.dispatchEvent(new CustomEvent('academia:workout-completed'));
  }, [isConclusaoOpen]);

  useEffect(() => {
    if (dashOverlay === 'missions') window.dispatchEvent(new CustomEvent('academia:missions-open'));
    else window.dispatchEvent(new CustomEvent('academia:missions-close'));
  }, [dashOverlay]);

  /* Overlay de Músicas e Playlists (interface estilo YouTube Music):
     estado declarado acima (cluster de isSearchOpen); aqui só os listeners. */
  const openMusic = useCallback(() => {
    setIsDrawerOpen(false);
    if (isPerfilOverlayOpen) {
      setIsPerfilClosing(false);
      setIsPerfilOverlayOpen(false);
    }
    setIsMusicOpen(true);
  }, [isPerfilOverlayOpen]);

  useEffect(() => {
    const onOpen = () => setIsMusicOpen(true);
    window.addEventListener('academia:open-music', onOpen);
    return () => window.removeEventListener('academia:open-music', onOpen);
  }, []);
  useEffect(() => {
    document.body.style.overflow = isMusicOpen ? 'hidden' : '';
  }, [isMusicOpen]);

  /* Trava o scroll do body enquanto o overlay fullscreen da Ficha está aberto
     (regra body.ficha-overlay-open de ficha-overlay.css, igual ao legado) */
  useEffect(() => {
    document.body.classList.toggle('ficha-overlay-open', isFichaOverlayOpen || fichaClosing);
    return () => document.body.classList.remove('ficha-overlay-open');
  }, [isFichaOverlayOpen, fichaClosing]);

  /* v4.38.13 — retomada do treino no boot: restaura o contexto de música do
     treino (playlist do usuário ou faixa de treino), igual ao clique em TREINAR
     (handleOpenFicha). Roda uma única vez; se já houver uma playlist/faixa
     tocando, o próprio motor decide (startWorkoutContext respeita a playlist
     ativa do usuário — audio-engine.ts). */
  const workoutResumedRef = useRef(false);
  useEffect(() => {
    if (workoutResumedRef.current || !isWorkoutInProgressToday()) return;
    workoutResumedRef.current = true;
    window.dispatchEvent(new CustomEvent('academia:workout-started'));
  }, []);

  /* Tema salvo + classes/aria do overlay do Perfil
      (perfil-overlay.js openPerfilOverlay L37–75 / closePerfilOverlay L78–114)
      v4.1.0: restaura preset OU hex personalizado (academia_theme='custom'). */
  useEffect(() => {
    applySavedTheme();
  }, []);

  /* ====== v4.9.0-sync: motor de sincronização multi-dispositivo ======
     Liga quando o bootstrap terminar ('academia:db-ready'); o timeout é o
     fallback para o caso de o evento já ter disparado antes do mount. O
     atraso de 1,2 s evita push de snapshot vazio durante o bootstrap. */
  useEffect(() => {
    let started = false;
    const start = () => {
      if (started || isTestMode) return;
      started = true;
      window.setTimeout(() => {
        if (!isEngineRunning()) startSyncEngine();
      }, 1200);
    };
    document.addEventListener('academia:db-ready', start);
    const fallback = window.setTimeout(start, 4000);
    return () => {
      document.removeEventListener('academia:db-ready', start);
      window.clearTimeout(fallback);
      stopSyncEngine();
    };
  }, [isTestMode]);

  useEffect(() => {
    document.body.classList.toggle('perfil-overlay-open', isPerfilOverlayOpen && !isPerfilClosing);
  }, [isPerfilOverlayOpen, isPerfilClosing]);

  /* v4.30.0: marca a tela cheia no <html> para o layout do Início abrir mais
     espaço vertical (shell.css — só em telas cheias; no modo normal nada muda). */
  useEffect(() => {
    document.documentElement.classList.toggle('app-fullscreen', isFullscreen);
  }, [isFullscreen]);

  const closePerfilOverlay = useCallback(() => {
    setIsPerfilClosing(true);
    // Foco volta ao elemento que originou a abertura (cartão de visitas)
    const focusTarget = perfilScrollRef.current?.ownerDocument.activeElement as HTMLElement | null;
    setTimeout(() => {
      setIsPerfilOverlayOpen(false);
      setIsPerfilClosing(false);
      // Sempre volta ao Dashboard após o fade-out (legado L105–111)
      setActiveSection('dashboard');
      focusTarget?.focus?.({ preventScroll: true });
    }, 240);
  }, []);

  /* ESC fecha o overlay do Perfil (perfil-overlay.js L125–130)
     v4.6.0-shell: cede à Busca Geral quando ela está aberta */
  useEffect(() => {
    if (!isPerfilOverlayOpen || isSearchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPerfilClosing) {
        e.preventDefault();
        closePerfilOverlay();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isPerfilOverlayOpen, isPerfilClosing, closePerfilOverlay, isSearchOpen]);

  /* ── Se ainda estiver carregando, mostrar tela de loading ── */
  if (bootstrapLoading) return <BootLoading />;

  /* ── Se houve erro no bootstrap, mostrar tela de erro ── */
  if (bootstrapError) {
    return (
      <div className="h-screen bg-[#0a0514] text-white relative overflow-x-hidden">
        <BootErrorBoundary>
          <div className="boot-overlay" role="alert">
            <div className="boot-title">Erro ao carregar o aplicativo</div>
            <div className="boot-msg">
              A interface encontrou um erro durante o carregamento. Tente novamente — se o
              problema persistir, recarregue a página.
            </div>
            <div className="boot-actions">
              <button type="button" className="boot-btn" onClick={() => window.location.reload()}>
                Tentar novamente
              </button>
            </div>
          </div>
        </BootErrorBoundary>
      </div>
    );
  }

  return (
      <div className="h-screen bg-[#0a0514] text-white relative overflow-x-hidden">
        {/* CR Dynamic Background System */}
        <div id="cr-dynamic-bg" className="cr-bg-container fixed inset-0 pointer-events-none z-0">
          <div className="cr-bg-layer" />
          <div className="cr-bg-particles">
            <div className="cr-particle cr-p1" />
            <div className="cr-particle cr-p2" />
            <div className="cr-particle cr-p3" />
            <div className="cr-particle cr-p4" />
            <div className="cr-particle cr-p5" />
          </div>
          <div className="cr-bg-overlay" />
        </div>

        <div className="relative z-10 flex flex-col h-full">
          {/* ====== SIDEBAR HUD DESKTOP (v4.6.0-shell) ======
              ≥ 1024px: 76px colapsada / 264px expandida (hover ou pin). */}
          <DesktopSidebar
            activeSection={activeSection}
            onSelectSection={navigateSection}
            onOpenProfile={() => setIsPerfilOverlayOpen(true)}
            onOpenSearch={() => setIsSearchOpen(true)}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
            onLockApp={() => useLockStore.getState().lock()}
            pinned={sidebarPinned}
            onTogglePin={toggleSidebarPin}
            onOpenMissions={() => openDashOverlay('missions')}
            onOpenSettings={openProfileSettings}
            onOpenMusic={openMusic}
          />

          {/* shell-body compensa a largura da Sidebar HUD no desktop
              (padding-left via shell.css) */}
          <div
            className={`shell-body flex-1 min-h-0 flex flex-col${
              sidebarPinned ? ' shell-body--pinned' : ''
            }`}
          >
          {/* Conteúdo Principal (Slide / Seção) — v4.0.13: altura definite
              (h-full → main flex → .section-viewport flex:1 min-h-0) para que
              .section-slide{height:100%} resolva como no legado
              (.treino-page display:flex + .section-viewport, 7-nav-icons.css
              L18–47) e o scroll aconteça DENTRO do slide.
              A classe `treino-page` é obrigatória: main.css declara
              `main{background-color:var(--background)}` (opaco #121212, que
              taparia o background dinâmico) e no legado a regra
              `html, body, .treino-page{background:transparent !important}`
              de bg-dinamico.css anula isso — sem a classe, o React ficava com
              o <main> opaco e o fundo de diamantes sumia atrás dele. */}
          <main className="treino-page flex-1 min-h-0 flex flex-col" ref={mainRef}>
            <div className="section-viewport">
            {/* .section-strip 1:1 com o legado (7-nav-icons.css L27–35):
                500vw com as 5 seções LADO A LADO desde o boot (v4.8.3.2 —
                o legado nunca remontava seções no swipe; a troca é só
                translateX). data-active marca a seção visível no DESKTOP
                (shell.css esconde os inativos; no mobile todos ficam na
                fita e o viewport recorta). v4.8.0: motion.div com MotionValue
                x (springs interrompíveis — a transition transform do CSS
                legado é anulada em shell.css). */}
            <motion.div className="section-strip" data-active={activeSection} style={{ x: stripX }}>
              {/* ORDEM DOS SLIDES = SECTIONS_ORDER (v4.83.0): Treinos, Início,
                  Social, Progresso, Loja — a mesma da BottomNav, para o swipe
                  abrir a seção vizinha correta. */}
              {/* .section-slide wrapper 1:1 com o legado (treino.html: cada
                  slide envolve .treino-container > .main-section) — ativa a
                  regra .section-slide .treino-container{padding-bottom:260px}
                  (7-nav-icons.css L56) e o scroll interno com scrollbar 10px. */}
              <div className="section-slide" data-section="treinos">
                <TreinosFeature />
              </div>

              {/* DashboardFeature monta o próprio .section-slide[data-section=dashboard] */}
              <DashboardFeature
                onOpenFicha={handleOpenFicha}
                onOpenPerfil={() => setIsSelfProfileOpen(true)}
                onOpenSettings={openProfileSettings}
                onOpenHelp={openProfileHelp}
                overlay={dashOverlay}
                onOverlayChange={setDashOverlay}
                onNavigate={navigateSection}
              />

              {/* Aba SOCIAL — placeholder de Ligas.html (v4.0.14-social).
                  SocialFeature monta seu próprio .treino-container.soc-root
                  + modais; o scroll acontece dentro do .section-slide. */}
              <div className="section-slide" data-section="social">
                <SocialFeature />
              </div>

              {/* Progresso depois de Social (ordem da BottomNav): deslizar à
                  direita em Social abre Progresso, como o usuário espera. */}
              <div className="section-slide" data-section="progresso">
                <ProgressoFeature />
              </div>

              {/* Placeholder .section-coming-soon — estrutura 1:1 com
                  treino.html L197-207 (LOJA) */}
              <div className="section-slide" data-section="loja">
                <div className="treino-container">
                  <div id="section-loja" className="main-section" role="tabpanel">
                    <div className="section-coming-soon">
                      <div className="cs-icon">🛒</div>
                      <h2 className="cs-title">LOJA</h2>
                      <p className="cs-sub">
                        Em breve! Itens, skins e upgrades exclusivos para sua jornada.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
            </div>
          </main>
          </div>

          {/* ====== PERFIL OVERLAY ======
              Estrutura 1:1 com treino.html L265–281 + perfil-overlay.css.
              O conteúdo (perfil.html) fica em ProfileFeature. */}
          <div
            id="perfil-overlay"
            className={`perfil-overlay ${isPerfilClosing ? 'is-closing' : ''}`}
            aria-hidden={!isPerfilOverlayOpen || isPerfilClosing}
            role="dialog"
            aria-modal="true"
            aria-label="Perfil do usuário"
            style={{ display: isPerfilOverlayOpen ? 'flex' : 'none' }}
          >
            <header className="perfil-overlay__header">
              <div className="perfil-overlay__title">
                <span className="perfil-overlay__title-main">Meu Perfil</span>
                <span className="perfil-overlay__title-sub">Personalize sua jornada</span>
              </div>
              <button
                className="perfil-overlay-close"
                id="perfilOverlayClose"
                type="button"
                aria-label="Fechar perfil e voltar para o Início"
                onClick={closePerfilOverlay}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </header>
            <div className="perfil-overlay__scroll" id="perfilOverlayScroll" ref={perfilScrollRef}>
              <ProfileFeature />
            </div>
          </div>

          {/* ====== PERFIL DO JOGADOR (v4.56.14) ======
              Aberto pelo banner do Início: modal estilo Clash Royale com os
              números reais do jogador local (o hub de perfil/settings segue
              acessível pela barra lateral). */}
          {isSelfProfileOpen && (
            <SelfPlayerProfileModal onClose={() => setIsSelfProfileOpen(false)} />
          )}

          {/* ====== FICHA OVERLAY ======
              Estrutura 1:1 com o legado (ficha-overlay.css):
              container .ficha-overlay (position:fixed, z-index:600, display:none
              no CSS → aberto via style display:flex), botão X .ficha-overlay-close
              como IRMÃO do scroller (não rola junto) e wrapper rolável
              .ficha-overlay__scroll. */}
          <div
            className={`ficha-overlay${fichaClosing ? ' is-closing' : ''}`}
            style={{ display: isFichaOverlayOpen || fichaClosing ? 'flex' : 'none' }}
            aria-hidden={!isFichaOverlayOpen && !fichaClosing}
          >
            <button
              className="ficha-overlay-close"
              id="btnFecharFicha"
              aria-label="Fechar ficha"
              onClick={handleFecharFicha}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
            <div className="ficha-overlay__scroll" id="fichaOverlayScroll">
              <FichaFeature
                open={isFichaOverlayOpen}
                onStartWorkout={handleStartWorkout}
                onRequestEncerrar={handleRequestEncerrar}
                onWorkoutCompleted={() => setIsConclusaoOpen(true)}
              />
            </div>
            {/* v4.21.0-music — faixa tocando no rodapé do treino (prev/play/next) */}
            <WorkoutNowPlayingBar />
          </div>

          {/* Modal de Treino Ativo removido do fluxo: no legado o treino em
              andamento é conduzido pela Ficha (btnStartWorkout → ENCERRAR TREINO
              → modalEncerrarTreino). O arquivo ActiveWorkoutModal.tsx permanece
              no projeto como scaffold não montado. */}

          {/* Modal: Conclusão de Treino (modais.html L1–37 + showConclusao L421–495) */}
          <ConclusaoModal open={isConclusaoOpen} onClose={handleConclusaoClose} />

          {/* Modal: Encerrar Treino (modais.html L364–374) */}
          {encerrarPresence.mounted && (
          <div
            className={`modal-overlay${encerrarPresence.closing ? ' is-closing' : ''}`}
            id="modalEncerrarTreino"
            role="dialog"
            aria-modal="true"
            aria-hidden={encerrarPresence.closing || undefined}
          >
            <div className="modal-confirm">
              {/* v4.56.18 — o antigo emoji ⏹ (laranja/branco do sistema) virou
                  um SVG: a parte colorida usa a cor escolhida pelo usuário
                  (`--primary`) e o miolo permanece branco. */}
              <div className="confirm-icon" aria-hidden="true">
                <svg viewBox="0 0 48 48" width="48" height="48" role="presentation">
                  <rect x="3" y="3" width="42" height="42" rx="11" fill="var(--primary)" />
                  <rect x="16" y="16" width="16" height="16" rx="2.5" fill="#fff" />
                </svg>
              </div>
              <h3>Sair da Ficha?</h3>
              <p>
                O cronômetro será parado e você voltará para a tela Início. As séries
                marcadas serão mantidas para sua referência.
              </p>
              <div className="confirm-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  id="btnEncerrarCancelar"
                  onClick={() => setIsEncerrarOpen(false)}
                >
                  CONTINUAR TREINO
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  id="btnEncerrarConfirmar"
                  onClick={() => void handleEncerrarConfirmar()}
                >
                  SIM, ENCERRAR
                </button>
              </div>
            </div>
          </div>
          )}

          {/* Modal: Share Card (modais.html L465–576) — acima dos demais */}
          <ShareModal />

          {/* Modais: Coleção + Maestria individual (modais.html L791–911) */}
          <ColecaoModals />

          {/* ====== BARRA DE NAVEGAÇÃO INFERIOR ====== */}
          <BottomNav
            activeSection={activeSection}
            onSelectSection={navigateSection}
            onOpenMenu={() => setIsDrawerOpen(true)}
          />

          {/* ====== DRAWER LATERAL MOBILE (v4.8.3-navbars) ======
              Aberta pelo item Menu (1º da barra inferior). */}
          <MobileDrawer
            open={isDrawerOpen}
            onClose={() => setIsDrawerOpen(false)}
            activeSection={activeSection}
            onSelectSection={(sec) => {
              setIsDrawerOpen(false);
              navigateSection(sec);
            }}
            onOpenSearch={() => {
              setIsDrawerOpen(false);
              setIsSearchOpen(true);
            }}
            onOpenProfile={() => {
              setIsDrawerOpen(false);
              setIsPerfilClosing(false);
              setIsPerfilOverlayOpen(true);
            }}
            onOpenNews={() => openDashOverlay('news')}
            onOpenMissions={() => openDashOverlay('missions')}
            onOpenSettings={openProfileSettings}
            onOpenMusic={openMusic}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => {
              setIsDrawerOpen(false);
              toggleFullscreen();
            }}
          />

          {/* ====== BUSCA GERAL UNIFICADA (v4.6.0-shell) ======
              Ctrl/Cmd+K ou botões de busca; ESC fecha; ↑/↓/Enter navegam.
              Montada apenas quando aberta (estado limpo a cada abertura). */}
          {isSearchOpen && (
            <GlobalSearchOverlay
              open={isSearchOpen}
              onClose={() => setIsSearchOpen(false)}
              onPick={handleSearchPick}
            />
          )}

          {/* ====== TELA DE LOGIN STANDALONE + TOAST DE SYNC (v4.15.0-auth) ======
              AuthModal renderiza a AuthScreen full-screen (z-index 1150,
              abaixo do LockScreen 1200). */}
          <AuthModal />
          <ExitConfirmDialog
            open={exitConfirmOpen}
            onCancel={() => {
              setExitConfirmOpen(false);
              /* O "voltar" já consumiu a guarda: `forward()` a recoloca, então
                 o próximo voltar volta a pedir confirmação. */
              restoringGuard.current = true;
              window.history.forward();
              window.setTimeout(() => {
                restoringGuard.current = false;
              }, 400);
            }}
            onConfirm={() => {
              allowExit.current = true;
              setExitConfirmOpen(false);
              /* PWA instalada: fecha a janela do app quando o navegador
                 permite. Aba comum: estamos na entrada-base, então um
                 "voltar" leva de fato à página anterior (sai do site). */
              try {
                window.close();
              } catch {
                /* navegador não permite fechar a aba */
              }
              window.setTimeout(() => {
                if (!document.hidden) window.history.back();
              }, 160);
            }}
          />
          <OnboardingGate />
          <PairingGate />
          <NotificationScheduler />
          <PushSync />
          <RealEventsFeed />
          <StreakInviteWatcher />
          <RemoteSyncToast />
           <OfflineSyncBanner />

          {/* ====== INTERFACE DE MÚSICAS E PLAYLISTS (v4.19.0-music) ======
              Aberta pelo card de Configurações ('academia:open-music'). */}
          <MusicOverlay open={isMusicOpen} onClose={() => setIsMusicOpen(false)} />

          {/* ====== AJUDA E TUTORIAIS (v4.74.0) ======
              Interface própria, aberta pelo menu do Início, pelo Perfil e
              pelo evento 'academia:open-help'. */}
          <HelpOverlay open={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

          {/* ====== MINIPLAYER FLUTUANTE (v4.20.0-music) ======
              Global: arrastável/redimensionável, com retroceder/avançar —
              especialmente útil durante o treino (z-index 660, abaixo do
              MusicOverlay 700 e do LockScreen 1200). */}
          <FloatingMiniPlayer />

          {/* ====== TELA DE BLOQUEIO (v4.6.0-shell) ======
              z-index 1200 — acima de todos os overlays/modais. */}
          <LockScreen />
          <RestTimerWidget />
        </div>

        {/* Container de toasts (treino.html L1326 — herda animações do CSS legado) */}
        <div className="toast-container" id="toastContainer" />
      </div>
  );
}

/**
 * PairingGate — link de login por QR (`/#qr=CODIGO`) aberto num aparelho já
 * conectado: pergunta se autoriza a sessão para o outro dispositivo.
 * Sem sessão, o link é ignorado (o AuthScreen cuida do login normal).
 */
/**
 * NotificationScheduler — liga o agendador de avisos (motivacional diário,
 * lembrete de treino e fim de liga) enquanto o app está aberto.
 */
function NotificationScheduler() {
  useEffect(() => startNotificationScheduler(), []);
  return null;
}

/**
 * PushSync — mantém a assinatura de push do servidor alinhada com o aparelho
 * e com as preferências (horário do lembrete, fuso, o que receber).
 */
function PushSync() {
  useEffect(() => startPushSync(), []);
  return null;
}

function PairingGate() {
  const { user } = useAuth();
  /* Só monta (e lê a URL) quando há sessão: o estado nasce no primeiro render
     do aparelho conectado, sem setState dentro de efeito. */
  return user ? <PairingGateInner /> : null;
}

function PairingGateInner() {
  const [code, setCode] = useState<string | null>(() => readPairingCodeFromUrl());

  /* Tira o código do histórico assim que a tela abre (o state já o guardou). */
  useEffect(() => {
    if (code) clearPairingCodeFromUrl();
  }, [code]);

  if (!code) return null;
  return (
    <PairingAuthorizeDialog
      open
      initialCode={code}
      onClose={() => setCode(null)}
    />
  );
}

function OnboardingGate() {
  const { user, isTestMode } = useAuth();
  const { state, loading } = useProfileState();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!isTestMode && user && !loading && (!state || !state.customization?.onboarded)) {
      setOpen(true);
    } else {
      setOpen(false);
    }
  }, [user, loading, state, isTestMode]);
  if (!user || loading || isTestMode) return null;
  return <OnboardingScreen open={open} onComplete={() => setOpen(false)} />;
}

export default App;

