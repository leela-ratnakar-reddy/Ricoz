"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { Button } from "@/components/Button";
import { Badge } from "@/components/Badge";
import { MatchScore } from "@/components/MatchScore";
import { EmptyState } from "@/components/EmptyState";
import {
  getShortlist,
  getDesigners,
  removeFromShortlist,
  startOrGetConversation,
} from "@/lib/storage";
import { Designer } from "@/types";
import {
  Heart,
  Trash2,
  MessageSquare,
  ShieldCheck,
  FolderPlus,
  Columns,
  Plus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";

interface TalentPoolMember {
  id: string;
  talent_user_id: string;
  talent_name?: string;
  headline?: string;
  notes?: string;
}

interface TalentPool {
  id: string;
  name: string;
  description?: string;
  category?: string;
  members: TalentPoolMember[];
}

export default function ShortlistPage() {
  const router = useRouter();
  const [shortlistedDesigners, setShortlistedDesigners] = useState<Designer[]>([]);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompareModal, setShowCompareModal] = useState(false);

  // V5.0 Private Company Talent Pools
  const [pools, setPools] = useState<TalentPool[]>([]);
  const [newPoolName, setNewPoolName] = useState("");
  const [newPoolCategory, setNewPoolCategory] = useState("Brand & Product");
  const [poolNotice, setPoolNotice] = useState<string | null>(null);
  const [selectedPoolId, setSelectedPoolId] = useState<string>("");

  const loadPools = () => {
    fetch("/api/user/talent-pools")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.pools)) {
          setPools(data.pools);
          if (!selectedPoolId && data.pools.length > 0) {
            setSelectedPoolId(data.pools[0].id);
          }
        }
      })
      .catch(() => {});
  };

  const loadShortlist = () => {
    const ids = getShortlist();
    const all = getDesigners();
    const filtered = all.filter((d) => ids.includes(d.id));
    setShortlistedDesigners(filtered);

    // Sync from PostgreSQL backend API
    fetch("/api/user/shortlist")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.shortlistIds) && data.shortlistIds.length > 0) {
          const combinedIds = Array.from(new Set([...ids, ...data.shortlistIds]));
          const combinedFiltered = all.filter((d) => combinedIds.includes(d.id));
          if (combinedFiltered.length > 0) {
            setShortlistedDesigners(combinedFiltered);
          }
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadShortlist();
    loadPools();
    window.addEventListener("brandroom_shortlist_updated", loadShortlist);
    return () => window.removeEventListener("brandroom_shortlist_updated", loadShortlist);
  }, []);

  const handleRemove = (designerId: string) => {
    removeFromShortlist(designerId);
    setCompareIds((prev) => prev.filter((id) => id !== designerId));
    fetch(`/api/user/shortlist?talentProfileId=${encodeURIComponent(designerId)}`, {
      method: "DELETE",
    }).catch(() => {});
  };

  const handleContact = (designer: Designer) => {
    startOrGetConversation(designer);
    router.push("/dashboard/company/messages");
  };

  const handleCreatePool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPoolName.trim()) return;
    setPoolNotice(null);
    try {
      const res = await fetch("/api/user/talent-pools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_pool",
          name: newPoolName.trim(),
          category: newPoolCategory.trim(),
        }),
      });
      const data = await res.json();
      if (data?.success) {
        setNewPoolName("");
        setPoolNotice(`Created talent pool "${data.pool?.name || newPoolName}".`);
        loadPools();
      } else {
        setPoolNotice(data?.error || "Could not create talent pool.");
      }
    } catch {
      setPoolNotice("Could not reach talent pool service.");
    }
  };

  const handleAddToPool = async (designer: Designer) => {
    if (!selectedPoolId) {
      setPoolNotice("Create or select a talent pool first.");
      return;
    }
    const notes = window.prompt(`Internal hiring note for ${designer.name} (optional):`) || "";
    try {
      const res = await fetch("/api/user/talent-pools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_member",
          poolId: selectedPoolId,
          talentUserId: designer.id,
          notes,
        }),
      });
      const data = await res.json();
      if (data?.success) {
        setPoolNotice(`Saved ${designer.name} into selected pool.`);
        loadPools();
      } else {
        setPoolNotice(data?.error || "Could not save member to pool.");
      }
    } catch {
      setPoolNotice("Could not reach talent pool service.");
    }
  };

  const toggleCompare = (designerId: string) => {
    setCompareIds((prev) =>
      prev.includes(designerId)
        ? prev.filter((id) => id !== designerId)
        : prev.length < 3
          ? [...prev, designerId]
          : prev
    );
  };

  const comparedDesigners = shortlistedDesigners.filter((d) => compareIds.includes(d.id));

  return (
    <div className="min-h-screen flex flex-col bg-background text-brand">
      <Navbar />

      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="company" />

        <main className="flex-1 p-6 lg:p-10 overflow-y-auto">
          {/* HEADER */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-8 mb-8 border-b border-surface-border">
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-accent font-medium block mb-1">
                EXECUTIVE CANDIDATE ROSTER
              </span>
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white font-sans">
                Shortlisted Talent
              </h1>
              <p className="text-xs text-brand-muted font-mono mt-1">
                Saved Creative Directors and Specialists for comparison and review
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {compareIds.length >= 2 && (
                <Button
                  type="button"
                  size="md"
                  variant="secondary"
                  onClick={() => setShowCompareModal(true)}
                  icon={<Columns className="w-4 h-4" />}
                >
                  Compare Selected ({compareIds.length})
                </Button>
              )}
              <Button href="/talent" size="md" variant="outline">
                Explore More Talent
              </Button>
            </div>
          </div>

          {/* PRIVATE COMPANY TALENT POOLS */}
          <div className="mb-8 bg-surface/80 border border-surface-border rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-accent uppercase">
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>Private Company Talent Pools</span>
                </div>
                <p className="text-xs text-brand-muted font-mono mt-0.5">
                  Organize vetted specialists into named hiring rosters with internal team notes.
                </p>
              </div>
              <form onSubmit={handleCreatePool} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newPoolName}
                  onChange={(e) => setNewPoolName(e.target.value)}
                  placeholder="Pool name (e.g., Q3 Brand Directors)"
                  className="px-3 py-1.5 bg-surface-elevated border border-surface-border rounded text-xs text-brand focus:outline-none focus:border-accent/40"
                />
                <input
                  type="text"
                  value={newPoolCategory}
                  onChange={(e) => setNewPoolCategory(e.target.value)}
                  placeholder="Category"
                  className="px-3 py-1.5 w-36 bg-surface-elevated border border-surface-border rounded text-xs text-brand focus:outline-none focus:border-accent/40"
                />
                <Button type="submit" size="sm" icon={<Plus className="w-3.5 h-3.5" />}>
                  Create Pool
                </Button>
              </form>
            </div>

            {poolNotice && (
              <div className="text-xs font-mono text-accent">{poolNotice}</div>
            )}

            {pools.length > 0 && (
              <div className="flex flex-wrap gap-3 pt-1">
                {pools.map((pool) => (
                  <button
                    key={pool.id}
                    type="button"
                    onClick={() => setSelectedPoolId(pool.id)}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                      selectedPoolId === pool.id
                        ? "bg-accent/15 border-accent text-brand"
                        : "bg-surface-elevated border-surface-border text-brand-secondary hover:border-accent/40"
                    }`}
                  >
                    <div className="text-xs font-medium">{pool.name}</div>
                    <div className="text-[10px] font-mono text-brand-muted">
                      {pool.category || "General"} • {pool.members?.length || 0} saved
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {shortlistedDesigners.length === 0 ? (
            <EmptyState
              icon={<Heart className="w-6 h-6 text-accent" />}
              title="Your shortlist is empty."
              description="Save creative professionals from our talent directory to compare profiles, review client portfolios, or start a conversation."
              actionLabel="Explore designers"
              actionHref="/talent"
            />
          ) : (
            <div className="space-y-4">
              <div className="text-xs font-mono text-brand-muted pb-2">
                {shortlistedDesigners.length} {shortlistedDesigners.length === 1 ? "Specialist" : "Specialists"} Shortlisted
              </div>

              {shortlistedDesigners.map((designer) => (
                <div
                  key={designer.id}
                  className="bg-surface/80 border border-surface-border rounded-xl p-6 hover:border-accent/40 transition-all shadow-subtle flex flex-col md:flex-row md:items-center justify-between gap-6"
                >
                  {/* Left: Avatar & Meta */}
                  <div className="flex items-start gap-4 min-w-0 flex-1">
                    <div className="w-14 h-14 rounded-full bg-surface-elevated text-brand font-mono text-base font-bold flex items-center justify-center shrink-0 border border-surface-border">
                      {designer.initials}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/talent/${designer.id}`}
                          className="font-medium text-base text-brand hover:text-accent transition-colors"
                        >
                          {designer.name}
                        </Link>
                        {designer.verified && (
                          <ShieldCheck className="w-4 h-4 text-accent" />
                        )}
                        <span className="text-xs text-surface-border">•</span>
                        <span className="text-xs text-brand-muted font-mono">
                          {designer.location}
                        </span>
                      </div>

                      <p className="text-xs font-medium text-brand-secondary">
                        {designer.role} —{" "}
                        <span className="text-brand-muted font-normal">
                          {designer.title}
                        </span>
                      </p>

                      <div className="flex items-center gap-3 pt-1 text-xs text-brand-secondary font-mono">
                        <span>{designer.yearsExperience} yrs exp</span>
                        <span>•</span>
                        <span className="text-accent">{designer.dayRate}</span>
                        <span>•</span>
                        <span
                          className={`font-mono ${
                            designer.availability === "Available now"
                              ? "text-accent"
                              : "text-amber-400"
                          }`}
                        >
                          {designer.availability}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-2">
                        {designer.skills.slice(0, 3).map((s) => (
                          <Badge key={s} variant="subtle" size="sm">
                            {s}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 border-t md:border-t-0 pt-4 md:pt-0 border-surface-border">
                    <MatchScore score={designer.matchPercentage || 94} size="sm" />

                    <button
                      type="button"
                      onClick={() => toggleCompare(designer.id)}
                      className={`px-2.5 py-1.5 rounded border text-xs font-mono transition-colors ${
                        compareIds.includes(designer.id)
                          ? "bg-accent/15 border-accent text-accent"
                          : "bg-surface-elevated border-surface-border text-brand-muted hover:text-brand"
                      }`}
                    >
                      {compareIds.includes(designer.id) ? "Selected" : "Compare"}
                    </button>

                    {pools.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleAddToPool(designer)}
                        className="px-2.5 py-1.5 rounded border bg-surface-elevated border-surface-border text-xs font-mono text-brand-secondary hover:border-accent/40 transition-colors"
                      >
                        + Pool
                      </button>
                    )}

                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleContact(designer)}
                      icon={<MessageSquare className="w-3.5 h-3.5" />}
                    >
                      Contact
                    </Button>

                    <Button
                      href={`/talent/${designer.id}`}
                      size="sm"
                      variant="secondary"
                    >
                      Profile
                    </Button>

                    <button
                      type="button"
                      onClick={() => handleRemove(designer.id)}
                      className="p-2 text-brand-muted hover:text-accent rounded hover:bg-surface-elevated transition-colors"
                      title="Remove from shortlist"
                      aria-label="Remove from shortlist"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      {/* SIDE-BY-SIDE TALENT COMPARISON MODAL */}
      {showCompareModal && comparedDesigners.length >= 2 && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setShowCompareModal(false)}
        >
          <div
            className="w-full max-w-4xl bg-surface border border-surface-border rounded-xl p-6 space-y-5 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-surface-border">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-accent block">
                  SIDE-BY-SIDE EVALUATION
                </span>
                <h2 className="text-lg font-bold text-white">Talent Comparison Matrix</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareModal(false)}
                className="p-1 text-brand-muted hover:text-brand"
                aria-label="Close comparison"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {comparedDesigners.map((d) => (
                <div
                  key={d.id}
                  className="bg-surface-elevated border border-surface-border rounded-lg p-4 space-y-3 text-xs"
                >
                  <div>
                    <h3 className="text-sm font-bold text-white">{d.name}</h3>
                    <p className="text-brand-muted font-mono">{d.role}</p>
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-brand-muted">Rate:</span>
                      <span className="text-accent">{d.dayRate}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-brand-muted">Experience:</span>
                      <span className="text-brand">{d.yearsExperience} yrs</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-brand-muted">Availability:</span>
                      <span className="text-brand">{d.availability}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-brand-muted">Location:</span>
                      <span className="text-brand">{d.location}</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono uppercase text-brand-muted block mb-1">
                      Core Skills
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {d.skills.slice(0, 4).map((skill) => (
                        <Badge key={skill} variant="subtle" size="sm">
                          {skill}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="pt-2 flex gap-2">
                    <Button size="sm" onClick={() => handleContact(d)}>
                      Contact
                    </Button>
                    <Button href={`/talent/${d.id}`} size="sm" variant="outline">
                      Profile
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
