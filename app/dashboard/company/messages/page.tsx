"use client";

import React, { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { Button } from "@/components/Button";
import {
  getConversations,
  getMessages,
  sendMessage,
  getCurrentUser,
} from "@/lib/storage";
import { Conversation, Message } from "@/types";
import { Send, ShieldCheck, Search, Archive, Flag, Ban } from "lucide-react";

export default function MessagesPage() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputVal, setInputVal] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [safetyNotice, setSafetyNotice] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadData = () => {
    const convs = getConversations();
    setConversations(convs);
    if (convs.length > 0 && !activeConvId) {
      setActiveConvId(convs[0].id);
      setMessages(getMessages(convs[0].id));
    } else if (activeConvId) {
      setMessages(getMessages(activeConvId));
    }

    // Authoritative fetch from PostgreSQL backend
    const qs = new URLSearchParams();
    if (showArchived) qs.set("archived", "true");
    if (searchQuery.trim()) qs.set("q", searchQuery.trim());
    fetch(`/api/user/conversations?${qs.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.conversations) && data.conversations.length > 0) {
          const mapped: Conversation[] = data.conversations.map((c: any) => ({
            id: c.id,
            participantId: c.peer_id || c.participant_id || c.id,
            participantName: c.peer_name || "Creative Director",
            participantAvatar:
              c.peer_avatar || (c.peer_name ? c.peer_name.slice(0, 2).toUpperCase() : "CD"),
            participantRole: c.peer_role || "Talent",
            projectName: c.project_title || "Marketplace Engagement",
            lastMessage: c.last_message_preview || "Conversation started",
            lastMessageTime: c.last_message_at || new Date().toISOString(),
            unreadCount: c.unread_count || 0,
          }));
          setConversations(mapped);
          if (!activeConvId && mapped.length > 0) {
            setActiveConvId(mapped[0].id);
          }
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
    window.addEventListener("brandroom_messages_updated", loadData);
    return () => window.removeEventListener("brandroom_messages_updated", loadData);
  }, [activeConvId, showArchived]);

  useEffect(() => {
    if (activeConvId) {
      setMessages(getMessages(activeConvId));
      fetch(`/api/user/conversations/${activeConvId}/messages`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.success && Array.isArray(data.messages) && data.messages.length > 0) {
            const mappedMsgs: Message[] = data.messages.map((m: any) => ({
              id: m.id,
              conversationId: m.conversation_id,
              senderId: m.sender_id,
              senderName: m.sender_name || "User",
              text: m.content,
              timestamp: m.created_at,
              isCurrentUser: Boolean(m.is_mine),
            }));
            setMessages(mappedMsgs);
          }
        })
        .catch(() => {});
    }
  }, [activeConvId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputVal.trim();
    if (!clean || !activeConvId) return;

    const user = getCurrentUser();
    sendMessage(activeConvId, clean, user?.name || "Company Lead");

    try {
      const res = await fetch(`/api/user/conversations/${activeConvId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: clean }),
      });
      const data = await res.json();
      if (!res.ok && data?.error) {
        setSafetyNotice(data.error);
      }
    } catch {
      // ignore offline
    }

    setInputVal("");
    setMessages(getMessages(activeConvId));
  };

  const handleArchiveToggle = async () => {
    if (!activeConvId) return;
    try {
      const res = await fetch("/api/user/conversations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: activeConvId, archived: !showArchived }),
      });
      const data = await res.json();
      if (data?.success) {
        setSafetyNotice(showArchived ? "Conversation restored to inbox." : "Conversation archived.");
        loadData();
      }
    } catch {
      // ignore
    }
  };

  const handleSafetyAction = async (action: "report" | "block") => {
    if (!activeConversation) return;
    const reason = window.prompt(
      action === "report"
        ? `Describe why you are reporting ${activeConversation.participantName}:`
        : `Optional reason for blocking ${activeConversation.participantName}:`
    );
    if (action === "report" && !reason?.trim()) return;
    try {
      const res = await fetch("/api/user/safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          targetUserId: activeConversation.participantId,
          targetType: "user",
          reason: reason || "User preference",
        }),
      });
      const data = await res.json();
      setSafetyNotice(
        data?.success
          ? action === "report"
            ? "Safety report submitted to moderation."
            : "User blocked from messaging you."
          : data?.error || "Could not process safety request."
      );
    } catch {
      setSafetyNotice("Network error submitting safety request.");
    }
  };

  const visibleConversations = conversations.filter((c) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return `${c.participantName} ${c.participantRole} ${c.lastMessage}`.toLowerCase().includes(q);
  });

  const activeConversation = conversations.find((c) => c.id === activeConvId);

  return (
    <div className="min-h-screen flex flex-col bg-background text-brand">
      <Navbar />

      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="company" />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 flex flex-col h-[calc(100vh-5rem)]">
          {/* TOP BAR */}
          <div className="flex items-center justify-between pb-4 mb-4 border-b border-surface-border shrink-0">
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-accent font-medium block mb-0.5">
                COLLABORATION THREADS
              </span>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white font-sans">
                Direct Communications
              </h1>
            </div>
            <div className="text-xs font-mono text-brand-muted">
              Encrypted Local Session
            </div>
          </div>

          {/* CHAT INTERFACE WRAPPER */}
          <div className="flex-1 bg-surface/80 border border-surface-border rounded-xl shadow-subtle flex flex-col md:flex-row overflow-hidden min-h-0">
            {/* CONVERSATION SIDEBAR */}
            <div className="w-full md:w-80 border-r border-surface-border flex flex-col shrink-0 bg-surface-elevated/40">
              <div className="p-3 border-b border-surface-border space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-brand-muted">
                    {showArchived ? "Archived" : "Active"} ({visibleConversations.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowArchived((v) => !v)}
                    className="text-[10px] font-mono text-accent hover:underline"
                  >
                    {showArchived ? "Show Inbox" : "View Archived"}
                  </button>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-brand-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search threads..."
                    className="w-full pl-8 pr-2.5 py-1.5 bg-surface border border-surface-border rounded text-xs text-brand placeholder-brand-muted focus:outline-none focus:border-accent/40"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-surface-border">
                {visibleConversations.map((conv) => {
                  const isActive = conv.id === activeConvId;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => setActiveConvId(conv.id)}
                      className={`w-full p-3.5 text-left flex items-start gap-3 transition-colors ${
                        isActive
                          ? "bg-surface-elevated border-l-2 border-accent"
                          : "hover:bg-surface-elevated/50"
                      }`}
                    >
                      <div className="w-9 h-9 rounded-full bg-surface-elevated text-brand font-mono text-xs flex items-center justify-center font-bold shrink-0 border border-surface-border">
                        {conv.participantAvatar}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1 mb-0.5">
                          <span className="text-xs font-medium text-brand truncate">
                            {conv.participantName}
                          </span>
                          <span className="text-[10px] font-mono text-brand-muted shrink-0">
                            {conv.lastMessageTime}
                          </span>
                        </div>
                        <p className="text-[11px] text-brand-secondary font-mono truncate mb-1">
                          {conv.participantRole}
                        </p>
                        <p className="text-xs text-brand-muted truncate font-light">
                          {conv.lastMessage}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* CHAT WINDOW */}
            <div className="flex-1 flex flex-col min-w-0 bg-surface/90">
              {activeConversation ? (
                <>
                  {/* CHAT HEADER */}
                  <div className="p-4 border-b border-surface-border flex flex-wrap items-center justify-between gap-3 shrink-0 bg-surface">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-surface-elevated text-brand font-mono text-xs flex items-center justify-center font-bold border border-surface-border">
                        {activeConversation.participantAvatar}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-sm text-brand">
                            {activeConversation.participantName}
                          </span>
                          <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                        </div>
                        <span className="text-xs text-brand-muted font-mono">
                          {activeConversation.participantRole} • {activeConversation.projectName || "Rebrand"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleArchiveToggle}
                        title={showArchived ? "Restore thread" : "Archive thread"}
                        className="p-1.5 rounded border border-surface-border text-brand-muted hover:text-brand"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSafetyAction("report")}
                        title="Report user"
                        className="p-1.5 rounded border border-surface-border text-brand-muted hover:text-amber-300"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSafetyAction("block")}
                        title="Block user"
                        className="p-1.5 rounded border border-surface-border text-brand-muted hover:text-red-300"
                      >
                        <Ban className="w-3.5 h-3.5" />
                      </button>
                      <Link
                        href={`/talent/${activeConversation.participantId}`}
                        className="text-xs font-mono text-brand-secondary hover:text-accent hidden sm:inline transition-colors pl-1"
                      >
                        View Profile
                      </Link>
                    </div>
                  </div>

                  {safetyNotice && (
                    <div className="px-4 py-2 bg-accent/10 border-b border-accent/20 text-xs font-mono text-brand">
                      {safetyNotice}
                    </div>
                  )}

                  {/* MESSAGES LIST */}
                  <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4">
                    {messages.map((msg) => {
                      const isMe = msg.isCurrentUser;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}
                        >
                          <div className="flex items-center gap-2 mb-1 px-1">
                            <span className="text-[10px] font-mono text-brand-muted">
                              {msg.senderName}
                            </span>
                            <span className="text-[10px] font-mono text-surface-border">•</span>
                            <span className="text-[10px] font-mono text-brand-muted">
                              {msg.timestamp}
                            </span>
                          </div>

                          <div
                            className={`max-w-md sm:max-w-lg rounded-xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed shadow-subtle ${
                              isMe
                                ? "bg-accent text-background font-medium rounded-tr-none"
                                : "bg-surface-elevated text-brand border border-surface-border rounded-tl-none font-light"
                            }`}
                          >
                            {msg.text}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>

                  {/* MESSAGE INPUT FORM */}
                  <form
                    onSubmit={handleSendMessage}
                    className="p-3 sm:p-4 border-t border-surface-border bg-surface flex items-center gap-2 shrink-0"
                  >
                    <input
                      type="text"
                      value={inputVal}
                      onChange={(e) => setInputVal(e.target.value)}
                      placeholder={`Message ${activeConversation.participantName.split(" ")[0]}...`}
                      className="flex-1 bg-surface-elevated border border-surface-border rounded-lg px-3.5 py-2.5 text-xs sm:text-sm text-brand placeholder-brand-muted focus:outline-none focus:border-accent/40 font-light"
                    />
                    <Button type="submit" size="md" icon={<Send className="w-3.5 h-3.5" />}>
                      Send
                    </Button>
                  </form>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center p-8 text-center text-brand-muted text-xs font-mono">
                  Select a conversation from the sidebar
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      <Footer />
    </div>
  );
}
