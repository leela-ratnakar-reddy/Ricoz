"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  DollarSign,
  Star,
  AlertTriangle,
  Plus,
  Download,
  Upload,
  RefreshCw,
  ShieldCheck,
  ListTodo,
  Layers,
  Send,
} from "lucide-react";

interface WorkspaceProps {
  role: "company" | "talent";
}

export const ProjectWorkspaceView: React.FC<WorkspaceProps> = ({ role }) => {
  const [projects, setProjects] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState<any>(null);
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"overview" | "milestones" | "tasks" | "deliverables" | "contracts" | "invoices" | "reviews" | "disputes">("overview");
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Forms state
  const [msTitle, setMsTitle] = useState("");
  const [msAmount, setMsAmount] = useState("1500");
  const [taskTitle, setTaskTitle] = useState("");
  const [delTitle, setDelTitle] = useState("");
  const [delNotes, setDelNotes] = useState("");
  const [delLink, setDelLink] = useState("");
  const [uploadingFile, setUploadingFile] = useState(false);

  // Contract form
  const [contractTitle, setContractTitle] = useState("");
  const [contractScope, setContractScope] = useState("");
  const [contractTerms, setContractTerms] = useState("Milestone-based invoicing upon explicit deliverable approval.");

  // Invoice form
  const [invDesc, setInvDesc] = useState("");
  const [invPrice, setInvPrice] = useState("1500");
  const [invTaxRate, setInvTaxRate] = useState("0");

  // Review form
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");

  // Dispute form
  const [disputeCat, setDisputeCat] = useState("deliverable_quality");
  const [disputeDesc, setDisputeDesc] = useState("");

  const flash = (type: "ok" | "err", text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 5000);
  };

  const loadProjects = useCallback(async () => {
    try {
      setLoading(true);
      const [wsRes, invRes] = await Promise.all([
        fetch("/api/user/workspace").then((r) => r.json()),
        fetch("/api/user/invoices").then((r) => r.json()),
      ]);
      if (invRes?.providerStatus) setProviderStatus(invRes.providerStatus);
      if (wsRes?.success && Array.isArray(wsRes.projects)) {
        setProjects(wsRes.projects);
        if (wsRes.projects.length > 0 && !selectedId) {
          setSelectedId(wsRes.projects[0].id);
        }
      }
    } catch {
      flash("err", "Unable to load project workspace list.");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const loadProjectDetails = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/user/workspace/${id}`).then((r) => r.json());
      if (res?.success) {
        setDetails(res);
      }
    } catch {
      flash("err", "Unable to load workspace details.");
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    if (selectedId) loadProjectDetails(selectedId);
  }, [selectedId, loadProjectDetails]);

  const postWorkspaceAction = async (payload: any, successText: string) => {
    if (!selectedId) return;
    try {
      const res = await fetch(`/api/user/workspace/${selectedId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).then((r) => r.json());

      if (res.success) {
        flash("ok", successText);
        loadProjectDetails(selectedId);
        loadProjects();
      } else {
        flash("err", res.error || "Operation failed.");
      }
    } catch {
      flash("err", "Network error executing workspace action.");
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedId) return;
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("entityType", "deliverable");
      fd.append("entityId", selectedId);
      fd.append("visibility", "private");

      const res = await fetch("/api/user/storage", { method: "POST", body: fd }).then((r) => r.json());
      if (res.success && res.file) {
        setDelLink(res.file.key);
        flash("ok", `Uploaded ${res.file.fileName} securely.`);
      } else {
        flash("err", res.error || "Storage bucket not configured — attach external link instead.");
      }
    } catch {
      flash("err", "File upload failed.");
    } finally {
      setUploadingFile(false);
    }
  };

  const proj = details?.project;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E6D8CF]">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-accent font-semibold mb-1">
            PROJECT COLLABORATION WORKSPACE
          </div>
          <h1 className="font-serif text-2xl sm:text-4xl font-normal tracking-tight text-espresso">
            Active Mandates & Execution
          </h1>
          <p className="text-xs text-muted font-sans mt-1">
            Manage milestones, deliverables, contracts, invoices, reviews, and dispute resolution.
          </p>
        </div>

        <button
          onClick={() => {
            loadProjects();
            if (selectedId) loadProjectDetails(selectedId);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#E6D8CF] text-xs font-mono text-espresso hover:border-accent"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl text-xs font-mono border ${
            statusMsg.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center bg-[#FFF9F3] border border-[#E6D8CF] rounded-2xl text-xs font-mono text-muted">
          Loading workspace projects...
        </div>
      ) : projects.length === 0 ? (
        <div className="p-12 text-center bg-[#FFF9F3] border border-[#E6D8CF] rounded-2xl space-y-2">
          <Briefcase className="w-7 h-7 text-accent mx-auto" />
          <h3 className="font-serif text-lg text-espresso">No Active Workspace Projects</h3>
          <p className="text-xs text-muted max-w-md mx-auto">
            {role === "company"
              ? "Accept a talent proposal inside your published opportunity to initiate a live collaboration workspace."
              : "Once a company accepts one of your submitted proposals, your shared collaboration workspace appears here."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left sidebar project selector */}
          <div className="lg:col-span-4 space-y-2.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-taupe font-semibold">
              Your Projects ({projects.length})
            </div>
            {projects.map((p) => {
              const active = p.id === selectedId;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all ${
                    active
                      ? "bg-[#FFF9F3] border-accent shadow-xs"
                      : "bg-white border-[#E6D8CF] hover:border-accent/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-white border border-[#E6D8CF] text-accent font-semibold">
                      {p.status}
                    </span>
                    <span className="text-[10px] font-mono text-muted">{p.completion_percentage || 0}%</span>
                  </div>
                  <div className="font-serif text-base text-espresso font-medium truncate">{p.title}</div>
                  <div className="text-[11px] text-muted font-mono mt-1 truncate">
                    {role === "company" ? `Talent: ${p.talent_name}` : `Client: ${p.company_name || p.company_contact_name}`}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Main Workspace Area */}
          <div className="lg:col-span-8 bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-6 shadow-2xs">
            {proj ? (
              <>
                {/* Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-3 border-b border-[#E6D8CF]">
                  {[
                    { key: "overview", label: "Overview" },
                    { key: "milestones", label: `Milestones (${details.milestones?.length || 0})` },
                    { key: "tasks", label: `Tasks (${details.tasks?.length || 0})` },
                    { key: "deliverables", label: `Deliverables (${details.deliverables?.length || 0})` },
                    { key: "contracts", label: `Contracts (${details.contracts?.length || 0})` },
                    { key: "invoices", label: `Invoices (${details.invoices?.length || 0})` },
                    { key: "reviews", label: "Reviews" },
                    { key: "disputes", label: "Disputes" },
                  ].map((t) => (
                    <button
                      key={t.key}
                      onClick={() => setTab(t.key as any)}
                      className={`px-3 py-1.5 rounded-full text-xs font-mono whitespace-nowrap transition-colors ${
                        tab === t.key
                          ? "bg-accent text-[#FFF9F3] font-semibold"
                          : "text-muted hover:text-espresso hover:bg-[#FFF9F3]"
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* 1. OVERVIEW */}
                {tab === "overview" && (
                  <div className="space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="font-serif text-2xl text-espresso">{proj.title}</h2>
                        <p className="text-xs text-muted mt-1">{proj.description}</p>
                      </div>
                      <div className="text-right font-mono text-xs shrink-0">
                        <div className="text-accent font-bold">
                          {proj.currency} {Number(proj.budget_amount || 0).toLocaleString()}
                        </div>
                        <div className="text-muted">Status: {proj.status}</div>
                      </div>
                    </div>

                    <div className="bg-[#FFF9F3] border border-[#E6D8CF] rounded-xl p-4 space-y-2">
                      <div className="flex justify-between text-xs font-mono">
                        <span className="text-espresso">Milestone Completion Progress</span>
                        <span className="text-accent font-bold">{proj.completion_percentage || 0}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-[#E6D8CF] overflow-hidden">
                        <div className="h-full bg-accent transition-all" style={{ width: `${proj.completion_percentage || 0}%` }} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono">
                      <div className="p-3 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                        <span className="text-muted block text-[10px]">Company</span>
                        <strong className="text-espresso">{proj.company_name || proj.company_contact_name}</strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                        <span className="text-muted block text-[10px]">Assigned Talent</span>
                        <strong className="text-espresso">{proj.talent_name}</strong>
                      </div>
                      <div className="p-3 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                        <span className="text-muted block text-[10px]">Start Date</span>
                        <strong className="text-espresso">{proj.start_date || "Active"}</strong>
                      </div>
                    </div>

                    {role === "company" && proj.status !== "completed" && (
                      <div className="pt-3 border-t border-[#E6D8CF] flex flex-wrap gap-2 items-center justify-between">
                        <span className="text-xs text-muted font-sans">
                          Explicit approval is required to mark this project Completed and unlock reviews.
                        </span>
                        <div className="flex gap-2">
                          <button
                            onClick={() => postWorkspaceAction({ action: "update_project_status", status: "on_hold" }, "Project placed on hold.")}
                            className="px-3 py-1.5 rounded-full border border-[#E6D8CF] text-xs font-mono text-espresso hover:border-accent"
                          >
                            Put On Hold
                          </button>
                          <button
                            onClick={() => postWorkspaceAction({ action: "update_project_status", status: "completed" }, "Project marked Completed! Two-sided reviews unlocked.")}
                            className="px-4 py-1.5 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold hover:bg-[#3E1012]"
                          >
                            Mark Project Completed
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 2. MILESTONES */}
                {tab === "milestones" && (
                  <div className="space-y-4">
                    <div className="flex gap-2 flex-wrap">
                      <input
                        type="text"
                        placeholder="Milestone title (e.g., Brand System V1)"
                        value={msTitle}
                        onChange={(e) => setMsTitle(e.target.value)}
                        className="flex-1 min-w-[180px] px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs text-espresso"
                      />
                      <input
                        type="number"
                        placeholder="Amount"
                        value={msAmount}
                        onChange={(e) => setMsAmount(e.target.value)}
                        className="w-28 px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs text-espresso font-mono"
                      />
                      <button
                        onClick={() => {
                          if (!msTitle.trim()) return;
                          postWorkspaceAction({ action: "create_milestone", title: msTitle, amount: Number(msAmount) }, "Milestone created.");
                          setMsTitle("");
                        }}
                        className="px-4 py-2 rounded-xl bg-accent text-[#FFF9F3] text-xs font-semibold flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Milestone
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {(details.milestones || []).length === 0 ? (
                        <div className="text-xs text-muted font-mono py-6 text-center">No milestones defined yet.</div>
                      ) : (
                        details.milestones.map((m: any) => (
                          <div key={m.id} className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <div className="font-semibold text-sm text-espresso">{m.title}</div>
                              <div className="text-[11px] font-mono text-muted">
                                Amount: ${Number(m.amount || 0).toLocaleString()} • Status: {m.status} • Revisions: {m.revision_count || 0}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              {role === "talent" && m.status !== "approved" && (
                                <button
                                  onClick={() => postWorkspaceAction({ action: "update_milestone_status", milestoneId: m.id, status: "submitted" }, "Milestone submitted for approval.")}
                                  className="px-3 py-1.5 rounded-full bg-accent text-[#FFF9F3] text-xs font-mono"
                                >
                                  Submit Work
                                </button>
                              )}
                              {role === "company" && m.status !== "approved" && (
                                <>
                                  <button
                                    onClick={() => postWorkspaceAction({ action: "update_milestone_status", milestoneId: m.id, status: "revision_requested", feedback: "Please address revision notes." }, "Revision requested.")}
                                    className="px-3 py-1.5 rounded-full border border-[#E6D8CF] bg-white text-xs font-mono text-espresso"
                                  >
                                    Request Revision
                                  </button>
                                  <button
                                    onClick={() => postWorkspaceAction({ action: "update_milestone_status", milestoneId: m.id, status: "approved" }, "Milestone approved!")}
                                    className="px-3 py-1.5 rounded-full bg-emerald-700 text-white text-xs font-mono"
                                  >
                                    Approve
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* 3. TASKS */}
                {tab === "tasks" && (
                  <div className="space-y-4">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Add workspace task..."
                        value={taskTitle}
                        onChange={(e) => setTaskTitle(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs text-espresso"
                      />
                      <button
                        onClick={() => {
                          if (!taskTitle.trim()) return;
                          postWorkspaceAction({ action: "create_task", title: taskTitle }, "Task created.");
                          setTaskTitle("");
                        }}
                        className="px-4 py-2 rounded-xl bg-accent text-[#FFF9F3] text-xs font-semibold"
                      >
                        Add Task
                      </button>
                    </div>

                    <div className="space-y-2">
                      {(details.tasks || []).map((t: any) => (
                        <div key={t.id} className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] flex items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-medium text-espresso">{t.title}</div>
                            <div className="text-[10px] font-mono text-muted uppercase">Priority: {t.priority} • Status: {t.status}</div>
                          </div>
                          <select
                            value={t.status}
                            onChange={(e) => postWorkspaceAction({ action: "update_task", taskId: t.id, status: e.target.value }, "Task status updated.")}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E6D8CF] bg-white text-xs font-mono text-espresso"
                          >
                            <option value="todo">To Do</option>
                            <option value="in_progress">In Progress</option>
                            <option value="review">In Review</option>
                            <option value="completed">Completed</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 4. DELIVERABLES */}
                {tab === "deliverables" && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] space-y-3">
                      <div className="text-xs font-mono font-bold text-espresso uppercase">Submit Deliverable Package</div>
                      <input
                        type="text"
                        placeholder="Deliverable title (e.g., Identity Guidelines PDF)"
                        value={delTitle}
                        onChange={(e) => setDelTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs text-espresso"
                      />
                      <textarea
                        rows={2}
                        placeholder="Delivery summary & version notes..."
                        value={delNotes}
                        onChange={(e) => setDelNotes(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs text-espresso"
                      />
                      <div className="flex flex-wrap gap-2 items-center">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6D8CF] bg-white text-xs font-mono text-espresso cursor-pointer hover:border-accent">
                          <Upload className="w-3.5 h-3.5" />
                          <span>{uploadingFile ? "Uploading..." : "Upload File"}</span>
                          <input type="file" className="hidden" onChange={handleFileUpload} disabled={uploadingFile} />
                        </label>
                        <input
                          type="text"
                          placeholder="Or file key / reference link..."
                          value={delLink}
                          onChange={(e) => setDelLink(e.target.value)}
                          className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-[#E6D8CF] bg-white text-xs font-mono"
                        />
                        <button
                          onClick={() => {
                            if (!delTitle.trim()) return;
                            postWorkspaceAction(
                              { action: "submit_deliverable", title: delTitle, notes: delNotes, files: delLink ? [{ key: delLink }] : [] },
                              "Deliverable version submitted for client review."
                            );
                            setDelTitle("");
                            setDelNotes("");
                            setDelLink("");
                          }}
                          className="px-4 py-1.5 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold"
                        >
                          Submit Deliverable
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {(details.deliverables || []).map((d: any) => (
                        <div key={d.id} className="p-4 rounded-xl bg-white border border-[#E6D8CF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm text-espresso">{d.title}</span>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#FFF9F3] border border-[#E6D8CF]">v{d.version}</span>
                              <span className="text-[10px] font-mono uppercase text-accent font-bold">{d.status}</span>
                            </div>
                            <p className="text-xs text-muted mt-1">{d.notes}</p>
                            {d.reviewer_feedback && (
                              <p className="text-xs text-amber-800 font-mono mt-1">Feedback: {d.reviewer_feedback}</p>
                            )}
                          </div>

                          {role === "company" && d.status === "submitted" && (
                            <div className="flex gap-2">
                              <button
                                onClick={() => postWorkspaceAction({ action: "review_deliverable", deliverableId: d.id, decision: "revision_requested", feedback: "Please refine per scope." }, "Revision requested.")}
                                className="px-3 py-1.5 rounded-full border border-[#E6D8CF] text-xs font-mono"
                              >
                                Request Revision
                              </button>
                              <button
                                onClick={() => postWorkspaceAction({ action: "review_deliverable", deliverableId: d.id, decision: "approved", feedback: "Approved." }, "Deliverable approved.")}
                                className="px-3 py-1.5 rounded-full bg-emerald-700 text-white text-xs font-mono"
                              >
                                Approve
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5. CONTRACTS */}
                {tab === "contracts" && (
                  <div className="space-y-4">
                    {role === "company" && (
                      <div className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] space-y-2.5">
                        <div className="text-xs font-mono font-bold text-espresso uppercase">Issue Project Agreement</div>
                        <input
                          type="text"
                          placeholder="Agreement Title (e.g., Master Design Services Agreement)"
                          value={contractTitle}
                          onChange={(e) => setContractTitle(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs"
                        />
                        <textarea
                          rows={2}
                          placeholder="Scope of work & deliverables..."
                          value={contractScope}
                          onChange={(e) => setContractScope(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs"
                        />
                        <button
                          onClick={async () => {
                            if (!contractTitle.trim() || !contractScope.trim()) return;
                            const res = await fetch("/api/user/contracts", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                marketplaceProjectId: selectedId,
                                title: contractTitle,
                                scopeOfWork: contractScope,
                                paymentTerms: contractTerms,
                              }),
                            }).then((r) => r.json());
                            if (res.success) {
                              flash("ok", "Contract issued for bilateral acceptance.");
                              setContractTitle("");
                              setContractScope("");
                              loadProjectDetails(selectedId!);
                            } else {
                              flash("err", res.error || "Failed to issue contract.");
                            }
                          }}
                          className="px-4 py-2 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold"
                        >
                          Generate & Send Agreement
                        </button>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {(details.contracts || []).map((c: any) => (
                        <div key={c.id} className="p-4 rounded-xl bg-white border border-[#E6D8CF] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-sm text-espresso">{c.title}</span>
                              <span className="ml-2 text-[10px] font-mono px-2 py-0.5 rounded bg-[#FFF9F3] border border-[#E6D8CF]">
                                v{c.current_version} • {c.status}
                              </span>
                            </div>
                            <a
                              href={`/api/user/contracts/${c.id}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-mono text-accent hover:underline"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </a>
                          </div>
                          <p className="text-xs text-muted">{c.scope_of_work}</p>
                          <div className="text-[11px] font-mono text-muted">
                            Company Accepted: {c.company_accepted_at ? new Date(c.company_accepted_at).toLocaleDateString() : "Pending"} ·
                            Talent Accepted: {c.talent_accepted_at ? new Date(c.talent_accepted_at).toLocaleDateString() : "Pending"}
                          </div>
                          {c.status !== "active" && c.status !== "completed" && (
                            <button
                              onClick={async () => {
                                const res = await fetch("/api/user/contracts", {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ contractId: c.id, action: "accept" }),
                                }).then((r) => r.json());
                                if (res.success) {
                                  flash("ok", "Electronic acceptance recorded with timestamp.");
                                  loadProjectDetails(selectedId!);
                                } else {
                                  flash("err", res.error || "Failed to accept contract.");
                                }
                              }}
                              className="px-4 py-1.5 rounded-full bg-emerald-700 text-white text-xs font-mono"
                            >
                              Accept Terms (Timestamped Record)
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 6. INVOICES & PAYMENTS */}
                {tab === "invoices" && (
                  <div className="space-y-4">
                    {providerStatus && (
                      <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] text-xs font-mono">
                        <div className="font-bold text-espresso">
                          Payment Provider Status: {providerStatus.configured ? `${providerStatus.activeProvider.toUpperCase()} Connected` : "External Credentials Pending Configuration"}
                        </div>
                        <div className="text-[11px] text-muted mt-1">{providerStatus.escrowDisclaimer}</div>
                      </div>
                    )}

                    <div className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] flex flex-wrap gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Line item description"
                        value={invDesc}
                        onChange={(e) => setInvDesc(e.target.value)}
                        className="flex-1 min-w-[160px] px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs"
                      />
                      <input
                        type="number"
                        placeholder="Amount"
                        value={invPrice}
                        onChange={(e) => setInvPrice(e.target.value)}
                        className="w-24 px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs font-mono"
                      />
                      <input
                        type="number"
                        placeholder="Tax %"
                        value={invTaxRate}
                        onChange={(e) => setInvTaxRate(e.target.value)}
                        className="w-20 px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs font-mono"
                      />
                      <button
                        onClick={async () => {
                          if (!invDesc.trim()) return;
                          const res = await fetch("/api/user/invoices", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              marketplaceProjectId: selectedId,
                              lineItems: [{ description: invDesc, quantity: 1, unitPrice: Number(invPrice) }],
                              taxRate: Number(invTaxRate),
                            }),
                          }).then((r) => r.json());
                          if (res.success) {
                            flash("ok", `Invoice ${res.invoiceNumber} created.`);
                            setInvDesc("");
                            loadProjectDetails(selectedId!);
                          } else {
                            flash("err", res.error || "Failed to create invoice.");
                          }
                        }}
                        className="px-4 py-2 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold"
                      >
                        Create Invoice
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {(details.invoices || []).map((inv: any) => (
                        <div key={inv.id} className="p-4 rounded-xl bg-white border border-[#E6D8CF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <div className="font-mono text-sm font-bold text-espresso">{inv.invoice_number}</div>
                            <div className="text-xs font-mono text-muted">
                              Total: {inv.currency} {Number(inv.total_amount).toFixed(2)} (Tax: {inv.currency} {Number(inv.tax_amount).toFixed(2)}) • Status: {inv.status}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <a
                              href={`/api/user/invoices/${inv.id}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-full border border-[#E6D8CF] text-xs font-mono text-espresso hover:border-accent flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </a>
                            {role === "company" && inv.status === "pending" && (
                              <button
                                onClick={async () => {
                                  const res = await fetch("/api/user/invoices", {
                                    method: "POST",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      action: "initiate_checkout",
                                      invoiceId: inv.id,
                                      idempotencyKey: `pay_${inv.id}`,
                                    }),
                                  }).then((r) => r.json());
                                  if (res.success && res.checkoutUrl) {
                                    window.location.href = res.checkoutUrl;
                                  } else {
                                    flash("err", res.error || "Provider credentials required.");
                                  }
                                }}
                                className="px-4 py-1.5 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold"
                              >
                                Pay via Provider
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 7. TWO-SIDED REVIEWS */}
                {tab === "reviews" && (
                  <div className="space-y-4">
                    {proj.status !== "completed" ? (
                      <div className="p-6 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] text-xs font-mono text-muted text-center">
                        Reviews unlock strictly once this project is marked Completed by the client company.
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] space-y-3">
                        <div className="text-xs font-mono font-bold text-espresso">Submit Verified Project Review</div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono">Rating:</span>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button key={n} onClick={() => setRating(n)} className="p-1">
                              <Star className={`w-4 h-4 ${n <= rating ? "fill-accent text-accent" : "text-taupe"}`} />
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          placeholder="Share constructive feedback on communication, reliability, and outcome..."
                          value={reviewText}
                          onChange={(e) => setReviewText(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs"
                        />
                        <button
                          onClick={async () => {
                            const res = await fetch("/api/user/reviews", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                marketplaceProjectId: selectedId,
                                overallRating: rating,
                                writtenFeedback: reviewText,
                              }),
                            }).then((r) => r.json());
                            if (res.success) {
                              flash("ok", "Review published.");
                              setReviewText("");
                              loadProjectDetails(selectedId!);
                            } else {
                              flash("err", res.error || "Could not submit review.");
                            }
                          }}
                          className="px-4 py-2 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold"
                        >
                          Publish Review
                        </button>
                      </div>
                    )}

                    <div className="space-y-2.5">
                      {(details.reviews || []).map((r: any) => (
                        <div key={r.id} className="p-4 rounded-xl bg-white border border-[#E6D8CF] space-y-1">
                          <div className="flex justify-between text-xs font-mono">
                            <strong className="text-espresso uppercase">{r.reviewer_role} Review</strong>
                            <span className="text-accent font-bold">{r.overall_rating} / 5 Stars</span>
                          </div>
                          <p className="text-xs text-muted">{r.written_feedback}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 8. DISPUTES */}
                {tab === "disputes" && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] space-y-3">
                      <div className="text-xs font-mono font-bold text-espresso uppercase">Open Formal Dispute</div>
                      <select
                        value={disputeCat}
                        onChange={(e) => setDisputeCat(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs font-mono"
                      >
                        <option value="deliverable_quality">Deliverable Quality</option>
                        <option value="milestone_delay">Milestone Delay</option>
                        <option value="payment_dispute">Payment Dispute</option>
                        <option value="scope_creep">Scope Disagreement</option>
                        <option value="communication">Communication Issue</option>
                      </select>
                      <textarea
                        rows={2}
                        placeholder="Describe the dispute clearly for administrative mediation (15+ chars)..."
                        value={disputeDesc}
                        onChange={(e) => setDisputeDesc(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E6D8CF] bg-white text-xs"
                      />
                      <button
                        onClick={async () => {
                          const res = await fetch("/api/user/disputes", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              marketplaceProjectId: selectedId,
                              category: disputeCat,
                              description: disputeDesc,
                            }),
                          }).then((r) => r.json());
                          if (res.success) {
                            flash("ok", `Dispute ${res.disputeRef} logged.`);
                            setDisputeDesc("");
                            loadProjectDetails(selectedId!);
                          } else {
                            flash("err", res.error || "Failed to open dispute.");
                          }
                        }}
                        className="px-4 py-2 rounded-full bg-red-700 text-white text-xs font-semibold"
                      >
                        Submit Dispute for Admin Review
                      </button>
                    </div>

                    <div className="space-y-2">
                      {(details.disputes || []).map((d: any) => (
                        <div key={d.id} className="p-4 rounded-xl bg-white border border-[#E6D8CF] space-y-1">
                          <div className="flex justify-between text-xs font-mono">
                            <strong className="text-espresso">{d.dispute_ref} ({d.category})</strong>
                            <span className="text-red-700 uppercase font-bold">{d.status}</span>
                          </div>
                          <p className="text-xs text-muted">{d.description}</p>
                          {d.resolution_notes && (
                            <p className="text-xs font-mono text-emerald-800 mt-1">Admin Resolution: {d.resolution_notes}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
