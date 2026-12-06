import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import type { VillagerProfession, ChatMessage } from './types/village';
import { X, Send, Anchor, MapPin, Lock } from 'lucide-react';
import { apiFetch } from './utils/apiClient';
import { playSound } from './utils/soundFX';
import { useAdmin } from './contexts/AdminContext';
import { useLanguage } from './contexts/LanguageContext';
import { useAuth } from './contexts/AuthContext';
import { askGroupChatCompanion, getGroupChatCompanion } from './utils/groupChatCompanions';

interface GroupChatProps {
  location: VillagerProfession | null;
  onClose: () => void;
}

function createInitialMessages(location: VillagerProfession | null): ChatMessage[] {
  if (!location) return [];

  const companion = getGroupChatCompanion(location);
  const welcomeId = `companion-welcome-${location.id}`;
  const hasSameWelcome = location.sampleMessages.some((m) => m.text === companion.welcome.fr);

  if (hasSameWelcome) {
    return [...location.sampleMessages];
  }

  return [
    ...location.sampleMessages,
    {
      id: welcomeId,
      sender: companion.name,
      avatar: companion.avatar,
      time: '',
      text: companion.welcome.fr,
      englishTranslation: companion.welcome.en,
      role: companion.roleLabel || 'Ami du groupe'
    }
  ];
}

function formatMessageTime(ts: string | Date | undefined): string {
  if (!ts) {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const date = typeof ts === 'string' ? new Date(ts) : ts;
  if (Number.isNaN(date.getTime())) {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

interface BackendChatMessage {
  id: string;
  sender: string;
  senderId: string;
  avatar?: string;
  text: string;
  englishTranslation?: string;
  role?: string;
  isCompanion?: boolean;
  createdAt?: string;
}

export const GroupChat: React.FC<GroupChatProps> = ({ location, onClose }) => {
  const { isCurrentUserRestricted, currentUserDisplayName } = useAdmin();
  const { user } = useAuth();
  const { t } = useLanguage();
  const companion = location ? getGroupChatCompanion(location) : null;

  const [persistedMessages, setPersistedMessages] = useState<ChatMessage[]>([]);
  const [localFallbackMessages, setLocalFallbackMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [isCompanionTyping, setIsCompanionTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);

  const initialMessages = useMemo(() => createInitialMessages(location), [location]);

  const currentUserId = user?.uid;

  const mapBackendMessages = useCallback(
    (rows: BackendChatMessage[]): ChatMessage[] =>
      rows.map((data) => {
        const isOwnUser = Boolean(currentUserId && data.senderId === currentUserId && !data.isCompanion);
        return {
          id: data.id,
          sender: data.sender || 'Voyageur',
          avatar: data.avatar || 'https://api.dicebear.com/7.x/adventurer/svg?seed=YouTraveler',
          time: formatMessageTime(data.createdAt),
          text: data.text || '',
          englishTranslation: data.englishTranslation || undefined,
          role: data.role || undefined,
          isUser: isOwnUser
        };
      }),
    [currentUserId]
  );

  const loadMessages = useCallback(async () => {
    if (!location) return;
    try {
      const data = await apiFetch<{ messages: BackendChatMessage[] }>(
        `/api/group-chat/${encodeURIComponent(location.id)}/messages`
      );
      setPersistedMessages(mapBackendMessages(data.messages || []));
      setLocalFallbackMessages([]);
    } catch (err) {
      console.warn('Group chat fetch warning:', err);
    }
  }, [location, mapBackendMessages]);

  // Fetch and poll messages from MongoDB backend for the active location
  useEffect(() => {
    if (!location) return;
    let cancelled = false;
    requestIdRef.current += 1;

    const refresh = async () => {
      try {
        const data = await apiFetch<{ messages: BackendChatMessage[] }>(
          `/api/group-chat/${encodeURIComponent(location.id)}/messages`
        );
        if (!cancelled) {
          setPersistedMessages(mapBackendMessages(data.messages || []));
          setLocalFallbackMessages([]);
        }
      } catch (err) {
        console.warn('Group chat fetch warning:', err);
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 4_000);

    return () => {
      cancelled = true;
      requestIdRef.current += 1;
      window.clearInterval(timer);
    };
  }, [location, mapBackendMessages]);

  const messages = useMemo(
    () => [...initialMessages, ...persistedMessages, ...localFallbackMessages],
    [initialMessages, persistedMessages, localFallbackMessages]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isCompanionTyping]);

  useEffect(() => {
    if (location) {
      if (location.id === 'fisherman') {
        playSound('port_bell');
      } else if (['farmer', 'vigneron', 'shepherd', 'cattle_herder'].includes(location.id)) {
        playSound('farm_chime');
      } else {
        playSound('shop_bell');
      }
    }
  }, [location]);

  if (!location || !companion) return null;

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!location || !inputText.trim() || isCurrentUserRestricted || isCompanionTyping) return;

    playSound('message');

    const senderName =
      currentUserDisplayName || user?.displayName || user?.email?.split('@')[0] || 'Vous';
    const userAvatar = 'https://api.dicebear.com/7.x/adventurer/svg?seed=YouTraveler';
    const trimmedText = inputText.trim();

    const newMsg: ChatMessage = {
      id: `user-msg-${crypto.randomUUID()}`,
      sender: senderName,
      avatar: userAvatar,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      text: trimmedText,
      isUser: true
    };

    setInputText('');

    try {
      await apiFetch(`/api/group-chat/${encodeURIComponent(location.id)}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          sender: senderName,
          avatar: userAvatar,
          text: trimmedText,
          isCompanion: false
        })
      });
      await loadMessages();
    } catch (err) {
      console.warn('Could not persist chat message to backend; using local fallback:', err);
      setLocalFallbackMessages((prev) => [...prev, newMsg]);
    }

    const requestId = ++requestIdRef.current;
    const conversation = [...messages, newMsg];
    setIsCompanionTyping(true);

    try {
      const reply = await askGroupChatCompanion(location, companion, conversation, senderName);
      if (requestIdRef.current !== requestId) return;

      const roleLabel = companion.roleLabel || t('groupChatFriend');
      try {
        await apiFetch(`/api/group-chat/${encodeURIComponent(location.id)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            sender: companion.name,
            avatar: companion.avatar,
            text: reply.fr,
            englishTranslation: reply.en,
            role: roleLabel,
            isCompanion: true
          })
        });
        await loadMessages();
      } catch {
        setLocalFallbackMessages((prev) => [
          ...prev,
          {
            id: `companion-${crypto.randomUUID()}`,
            sender: companion.name,
            avatar: companion.avatar,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: reply.fr,
            englishTranslation: reply.en,
            role: roleLabel
          }
        ]);
      }

      playSound('message');
    } catch (error) {
      console.error('Group chat companion request failed:', error);
      if (requestIdRef.current === requestId) {
        setLocalFallbackMessages((prev) => [
          ...prev,
          {
            id: `companion-error-${crypto.randomUUID()}`,
            sender: companion.name,
            avatar: companion.avatar,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            text: 'Oh, la connexion fait des siennes ! Tu peux répéter ?',
            englishTranslation: 'Oh, the connection is acting up! Could you say that again?',
            role: companion.roleLabel || t('groupChatFriend')
          }
        ]);
      }
    } finally {
      if (requestIdRef.current === requestId) setIsCompanionTyping(false);
    }
  };

  const isBoat = location.id === 'fisherman';

  return (
    <div
      className="overlay-backdrop place-chat-overlay"
      onClick={onClose}
      style={{
        backgroundImage: location.bgImage
          ? `linear-gradient(rgba(239, 223, 208, 0.18), rgba(211, 162, 113, 0.35)), url(${location.bgImage})`
          : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat'
      }}
    >
      <div className="floating-chat-container" onClick={(e) => e.stopPropagation()}>
        {/* Minimal Floating Top Header */}
        <div className="minimal-chat-header">
          <div className="header-info-pill">
            <div className="place-icon-badge">
              {isBoat ? <Anchor size={18} /> : <MapPin size={18} />}
            </div>
            <div className="place-titles">
              <h2 className="minimal-place-name">{location.structureName}</h2>
              <div className="minimal-sub">
                <span className="online-dot" />
                <span>{location.activeOccupantsCount} {t('chatOnline')}</span>
                <span className="dot-sep">•</span>
                <span>{t('chatManager')}: {location.characterName}</span>
              </div>
            </div>
          </div>

          <button type="button" className="minimal-close-btn" onClick={() => { playSound('click'); onClose(); }} title={t('chatClose')}>
            <X size={18} />
          </button>
        </div>

        {/* High-Readability Floating Conversation Area */}
        <div className="floating-chat-messages">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`floating-bubble-row ${msg.isUser ? 'is-user' : 'is-villager'}`}
            >
              {!msg.isUser && (
                <img src={msg.avatar} alt={msg.sender} className="floating-avatar" />
              )}
              <div className="floating-bubble-content">
                <div className="floating-bubble-meta">
                  <span className="floating-sender">{msg.sender}</span>
                  {msg.role && <span className="floating-role">{msg.role}</span>}
                  {msg.time && <span className="floating-time">{msg.time}</span>}
                </div>
                <div className="floating-bubble-text">
                  <span>{msg.text}</span>
                  {msg.englishTranslation && (
                    <span className="floating-bubble-translation">{msg.englishTranslation}</span>
                  )}
                </div>
              </div>
              {msg.isUser && (
                <img src={msg.avatar} alt="Vous" className="floating-avatar" />
              )}
            </div>
          ))}
          {isCompanionTyping && (
            <div className="floating-bubble-row is-villager" aria-live="polite">
              <img src={companion.avatar} alt={companion.name} className="floating-avatar" />
              <div className="floating-bubble-content">
                <div className="floating-bubble-meta">
                  <span className="floating-sender">{companion.name}</span>
                  <span className="floating-role">{companion.roleLabel || t('groupChatFriend')}</span>
                </div>
                <div className="floating-bubble-text companion-typing">{t('groupChatTyping')}</div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Floating Messenger Input Bar */}
        <form onSubmit={(e) => void handleSendMessage(e)} className="floating-chat-input-form">
          <input
            type="text"
            className="floating-chat-input"
            placeholder={isCurrentUserRestricted ? t('chatRestricted') : isCompanionTyping ? t('groupChatTyping') : `${t('chatPlaceholder')} ${location.name}...`}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isCurrentUserRestricted || isCompanionTyping}
          />
          <button type="submit" className="floating-send-btn" disabled={!inputText.trim() || isCurrentUserRestricted || isCompanionTyping}>
            {isCurrentUserRestricted ? <Lock size={16} /> : <Send size={16} />}
            <span>{isCurrentUserRestricted ? t('chatRestrictedBtn') : t('chatSend')}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

export default GroupChat;
