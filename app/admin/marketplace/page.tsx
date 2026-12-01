"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  ShieldCheck,
  ShieldAlert,
  Scale,
  FileText,
  DollarSign,
  Award,
  Gift,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Plus,
} from "lucide-react";

export default function AdminMarketplaceOpsPage() {
  const [tab, setTab] = useState<"verifications" | "disputes" | "moderation" | "oversight" | "assessments" | "referrals">("verifications");
  const [verifications, setVerifications] = useState<any[]>([]);
  const [disputes, setDisputes] = useState<any[]>([]);
  const [moderation, setModeration] = useState<any>(null);
  const [oversight, setOversight] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");

  // New assessment form
  const [assTitle, setAssTitle] = useState("");
  const [assSkill, setAssSkill] = useState("");
  const [assPrompt, setAssPrompt] = useState("");
  const [assOptA, setAssOptA] = useState("");
  const [assOptB, setAssOptB] = useState("");
  const [assCorrect, setAssCorrect] = useState("A");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [v, d, m, o] = await Promise.all([
        fetch("/api/admin/marketplace/verifications").then((r) => r.json()),
        fetch("/api/admin/marketplace/disputes").then((r) => r.json()),
        fetch("/api/admin/marketplace/moderation").then((r) => r.json()),
        fetch("/api/admin/marketplace/oversight").then((r) => r.json()),
      ]);
      if (v?.success) setVerifications(v.requests || []);
      if (d?.success) setDisputes(d.disputes || []);
      if (m?.success) setModeration(m);
      if (o?.success) setOversight(o);
    } catch {
      setStatusMsg("Failed to fetch marketplace operations data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleVerifyDecision = async (requestId: string, decision: "approved" | "rejected" | "more_info_requested") => {
    const notes = window.prompt(`Optional admin review note for "${decision}":`) || "";
    const res = await fetch("/api/admin/marketplace/verifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, decision, notes }),
    }).then((r) => r.json());
    setStatusMsg(res.success ? `Verification marked ${decision}.` : res.error);
    loadAll();
  };

  const handleDisputeAction = async (disputeId: string, status: string) => {
    const resolutionNotes = window.prompt(`Resolution / audit note for "${status}":`) || "";
    const res = await fetch("/api/admin/marketplace/disputes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ disputeId, status, resolutionNotes }),
    }).then((r) => r.json());
    setStatusMsg(res.success ? `Dispute updated to ${status}.` : res.error);
    loadAll();
  };

  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/marketplace/oversight", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_assessment",
        title: assTitle,
        skillName: assSkill,
        questions: [
          {
            id: "q1",
            prompt: assPrompt,
            options: [assOptA, assOptB],
            correctAnswer: assCorrect === "A" ? assOptA : assOptB,
          },
        ],
      }),
    }).then((r) => r.json());
    if (res.success) {
      setStatusMsg("Skill assessment published.");
      setAssTitle("");
      setAssSkill("");
      setAssPrompt("");
      setAssOptA("");
      setAssOptB("");
      loadAll();
    } else {
      setStatusMsg(res.error);
    }
  };

  const analytics = oversight?.analytics || {};

  return (
    <div className="space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-950/70 border border-red-800/40 text-red-400 text-[10px] font-mono font-bold uppercase tracking-wider mb-2">
            <span>MARKETPLACE GOVERNANCE V5.0</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-light text-white tracking-tight">
            Trust, Safety, Financials & Marketplace Ops
          </h1>
        </div>
        <button
          onClick={loadAll}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-xs font-mono text-slate-300 hover:text-white"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Sync Telemetry</span>
        </button>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xl bg-white/[0.04] border border-white/15 text-xs font-mono text-emerald-300">
          {statusMsg}
        </div>
      )}

      {/* Real Marketplace Analytics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 font-mono text-xs">
        <div className="p-3.5 rounded-xl bg-[#0E1118] border border-white/10">
          <span className="text-[10px] text-slate-500 uppercase block">Users</span>
          <strong className="text-xl text-white">{analytics.total_users ?? 0}</strong>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0E1118] border border-white/10">
          <span className="text-[10px] text-slate-500 uppercase block">Verified</span>
          <strong className="text-xl text-emerald-400">{analytics.verified_users ?? 0}</strong>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0E1118] border border-white/10">
          <span className="text-[10px] text-slate-500 uppercase block">Opportunities</span>
          <strong className="text-xl text-white">{analytics.publishedOpportunities ?? 0}</strong>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0E1118] border border-white/10">
          <span className="text-[10px] text-slate-500 uppercase block">Active Projects</span>
          <strong className="text-xl text-white">{analytics.activeProjects ?? 0}</strong>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0E1118] border border-white/10">
          <span className="text-[10px] text-slate-500 uppercase block">Disputes</span>
          <strong className="text-xl text-red-400">{disputes.length}</strong>
        </div>
        <div className="p-3.5 rounded-xl bg-[#0E1118] border border-white/10">
          <span className="text-[10px] text-slate-500 uppercase block">Paid Volume</span>
          <strong className="text-xl text-emerald-400">${Number(analytics.verifiedPaymentVolume ?? 0).toLocaleString()}</strong>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-white/10">
        {[
          { key: "verifications", label: `Verifications (${verifications.length})`, icon: ShieldCheck },
          { key: "disputes", label: `Disputes (${disputes.length})`, icon: Scale },
          { key: "moderation", label: "Safety Moderation", icon: ShieldAlert },
          { key: "oversight", label: "Contracts & Invoices", icon: FileText },
          { key: "assessments", label: "Skill Assessments", icon: Award },
          { key: "referrals", label: "Referrals", icon: Gift },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key as any)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-mono uppercase whitespace-nowrap ${
                tab === t.key ? "bg-red-600 text-white font-bold" : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: VERIFICATION QUEUE */}
      {tab === "verifications" && (
        <div className="space-y-3">
          {verifications.length === 0 ? (
            <div className="p-10 text-center bg-[#0E1118] border border-white/10 rounded-2xl text-xs font-mono text-slate-400">
              No pending Talent or Company verification requests.
            </div>
          ) : (
            verifications.map((vr) => (
              <div key={vr.id} className="p-4 rounded-2xl bg-[#0E1118] border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-white font-bold">{vr.full_name} ({vr.account_type})</span>
                    <span className="px-2 py-0.5 rounded bg-white/5 text-slate-300 uppercase text-[10px]">{vr.category}</span>
                    <span className="px-2 py-0.5 rounded bg-amber-950/60 text-amber-300 uppercase text-[10px]">{vr.status}</span>
                  </div>
                  <div className="text-xs text-slate-400 font-mono">{vr.email} {vr.company_name ? `• ${vr.company_name}` : ""}</div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs font-mono">
                  <button onClick={() => handleVerifyDecision(vr.id, "approved")} className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white">
                    Approve
                  </button>
                  <button onClick={() => handleVerifyDecision(vr.id, "more_info_requested")} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white">
                    Request Info
                  </button>
                  <button onClick={() => handleVerifyDecision(vr.id, "rejected")} className="px-3 py-1.5 rounded-lg bg-red-800 hover:bg-red-700 text-white">
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: DISPUTES */}
      {tab === "disputes" && (
        <div className="space-y-3">
          {disputes.length === 0 ? (
            <div className="p-10 text-center bg-[#0E1118] border border-white/10 rounded-2xl text-xs font-mono text-slate-400">
              No marketplace disputes currently logged.
            </div>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="p-4 rounded-2xl bg-[#0E1118] border border-white/10 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-red-400 font-bold">{d.dispute_ref} — {d.project_title}</span>
                  <span className="px-2 py-0.5 rounded bg-white/10 text-white uppercase">{d.status}</span>
                </div>
                <p className="text-xs text-slate-300">{d.description}</p>
                <div className="text-[11px] font-mono text-slate-400">
                  Opened by: {d.opened_by_name} vs {d.respondent_name}
                </div>
                <div className="flex flex-wrap gap-2 pt-2 text-xs font-mono">
                  <button onClick={() => handleDisputeAction(d.id, "under_review")} className="px-3 py-1 rounded bg-white/10 text-white">Under Review</button>
                  <button onClick={() => handleDisputeAction(d.id, "escalated")} className="px-3 py-1 rounded bg-amber-800 text-white">Escalate</button>
                  <button onClick={() => handleDisputeAction(d.id, "resolved")} className="px-3 py-1 rounded bg-emerald-700 text-white">Mark Resolved</button>
                  <button onClick={() => handleDisputeAction(d.id, "closed")} className="px-3 py-1 rounded bg-slate-700 text-white">Close</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: SAFETY MODERATION */}
      {tab === "moderation" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-white font-mono uppercase">Safety Reports ({moderation?.reports?.length || 0})</h3>
            {(moderation?.reports || []).length === 0 ? (
              <div className="text-xs font-mono text-slate-400">No safety reports in queue.</div>
            ) : (
              moderation.reports.map((r: any) => (
                <div key={r.id} className="p-3 rounded-xl bg-black/30 border border-white/5 space-y-2 text-xs">
                  <div className="flex justify-between font-mono">
                    <span className="text-amber-400 uppercase">{r.target_type} • {r.category}</span>
                    <span className="text-slate-400">{r.status}</span>
                  </div>
                  <p className="text-slate-300">{r.reason}</p>
                  <div className="flex gap-2 font-mono">
                    <button
                      onClick={async () => {
                        await fetch("/api/admin/marketplace/moderation", {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "review_report", reportId: r.id, status: "action_taken", moderationNotes: "Reviewed by admin" }),
                        });
                        loadAll();
                      }}
                      className="px-2.5 py-1 rounded bg-red-700 text-white"
                    >
                      Mark Action Taken
                    </button>
                    <button
                      onClick={async () => {
                        await fetch("/api/admin/marketplace/moderation", {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "review_report", reportId: r.id, status: "dismissed", moderationNotes: "Dismissed" }),
                        });
                        loadAll();
                      }}
                      className="px-2.5 py-1 rounded bg-white/10 text-slate-300"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-white font-mono uppercase">Opportunity Moderation</h3>
            {(moderation?.opportunities || []).slice(0, 10).map((opp: any) => (
              <div key={opp.id} className="p-3 rounded-xl bg-black/30 border border-white/5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-white">{opp.title}</div>
                  <div className="text-slate-400 font-mono">{opp.company_name} • {opp.status}</div>
                </div>
                <div className="flex gap-1.5 font-mono">
                  <button
                    onClick={async () => {
                      await fetch("/api/admin/marketplace/moderation", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "moderate_opportunity", projectId: opp.id, status: opp.status === "Paused" ? "Active" : "Paused" }),
                      });
                      loadAll();
                    }}
                    className="px-2.5 py-1 rounded bg-white/10 text-white"
                  >
                    {opp.status === "Paused" ? "Resume" : "Pause"}
                  </button>
                  <button
                    onClick={async () => {
                      await fetch("/api/admin/marketplace/moderation", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "moderate_opportunity", projectId: opp.id, status: "Closed", reason: "Moderated by admin" }),
                      });
                      loadAll();
                    }}
                    className="px-2.5 py-1 rounded bg-red-800 text-white"
                  >
                    Close
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: CONTRACTS & INVOICES OVERSIGHT */}
      {tab === "oversight" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-white font-mono uppercase">Contracts ({oversight?.contracts?.length || 0})</h3>
            {(oversight?.contracts || []).length === 0 ? (
              <div className="text-xs font-mono text-slate-400">No contracts issued yet.</div>
            ) : (
              oversight.contracts.map((c: any) => (
                <div key={c.id} className="p-3 rounded-xl bg-black/30 border border-white/5 text-xs font-mono">
                  <div className="text-white font-bold">{c.title} (v{c.current_version})</div>
                  <div className="text-slate-400">{c.company_name} ↔ {c.talent_name} · Status: {c.status}</div>
                </div>
              ))
            )}
          </div>

          <div className="p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-white font-mono uppercase">Invoices & Payment Reconciliation ({oversight?.invoices?.length || 0})</h3>
            {(oversight?.invoices || []).length === 0 ? (
              <div className="text-xs font-mono text-slate-400">No invoices generated yet.</div>
            ) : (
              oversight.invoices.map((inv: any) => (
                <div key={inv.id} className="p-3 rounded-xl bg-black/30 border border-white/5 text-xs font-mono">
                  <div className="text-white font-bold">{inv.invoice_number} — {inv.currency} {Number(inv.total_amount).toFixed(2)}</div>
                  <div className="text-slate-400">{inv.company_name} → {inv.talent_name} · Status: {inv.status}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 5: SKILL ASSESSMENTS QUESTION BANK */}
      {tab === "assessments" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateAssessment} className="lg:col-span-5 p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-white font-mono uppercase">Publish Skill Assessment</h3>
            <input required value={assTitle} onChange={(e) => setAssTitle(e.target.value)} placeholder="Assessment Title" className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white" />
            <input required value={assSkill} onChange={(e) => setAssSkill(e.target.value)} placeholder="Skill Name (e.g., Brand Systems)" className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white" />
            <input required value={assPrompt} onChange={(e) => setAssPrompt(e.target.value)} placeholder="Question Prompt" className="w-full px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white" />
            <div className="grid grid-cols-2 gap-2">
              <input required value={assOptA} onChange={(e) => setAssOptA(e.target.value)} placeholder="Option A" className="px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white" />
              <input required value={assOptB} onChange={(e) => setAssOptB(e.target.value)} placeholder="Option B" className="px-3 py-2 rounded-lg bg-white/[0.04] border border-white/10 text-xs text-white" />
            </div>
            <select value={assCorrect} onChange={(e) => setAssCorrect(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#0A0D14] border border-white/10 text-xs text-white font-mono">
              <option value="A">Correct Answer: Option A</option>
              <option value="B">Correct Answer: Option B</option>
            </select>
            <button type="submit" className="w-full py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-mono font-bold">
              Publish Assessment
            </button>
          </form>

          <div className="lg:col-span-7 p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
            <h3 className="text-sm font-bold text-white font-mono uppercase">Active Assessments ({oversight?.assessments?.length || 0})</h3>
            {(oversight?.assessments || []).map((a: any) => (
              <div key={a.id} className="p-3 rounded-xl bg-black/30 border border-white/5 flex justify-between text-xs font-mono">
                <div>
                  <div className="text-white font-bold">{a.title}</div>
                  <div className="text-slate-400">{a.skill_name} · Pass: {a.passing_score}%</div>
                </div>
                <span className="text-emerald-400">{a.attempt_count || 0} attempts</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: REFERRALS */}
      {tab === "referrals" && (
        <div className="p-5 rounded-2xl bg-[#0E1118] border border-white/10 space-y-3">
          <h3 className="text-sm font-bold text-white font-mono uppercase">Referral Tracking & Rewards ({oversight?.referrals?.length || 0})</h3>
          {(oversight?.referrals || []).length === 0 ? (
            <div className="text-xs font-mono text-slate-400">No referral attributions logged yet.</div>
          ) : (
            oversight.referrals.map((ref: any) => (
              <div key={ref.id} className="p-3 rounded-xl bg-black/30 border border-white/5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div>
                  <span className="text-white font-bold">{ref.referrer_name}</span> → <span className="text-slate-300">{ref.referred_name}</span> ({ref.referral_code})
                  <div className="text-[11px] text-slate-400">Status: {ref.status} · Reward: {ref.reward_status}</div>
                </div>
                <button
                  onClick={async () => {
                    await fetch("/api/admin/marketplace/oversight", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "update_referral", referralId: ref.id, status: "qualified", rewardStatus: "pending_approval" }),
                    });
                    loadAll();
                  }}
                  className="px-3 py-1 rounded bg-emerald-700 text-white"
                >
                  Qualify Referral
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
