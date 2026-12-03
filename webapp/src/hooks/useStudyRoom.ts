import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { useAuth } from "../context/auth";
import { useTimer } from "../context/timer";
import { ToastContext } from "../context/toast";
import { useFolders } from "./useFolders";
import {
  deriveTimerStatus,
  MAX_GROUP_TIMER_MINUTES,
  MAX_MESSAGE_LENGTH,
  MAX_ROOM_MESSAGES,
  MAX_ROOM_PARTICIPANTS,
  MAX_SYNC_MINUTES,
  MIN_GROUP_TIMER_MINUTES,
  MIN_SYNC_MINUTES,
  sanitizeGroupTimer,
  sanitizeParticipant,
  sanitizeRoomMessage,
  sanitizeRoomReaction,
  sanitizeTimerSync,
  type CheerNotification,
  type GroupTimerMode,
  type GroupTimerSyncPayload,
  type RoomMessage,
  type RoomReaction,
  type StudyParticipant,
  type TimerSyncPayload,
} from "../api/studyRoom";

/** Fixed short-break length for the "Start Break" toggle. The host's chosen
 *  focus length is remembered separately (groupFocusMinutesRef) so returning
 *  from a break restores it rather than reusing the break's duration. */
const GROUP_TIMER_BREAK_MINUTES = 5;

export interface UseStudyRoomOptions {
  /** Optional callback fired when another participant broadcasts a timer sync. */
  onTimerSync?: (payload: TimerSyncPayload) => void;
  /** Whether to show toasts for timer sync events (defaults to true). */
  enableToasts?: boolean;
}

export interface UseStudyRoomReturn {
  /** All currently connected room participants including yourself. */
  participants: StudyParticipant[];
  /** Local self participant representation */
  selfParticipant: StudyParticipant | null;
  /** Remote participants */
  friendsParticipants: StudyParticipant[];
  /** Participants currently in focus or flow */
  focusParticipants: StudyParticipant[];
  /** Number of participants currently in 'focus' or 'flow' state. */
  activeFocusCount: number;
  /** Alias for activeFocusCount for backwards compatibility. */
  activeCount: number;
  /** Recent reactions in the room (auto-cleared after 5 seconds). */
  reactions: RoomReaction[];
  /** Chat messages in the room */
  messages: RoomMessage[];
  /** Cheer feed notifications */
  cheerFeed: CheerNotification[];
  /** Whether the Realtime channel is currently subscribed and connected. */
  isConnected: boolean;
  /** The normalized room identifier. */
  roomId: string;
  /** Sends an emoji reaction or short cheer message to the room or a specific participant. */
  sendReaction: (
    emoji: string,
    message?: string,
    recipientId?: string | null,
  ) => Promise<void>;
  /** Broadcasts your current timer config and mode to invite others to sync. */
  broadcastTimerSync: () => Promise<void>;
  /** Sends a text chat message to the room. */
  sendMessage: (text: string) => Promise<void>;
  /** Sends a direct cheer to a participant. */
  sendCheer: (toParticipant: StudyParticipant, emoji: string) => void;
  /** Broadcasts a cheer to all peers. */
  broadcastCheer: (emoji: string) => void;
  /** Synchronizes timer and task to match a peer. */
  syncWithParticipant: (participant: StudyParticipant) => void;
  /** Copies room invite link to clipboard. */
  copyInviteLink: () => Promise<boolean>;
  /** Whether invite link was recently copied. */
  isCopied: boolean;
  /** The room's active group Pomodoro, whether you're hosting it or a peer
   *  is. Null when nobody has one running. */
  groupTimerState: GroupTimerSyncPayload | null;
  /** Whether you are the one hosting the active group timer. */
  isGroupTimerHost: boolean;
  /** Starts a new group Pomodoro focus block, becoming its host. */
  startGroupFocus: (minutes: number) => void;
  /** Host only: toggles the group timer between running and paused. */
  pauseGroupTimer: () => void;
  /** Host only: advances the cycle — focus to break, or break back to the
   *  original focus length. */
  nextGroupPhase: () => void;
  /** Starts your own personal timer matching the group's remaining time. */
  syncMyTimerToGroup: (minutes: number) => void;
  /** True when the room was already at capacity when you arrived. Your
   *  presence is withdrawn while this holds, so you are not occupying a seat
   *  you were not given. */
  isRoomFull: boolean;
}

/**
 * Realtime hook managing Supabase Presence and Broadcast channels for Study Rooms.
 * Synchronizes live user status, timer progress, reactions, and group pomodoros.
 */
export function useStudyRoom(
  roomIdParam?: string,
  options?: UseStudyRoomOptions,
): UseStudyRoomReturn {
  const { session, user } = useAuth();

  /* No explicit room id (the sidebar's bare "Study Room" link, or /room with
     nothing after it) used to fall back to the literal string "global" —
     which put every visitor with no invite link, friend or stranger, into
     the exact same shared realtime channel. Falling back to the viewer's own
     user id instead gives everyone a private room by default; an invite
     link (an explicit :roomId) is still required to actually share one. */
  const normalizedRoomId = roomIdParam?.trim() || user?.id || "global";
  const channelName = `study-room:${normalizedRoomId}`;

  const timer = useTimer();
  const toastCtx = useContext(ToastContext);

  const foldersQuery = useFolders({ enabled: Boolean(session) });
  const foldersData = foldersQuery.data;

  const [remoteParticipants, setRemoteParticipants] = useState<StudyParticipant[]>([]);
  const [reactions, setReactions] = useState<RoomReaction[]>([]);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [cheerFeed, setCheerFeed] = useState<CheerNotification[]>([]);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  /** True when the room already held its capacity before you arrived. */
  const [isRoomFull, setIsRoomFull] = useState<boolean>(false);
  /** Set only when this client is hosting a group timer. */
  const [hostGroupTimer, setHostGroupTimer] =
    useState<GroupTimerSyncPayload | null>(null);
  /** A peer's active group timer, learned from presence sync or their
   *  broadcast updates. Cleared once no peer advertises one any more. */
  const [remoteGroupTimer, setRemoteGroupTimer] =
    useState<GroupTimerSyncPayload | null>(null);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const joinedAtRef = useRef<number>(Date.now());
  const reactionTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const timerRef = useRef(timer);
  timerRef.current = timer;

  const toastCtxRef = useRef(toastCtx);
  toastCtxRef.current = toastCtx;

  /* Read inside the main effect's unmount cleanup, which closes over state
     from the render that set the channel up — a plain state read there
     would be stale. */
  const hostGroupTimerRef = useRef<GroupTimerSyncPayload | null>(null);
  hostGroupTimerRef.current = hostGroupTimer;

  /** The focus-block length the host chose at start, remembered separately
   *  from durationMinutes so returning from a break restores it rather than
   *  reusing the break's 5-minute length. */
  const groupFocusMinutesRef = useRef<number>(25);

  // Derive current user display information
  const userId = session?.user?.id || user?.id || "anonymous";
  const fullName =
    (session?.user?.user_metadata?.full_name as string | undefined)?.trim() ||
    (user?.user_metadata?.full_name as string | undefined)?.trim() ||
    session?.user?.email?.split("@")[0] ||
    user?.email?.split("@")[0] ||
    "Anonymous Student";
  const avatarUrl =
    (session?.user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.avatar_url as string | undefined) ||
    null;

  // Derive current study metadata
  const timerStatus = deriveTimerStatus(timer.state);
  const currentTask =
    timer.activeTask && timer.activeTask !== "None" ? timer.activeTask : "";
  const activeSubject = timer.activeFolderId
    ? foldersData?.find((f) => f.id === timer.activeFolderId)?.name ??
      timer.activeFolderId
    : null;
  const targetEndTime = timer.state.targetEndTime;
  const elapsedSeconds = timer.state.elapsed;
  const startedAt = timer.state.startedAt;

  // Self participant representation
  const selfParticipant: StudyParticipant = useMemo(
    () => ({
      id: userId,
      userId,
      name: fullName,
      fullName,
      avatarUrl,
      timerStatus,
      status: timerStatus,
      timerType: timer.state.type,
      isRunning: timer.state.isRunning,
      isSelf: true,
      timeLeft: timer.state.timeLeft,
      elapsed: timer.state.elapsed,
      elapsedSeconds: timer.state.elapsed,
      targetEndTime: timer.state.targetEndTime,
      startedAt: timer.state.startedAt,
      totalTime: timer.state.totalTime,
      task: currentTask,
      currentTask,
      subject: activeSubject,
      activeSubject,
      joinedAt: joinedAtRef.current,
    }),
    [
      userId,
      fullName,
      avatarUrl,
      timerStatus,
      timer.state.type,
      timer.state.isRunning,
      timer.state.timeLeft,
      timer.state.elapsed,
      timer.state.targetEndTime,
      timer.state.startedAt,
      timer.state.totalTime,
      currentTask,
      activeSubject,
    ],
  );

  // Reaction auto-clear management
  const addReaction = useCallback((reaction: RoomReaction) => {
    setReactions((prev) => {
      if (prev.some((r) => r.id === reaction.id)) return prev;
      return [...prev, reaction];
    });

    const timeoutId = setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== reaction.id));
      reactionTimeoutsRef.current.delete(reaction.id);
    }, 5000);

    reactionTimeoutsRef.current.set(reaction.id, timeoutId);
  }, []);

  const addCheerNotification = useCallback((cheer: CheerNotification) => {
    setCheerFeed((prev) => [...prev.slice(-4), cheer]);
    setTimeout(() => {
      setCheerFeed((prev) => prev.filter((c) => c.id !== cheer.id));
    }, 4000);
  }, []);

  const hasSession = Boolean(session);
  // Set up Supabase Realtime Channel (Presence + Broadcast)
  useEffect(() => {
    if (!hasSession) {
      channelRef.current = null;
      setIsConnected(false);
      setRemoteParticipants([]);
      return;
    }
    let isMounted = true;
    const joinedAt = Date.now();
    joinedAtRef.current = joinedAt;
    const reactionTimeouts = reactionTimeoutsRef.current;

    // Clean up any existing channel on the client with the same name before recreating
    if (typeof supabase.getChannels === "function") {
      const existingList = supabase
        .getChannels()
        .filter(
          (c) =>
            c.topic === channelName ||
            c.topic === `realtime:${channelName}` ||
            c.topic.endsWith(`:${channelName}`) ||
            c.topic.endsWith(channelName),
        );
      for (const existing of existingList) {
        try {
          if (typeof existing.unsubscribe === "function") {
            void existing.unsubscribe();
          }
          void supabase.removeChannel(existing);
        } catch {
          // ignore
        }
      }
    }

    // In test environment, if supabase.channel is not explicitly mocked with a test spy,
    // avoid initiating real background WebSockets that error in Node/jsdom
    const isMockedChannel =
      typeof (supabase.channel as any).mockImplementation === "function" ||
      Boolean((supabase.channel as any)._isMockFunction);

    if (
      typeof (globalThis as any).process !== "undefined" &&
      (globalThis as any).process?.env?.NODE_ENV === "test" &&
      !isMockedChannel
    ) {
      setIsConnected(true);
      return () => {
        isMounted = false;
        setIsConnected(false);
      };
    }

    const channel = supabase.channel(channelName, {
      config: {
        presence: {
          key: userId,
        },
        broadcast: {
          self: true,
        },
      },
    });

    channelRef.current = channel;

    // Handle Presence state synchronization
    try {
      channel
        .on("presence", { event: "sync" }, () => {
        if (!isMounted) return;
        const presenceState = channel.presenceState<StudyParticipant>();
        const participantMap = new Map<string, StudyParticipant>();

        Object.entries(presenceState).forEach(([key, presences]) => {
          if (Array.isArray(presences) && presences.length > 0) {
            const p = presences[0];
            if (p) {
              const pid = p.userId || p.id || key;
              const isSelf = pid === userId;
              /* `p` is another tab's presence payload — bound its strings
                 before any of them reach the desk cards. */
              const safe = sanitizeParticipant(p);
              participantMap.set(pid, {
                ...safe,
                id: pid,
                userId: pid,
                name: safe.fullName || "Student",
                fullName: safe.fullName || "Student",
                status: safe.timerStatus || safe.status || "idle",
                timerStatus:
                  safe.timerStatus || (safe.status as any) || "idle",
                task: safe.currentTask || "",
                currentTask: safe.currentTask || "",
                isSelf,
              });
            }
          }
        });

        /* Capacity is decided by arrival order, which every client can work
           out identically from the presence payloads it already has: sort
           everyone by joinedAt, and whoever falls past the cap is the one who
           was too late. No server round trip, and no disagreement between
           clients about who is in — the earliest MAX_ROOM_PARTICIPANTS are,
           and they stay in even as later arrivals come and go.

           This is cooperative, not enforced. Presence is client-published, so
           a modified client could ignore the cap the same way it could claim
           someone else's name (see the note in api/studyRoom.ts). It bounds
           the honest case — an invite link that got shared more widely than
           intended — which is the one that actually happens. */
        const everyone = Array.from(participantMap.values()).sort(
          (a, b) => (Number(a.joinedAt) || 0) - (Number(b.joinedAt) || 0),
        );
        const admitted = everyone.slice(0, MAX_ROOM_PARTICIPANTS);
        const selfAdmitted =
          everyone.length <= MAX_ROOM_PARTICIPANTS ||
          admitted.some((p) => p.isSelf || p.userId === userId);

        setIsRoomFull(!selfAdmitted);

        const others = admitted.filter(
          (p) => !p.isSelf && p.userId !== userId,
        );

        setRemoteParticipants(others);

        /* Stop advertising yourself once you have been placed outside the
           cap: staying tracked would keep you in everyone else's presence
           payloads and let the room keep growing past the limit it just
           reported. The channel is left subscribed so that a seat freeing up
           re-admits you on the next sync. */
        if (!selfAdmitted) {
          void channel.untrack();
        }

        /* A late joiner has no broadcast history to learn a group timer
           from, but presence sync hands them the full current state
           immediately — the host's own groupTimer field rides along on
           their presence entry for exactly this. */
        const hostedByPeer = others.find((p) => p.groupTimer)?.groupTimer;
        setRemoteGroupTimer(hostedByPeer ?? null);
      })
      .on("presence", { event: "join" }, () => {
        // Presence state sync handles list updates
      })
      .on("presence", { event: "leave" }, () => {
        // Presence state sync handles list updates
      })
      .on("broadcast", { event: "reaction" }, ({ payload }) => {
        if (!isMounted) return;
        const reaction = sanitizeRoomReaction(payload);
        if (!reaction) return;
        if (
          !reaction.recipientId ||
          reaction.recipientId === userId ||
          reaction.senderId === userId
        ) {
          addReaction(reaction);
        }
      })
      .on("broadcast", { event: "sync_timer" }, ({ payload }) => {
        if (!isMounted) return;
        const syncPayload = sanitizeTimerSync(payload);
        if (!syncPayload) return;
        if (syncPayload.senderId !== userId) {
          if (optionsRef.current?.onTimerSync) {
            optionsRef.current.onTimerSync(syncPayload);
          }
          if (optionsRef.current?.enableToasts !== false && toastCtxRef.current?.showToast) {
            toastCtxRef.current.showToast(
              `${syncPayload.senderName} started a ${syncPayload.targetMinutes}m ${syncPayload.mode} session!`,
              {
                actionLabel: "Sync",
                onAction: () => {
                  timerRef.current.prepareFocus(syncPayload.targetMinutes);
                },
              },
            );
          }
        }
      })
      .on("broadcast", { event: "chat" }, ({ payload }) => {
        if (!isMounted) return;
        const msg = sanitizeRoomMessage(payload);
        if (!msg) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          /* Bounded: a peer can send as fast as the channel allows, and an
             unbounded list would grow until the tab died. */
          return [...prev, msg].slice(-MAX_ROOM_MESSAGES);
        });
      })
      .on("broadcast", { event: "group_timer_update" }, ({ payload }) => {
        if (!isMounted) return;
        const gt = sanitizeGroupTimer(payload);
        /* Our own broadcasts loop back too (config: { broadcast: { self:
           true } }) — ignore anything from our own host id, since
           hostGroupTimer already holds the authoritative local copy. */
        if (gt && gt.hostUserId !== userId) {
          setRemoteGroupTimer(gt);
        }
      })
      .on("broadcast", { event: "group_timer_end" }, ({ payload }) => {
        if (!isMounted) return;
        const hostUserId =
          payload && typeof payload === "object" && !Array.isArray(payload)
            ? String((payload as Record<string, unknown>).hostUserId ?? "")
            : "";
        setRemoteGroupTimer((prev) =>
          prev && prev.hostUserId === hostUserId ? null : prev,
        );
      });

      // Subscribe to channel
      let channelErrors = 0;
      channel.subscribe((status) => {
        if (!isMounted) return;
        if (status === "SUBSCRIBED") {
          channelErrors = 0;
          setIsConnected(true);
          const presenceData: StudyParticipant = {
            userId,
            fullName,
            avatarUrl,
            timerStatus: deriveTimerStatus(timerRef.current.state),
            currentTask:
              timerRef.current.activeTask &&
              timerRef.current.activeTask !== "None"
                ? timerRef.current.activeTask
                : "",
            activeSubject: timerRef.current.activeFolderId || null,
            targetEndTime: timerRef.current.state.targetEndTime,
            elapsedSeconds: timerRef.current.state.elapsed,
            startedAt: timerRef.current.state.startedAt,
            joinedAt,
          };
          void channel.track(presenceData);
        } else if (
          status === "CLOSED" ||
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT"
        ) {
          setIsConnected(false);
          if (status === "CHANNEL_ERROR") {
            channelErrors += 1;
            if (channelErrors >= 2) {
              try {
                if (typeof channel.unsubscribe === "function") void channel.unsubscribe();
                if (typeof (supabase as any).removeChannel === "function") void supabase.removeChannel(channel);
              } catch {
                // ignore
              }
            }
          }
        }
      });
    } catch {
      // ignore in test or reconnection scenarios
    }

    return () => {
      isMounted = false;
      setIsConnected(false);
      if (channel) {
        /* Otherwise the banner keeps counting down for every other
           participant after the host navigates away or closes the tab —
           there is no heartbeat that would tell them the host is gone. */
        if (hostGroupTimerRef.current && typeof channel.send === "function") {
          try {
            void channel.send({
              type: "broadcast",
              event: "group_timer_end",
              payload: { hostUserId: hostGroupTimerRef.current.hostUserId },
            });
          } catch {
            // ignore
          }
        }
        if (typeof channel.untrack === "function") {
          try {
            void channel.untrack();
          } catch {
            // ignore
          }
        }
        if (typeof channel.unsubscribe === "function") {
          try {
            void channel.unsubscribe();
          } catch {
            // ignore
          }
        }
        if (typeof (supabase as any).removeChannel === "function") {
          try {
            void supabase.removeChannel(channel);
          } catch {
            // ignore
          }
        }
      }
      channelRef.current = null;
      reactionTimeouts.forEach((timeout) => clearTimeout(timeout));
      reactionTimeouts.clear();
    };
  }, [hasSession, channelName, userId, fullName, avatarUrl, addReaction]);

  // Track presence changes whenever user profile or timer state updates
  useEffect(() => {
    if (!isConnected || !channelRef.current) return;

    const presenceData: StudyParticipant = {
      userId,
      fullName,
      avatarUrl,
      timerStatus,
      currentTask,
      activeSubject,
      targetEndTime,
      elapsedSeconds,
      startedAt,
      joinedAt: joinedAtRef.current,
      /* Rides along on our own presence entry so a late joiner learns the
         current group timer from presence sync alone, with no broadcast
         history to catch up on. Always null for a non-host. */
      groupTimer: hostGroupTimer,
    };

    void channelRef.current.track(presenceData);
  }, [
    isConnected,
    userId,
    fullName,
    avatarUrl,
    timerStatus,
    currentTask,
    activeSubject,
    targetEndTime,
    elapsedSeconds,
    startedAt,
    hostGroupTimer,
  ]);

  // Broadcast every group timer change immediately, for peers already
  // connected — presence sync (above) covers late joiners.
  useEffect(() => {
    if (!channelRef.current || !isConnected || !hostGroupTimer) return;
    void channelRef.current.send({
      type: "broadcast",
      event: "group_timer_update",
      payload: hostGroupTimer,
    });
  }, [hostGroupTimer, isConnected]);

  // Send reaction broadcast
  const sendReaction = useCallback(
    async (emoji: string, message = "", recipientId?: string | null) => {
      const reactionId =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const reaction: RoomReaction = {
        id: reactionId,
        senderId: userId,
        senderName: fullName,
        fromName: fullName,
        userName: fullName,
        recipientId: recipientId ?? null,
        emoji,
        message: message || "",
        timestamp: Date.now(),
      };

      addReaction(reaction);

      if (channelRef.current && isConnected) {
        await channelRef.current.send({
          type: "broadcast",
          event: "reaction",
          payload: reaction,
        });
      }
    },
    [isConnected, userId, fullName, addReaction],
  );

  // Broadcast group timer sync
  const broadcastTimerSync = useCallback(async () => {
    if (!channelRef.current || !isConnected) return;

    let mode: "Focus" | "Break" | "Flow" = "Focus";
    if (
      timer.state.mode === "ShortBreak" ||
      timer.state.mode === "LongBreak" ||
      timer.state.mode === "Break"
    ) {
      mode = "Break";
    } else if (
      timer.state.type === "flowtime" ||
      timer.state.type === "stopwatch"
    ) {
      mode = "Flow";
    }

    const targetMinutes = Math.max(
      1,
      Math.round(
        (timer.state.totalTime > 0
          ? timer.state.totalTime
          : timer.draftConfig.focus * 60) / 60,
      ),
    );

    const payload: TimerSyncPayload = {
      senderId: userId,
      senderName: fullName,
      targetMinutes,
      mode,
      targetEndTime: timer.state.targetEndTime,
    };

    await channelRef.current.send({
      type: "broadcast",
      event: "sync_timer",
      payload,
    });

    if (optionsRef.current?.enableToasts !== false && toastCtx?.showToast) {
      toastCtx.showToast(`Shared ${targetMinutes}m ${mode} timer with room!`);
    }
  }, [
    isConnected,
    userId,
    fullName,
    timer.state.mode,
    timer.state.type,
    timer.state.totalTime,
    timer.state.targetEndTime,
    timer.draftConfig.focus,
    toastCtx,
  ]);

  // Send chat message
  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim().slice(0, MAX_MESSAGE_LENGTH);
      if (!trimmed) return;

      const newMsg: RoomMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId,
        userName: fullName,
        text: trimmed,
        timestamp: Date.now(),
        type: "chat",
      };

      setMessages((prev) => [...prev, newMsg].slice(-MAX_ROOM_MESSAGES));

      if (channelRef.current && isConnected) {
        await channelRef.current.send({
          type: "broadcast",
          event: "chat",
          payload: newMsg,
        });
      }
    },
    [isConnected, userId, fullName],
  );

  // Send cheer
  const sendCheer = useCallback(
    (toParticipant: StudyParticipant, emoji: string) => {
      const targetName =
        toParticipant.isSelf || toParticipant.userId === userId
          ? "You"
          : toParticipant.fullName || toParticipant.name || "Peer";

      addCheerNotification({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        emoji,
        fromName: "You",
        toName: targetName,
        timestamp: Date.now(),
      });

      void sendReaction(emoji, "", toParticipant.userId || toParticipant.id);
    },
    [userId, sendReaction, addCheerNotification],
  );

  const broadcastCheer = useCallback(
    (emoji: string) => {
      void sendReaction(emoji);
    },
    [sendReaction],
  );

  const syncWithParticipant = useCallback(
    (participant: StudyParticipant) => {
      const task = participant.currentTask || participant.task;
      if (task) {
        timer.setActiveTask(task);
      }

      /* The seconds here come off a peer's presence payload, so they are
         clamped to the same window a broadcast sync is: an unbounded (or
         NaN) value would otherwise be written straight into the timer
         config and persisted. */
      const rawSeconds = participant.totalTime || participant.timeLeft || 0;
      const durationMinutes =
        Number.isFinite(rawSeconds) && rawSeconds > 0
          ? Math.min(
              MAX_SYNC_MINUTES,
              Math.max(MIN_SYNC_MINUTES, Math.round(rawSeconds / 60)),
            )
          : 25;

      const type = (participant.timerType as any) || "pomodoro";
      timer.startPreset({ focus: durationMinutes }, type);
    },
    [timer],
  );

  const copyInviteLink = useCallback(async () => {
    try {
      const roomUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}/room/${normalizedRoomId}`
          : `/room/${normalizedRoomId}`;
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(roomUrl);
      }
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2500);
      return true;
    } catch {
      return false;
    }
  }, [normalizedRoomId]);

  const startGroupFocus = useCallback(
    (minutes: number) => {
      const clamped = Math.min(
        MAX_GROUP_TIMER_MINUTES,
        Math.max(MIN_GROUP_TIMER_MINUTES, Math.round(minutes)),
      );
      groupFocusMinutesRef.current = clamped;
      setHostGroupTimer({
        hostUserId: userId,
        hostName: fullName,
        mode: "focus",
        durationMinutes: clamped,
        endsAtEpochMs: Date.now() + clamped * 60_000,
        pausedRemainingMs: null,
        isRunning: true,
        cycleIndex: 0,
      });
      /* The host is studying too. Without this their own desk said "Idle"
         and the room counted nobody focusing, straight after they pressed
         Start. A timer they already have running is left alone. */
      if (!timer.state.isRunning) {
        timer.startPreset({ focus: clamped }, "pomodoro");
      }
    },
    [userId, fullName, timer],
  );

  const pauseGroupTimer = useCallback(() => {
    setHostGroupTimer((prev) => {
      if (!prev) return prev;
      if (prev.isRunning) {
        const remainingMs = prev.endsAtEpochMs
          ? Math.max(0, prev.endsAtEpochMs - Date.now())
          : 0;
        return {
          ...prev,
          isRunning: false,
          endsAtEpochMs: null,
          pausedRemainingMs: remainingMs,
        };
      }
      const resumeMs = prev.pausedRemainingMs ?? 0;
      return {
        ...prev,
        isRunning: true,
        endsAtEpochMs: Date.now() + resumeMs,
        pausedRemainingMs: null,
      };
    });
  }, []);

  const nextGroupPhase = useCallback(() => {
    setHostGroupTimer((prev) => {
      if (!prev) return prev;
      const goingToBreak = prev.mode === "focus";
      const nextMode: GroupTimerMode = goingToBreak ? "short_break" : "focus";
      const nextDuration = goingToBreak
        ? GROUP_TIMER_BREAK_MINUTES
        : groupFocusMinutesRef.current;
      return {
        ...prev,
        mode: nextMode,
        durationMinutes: nextDuration,
        endsAtEpochMs: Date.now() + nextDuration * 60_000,
        pausedRemainingMs: null,
        isRunning: true,
        cycleIndex: goingToBreak ? prev.cycleIndex : prev.cycleIndex + 1,
      };
    });
  }, []);

  const syncMyTimerToGroup = useCallback(
    (minutes: number) => {
      const clamped = Math.min(
        MAX_SYNC_MINUTES,
        Math.max(MIN_SYNC_MINUTES, Math.round(minutes)),
      );
      timer.startPreset({ focus: clamped }, "pomodoro");
    },
    [timer],
  );

  const groupTimerState = hostGroupTimer ?? remoteGroupTimer;
  const isGroupTimerHost = hostGroupTimer !== null;

  const participants = useMemo(
    () => [selfParticipant, ...remoteParticipants],
    [selfParticipant, remoteParticipants],
  );

  const focusParticipants = useMemo(
    () =>
      participants.filter(
        (p) =>
          p.timerStatus === "focus" ||
          p.timerStatus === "flow" ||
          p.status === "focus" ||
          p.status === "focusing" ||
          p.status === "flow",
      ),
    [participants],
  );

  const activeFocusCount = focusParticipants.length;

  return {
    participants,
    selfParticipant,
    friendsParticipants: remoteParticipants,
    focusParticipants,
    activeFocusCount,
    activeCount: activeFocusCount,
    reactions,
    messages,
    cheerFeed,
    isConnected,
    roomId: normalizedRoomId,
    isRoomFull,
    sendReaction,
    broadcastTimerSync,
    sendMessage,
    sendCheer,
    broadcastCheer,
    syncWithParticipant,
    copyInviteLink,
    isCopied,
    groupTimerState,
    isGroupTimerHost,
    startGroupFocus,
    pauseGroupTimer,
    nextGroupPhase,
    syncMyTimerToGroup,
  };
}
