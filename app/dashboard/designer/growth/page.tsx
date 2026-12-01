"use client";

import React, { useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { ShieldCheck, Award, Gift, Bell, BarChart3, Copy, Check } from "lucide-react";

export default function DesignerGrowthAndTrustPage() {
  const [verif, setVerif] = useState<any>(null);
  const [assessmentsData, setAssessmentsData] = useState<any>(null);
  const [referrals, setReferrals] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [prefs, setPrefs] = useState({ emailEnabled: true, inAppEnabled: true });
  const [portfolioLink, setPortfolioLink] = useState("");
  const [summaryNote, setSummaryNote] = useState("");
  const [selectedAssessment, setSelectedAssessment] = useState<any>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const loadAll = async () => {
    const [v, ass, r, a, n] = await Promise.all([
      fetch("/api/user/verification").then((x) => x.json()),
      fetch("/api/user/assessments").then((x) => x.json()),
      fetch("/api/user/referrals").then((x) => x.json()),
      fetch("/api/user/analytics?range=30d").then((x) => x.json()),
      fetch("/api/user/notifications").then((x) => x.json()),
    ]);
    if (v?.success) setVerif(v);
    if (ass?.success) setAssessmentsData(ass);
    if (r?.success) setReferrals(r);
    if (a?.success) setAnalytics(a.metrics);
    if (n?.preferences) setPrefs({ emailEnabled: n.preferences.emailEnabled, inAppEnabled: n.preferences.inAppEnabled });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const submitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/user/verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: "professional_profile",
        submittedData: { portfolioLink, summaryNote },
      }),
    }).then((x) => x.json());
    setMsg(res.success ? "Verification request queued for admin review." : res.error);
    loadAll();
  };

  const submitQuiz = async () => {
    if (!selectedAssessment) return;
    const res = await fetch("/api/user/assessments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assessmentId: selectedAssessment.id, answers: quizAnswers }),
    }).then((x) => x.json());
    if (res.success) {
      setMsg(`Assessment scored ${res.score}% (${res.passed ? "PASSED" : "Did not pass"}).`);
      setSelectedAssessment(null);
      setQuizAnswers({});
      loadAll();
    } else {
      setMsg(res.error || "Could not submit assessment.");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground selection:bg-accent selection:text-[#FFF9F3]">
      <Navbar />
      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="designer" />
        <main className="flex-1 p-6 lg:p-10 space-y-8 overflow-y-auto">
          <div className="pb-6 border-b border-[#E6D8CF]">
            <span className="text-[11px] font-mono uppercase tracking-widest text-accent font-semibold">
              TALENT CREDENTIALS, ASSESSMENTS & INSIGHTS
            </span>
            <h1 className="font-serif text-2xl sm:text-4xl font-normal text-espresso mt-1">
              Verification, Skill Assessments & Growth
            </h1>
          </div>

          {msg && (
            <div className="p-3 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] text-xs font-mono text-espresso">
              {msg}
            </div>
          )}

          {/* Performance Insights */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 font-serif text-xl text-espresso">
              <BarChart3 className="w-5 h-5 text-accent" />
              <h2>Talent Performance Analytics (Last 30 Days)</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono">
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Proposals Submitted</span>
                <div className="text-2xl text-espresso font-bold mt-1">{analytics?.applicationsSubmitted ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Active Projects</span>
                <div className="text-2xl text-espresso font-bold mt-1">{analytics?.activeProjects ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Completed Projects</span>
                <div className="text-2xl text-espresso font-bold mt-1">{analytics?.completedProjects ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Verified Earnings</span>
                <div className="text-2xl text-accent font-bold mt-1">${Number(analytics?.verifiedEarnings ?? 0).toLocaleString()}</div>
              </div>
            </div>
          </section>

          {/* Talent Verification Workflow */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-serif text-xl text-espresso">
                <ShieldCheck className="w-5 h-5 text-accent" />
                <h2>Talent Profile Verification</h2>
              </div>
              <span className="text-xs font-mono px-3 py-1 rounded-full bg-[#FFF9F3] border border-[#E6D8CF]">
                {verif?.emailAndProfileVerified ? "VERIFIED BADGE ACTIVE" : "NOT YET VERIFIED"}
              </span>
            </div>
            <form onSubmit={submitVerification} className="space-y-3">
              <input
                type="url"
                required
                placeholder="Primary Case Study / Portfolio URL for Verification Review"
                value={portfolioLink}
                onChange={(e) => setPortfolioLink(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs"
              />
              <textarea
                rows={2}
                placeholder="Executive client references or verification credentials..."
                value={summaryNote}
                onChange={(e) => setSummaryNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs"
              />
              <button type="submit" className="px-5 py-2 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold">
                Request Profile Verification
              </button>
            </form>
          </section>

          {/* Skill Assessments */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 font-serif text-xl text-espresso">
              <Award className="w-5 h-5 text-accent" />
              <h2>Optional Skill Assessments</h2>
            </div>
            {assessmentsData?.methodologyNotice && (
              <p className="text-xs text-muted">{assessmentsData.methodologyNotice}</p>
            )}

            {selectedAssessment ? (
              <div className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] space-y-4">
                <div className="font-serif text-lg text-espresso">{selectedAssessment.title}</div>
                {(selectedAssessment.questions || []).map((q: any, idx: number) => (
                  <div key={q.id} className="space-y-1.5 text-xs">
                    <div className="font-semibold text-espresso">{idx + 1}. {q.prompt}</div>
                    {(q.options || []).map((opt: string) => (
                      <label key={opt} className="flex items-center gap-2 font-mono">
                        <input
                          type="radio"
                          name={q.id}
                          value={opt}
                          checked={quizAnswers[q.id] === opt}
                          onChange={() => setQuizAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                ))}
                <div className="flex gap-2">
                  <button onClick={submitQuiz} className="px-4 py-2 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold">
                    Submit Answers
                  </button>
                  <button onClick={() => setSelectedAssessment(null)} className="px-4 py-2 rounded-full border border-[#E6D8CF] text-xs font-mono">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (assessmentsData?.assessments || []).length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {assessmentsData.assessments.map((a: any) => (
                  <div key={a.id} className="p-4 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm text-espresso">{a.title}</div>
                      <div className="text-[11px] font-mono text-muted">{a.skill_name} · {a.duration_minutes} min</div>
                    </div>
                    <button
                      onClick={() => setSelectedAssessment(a)}
                      className="px-3 py-1.5 rounded-full bg-accent text-[#FFF9F3] text-xs font-mono"
                    >
                      Start
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs font-mono text-muted">
                No active assessments published by administrators yet.
              </div>
            )}
          </section>

          {/* Referral Program */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 font-serif text-xl text-espresso">
              <Gift className="w-5 h-5 text-accent" />
              <h2>Specialist Referral Program</h2>
            </div>
            {referrals?.code ? (
              <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] text-xs font-mono">
                <span>Code: <strong className="text-accent">{referrals.code}</strong></span>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(referrals.referralLink);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-[#E6D8CF]"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-700" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? "Copied Link" : "Copy Invite Link"}</span>
                </button>
                <span className="text-muted">Referrals: {referrals.referrals?.length || 0}</span>
              </div>
            ) : (
              <div className="text-xs font-mono text-muted">Referral tracking ready pending database migration.</div>
            )}
          </section>

          {/* Notification Preferences */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 font-serif text-xl text-espresso">
              <Bell className="w-5 h-5 text-accent" />
              <h2>Notification Preferences</h2>
            </div>
            <div className="flex flex-wrap gap-6 text-xs font-mono">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={prefs.inAppEnabled}
                  onChange={(e) => setPrefs((p) => ({ ...p, inAppEnabled: e.target.checked }))}
                />
                <span>In-App Alerts</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={prefs.emailEnabled}
                  onChange={(e) => setPrefs((p) => ({ ...p, emailEnabled: e.target.checked }))}
                />
                <span>Email Alerts</span>
              </label>
              <button
                onClick={async () => {
                  const res = await fetch("/api/user/notifications", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ updatePreferences: prefs }),
                  }).then((x) => x.json());
                  setMsg(res.success ? "Notification preferences updated." : res.error);
                }}
                className="px-4 py-1.5 rounded-full bg-accent text-[#FFF9F3] font-semibold"
              >
                Save Preferences
              </button>
            </div>
          </section>
        </main>
      </div>
      <Footer />
    </div>
  );
}
