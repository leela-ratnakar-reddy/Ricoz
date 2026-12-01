"use client";

import React, { useEffect, useState } from "react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { ShieldCheck, Gift, Bell, BarChart3, Copy, Check } from "lucide-react";

export default function CompanyTrustAndGrowthPage() {
  const [verif, setVerif] = useState<any>(null);
  const [referrals, setReferrals] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [prefs, setPrefs] = useState({ emailEnabled: true, inAppEnabled: true });
  const [regNumber, setRegNumber] = useState("");
  const [bizDesc, setBizDesc] = useState("");
  const [website, setWebsite] = useState("");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  const loadAll = async () => {
    const [v, r, a, n] = await Promise.all([
      fetch("/api/user/verification").then((x) => x.json()),
      fetch("/api/user/referrals").then((x) => x.json()),
      fetch("/api/user/analytics?range=30d").then((x) => x.json()),
      fetch("/api/user/notifications").then((x) => x.json()),
    ]);
    if (v?.success) setVerif(v);
    if (r?.success) setReferrals(r);
    if (a?.success) setAnalytics(a.metrics);
    if (n?.preferences) setPrefs({ emailEnabled: n.preferences.emailEnabled, inAppEnabled: n.preferences.inAppEnabled });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const submitCompanyVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/user/verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: "company_business",
        submittedData: { registrationNumber: regNumber, description: bizDesc, websiteUrl: website },
      }),
    }).then((x) => x.json());
    setMsg(res.success ? "Business verification submitted for admin review." : res.error);
    loadAll();
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground selection:bg-accent selection:text-[#FFF9F3]">
      <Navbar />
      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="company" />
        <main className="flex-1 p-6 lg:p-10 space-y-8 overflow-y-auto">
          <div className="pb-6 border-b border-[#E6D8CF]">
            <span className="text-[11px] font-mono uppercase tracking-widest text-accent font-semibold">
              COMPANY TRUST, ANALYTICS & REFERRALS
            </span>
            <h1 className="font-serif text-2xl sm:text-4xl font-normal text-espresso mt-1">
              Verification, Insights & Preferences
            </h1>
          </div>

          {msg && (
            <div className="p-3 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] text-xs font-mono text-espresso">
              {msg}
            </div>
          )}

          {/* Performance Insights (Real DB Telemetry) */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 font-serif text-xl text-espresso">
              <BarChart3 className="w-5 h-5 text-accent" />
              <h2>Company Marketplace Analytics (Last 30 Days)</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono">
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Published Opportunities</span>
                <div className="text-2xl text-espresso font-bold mt-1">{analytics?.publishedOpportunities ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Proposals Received</span>
                <div className="text-2xl text-espresso font-bold mt-1">{analytics?.applicationsReceived ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Active Projects</span>
                <div className="text-2xl text-espresso font-bold mt-1">{analytics?.activeProjects ?? 0}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF]">
                <span className="text-[10px] text-muted uppercase">Verified Spend</span>
                <div className="text-2xl text-accent font-bold mt-1">${Number(analytics?.verifiedSpend ?? 0).toLocaleString()}</div>
              </div>
            </div>
          </section>

          {/* Company Legal Verification (Distinct from Email Verification) */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-serif text-xl text-espresso">
                <ShieldCheck className="w-5 h-5 text-accent" />
                <h2>Legal Business Verification</h2>
              </div>
              <span className="text-xs font-mono px-3 py-1 rounded-full bg-[#FFF9F3] border border-[#E6D8CF] uppercase">
                Status: {verif?.companyBusinessVerificationStatus || "unverified"}
              </span>
            </div>
            <p className="text-xs text-muted">
              Note: Email confirmation verifies account access only. Business verification requires entity details reviewed by KRAFTYN Administrators.
            </p>
            <form onSubmit={submitCompanyVerification} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Company Registration / EIN Number"
                value={regNumber}
                onChange={(e) => setRegNumber(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs"
              />
              <input
                type="url"
                placeholder="Official Corporate Website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs"
              />
              <textarea
                rows={2}
                placeholder="Company summary and primary mandate sector..."
                value={bizDesc}
                onChange={(e) => setBizDesc(e.target.value)}
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#E6D8CF] bg-[#FFF9F3] text-xs"
              />
              <div className="sm:col-span-2">
                <button type="submit" className="px-5 py-2 rounded-full bg-accent text-[#FFF9F3] text-xs font-semibold">
                  Submit Business Verification
                </button>
              </div>
            </form>
          </section>

          {/* Referral Program */}
          <section className="bg-white border border-[#E6D8CF] rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 font-serif text-xl text-espresso">
              <Gift className="w-5 h-5 text-accent" />
              <h2>Enterprise Referral Program</h2>
            </div>
            {referrals?.code ? (
              <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-[#FFF9F3] border border-[#E6D8CF] text-xs font-mono">
                <span>Your Code: <strong className="text-accent">{referrals.code}</strong></span>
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
                <span className="text-muted">Attributed Referrals: {referrals.referrals?.length || 0}</span>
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
                <span>Email Digests</span>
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
