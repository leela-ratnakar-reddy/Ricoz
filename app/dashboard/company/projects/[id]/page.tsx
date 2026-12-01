"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { Button } from "@/components/Button";
import { Badge } from "@/components/Badge";
import { MatchScore } from "@/components/MatchScore";
import { EmptyState } from "@/components/EmptyState";
import {
  getProjectById,
  getDesigners,
  isShortlisted,
  toggleShortlist,
} from "@/lib/storage";
import { rankDesignersForProject } from "@/lib/matching";
import { Project, MatchResult } from "@/types";
import {
  ArrowLeft,
  Heart,
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
  PauseCircle,
  PlayCircle,
  Lock,
  Briefcase,
  UserCheck,
  XCircle,
  MessageCircleQuestion,
} from "lucide-react";

interface ReceivedProposal {
  id: string;
  talent_user_id: string;
  talent_name?: string;
  talent_email?: string;
  pitch?: string;
  proposed_rate?: string;
  proposed_budget?: string;
  estimated_timeline?: string;
  relevant_experience?: string;
  status: string;
  company_feedback?: string | null;
  revision_requested?: boolean;
  created_at?: string;
}

export default function ProjectDetailsPage() {
  const params = useParams();
  const projectId = params.id as string;

  const [project, setProject] = useState<Project | null>(null);
  const [rankedMatches, setRankedMatches] = useState<MatchResult[]>([]);
  const [shortlistMap, setShortlistMap] = useState<Record<string, boolean>>({});
  const [proposals, setProposals] = useState<ReceivedProposal[]>([]);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadProposals = () => {
    if (!projectId) return;
    fetch(`/api/user/applications?projectId=${encodeURIComponent(projectId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && Array.isArray(data.applications)) {
          setProposals(data.applications);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (projectId) {
      const p = getProjectById(projectId);
      const designers = getDesigners();

      if (p) {
        setProject(p);
        const results = rankDesignersForProject(p, designers);
        setRankedMatches(results);

        const initialMap: Record<string, boolean> = {};
        designers.forEach((d) => {
          initialMap[d.id] = isShortlisted(d.id);
        });
        setShortlistMap(initialMap);
      }

      // Also query backend API for live updates
      fetch(`/api/user/projects/${projectId}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.success && data?.project) {
            const bp = data.project;
            const mapped: Project = {
              id: bp.id,
              title: bp.title,
              companyId: bp.company_user_id || "comp-user",
              companyName: bp.company_name,
              industry: bp.industry,
              status: bp.status,
              timeline: bp.timeline,
              startDate: bp.start_date || "Within 2 weeks",
              budgetRange: bp.budget_range,
              budgetTier: bp.budget_tier,
              rebrandingGoals: bp.rebranding_goals || [],
              targetAudience: bp.target_audience || bp.description || "",
              brandPersonality: bp.brand_personality || [],
              requiredServices: bp.required_services || [],
              preferredStyles: bp.preferred_styles || [],
              availabilityRequirement: bp.availability_requirement || "Immediate",
              createdAt: bp.created_at,
            };
            setProject(mapped);
            setRankedMatches(rankDesignersForProject(mapped, designers));
          }
        })
        .catch(() => {});

      loadProposals();
    }
  }, [projectId]);

  const handleLifecycleChange = async (newStatus: string) => {
    if (!project) return;
    setUpdatingStatus(true);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/user/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (data?.success) {
        setProject({ ...project, status: newStatus as Project["status"] });
        setActionNotice(`Opportunity status updated to "${newStatus}".`);
      } else {
        setActionNotice(data?.error || "Could not update opportunity status.");
      }
    } catch {
      setActionNotice("Network error updating status.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleProposalAction = async (
    applicationId: string,
    status: string,
    requestRevision = false
  ) => {
    const feedback = requestRevision
      ? window.prompt("Enter clarification questions or revision details for the applicant:")
      : undefined;
    if (requestRevision && !feedback?.trim()) return;

    setActionNotice(null);
    try {
      const res = await fetch(`/api/user/applications/${applicationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          feedback: feedback || undefined,
          requestRevision,
        }),
      });
      const data = await res.json();
      if (data?.success) {
        setActionNotice(
          status === "accepted"
            ? "Proposal accepted and project collaboration workspace initialized."
            : `Proposal updated to ${status}.`
        );
        loadProposals();
      } else {
        setActionNotice(data?.error || "Could not update proposal.");
      }
    } catch {
      setActionNotice("Network error updating proposal.");
    }
  };

  if (!project) {
    return (
      <div className="min-h-screen flex flex-col bg-background text-brand">
        <Navbar />
        <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
          <DashboardSidebar role="company" />
          <main className="flex-1 p-10">
            <EmptyState
              title="Project brief not found"
              description="This project brief may have been deleted or does not exist."
              actionLabel="Return to projects"
              actionHref="/dashboard/company/projects"
            />
          </main>
        </div>
        <Footer />
      </div>
    );
  }

  const handleToggleShortlist = (designerId: string) => {
    const nextState = toggleShortlist(designerId);
    setShortlistMap((prev) => ({ ...prev, [designerId]: nextState }));
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-brand">
      <Navbar />

      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="company" />

        <main className="flex-1 p-6 lg:p-10 overflow-y-auto">
          {/* BREADCRUMB */}
          <div className="mb-6">
            <Link
              href="/dashboard/company/projects"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-brand-muted hover:text-brand transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to all projects</span>
            </Link>
          </div>

          {/* PROJECT HEADER CARD */}
          <div className="bg-surface/80 border border-surface-border rounded-xl p-6 sm:p-8 mb-10 shadow-subtle">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6 pb-6 border-b border-surface-border">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <span className="px-2.5 py-0.5 rounded text-[11px] font-mono font-medium bg-accent/10 text-accent border border-accent/20">
                    Status: {project.status}
                  </span>
                  <span className="text-xs font-mono text-brand-secondary">
                    {project.industry} Sector
                  </span>
                </div>

                <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white font-sans">
                  {project.title}
                </h1>

                <p className="text-sm text-brand-secondary font-mono">
                  {project.companyName} • Created on {project.createdAt}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button
                  href="/dashboard/company/workspace"
                  variant="secondary"
                  size="sm"
                  icon={<Briefcase className="w-3.5 h-3.5" />}
                >
                  Project Workspace
                </Button>
                {project.status === "Paused" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={updatingStatus}
                    onClick={() => handleLifecycleChange("Discovery")}
                    icon={<PlayCircle className="w-3.5 h-3.5" />}
                  >
                    Reopen
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={updatingStatus}
                    onClick={() => handleLifecycleChange("Paused")}
                    icon={<PauseCircle className="w-3.5 h-3.5" />}
                  >
                    Pause
                  </Button>
                )}
                {project.status !== "Closed" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={updatingStatus}
                    onClick={() => handleLifecycleChange("Closed")}
                    icon={<Lock className="w-3.5 h-3.5" />}
                  >
                    Close Brief
                  </Button>
                )}
                <Button
                  href="/dashboard/company/messages"
                  variant="outline"
                  size="sm"
                  icon={<MessageSquare className="w-3.5 h-3.5" />}
                >
                  Messages
                </Button>
              </div>
            </div>

            {actionNotice && (
              <div className="mt-4 p-3 rounded bg-accent/10 border border-accent/30 text-xs font-mono text-brand">
                {actionNotice}
              </div>
            )}

            {/* METRICS & PARAMETERS GRID */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-6 text-xs">
              <div>
                <span className="font-mono uppercase text-brand-muted block mb-1">
                  Budget Parameters
                </span>
                <span className="font-mono font-medium text-brand text-sm">
                  {project.budgetTier} ({project.budgetRange})
                </span>
              </div>

              <div>
                <span className="font-mono uppercase text-brand-muted block mb-1">
                  Timeline
                </span>
                <span className="font-mono font-medium text-brand text-sm">
                  {project.timeline}
                </span>
              </div>

              <div>
                <span className="font-mono uppercase text-brand-muted block mb-1">
                  Start Date
                </span>
                <span className="font-mono font-medium text-brand text-sm">
                  {project.startDate}
                </span>
              </div>

              <div>
                <span className="font-mono uppercase text-brand-muted block mb-1">
                  Availability Rule
                </span>
                <span className="font-mono font-medium text-brand text-sm">
                  {project.availabilityRequirement}
                </span>
              </div>
            </div>

            {/* REQUIREMENTS & PERSONALITY CHIPS */}
            <div className="mt-8 pt-6 border-t border-surface-border space-y-4">
              <div>
                <span className="text-xs font-mono uppercase text-brand-muted font-medium block mb-2">
                  Target Audience
                </span>
                <p className="text-xs text-brand-secondary leading-relaxed font-sans">
                  {project.targetAudience}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <span className="text-xs font-mono uppercase text-brand-muted font-medium block mb-2">
                    Required Disciplines
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {project.requiredServices.map((srv) => (
                      <span
                        key={srv}
                        className="bg-surface-elevated text-brand border border-surface-border px-2.5 py-1 rounded text-xs font-mono font-medium"
                      >
                        {srv}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-xs font-mono uppercase text-brand-muted font-medium block mb-2">
                    Brand Personality Attributes
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {project.brandPersonality.map((pers) => (
                      <Badge key={pers} variant="neutral" size="sm">
                        {pers}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RECEIVED PROPOSALS SECTION */}
          <div className="mb-12 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-mono text-xs uppercase tracking-widest text-accent font-medium">
                  PROPOSAL INBOX
                </span>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white font-sans mt-1">
                  Received Proposals ({proposals.length})
                </h2>
              </div>
              <Button href="/dashboard/company/workspace" size="sm" variant="outline">
                Manage Accepted Workspaces
              </Button>
            </div>

            {proposals.length === 0 ? (
              <div className="bg-surface/80 border border-surface-border rounded-xl p-6 text-xs font-mono text-brand-muted">
                No proposals submitted to this brief yet. Once talent submits a proposal or responds to an invitation, you can shortlist, request clarifications, or accept them directly here.
              </div>
            ) : (
              <div className="space-y-3">
                {proposals.map((prop) => (
                  <div
                    key={prop.id}
                    className="bg-surface/80 border border-surface-border rounded-xl p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-white">
                          {prop.talent_name || `Applicant ${prop.talent_user_id.slice(0, 8)}`}
                        </h3>
                        <p className="text-[11px] font-mono text-brand-muted">
                          {prop.proposed_budget || prop.proposed_rate || "Rate flexible"}
                          {prop.estimated_timeline ? ` • ${prop.estimated_timeline}` : ""}
                        </p>
                      </div>
                      <span className="px-2.5 py-0.5 rounded text-[10px] font-mono uppercase bg-accent/15 text-accent border border-accent/30">
                        {prop.status}
                      </span>
                    </div>

                    {prop.pitch && (
                      <p className="text-xs text-brand-secondary whitespace-pre-line">
                        {prop.pitch}
                      </p>
                    )}

                    {prop.company_feedback && (
                      <p className="text-[11px] font-mono text-brand-muted bg-surface-elevated p-2.5 rounded border border-surface-border">
                        Feedback sent: {prop.company_feedback}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      {prop.status !== "accepted" && prop.status !== "withdrawn" && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleProposalAction(prop.id, "accepted")}
                            icon={<UserCheck className="w-3.5 h-3.5" />}
                          >
                            Accept & Start Workspace
                          </Button>
                          {prop.status !== "shortlisted" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => handleProposalAction(prop.id, "shortlisted")}
                            >
                              Shortlist
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleProposalAction(prop.id, "under_review", true)}
                            icon={<MessageCircleQuestion className="w-3.5 h-3.5" />}
                          >
                            Request Clarification
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleProposalAction(prop.id, "rejected")}
                            icon={<XCircle className="w-3.5 h-3.5" />}
                          >
                            Decline
                          </Button>
                        </>
                      )}
                      {prop.status === "accepted" && (
                        <Button href="/dashboard/company/workspace" size="sm">
                          Open Project Workspace
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* RECOMMENDED CREATIVE TALENT SECTION */}
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
                  <span className="font-mono text-xs uppercase tracking-widest text-accent font-medium">
                    MATCH ENGINE
                  </span>
                </div>
                <h2 className="text-xl sm:text-3xl font-bold tracking-tight text-white font-sans mt-1">
                  Recommended Creative Talent
                </h2>
                <p className="text-xs text-brand-muted mt-0.5 font-mono">
                  Ranked by sector mastery, senior experience, stylistic synergy, and budget tier.
                </p>
              </div>

              <span className="text-xs font-mono text-brand-muted hidden sm:inline">
                {rankedMatches.length} Evaluated Candidates
              </span>
            </div>

            <div className="space-y-4">
              {rankedMatches.slice(0, 8).map(({ designer, score, breakdown, keyStrengths }) => {
                const isSaved = shortlistMap[designer.id] || false;

                return (
                  <div
                    key={designer.id}
                    className="bg-surface/80 border border-surface-border rounded-xl p-6 hover:border-accent/40 transition-all shadow-subtle flex flex-col md:flex-row md:items-center justify-between gap-6"
                  >
                    {/* Left: Designer Monogram & Info */}
                    <div className="flex items-start gap-4 min-w-0 flex-1">
                      <div className="w-14 h-14 rounded-full bg-surface-elevated text-brand font-mono text-base font-bold flex items-center justify-center shrink-0 border border-surface-border">
                        {designer.initials}
                      </div>

                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/talent/${designer.id}`}
                            className="font-medium text-base text-brand hover:text-accent transition-colors"
                          >
                            {designer.name}
                          </Link>
                          {designer.verified && (
                            <span title="Vetted Senior Lead">
                              <ShieldCheck className="w-4 h-4 text-accent" />
                            </span>
                          )}
                          <span className="text-xs text-surface-border">•</span>
                          <span className="text-xs text-brand-muted font-mono">
                            {designer.location}
                          </span>
                        </div>

                        <p className="text-xs font-medium text-brand-secondary">
                          {designer.role} —{" "}
                          <span className="text-brand-muted font-normal font-mono">
                            {designer.yearsExperience} yrs experience
                          </span>
                        </p>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {designer.skills.slice(0, 3).map((s) => (
                            <Badge key={s} variant="subtle" size="sm">
                              {s}
                            </Badge>
                          ))}
                        </div>

                        {/* Match Strengths list */}
                        <div className="flex flex-wrap items-center gap-3 pt-2 text-[11px] text-brand-secondary">
                          {keyStrengths.map((ks, i) => (
                            <span key={i} className="flex items-center gap-1 font-mono">
                              <CheckCircle2 className="w-3 h-3 text-accent shrink-0" />
                              <span>{ks}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Right: Match Score Breakdown & CTAs */}
                    <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row items-start sm:items-center md:items-end lg:items-center gap-4 shrink-0 border-t md:border-t-0 pt-4 md:pt-0 border-surface-border">
                      <div className="flex flex-col items-start md:items-end">
                        <MatchScore
                          score={score}
                          size="md"
                          showBreakdownToggle
                          breakdown={breakdown}
                          keyStrengths={keyStrengths}
                        />
                        <span className="text-[10px] font-mono text-brand-muted mt-1">
                          Click for breakdown
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleShortlist(designer.id)}
                          className={`p-2 rounded border transition-colors ${
                            isSaved
                              ? "bg-accent/10 border-accent/40 text-accent"
                              : "bg-surface-elevated border-surface-border text-brand-muted hover:text-brand"
                          }`}
                          title={isSaved ? "Shortlisted" : "Add to Shortlist"}
                        >
                          <Heart
                            className={`w-4 h-4 ${isSaved ? "fill-accent text-accent" : ""}`}
                          />
                        </button>

                        <Button
                          href={`/talent/${designer.id}`}
                          variant="secondary"
                          size="sm"
                        >
                          Profile
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </main>
      </div>

      <Footer />
    </div>
  );
}
