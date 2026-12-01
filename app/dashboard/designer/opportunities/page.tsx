"use client";

import React, { useState, useEffect } from "react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { Button } from "@/components/Button";
import { MatchScore } from "@/components/MatchScore";
import { getProjects, getDesigners, sendMessage, startOrGetConversation } from "@/lib/storage";
import { calculateMatch } from "@/lib/matching";
import { Project, Designer } from "@/types";
import {
  Clock,
  DollarSign,
  ArrowRight,
  CheckCircle2,
  Send,
  X,
  Bookmark,
  Sparkles,
  Search,
  FileText,
  AlertCircle,
  Undo2,
  Mail,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface UserApplicationItem {
  id: string;
  project_id: string;
  project_title?: string;
  company_name?: string;
  pitch?: string;
  proposed_rate?: string;
  proposed_budget?: string;
  estimated_timeline?: string;
  status: string;
  company_feedback?: string | null;
  revision_requested?: boolean;
  created_at?: string;
}

interface InvitationItem {
  id: string;
  project_id: string;
  project_title?: string;
  company_name?: string;
  message?: string;
  status?: string;
  created_at?: string;
}

export default function DesignerOpportunitiesPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [designer, setDesigner] = useState<Designer | null>(null);
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [proposalPitch, setProposalPitch] = useState("");
  const [proposedRate, setProposedRate] = useState("");
  const [estimatedTimeline, setEstimatedTimeline] = useState("");
  const [relevantExperience, setRelevantExperience] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // V5.0 marketplace state
  const [activeTab, setActiveTab] = useState<"browse" | "saved" | "invitations" | "proposals">("browse");
  const [searchQuery, setSearchQuery] = useState("");
  const [industryFilter, setIndustryFilter] = useState("all");
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [myApplications, setMyApplications] = useState<UserApplicationItem[]>([]);
  const [aiAssisting, setAiAssisting] = useState(false);
  const [aiNotes, setAiNotes] = useState<{
    warnings?: string[];
    milestones?: string[];
    notice?: string;
  } | null>(null);

  const loadApplicationsAndSaved = () => {
    fetch("/api/user/saved-opportunities")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success) {
          setSavedIds(Array.isArray(data.savedIds) ? data.savedIds : []);
          setInvitations(Array.isArray(data.invitations) ? data.invitations : []);
        }
      })
      .catch(() => {});

    fetch("/api/user/applications")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.applications)) {
          setMyApplications(data.applications);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    const projs = getProjects();
    setProjects(projs);
    const designers = getDesigners();
    if (designers.length > 0) {
      setDesigner(designers[0]); // Alex Morgan fallback
    }

    // 1. Fetch real talent profile from PostgreSQL
    fetch("/api/user/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data?.profile) {
          const p = data.profile;
          const tp = p.talentProfile;
          setDesigner({
            id: p.id,
            name: p.fullName || "Creative Director",
            avatar: p.fullName ? p.fullName.slice(0, 2).toUpperCase() : "CD",
            initials: p.fullName ? p.fullName.slice(0, 2).toUpperCase() : "CD",
            role: "Creative Director",
            title: tp?.headline || "Creative Director & Brand Specialist",
            bio: tp?.bio || "",
            location: tp?.location || "Global / Remote",
            dayRate: tp?.hourly_rate || "$1,100/day",
            rating: 0,
            completedProjectsCount: 0,
            matchPercentage: 0,
            skills: Array.isArray(tp?.skills) ? tp.skills : ["Brand Strategy"],
            specializations: ["Brand Architecture"],
            industries: ["Technology"],
            styles: ["Minimal"],
            budgetTier: "$$$$",
            availability: tp?.availability || "Available now",
            featured: true,
            verified: p.isVerified,
            yearsExperience: tp?.years_experience || 0,
            previousClients: [],
            experience: [],
            portfolio: [],
          });
          setProposedRate(tp?.hourly_rate || "");
        }
      })
      .catch(() => {});

    // 2. Fetch real projects from PostgreSQL
    fetch("/api/user/projects")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.projects) && data.projects.length > 0) {
          const mapped: Project[] = data.projects.map((pr: any) => ({
            id: pr.id,
            title: pr.title,
            companyId: pr.company_user_id || "comp-user",
            companyName: pr.company_name,
            industry: pr.industry,
            status: pr.status,
            timeline: pr.timeline,
            budgetRange: pr.budget_range,
            budgetTier: pr.budget_tier,
            targetAudience: pr.target_audience || pr.description || "",
            rebrandingGoals: pr.rebranding_goals || [],
            requiredServices: pr.required_services || [],
            createdAt: pr.created_at,
          }));
          setProjects(mapped);
        }
      })
      .catch(() => {});

    loadApplicationsAndSaved();
  }, []);

  if (!designer) return null;

  const handleToggleSave = async (projectId: string) => {
    const optimistic = savedIds.includes(projectId)
      ? savedIds.filter((id) => id !== projectId)
      : [...savedIds, projectId];
    setSavedIds(optimistic);
    try {
      const res = await fetch("/api/user/saved-opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_save", projectId }),
      });
      const data = await res.json();
      if (data?.success && Array.isArray(data.savedIds)) {
        setSavedIds(data.savedIds);
      }
    } catch {
      // keep optimistic UI if unmigrated
    }
  };

  const handleAiProposalAssist = async () => {
    if (!selectedProject) return;
    setAiAssisting(true);
    setAiNotes(null);
    try {
      const res = await fetch("/api/ai/marketplace-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "draft_proposal",
          projectId: selectedProject.id,
          proposedBudget: proposedRate || designer.dayRate,
          deliveryTime: estimatedTimeline || selectedProject.timeline,
        }),
      });
      const data = await res.json();
      if (data?.success && data?.draft) {
        const d = data.draft;
        const combinedPitch = [
          d.coverLetterDraft,
          Array.isArray(d.experienceHighlights) && d.experienceHighlights.length > 0
            ? `\nRelevant Highlights:\n- ${d.experienceHighlights.join("\n- ")}`
            : "",
          Array.isArray(d.questionsForCompany) && d.questionsForCompany.length > 0
            ? `\nDiscovery Questions:\n- ${d.questionsForCompany.join("\n- ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n");
        setProposalPitch(combinedPitch);
        setAiNotes({
          warnings: d.missingWarnings || [],
          milestones: d.suggestedMilestones || [],
          notice: d.aiNotice,
        });
      }
    } catch {
      setSubmitError("AI assistant could not draft a proposal right now.");
    } finally {
      setAiAssisting(false);
    }
  };

  const submitProposal = async (asDraft: boolean) => {
    if (!proposalPitch.trim() || !selectedProject) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/user/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectId: selectedProject.id,
          pitch: proposalPitch.trim(),
          proposedRate: proposedRate || designer.dayRate,
          proposedBudget: proposedRate || designer.dayRate,
          estimatedTimeline: estimatedTimeline || selectedProject.timeline,
          relevantExperience: relevantExperience.trim() || undefined,
          status: asDraft ? "draft" : "submitted",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setSubmitError(data?.error || "Could not submit proposal.");
        setSubmitting(false);
        return;
      }

      if (!asDraft) {
        const conv = startOrGetConversation(designer);
        sendMessage(
          conv.id,
          `[Proposal for "${selectedProject.title}"]: ${proposalPitch.trim()}`,
          designer.name
        );
      }

      loadApplicationsAndSaved();
      setSubmitting(false);
      setSubmitted(true);
      setTimeout(() => {
        setSubmitted(false);
        setSelectedProject(null);
        setProposalPitch("");
        setAiNotes(null);
        if (!asDraft) {
          router.push("/dashboard/designer/messages");
        }
      }, 1200);
    } catch {
      setSubmitError("Network error submitting proposal.");
      setSubmitting(false);
    }
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    void submitProposal(false);
  };

  const handleWithdrawProposal = async (applicationId: string) => {
    try {
      const res = await fetch(`/api/user/applications/${applicationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdraw" }),
      });
      const data = await res.json();
      if (data?.success) {
        loadApplicationsAndSaved();
      }
    } catch {
      // ignore
    }
  };

  const industries = Array.from(new Set(projects.map((p) => p.industry).filter(Boolean)));
  const appliedProjectIds = new Set(
    myApplications.filter((a) => a.status !== "withdrawn").map((a) => a.project_id)
  );

  const filteredProjects = projects.filter((p) => {
    if (activeTab === "saved" && !savedIds.includes(p.id)) return false;
    if (industryFilter !== "all" && p.industry !== industryFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const haystack = `${p.title} ${p.companyName} ${p.industry} ${(p.requiredServices || []).join(" ")}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen flex flex-col bg-background text-brand">
      <Navbar />

      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="designer" />

        <main className="flex-1 p-6 lg:p-10 overflow-y-auto">
          {/* HEADER */}
          <div className="pb-6 mb-6 border-b border-surface-border flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="text-[11px] font-mono uppercase tracking-widest text-accent font-medium block mb-1">
                OPPORTUNITIES BOARD
              </span>
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white font-sans">
                Project Mandates & Proposals
              </h1>
              <p className="text-xs text-brand-muted font-mono mt-1">
                Browse active briefs, save opportunities, respond to company invitations, and manage submitted proposals
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "browse", label: `All Briefs (${projects.length})` },
                  { id: "saved", label: `Saved (${savedIds.length})` },
                  { id: "invitations", label: `Invitations (${invitations.length})` },
                  { id: "proposals", label: `My Proposals (${myApplications.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors border ${
                    activeTab === tab.id
                      ? "bg-accent text-white border-accent"
                      : "bg-surface-elevated text-brand-secondary border-surface-border hover:border-accent/40"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {(activeTab === "browse" || activeTab === "saved") && (
            <div className="flex flex-col sm:flex-row gap-3 mb-6">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-brand-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by title, company, industry, or required skills..."
                  className="w-full pl-9 pr-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs text-brand placeholder-brand-muted focus:outline-none focus:border-accent/40"
                />
              </div>
              <select
                value={industryFilter}
                onChange={(e) => setIndustryFilter(e.target.value)}
                className="px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs font-mono text-brand focus:outline-none focus:border-accent/40"
              >
                <option value="all">All Industries</option>
                {industries.map((ind) => (
                  <option key={ind} value={ind}>
                    {ind}
                  </option>
                ))}
              </select>
            </div>
          )}

          {activeTab === "invitations" ? (
            <div className="space-y-4">
              {invitations.length === 0 ? (
                <div className="p-8 bg-surface/80 border border-surface-border rounded-xl text-center text-xs font-mono text-brand-muted">
                  No direct company invitations yet. Keep your availability and portfolio updated in Profile & Portfolio.
                </div>
              ) : (
                invitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="bg-surface/80 border border-surface-border rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-mono text-accent">
                        <Mail className="w-3.5 h-3.5" />
                        <span>Direct Company Invitation</span>
                        <span className="text-brand-muted">• {inv.status || "pending"}</span>
                      </div>
                      <h3 className="text-base font-bold text-white">
                        {inv.project_title || "Project Opportunity"}
                      </h3>
                      <p className="text-xs text-brand-secondary font-mono">
                        From {inv.company_name || "Enterprise Client"}
                      </p>
                      {inv.message && (
                        <p className="text-xs text-brand-secondary pt-1">{inv.message}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        const found = projects.find((p) => p.id === inv.project_id);
                        if (found) {
                          setSelectedProject(found);
                          setProposalPitch(
                            `Thank you for the invitation to "${found.title}". Here is my proposed approach and availability.`
                          );
                        } else {
                          setActiveTab("browse");
                        }
                      }}
                    >
                      Respond with Proposal
                    </Button>
                  </div>
                ))
              )}
            </div>
          ) : activeTab === "proposals" ? (
            <div className="space-y-4">
              {myApplications.length === 0 ? (
                <div className="p-8 bg-surface/80 border border-surface-border rounded-xl text-center text-xs font-mono text-brand-muted">
                  You have not submitted any proposals yet. Browse open briefs to submit your first proposal.
                </div>
              ) : (
                myApplications.map((app) => (
                  <div
                    key={app.id}
                    className="bg-surface/80 border border-surface-border rounded-xl p-6 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="text-[11px] font-mono text-brand-muted uppercase">
                          {app.company_name || "Client Opportunity"}
                        </span>
                        <h3 className="text-base font-bold text-white">
                          {app.project_title || `Project ${app.project_id.slice(0, 8)}`}
                        </h3>
                      </div>
                      <span className="px-2.5 py-1 rounded text-[11px] font-mono uppercase bg-accent/15 text-accent border border-accent/30">
                        {app.status}
                      </span>
                    </div>
                    {app.pitch && (
                      <p className="text-xs text-brand-secondary whitespace-pre-line">
                        {app.pitch}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-4 text-[11px] font-mono text-brand-muted">
                      {(app.proposed_budget || app.proposed_rate) && (
                        <span>Rate/Budget: {app.proposed_budget || app.proposed_rate}</span>
                      )}
                      {app.estimated_timeline && <span>Timeline: {app.estimated_timeline}</span>}
                    </div>
                    {app.company_feedback && (
                      <div className="p-3 rounded bg-surface-elevated border border-accent/30 text-xs text-brand-secondary">
                        <span className="font-mono text-[10px] uppercase text-accent block mb-1">
                          {app.revision_requested ? "Clarification / Revision Requested" : "Client Note"}
                        </span>
                        {app.company_feedback}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {app.status === "accepted" && (
                        <Link href="/dashboard/designer/workspace">
                          <Button size="sm">Open Project Workspace</Button>
                        </Link>
                      )}
                      {["draft", "submitted", "under_review", "shortlisted", "interview"].includes(
                        app.status
                      ) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleWithdrawProposal(app.id)}
                          icon={<Undo2 className="w-3.5 h-3.5" />}
                        >
                          Withdraw Proposal
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {filteredProjects.length === 0 ? (
                <div className="p-8 bg-surface/80 border border-surface-border rounded-xl text-center text-xs font-mono text-brand-muted">
                  No opportunities match your current search or filter.
                </div>
              ) : (
                filteredProjects.map((proj) => {
                  const match = calculateMatch(proj, designer);
                  const isSaved = savedIds.includes(proj.id);
                  const alreadyApplied = appliedProjectIds.has(proj.id);

                  return (
                    <div
                      key={proj.id}
                      className="bg-surface/80 border border-surface-border rounded-xl p-6 sm:p-8 hover:border-accent/40 transition-all shadow-subtle flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                    >
                      <div className="space-y-2 max-w-2xl">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="font-medium text-xs text-brand font-mono uppercase">
                            {proj.companyName}
                          </span>
                          <span className="text-xs text-surface-border">•</span>
                          <span className="text-xs font-mono text-brand-muted">
                            {proj.industry} Sector
                          </span>
                          <span className="text-xs text-surface-border">•</span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-accent/10 text-accent border border-accent/20">
                            {proj.status}
                          </span>
                          {alreadyApplied && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              Proposal Submitted
                            </span>
                          )}
                        </div>

                        <h3 className="font-bold text-lg sm:text-xl text-white font-sans">
                          {proj.title}
                        </h3>

                        <p className="text-xs sm:text-sm text-brand-secondary line-clamp-2">
                          {proj.targetAudience ? `Target Audience: ${proj.targetAudience}` : "Open enterprise brief"}
                        </p>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {proj.requiredServices.map((srv) => (
                            <span
                              key={srv}
                              className="text-[11px] font-mono text-brand-secondary bg-surface-elevated px-2.5 py-0.5 rounded border border-surface-border/50"
                            >
                              {srv}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-brand-muted pt-2">
                          <span className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-brand-muted" />
                            Timeline: {proj.timeline}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1.5">
                            <DollarSign className="w-3.5 h-3.5 text-brand-muted" />
                            Budget: {proj.budgetRange}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0 border-t lg:border-t-0 pt-4 lg:pt-0 border-surface-border">
                        <MatchScore
                          score={match.score}
                          size="md"
                          showBreakdownToggle
                          breakdown={match.breakdown}
                          keyStrengths={match.keyStrengths}
                        />

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleSave(proj.id)}
                            aria-label={isSaved ? "Remove from saved opportunities" : "Save opportunity"}
                            className={`p-2 rounded-md border transition-colors ${
                              isSaved
                                ? "bg-accent/15 border-accent text-accent"
                                : "bg-surface-elevated border-surface-border text-brand-muted hover:text-brand"
                            }`}
                          >
                            <Bookmark className="w-4 h-4" />
                          </button>
                          <Button
                            size="sm"
                            onClick={() => {
                              setSelectedProject(proj);
                              setSubmitError(null);
                              setAiNotes(null);
                              setEstimatedTimeline(proj.timeline || "");
                              setProposalPitch(
                                `Hi ${proj.companyName} team, I've reviewed your brief for "${proj.title}". Based on my work with similar enterprise brands in ${proj.industry}, I'd be interested in discussing lead creative direction.`
                              );
                            }}
                            icon={<ArrowRight className="w-3.5 h-3.5" />}
                          >
                            {alreadyApplied ? "Update / View Brief" : "Submit Proposal"}
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </main>
      </div>

      {/* PROPOSAL / EXPRESS INTEREST MODAL */}
      {selectedProject && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="express-interest-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        >
          <div
            className="w-full max-w-lg bg-surface border border-surface-border rounded-xl shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-surface-border">
              <div>
                <span className="text-[10px] font-mono text-brand-muted uppercase tracking-wider block">
                  {selectedProject.companyName}
                </span>
                <h3 id="express-interest-title" className="font-semibold text-base text-white font-sans">
                  {selectedProject.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedProject(null)}
                className="p-1 text-brand-muted hover:text-brand"
                aria-label="Close express interest dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {submitted ? (
              <div className="p-8 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-accent mx-auto" />
                <h4 className="font-medium text-base text-brand">
                  Interest Expressed!
                </h4>
                <p className="text-xs text-brand-secondary font-mono">
                  Your pitch was sent to {selectedProject.companyName}. Redirecting to your messaging thread...
                </p>
              </div>
            ) : (
              <form onSubmit={handleApply} className="space-y-4">
                {submitError && (
                  <div className="p-3 rounded bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1">
                      Proposed Rate / Budget
                    </label>
                    <input
                      type="text"
                      value={proposedRate}
                      onChange={(e) => setProposedRate(e.target.value)}
                      placeholder={designer.dayRate || "$1,100/day"}
                      className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs text-brand focus:outline-none focus:border-accent/40"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1">
                      Estimated Delivery Timeline
                    </label>
                    <input
                      type="text"
                      value={estimatedTimeline}
                      onChange={(e) => setEstimatedTimeline(e.target.value)}
                      placeholder={selectedProject.timeline || "6–8 weeks"}
                      className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs text-brand focus:outline-none focus:border-accent/40"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium">
                      Cover Letter & Approach
                    </label>
                    <button
                      type="button"
                      onClick={handleAiProposalAssist}
                      disabled={aiAssisting}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-accent hover:underline disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {aiAssisting ? "Drafting..." : "AI Proposal Assistant"}
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    required
                    value={proposalPitch}
                    onChange={(e) => setProposalPitch(e.target.value)}
                    className="w-full p-3 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand placeholder-brand-muted focus:outline-none focus:border-accent/40 leading-relaxed font-sans"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1">
                    Relevant Experience & Case Study Highlights (Optional)
                  </label>
                  <input
                    type="text"
                    value={relevantExperience}
                    onChange={(e) => setRelevantExperience(e.target.value)}
                    placeholder="e.g., Led Series B enterprise identity systems across fintech"
                    className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs text-brand focus:outline-none focus:border-accent/40"
                  />
                </div>

                {aiNotes && (
                  <div className="p-3 bg-surface-elevated border border-accent/30 rounded text-[11px] text-brand-secondary space-y-1.5">
                    {aiNotes.notice && <p className="font-mono text-accent">{aiNotes.notice}</p>}
                    {aiNotes.warnings && aiNotes.warnings.length > 0 && (
                      <p className="text-amber-300">Note: {aiNotes.warnings.join(" ")}</p>
                    )}
                    {aiNotes.milestones && aiNotes.milestones.length > 0 && (
                      <p className="font-mono">Suggested milestones: {aiNotes.milestones.join(" -> ")}</p>
                    )}
                  </div>
                )}

                <div className="p-3 bg-surface-elevated border border-surface-border rounded text-[11px] text-brand-secondary font-mono">
                  Your rate ({proposedRate || designer.dayRate}) and published portfolio items are linked for review.
                </div>

                <div className="pt-2 border-t border-surface-border flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedProject(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={submitting}
                    onClick={() => submitProposal(true)}
                    icon={<FileText className="w-3.5 h-3.5" />}
                  >
                    Save Draft
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={submitting}
                    icon={<Send className="w-3.5 h-3.5" />}
                  >
                    {submitting ? "Submitting..." : "Submit Proposal"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
