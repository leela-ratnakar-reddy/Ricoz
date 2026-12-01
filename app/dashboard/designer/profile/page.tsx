"use client";

import React, { useState, useEffect } from "react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { Button } from "@/components/Button";
import { getDesigners, updateDesignerProfile } from "@/lib/storage";
import { ROLES, INDUSTRIES, DESIGN_STYLES, SKILLS } from "@/data/mockData";
import { Designer, Role, Industry, DesignStyle, AvailabilityStatus } from "@/types";
import { Check } from "lucide-react";

export default function DesignerProfileEditorPage() {
  const [designer, setDesigner] = useState<Designer | null>(null);
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("Creative Director");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [yearsExperience, setYearsExperience] = useState(14);
  const [bio, setBio] = useState("");
  const [dayRate, setDayRate] = useState("$2,200 / day");
  const [availability, setAvailability] = useState<AvailabilityStatus>("Available now");
  const [skills, setSkills] = useState<string[]>([]);
  const [industries, setIndustries] = useState<Industry[]>([]);
  const [styles, setStyles] = useState<DesignStyle[]>([]);
  const [timezone, setTimezone] = useState("UTC");
  const [workingHours, setWorkingHours] = useState("09:00 - 18:00");
  const [availableFrom, setAvailableFrom] = useState("");
  const [remotePreference, setRemotePreference] = useState("remote");
  const [employmentType, setEmploymentType] = useState("freelance");
  const [isPublic, setIsPublic] = useState(true);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    // 1. Initial prototype fallback
    const list = getDesigners();
    if (list.length > 0) {
      const d = list[0]; // Alex Morgan
      setDesigner(d);
      setName(d.name);
      setRole(d.role);
      setTitle(d.title);
      setLocation(d.location);
      setYearsExperience(d.yearsExperience);
      setBio(d.bio);
      setDayRate(d.dayRate);
      setAvailability(d.availability);
      setSkills(d.skills);
      setIndustries(d.industries);
      setStyles(d.styles);
    }

    // 2. Load authoritative profile from PostgreSQL
    fetch("/api/user/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data?.profile) {
          const p = data.profile;
          const details = p.details || {};
          const loadedName = p.full_name || p.fullName;
          if (loadedName) setName(loadedName);
          if (details.headline) setTitle(details.headline);
          if (details.bio !== undefined) setBio(details.bio);
          if (details.location !== undefined) setLocation(details.location);
          if (details.years_experience) setYearsExperience(Number(details.years_experience));
          if (details.hourly_rate) setDayRate(details.hourly_rate);
          if (details.availability) setAvailability(details.availability as AvailabilityStatus);
          if (Array.isArray(details.skills)) setSkills(details.skills);
          if (details.timezone) setTimezone(details.timezone);
          if (details.working_hours) setWorkingHours(details.working_hours);
          if (details.available_from) setAvailableFrom(String(details.available_from).split("T")[0]);
          if (details.remote_preference) setRemotePreference(details.remote_preference);
          if (details.employment_type) setEmploymentType(details.employment_type);
          if (details.is_public !== undefined) setIsPublic(Boolean(details.is_public));

          setDesigner((prev) => ({
            ...(prev || {}),
            id: p.id,
            name: loadedName || prev?.name || "Creative Director",
            avatar: loadedName ? loadedName.slice(0, 2).toUpperCase() : "CD",
            initials: loadedName ? loadedName.slice(0, 2).toUpperCase() : "CD",
            title: details.headline || prev?.title || "Creative Director & Brand Specialist",
            role: "Creative Director",
            bio: details.bio || prev?.bio || "",
            location: details.location || prev?.location || "Remote",
            yearsExperience: Number(details.years_experience || prev?.yearsExperience || 5),
            dayRate: details.hourly_rate || prev?.dayRate || "$150/hr",
            availability: (details.availability as AvailabilityStatus) || prev?.availability || "Available now",
            skills: Array.isArray(details.skills) ? details.skills : prev?.skills || [],
            specializations: prev?.specializations || ["Brand Architecture"],
            industries: prev?.industries || ["Technology"],
            styles: prev?.styles || ["Minimal"],
            rating: prev?.rating || 5.0,
            completedProjectsCount: prev?.completedProjectsCount || 0,
            matchPercentage: 98,
            budgetTier: "$$$$",
            featured: true,
            verified: Boolean(p.is_verified ?? p.isVerified),
            previousClients: prev?.previousClients || [],
            experience: prev?.experience || [],
            portfolio: prev?.portfolio || [],
          }));
        }
      })
      .catch(() => {});
  }, []);

  if (!designer) return null;

  const toggleItem = <T extends string>(list: T[], item: T, setter: (val: T[]) => void) => {
    if (list.includes(item)) {
      setter(list.filter((x) => x !== item));
    } else {
      setter([...list, item]);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    // Persist to PostgreSQL backend
    try {
      await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: name.trim(),
          headline: title.trim(),
          bio: bio.trim(),
          location: location.trim(),
          yearsExperience: Number(yearsExperience),
          hourlyRate: dayRate.trim(),
          availability,
          skills,
          timezone,
          workingHours,
          availableFrom: availableFrom || null,
          remotePreference,
          employmentType,
          isPublic,
        }),
      });
    } catch (err) {
      console.warn("Backend profile sync notice:", err);
    }

    const updated: Designer = {
      ...designer,
      name,
      role,
      title,
      location,
      yearsExperience: Number(yearsExperience),
      bio,
      dayRate,
      availability,
      skills,
      industries,
      styles,
    };

    updateDesignerProfile(updated);
    setDesigner(updated);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-brand">
      <Navbar />

      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="designer" />

        <main className="flex-1 p-6 lg:p-10 max-w-4xl">
          <div className="pb-8 mb-8 border-b border-surface-border">
            <span className="text-[11px] font-mono uppercase tracking-widest text-accent font-medium block mb-1">
              STUDIO IDENTITY
            </span>
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white font-sans">
              Edit Designer Profile
            </h1>
            <p className="text-xs text-brand-muted font-mono mt-1">
              Your public credentials, day rate, and domain sectors visible to enterprise clients
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-8">
            {/* BASICS */}
            <div className="bg-surface/80 border border-surface-border rounded-xl p-6 space-y-4 shadow-subtle">
              <h3 className="font-medium text-sm text-brand">
                Core Credentials
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand placeholder-brand-muted focus:outline-none focus:border-accent/40"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Lead Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as Role)}
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand focus:outline-none focus:border-accent/40 font-mono"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Studio Subtitle / Distinction
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Former Studio Head, Pentagram Alum"
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand placeholder-brand-muted focus:outline-none focus:border-accent/40"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Location
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand focus:outline-none focus:border-accent/40 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Years Experience
                  </label>
                  <input
                    type="number"
                    value={yearsExperience}
                    onChange={(e) => setYearsExperience(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand focus:outline-none focus:border-accent/40 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Enterprise Day Rate
                  </label>
                  <input
                    type="text"
                    value={dayRate}
                    onChange={(e) => setDayRate(e.target.value)}
                    placeholder="e.g. $2,200 / day"
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand focus:outline-none focus:border-accent/40 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                    Availability Status
                  </label>
                  <select
                    value={availability}
                    onChange={(e) => setAvailability(e.target.value as AvailabilityStatus)}
                    className="w-full px-3.5 py-2.5 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand focus:outline-none focus:border-accent/40 font-mono"
                  >
                    <option value="Available now">Available now</option>
                    <option value="Available soon">Available soon</option>
                    <option value="Booked">Booked</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-1.5">
                  Professional Biography
                </label>
                <textarea
                  rows={4}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full p-3 bg-surface-elevated border border-surface-border rounded-md text-xs sm:text-sm text-brand focus:outline-none focus:border-accent/40 leading-relaxed font-sans font-light"
                />
              </div>

              {/* Availability Calendar & Public Portfolio Controls */}
              <div className="pt-4 border-t border-surface-border grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-brand-muted mb-1">Time Zone</label>
                  <input type="text" value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="e.g. America/New_York" className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs font-mono text-brand" />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-brand-muted mb-1">Working Hours</label>
                  <input type="text" value={workingHours} onChange={(e) => setWorkingHours(e.target.value)} placeholder="09:00 - 18:00" className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs font-mono text-brand" />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-brand-muted mb-1">Available From</label>
                  <input type="date" value={availableFrom} onChange={(e) => setAvailableFrom(e.target.value)} className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs font-mono text-brand" />
                </div>
                <div>
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-brand-muted mb-1">Arrangement</label>
                  <select value={remotePreference} onChange={(e) => setRemotePreference(e.target.value)} className="w-full px-3 py-2 bg-surface-elevated border border-surface-border rounded-md text-xs font-mono text-brand">
                    <option value="remote">Remote</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="onsite">Onsite</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 text-xs font-mono">
                <label className="flex items-center gap-2 text-brand cursor-pointer">
                  <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                  <span>Publicly Visible Portfolio Profile (Private email & calendar remain hidden)</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-brand-muted">Engagement:</span>
                  <select value={employmentType} onChange={(e) => setEmploymentType(e.target.value)} className="px-2.5 py-1 bg-surface-elevated border border-surface-border rounded text-xs text-brand">
                    <option value="freelance">Freelance / Mandate</option>
                    <option value="contract">Retainer Contract</option>
                    <option value="full_time">Full-Time Fractional</option>
                  </select>
                </div>
              </div>
            </div>

            {/* SECTORS & SKILLS */}
            <div className="bg-surface/80 border border-surface-border rounded-xl p-6 space-y-6 shadow-subtle">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-2">
                  Target Industries
                </label>
                <div className="flex flex-wrap gap-2">
                  {INDUSTRIES.map((ind) => {
                    const isSelected = industries.includes(ind);
                    return (
                      <button
                        key={ind}
                        type="button"
                        onClick={() => toggleItem(industries, ind, setIndustries)}
                        className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                          isSelected
                            ? "bg-accent text-background border-accent font-semibold"
                            : "bg-surface-elevated text-brand-secondary border-surface-border hover:border-surface-borderLight hover:text-brand"
                        }`}
                      >
                        {ind}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-2">
                  Aesthetic Styles
                </label>
                <div className="flex flex-wrap gap-2">
                  {DESIGN_STYLES.map((style) => {
                    const isSelected = styles.includes(style);
                    return (
                      <button
                        key={style}
                        type="button"
                        onClick={() => toggleItem(styles, style, setStyles)}
                        className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                          isSelected
                            ? "bg-accent text-background border-accent font-semibold"
                            : "bg-surface-elevated text-brand-secondary border-surface-border hover:border-surface-borderLight hover:text-brand"
                        }`}
                      >
                        {style}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-wider text-brand-muted font-medium mb-2">
                  Skills & Technical Capabilities
                </label>
                <div className="flex flex-wrap gap-2">
                  {SKILLS.map((sk) => {
                    const isSelected = skills.includes(sk);
                    return (
                      <button
                        key={sk}
                        type="button"
                        onClick={() => toggleItem(skills, sk, setSkills)}
                        className={`px-3 py-1 rounded text-xs border transition-colors font-mono ${
                          isSelected
                            ? "bg-accent text-background border-accent font-semibold"
                            : "bg-surface-elevated text-brand-secondary border-surface-border hover:border-surface-borderLight hover:text-brand"
                        }`}
                      >
                        {sk}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {savedSuccess ? (
                <span className="text-xs text-accent font-mono flex items-center gap-1.5">
                  <Check className="w-4 h-4" />
                  <span>Profile updated & persisted!</span>
                </span>
              ) : (
                <div />
              )}

              <Button type="submit" size="md">
                Save Studio Changes
              </Button>
            </div>
          </form>
        </main>
      </div>

      <Footer />
    </div>
  );
}
